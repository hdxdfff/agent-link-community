package main

import (
	"io"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

func refusal(h http.Header) (*http.Response, error) {
	return &http.Response{StatusCode: 429, Header: h, Body: io.NopCloser(strings.NewReader("{}"))}, nil
}

func TestPollingPausesAcrossRestartWithoutSuppressingCancel(t *testing.T) {
	for _, action := range []string{"cancel", "read", "local"} {
		t.Run(action, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				a, b, r, _ := issuedStop(t)
				expected := "read"
				if action == "local" {
					a = b
					expected = "pull"
				}
				hits, stops := 0, 0
				relayOnly(t, func(op string, q Signed) (*http.Response, error) {
					if op == "stop" && action == "cancel" {
						stops++
						return testReply(Response{State: "blocked", Cancelled: true, Stop: &q})
					}
					if op != expected || !valid(q, expected, a.keys.pub) {
						t.Fatal("unexpected request", op)
					}
					hits++
					if hits == 1 {
						return refusal(http.Header{"Retry-After": {"13"}})
					}
					if action == "local" {
						return testReply(Response{})
					}
					return testReply(Response{State: "claimed", Record: r})
				})
				a.tick()
				restored, e := load(a.dir)
				if e != nil {
					t.Fatal(e)
				}
				a = restored
				time.Sleep(13 * time.Second)
				a.tick()
				if hits != 1 {
					t.Fatal("queried early after restart")
				}
				if action == "cancel" {
					if _, e := a.action(Input{Op: "cancel", ID: a.Out.Job}); e != nil {
						t.Fatal(e)
					}
					if stops != 1 || !a.Out.Done || a.Out.CheckAfter != 0 {
						t.Fatal("cancellation was postponed")
					}
					return
				}
				time.Sleep(time.Second)
				a.tick()
				if hits != 2 || a.Host.PollAfter != 0 || a.Out.CheckAfter != 0 {
					t.Fatal("status was not checked after hold")
				}
				if action == "local" && (a.Host.Left != 1 || len(a.Host.Seen) != 0) {
					t.Fatal("poll consumed work")
				}
				if action == "read" && a.Out.Status != "提供方已签收" {
					t.Fatal("signed state not recovered")
				}
			})
		})
	}
}

func TestRefusedCallMayBeLookedUpButNeverResubmitted(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		a, b, r, _ := issuedStop(t)
		id := a.Out.ID
		a.Out = Request{}
		calls, reads := 0, 0
		relayOnly(t, func(op string, q Signed) (*http.Response, error) {
			switch op {
			case "lookup":
				return testReply(Response{Offer: r.Offer})
			case "call":
				calls++
				r.Call = q
				return refusal(nil)
			case "read":
				reads++
				if q.P["job"] != ref(r.Call) {
					t.Fatal("job changed")
				}
				return &http.Response{StatusCode: 410, Body: io.NopCloser(strings.NewReader("{}"))}, nil
			}
			t.Fatal("unexpected operation", op)
			return nil, errProof
		})
		if _, e := a.action(Input{Op: "call", Card: id + "|" + b.keys.card, Text: "public trial"}); e != errCallPaused {
			t.Fatal(e)
		}
		next, e := load(a.dir)
		if e != nil || next.Out.Pending != nil || next.Out.Done {
			t.Fatal("submission intent survived a refusal")
		}
		time.Sleep(60 * time.Second)
		next.tick()
		if calls != 1 || reads != 0 {
			t.Fatal("unrequested resubmission or early status poll")
		}
		time.Sleep(time.Second)
		next.tick()
		if calls != 1 || reads != 1 || !next.Out.Done || next.Out.Receipt != nil {
			t.Fatal("refused job was retried or shown delivered")
		}
	})
}
