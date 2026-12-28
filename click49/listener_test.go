package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
)

type listenerLab struct {
	checks                                           int
	onCheck                                          func(Signed) (*http.Response, error)
	t                                                *testing.T
	a, b                                             *App
	row                                              *Record
	epoch                                            string
	token                                            string
	pulls, claims, writes, notices                   int
	offline, loseClaim, revoked, stopped, lostAnswer bool
}

func newListenerLab(t *testing.T, limit int) *listenerLab {
	t.Helper()
	x := &listenerLab{t: t, a: actor(t), b: actor(t), epoch: random(32) + "." + random(32)}
	a, b := x.a, x.b
	a.Name = "provider"
	b.Name = "visitor"
	a.port = 31662
	until := timestamp() + 240
	offer := a.keys.sign("publish", Obj{"peer": b.keys.pub, "label": "sealed50-sdk-agent", "listed": 0, "limit": limit, "until": until})
	x.row = &Record{Offer: offer}
	a.Host = Grant{Epoch: x.epoch, Kind: "agent", Engine: "sdk", ID: ref(offer), Card: b.keys.card, Until: until, Left: int64(limit), Seen: map[string]bool{}}
	if err := a.openSession(); err != nil {
		t.Fatal(err)
	}
	x.token = a.session.token
	x.message("trial-1")
	entry := localAccount(t, b)
	old := remote
	t.Cleanup(func() { remote = old })
	remote = &http.Client{Transport: responder(func(req *http.Request) (*http.Response, error) {
		defer req.Body.Close()
		if req.URL.String() == directory+"/v1/pair" {
			epoch := x.epoch
			if x.revoked {
				epoch = random(32) + "." + random(32)
			}
			return testReply(Page{Person: Person{Entry: entry, Epoch: epoch}})
		}
		if !strings.HasPrefix(req.URL.String(), market) {
			return nil, errProof
		}
		var m Signed
		d := json.NewDecoder(req.Body)
		d.UseNumber()
		if d.Decode(&m) != nil {
			return nil, errProof
		}
		op := strings.TrimPrefix(req.URL.String(), market)
		if !valid(m, op, a.keys.pub) {
			return nil, errProof
		}
		switch op {
		case "pull":
			x.pulls++
			if x.offline {
				return nil, errors.New("no connection")
			}
			return testReply(Response{Record: x.row})
		case "claim":
			x.claims++
			x.row.Claim = m
			if x.loseClaim {
				return nil, errors.New("receipt lost")
			}
			return testReply(Response{Record: x.row})
		case "working":
			if x.stopped {
				stop := b.keys.sign("stop", Obj{"job": ref(x.row.Call), "service": a.Host.ID})
				return testReply(Response{Request: ref(m), State: "cancelled", Stop: &stop})
			}
			return testReply(Response{Request: ref(m), State: "claimed"})
		case "noticed":
			x.notices++
			return testReply(Response{})
		case "answercheck":
			x.checks++
			if x.onCheck != nil {
				return x.onCheck(m)
			}
			if len(m.P) != 8 || m.P["job"] != ref(x.row.Call) || m.P["claim"] != ref(x.row.Claim) ||
				m.P["answer"] != ref(x.row.Answer) || x.row.Answer.Sig == "" {
				return nil, errProof
			}
			return testReply(Obj{"request": ref(m), "service": a.Host.ID, "job": ref(x.row.Call), "state": "stored"})
		case "answer":
			if x.row.Answer.Sig != "" && ref(x.row.Answer) != ref(m) {
				return nil, errProof
			}
			x.row.Answer = m
			x.writes++
			if x.lostAnswer {
				return nil, errors.New("lost receipt")
			}
			return testReply(Response{Record: x.row})
		}
		return nil, errProof
	})}
	return x
}
func (x *listenerLab) message(text string) {
	_, recipient, _ := peer(x.a.keys.card)
	call, e := x.b.keys.seal("call", Obj{"service": x.a.Host.ID}, recipient, text)
	if e != nil {
		x.t.Fatal(e)
	}
	x.row = &Record{Offer: x.row.Offer, Call: call}
}
func (x *listenerLab) ask(status int, op string, v Obj) Obj {
	x.t.Helper()
	if v == nil {
		v = Obj{}
	}
	v["op"] = op
	payload, _ := json.Marshal(v)
	cmd, ok := serviceCommand(bytes.NewReader(payload))
	if !ok {
		x.t.Fatal(op, "invalid command")
	}
	code, value := x.a.dispatch(cmd)
	if code != status {
		x.t.Fatalf("%s received %d want %d", op, code, status)
	}
	return value
}
func (x *listenerLab) open(limit int) string {
	x.t.Helper()
	out := x.ask(200, "listen", Obj{"grant": x.a.Host.ID, "seconds": 900, "limit": limit})
	if out["until"] != x.a.Host.Until || out["limit"] != min(int(x.a.Host.Left), limit) {
		x.t.Fatal("unexpected grant")
	}
	return out["listener"].(string)
}
func (x *listenerLab) next(status int, id string, slot int) Obj {
	x.t.Helper()
	return x.ask(status, "next", Obj{"listener": id, "slot": slot})
}
func (x *listenerLab) use(status int, op, id string) Obj {
	x.t.Helper()
	obj := Obj{"job": ref(x.row.Call), "listener": id}
	if op == "answer" {
		obj["text"] = "ok"
	}
	return x.ask(status, op, obj)
}

