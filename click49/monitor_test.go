package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func testReply(data any) (*http.Response, error) {
	b, _ := json.Marshal(data)
	return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(b))}, nil
}
func relayOnly(t *testing.T, f func(op string, q Signed) (*http.Response, error)) {
	t.Helper()
	old := remote
	t.Cleanup(func() { remote = old })
	remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
		if r.Method != "POST" || !strings.HasPrefix(r.URL.String(), market) {
			return nil, errProof
		}
		defer r.Body.Close()
		var q Signed
		d := json.NewDecoder(r.Body)
		d.UseNumber()
		if d.Decode(&q) != nil {
			return nil, errProof
		}
		return f(strings.TrimPrefix(r.URL.String(), market), q)
	})}
}
func issuedStop(t *testing.T) (*App, *App, *Record, *cancellation) {
	t.Helper()
	a, b := actor(t), actor(t)
	_, to, _ := peer(b.keys.card)
	until := timestamp() + 240
	offer := b.keys.sign("publish", Obj{"peer": a.keys.pub, "label": "sealed49-bytes", "listed": 0, "limit": 1, "until": until})
	id := ref(offer)
	call, e := a.keys.seal("call", Obj{"service": id}, to, "sensitive sample")
	if e != nil {
		t.Fatal(e)
	}
	job := ref(call)
	claim := b.keys.sign("claim", Obj{"job": job})
	intent := a.keys.sign("stop", Obj{"service": id, "job": job})
	seen := b.keys.sign("noticed", Obj{"job": job, "claim": ref(claim), "stop": ref(intent)})
	a.Out = Request{ID: id, Card: b.keys.card, Until: until, Job: job}
	b.Host = Grant{Card: a.keys.card, Kind: "bytes", Engine: "local", ID: id, Until: until, Left: 1, Seen: map[string]bool{}}
	return a, b, &Record{Offer: offer, Call: call, Claim: claim}, &cancellation{Intent: intent, Claim: &claim, Noticed: &seen, Stage: "cancelled"}
}
func TestCancellationRequiresBothPinnedSignersAndTheSameClaim(t *testing.T) {
	a, b, _, c := issuedStop(t)
	pk := a.keys.pub
	if _, e := c.verify(&a.Out, pk); e != nil {
		t.Fatal(e)
	}
	for name, mutate := range map[string]func(*cancellation){
		"different job":     func(c *cancellation) { c.Intent = a.keys.sign("stop", Obj{"job": random(32), "service": a.Out.ID}) },
		"different service": func(c *cancellation) { c.Intent = a.keys.sign("stop", Obj{"job": a.Out.Job, "service": random(32)}) },
		"other claimant":    func(c *cancellation) { x := actor(t).keys.sign("claim", Obj{"job": a.Out.Job}); c.Claim = &x },
		"unrelated notice": func(c *cancellation) {
			x := b.keys.sign("noticed", Obj{"job": a.Out.Job, "claim": random(32), "stop": ref(c.Intent)})
			c.Noticed = &x
		},
		"unrelated intent": func(c *cancellation) {
			x := b.keys.sign("noticed", Obj{"job": a.Out.Job, "claim": ref(*c.Claim), "stop": random(32)})
			c.Noticed = &x
		},
		"extra field": func(c *cancellation) {
			x := b.keys.sign("noticed", Obj{"job": a.Out.Job, "claim": ref(*c.Claim), "stop": ref(c.Intent), "private": "false"})
			c.Noticed = &x
		},
		"self acknowledgement": func(c *cancellation) {
			x := a.keys.sign("noticed", Obj{"job": a.Out.Job, "claim": ref(*c.Claim), "stop": ref(c.Intent)})
			c.Noticed = &x
		},
		"missing claim":       func(c *cancellation) { c.Claim = nil },
		"blocked and claimed": func(c *cancellation) { c.Stage = "blocked" },
	} {
		t.Run(name, func(t *testing.T) {
			d := *c
			mutate(&d)
			if _, e := d.verify(&a.Out, pk); e == nil {
				t.Fatal("incorrectly accepted")
			}
		})
	}
}
func TestStopSurvivesAmbiguousResponseRestartAndLateNotice(t *testing.T) {
	a, b, record, _ := issuedStop(t)
	a.Out.Pending = &record.Call
	var first Signed
	dispatched := 0
	stops := 0
	reads := 0
	relayOnly(t, func(op string, q Signed) (*http.Response, error) {
		switch op {
		case "stop":
			stops++
			if !valid(q, "stop", a.keys.pub) || q.P["job"] != a.Out.Job || q.P["service"] != a.Out.ID {
				t.Fatal("unbound intent")
			}
			disk, e := load(a.dir)
			if e != nil || disk.Out.Stop == nil || disk.Out.Pending != nil || disk.Out.Done {
				t.Fatal("network preceded durable intent")
			}
			if stops == 1 {
				first = q
				return nil, errors.New("acknowledgement lost")
			}
			if ref(first) != ref(q) {
				t.Fatal("unnecessary new cancellation")
			}
			return testReply(Response{Cancelled: true, State: "cancelled", Stop: &first, Claim: &record.Claim})
		case "read":
			reads++
			n := b.keys.sign("noticed", Obj{"job": a.Out.Job, "claim": ref(record.Claim), "stop": ref(first)})
			return testReply(Response{State: "cancelled", Stop: &first, Claim: &record.Claim, Noticed: &n})
		case "call":
			dispatched++
		}
		return nil, errProof
	})
	if _, e := a.action(Input{Op: "cancel", ID: a.Out.Job}); e == nil {
		t.Fatal("ambiguous acknowledgement counted")
	}
	var e error
	a, e = load(a.dir)
	if e != nil {
		t.Fatal(e)
	}
	a.tick()
	if !a.Out.Done || a.Out.Stop.Claim == nil || a.Out.Stop.Noticed != nil {
		t.Fatal("missing distinction between relay and provider")
	}
	a, e = load(a.dir)
	if e != nil {
		t.Fatal(e)
	}
	a.tick()
	if dispatched != 0 || stops != 2 || reads != 1 || a.Out.Stop.Noticed == nil {
		t.Fatal("missed or repeated work")
	}
	a, e = load(a.dir)
	if e != nil {
		t.Fatal(e)
	}
	a.tick()
	if reads != 1 || stops != 2 || !strings.Contains(a.Out.Status, "提供端已确认") {
		t.Fatal("notice not terminal")
	}
	bts, _ := os.ReadFile(filepath.Join(a.dir, "state.json"))
	if bytes.Contains(bts, []byte("sensitive sample")) || bytes.Contains(bts, []byte("AL49:")) {
		t.Fatal("request data retained in cancellation")
	}
	a.Out.Stop.Noticed.Sig = random(64)
	if e = a.save(); e != nil {
		t.Fatal(e)
	}
	if _, e = load(a.dir); e == nil {
		t.Fatal("altered provider notice on disk")
	}
}
func TestDoNotReplaceValidAnswerWithLateCancellation(t *testing.T) {
	a, b, r, _ := issuedStop(t)
	_, to, _ := peer(a.keys.card)
	var e error
	r.Answer, e = b.keys.seal("answer", Obj{"job": a.Out.Job, "claim": ref(r.Claim)}, to, "earlier response")
	if e != nil {
		t.Fatal(e)
	}
	relayOnly(t, func(op string, q Signed) (*http.Response, error) {
		if op != "stop" && op != "read" {
			t.Fatal(op)
		}
		return testReply(Response{State: "answered", Record: r})
	})
	if _, e = a.action(Input{Op: "cancel", ID: a.Out.Job}); e != nil {
		t.Fatal(e)
	}
	if a.result != "earlier response" || a.Out.Done || a.Out.Stop != nil || !strings.Contains(a.Out.Status, "未能取消") {
		t.Fatal("lost response")
	}
}
func TestStopBeforeGrantBlocksAllLocalWork(t *testing.T) {
	a, b, r, _ := issuedStop(t)
	var claims, notices int
	relayOnly(t, func(op string, q Signed) (*http.Response, error) {
		switch op {
		case "pull":
			return testReply(Response{Record: &Record{Offer: r.Offer, Call: r.Call}})
		case "claim":
			claims++
			r.Claim = q
			return testReply(Response{Record: r})
		case "working":
			stop := a.keys.sign("stop", Obj{"job": a.Out.Job, "service": a.Out.ID})
			return testReply(Response{Request: ref(q), State: "cancelled", Stop: &stop})
		case "noticed":
			if !valid(q, "noticed", b.keys.pub) || q.P["claim"] != ref(r.Claim) || q.P["job"] != a.Out.Job {
				t.Fatal("invalid acknowledgement")
			}
			notices++
			return testReply(Obj{"noticed": q})
		}
		t.Fatal("unexpected output: " + op)
		return nil, errProof
	})
	b.tick()
	if claims != 1 || notices != 1 || b.Host.Status != errJobStopped.Error() || b.Host.Left != 0 {
		t.Fatal("incorrect stop result")
	}
	after, e := load(b.dir)
	if e != nil {
		t.Fatal(e)
	}
	after.tick()
	if claims != 1 || notices != 1 {
		t.Fatal("work repeated after restart")
	}
}
func TestSupervisedModelLosesContextAndDiscardsLateText(t *testing.T) {
	for _, kind := range []string{"cancelled", "offline", "substitution", "other signer", "local", "done"} {
		t.Run(kind, func(t *testing.T) {
			a, b, r, c := issuedStop(t)
			w := b.watchJob(a.Out.Job, ref(r.Claim))
			var polls atomic.Int32
			relayOnly(t, func(op string, q Signed) (*http.Response, error) {
				if op != "working" || !valid(q, "working", b.keys.pub) || q.P["claim"] != w.claim {
					t.Error("query mismatch")
					return nil, errProof
				}
				n := polls.Add(1)
				if n == 1 || kind == "done" {
					return testReply(Response{Request: ref(q), State: "claimed"})
				}
				switch kind {
				case "cancelled":
					return testReply(Response{Request: ref(q), State: "cancelled", Stop: &c.Intent})
				case "substitution":
					return testReply(Response{Request: random(32), State: "claimed"})
				case "other signer":
					bad := b.keys.sign("stop", Obj{"job": a.Out.Job, "service": a.Out.ID})
					return testReply(Response{Request: ref(q), State: "cancelled", Stop: &bad})
				}
				return nil, errors.New("offline")
			})
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			started := 0
			text, stop, e := w.supervise(ctx, 10*time.Millisecond, func(rctx context.Context) (string, error) {
				started++
				if kind == "done" {
					return "approved output", nil
				}
				if kind == "local" {
					cancel()
				}
				<-rctx.Done()
				return "late output", nil
			})
			if started != 1 {
				t.Fatal("unexpected number of invocations")
			}
			if kind == "done" {
				if e != nil || stop != nil || text != "approved output" {
					t.Fatal("valid result missing")
				}
				return
			}
			if text != "" || e == nil || errors.Is(ctx.Err(), context.DeadlineExceeded) {
				t.Fatal("failed to interrupt")
			}
			if (kind == "cancelled") != (stop != nil && e == errJobStopped) {
				t.Fatal("notice misclassified")
			}
		})
	}
}
