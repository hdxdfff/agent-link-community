package main

import (
	"errors"
	"net/http"
	"testing"
)

func answeredFixture(t *testing.T) (*App, *App, *Record) {
	t.Helper()
	a, b, r, _ := issuedStop(t)
	_, to, _ := peer(a.keys.card)
	m, e := b.keys.seal("answer", Obj{"job": a.Out.Job, "claim": ref(r.Claim)}, to, "local-preview-private")
	if e != nil {
		t.Fatal(e)
	}
	r.Answer = m
	return a, b, r
}

// The receiver has committed, but the response is lost. The next tick
// must fetch the existing receipt without signing a second decision.
func TestRecoverLostConfirmationWithoutResigning(t *testing.T) {
	for _, d := range []string{"accept", "dispute"} {
		t.Run(d, func(t *testing.T) {
			a, _, r := answeredFixture(t)
			confirms := 0
			relayOnly(t, func(op string, q Signed) (*http.Response, error) {
				switch op {
				case "read":
					state := "answered"
					if confirms > 0 {
						state = "closed"
					}
					return testReply(Response{State: state, Record: r})
				case "confirm":
					confirms++
					r.Confirm = q
					return nil, errors.New("acknowledgment lost")
				}
				return nil, errProof
			})
			a.tick()
			if a.result != "local-preview-private" {
				t.Fatal("preview missing")
			}
			_, _ = a.action(Input{Op: "confirm", ID: a.Out.Job, Decision: d})
			a.tick()
			if !a.Out.Done || a.Out.Receipt == nil || a.Out.Receipt.Confirm.P["decision"] != d || confirms != 1 {
				t.Fatalf("after lost acknowledgment: done=%v receipt=%v confirms=%d", a.Out.Done, a.Out.Receipt != nil, confirms)
			}
		})
	}
}