func TestListenerRecoversBeforeStartAndNeverRunsTwice(t *testing.T) {
	x := newListenerLab(t, 3)
	s := x.a.session
	id := x.open(2)
	x.ask(409, "next", nil)
	x.next(409, random(32), 1)
	x.next(409, id, 2)
	r := x.next(200, id, 1)
	if r["text"] != "trial-1" || x.next(200, id, 1)["text"] != "trial-1" || x.claims != 1 || x.pulls != 1 {
		t.Fatal("repeated offer")
	}
	x.use(409, "active", id)
	x.use(409, "answer", id)
	x.use(409, "start", random(32))
	x.use(200, "start", id)
	if s.current.text != "" {
		t.Fatal("kept the input after start")
	}
	x.use(409, "start", id)
	x.next(409, id, 1)
	x.use(200, "active", id)
	x.lostAnswer = true
	x.use(503, "answer", id)
	sent := ref(x.row.Answer)
	x.ask(409, "answer", Obj{"listener": id, "job": ref(x.row.Call), "text": "other"})
	x.lostAnswer = false
	x.use(200, "answer", id)
	x.use(200, "answer", id)
	if x.writes != 2 || ref(x.row.Answer) != sent {
		t.Fatal("different reply or extra submission")
	}
	x.next(409, id, 1)
	x.message("second")
	s.nextPoll = 0
	if x.next(200, id, 2)["text"] != "second" {
		t.Fatal("wrong request")
	}
	x.use(200, "start", id)
	x.use(200, "answer", id)
	x.next(410, id, 3)
	if x.claims != 2 || x.a.Host.Left != 1 || len(x.a.Host.Seen) != 2 {
		t.Fatal("incorrect quota")
	}
	x.ask(200, "finish", Obj{"listener": id})
	x.next(409, id, 3)
	if x.open(3) == id {
		t.Fatal("handle reused")
	}
}

func TestListenerLostClaimIsNotTheSameAsBeingOffline(t *testing.T) {
	x := newListenerLab(t, 3)
	id := x.open(3)
	x.offline = true
	r := x.next(200, id, 1)
	if r["offline"] != true || r["waiting"] != true || x.a.Host.Left != 3 || x.claims != 0 {
		t.Fatal("unsafe offline result")
	}
	x.offline = false
	x.loseClaim = true
	x.a.session.nextPoll = 0
	x.next(503, id, 1)
	x.next(409, id, 1)
	if x.a.session.listener != nil || x.claims != 1 || x.pulls != 2 {
		t.Fatal("uncertain claim resumed")
	}
}

func TestListenerStopOrNewRelationshipIntervenesBeforeWork(t *testing.T) {
	for _, phase := range []string{"before-start", "after-start", "changed-contact", "during-answer", "timed-out"} {
		t.Run(phase, func(t *testing.T) {
			x := newListenerLab(t, 3)
			id := x.open(3)
			x.next(200, id, 1)
			switch phase {
			case "before-start":
				x.stopped = true
				x.use(410, "start", id)
			case "after-start":
				x.use(200, "start", id)
				x.stopped = true
				x.a.checkDelegated()
				x.use(409, "active", id)
			case "during-answer":
				x.use(200, "start", id)
				x.revoked = true
				x.use(403, "answer", id)
			case "changed-contact":
				x.revoked = true
				x.use(410, "start", id)
			case "timed-out":
				x.a.session.listener.until = timestamp()
				x.use(409, "start", id)
			}
			if x.writes != 0 || x.a.Host.Left != 2 || x.stopped && x.notices != 1 || x.revoked && !x.a.Host.Stopped {
				t.Fatal("revocation failed")
			}
			if x.a.session != nil && x.a.session.listener != nil {
				t.Fatal("lease not cleared")
			}
		})
	}
}

func TestListenerCloseReflectsActualSubmissionState(t *testing.T) {
	for _, test := range []struct{ phase, status string }{
		{"offered", "本机程序已停止，未提交回答"},
		{"started", "本机程序已停止，未提交回答"},
		{"timed-out", "本机程序处理时限已到"},
		{"lost-receipt", "程序已停止，回答是否送达待确认"},
		{"answered", "程序已提交加密回答"},
	} {
		t.Run(test.phase, func(t *testing.T) {
			x := newListenerLab(t, 2)
			id := x.open(2)
			x.next(200, id, 1)
			if test.phase != "offered" {
				x.use(200, "start", id)
			}
			switch test.phase {
			case "lost-receipt":
				x.lostAnswer = true
				x.use(503, "answer", id)
			case "answered":
				x.use(200, "answer", id)
			case "timed-out":
				x.a.session.current.until = timestamp()
				x.a.checkDelegated()
			}
			if test.phase != "timed-out" {
				x.ask(200, "finish", Obj{"listener": id})
			}
			if x.a.Host.Status != test.status || x.a.session.current != nil || x.a.session.listener != nil || x.a.Host.Left != 1 {
				t.Fatal("unconfirmed, expired or submitted state confused", x.a.Host.Status)
			}
			x.use(409, "answer", id)
		})
	}
}

func TestListenerRejectsParallelOwnersAndDoesNotSurviveRestart(t *testing.T) {
	a := delegated(t)
	init, _ := json.Marshal(Obj{"op": "listen", "grant": a.Host.ID, "limit": 2, "seconds": 55})
	var accepted atomic.Int32
	var w sync.WaitGroup
	for i := 0; i < 12; i++ {
		w.Add(1)
		go func() {
			defer w.Done()
			code := requestStatus(a, a.session.token, "", "/v1/agent", string(init))
			if code == 200 {
				accepted.Add(1)
			} else if code != 409 {
				t.Error("unrecognized result")
			}
		}()
	}
	w.Wait()
	if accepted.Load() != 1 {
		t.Fatal("unexpected listener count")
	}
	l := a.session.listener
	if l.limit != 1 || l.until > timestamp()+55 {
		t.Fatal("bad limit")
	}
	l.idle = timestamp()
	a.checkDelegated()
	if a.session.listener != nil {
		t.Fatal("idle process retained access")
	}
	if requestStatus(a, a.session.token, "", "/v1/agent", string(init)) != 200 || a.session.listener.handle == l.handle {
		t.Fatal("busy after timeout")
	}
	if e := a.save(); e != nil {
		t.Fatal(e)
	}
	for _, name := range []string{"service52.json", "state.json"} {
		b, e := os.ReadFile(filepath.Join(a.dir, name))
		if e != nil || bytes.Contains(b, []byte(a.session.listener.handle)) {
			t.Fatal("saved handle")
		}
	}
	other, e := load(a.dir)
	if e != nil || other.session != nil || !other.Host.Stopped {
		t.Fatal("restored reader")
	}
}

func TestListenerRejectsAmbiguousLocalInputs(t *testing.T) {
	a := delegated(t)
	for _, input := range []string{
		`{"op":"next","op":"next"}`, `{"op":"next","slot":1}`, `{"op":"next","listener":"x"}`,
		`{"op":"next","job":null}`, `{"op":"listen","seconds":1.0,"limit":1,"grant":"x"}`,
		`{"OP":"listen"}`, `{"op":"finish","listener":"x","text":""}`, `{"op":"next"}{}`, `{"op":"next","job":[]}`,
		`{"op":"listen","grant":"x","limit":0,"seconds":99}`, `{"op":"next","text":""}`, strings.Repeat(" ", 10010),
	} {
		if _, ok := serviceCommand(strings.NewReader(input)); ok {
			t.Fatal("ambiguous command")
		}
	}
	for _, kv := range []Obj{{"grant": a.Host.ID, "limit": 4, "seconds": 9}, {"grant": random(32), "limit": 1, "seconds": 9}, {"grant": a.Host.ID, "limit": 1, "seconds": 7200}} {
		kv["op"] = "listen"
		body, _ := json.Marshal(kv)
		if requestStatus(a, a.session.token, "", "/v1/agent", string(body)) != 400 || a.session.listener != nil {
			t.Fatal("invalid listener")
		}
	}
	if _, ok := serviceCommand(io.NopCloser(strings.NewReader(`{"op":"next"}`))); !ok {
		t.Fatal("legacy")
	}
}
