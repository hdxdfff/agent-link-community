package main

import (
	"errors"
	"net/http"
	"testing"
)

// A signed call was made durable before the first POST. Its reply was lost.
// The operator selects cancel, but that POST cannot get through either.
func TestCancelOfflineMustNeverReplayPendingCall(t *testing.T) {
	a, b := actor(t), actor(t)
	_, to, _ := peer(b.keys.card)
	sid := random(32)
	m, e := a.keys.seal("call", Obj{"service": sid}, to, "private job")
	if e != nil {
		t.Fatal(e)
	}
	a.Out = Request{ID: sid, Card: b.keys.card, Job: ref(m), Until: timestamp() + 600, Pending: &m}
	if e = a.save(); e != nil {
		t.Fatal(e)
	}
	old := remote
	t.Cleanup(func() { remote = old })
	posted := 0
	remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path == "/v1/call" {
			posted++
		}
		return nil, errors.New("offline")
	})}
	if _, e = a.action(Input{Op: "cancel", ID: ref(m)}); e == nil {
		t.Fatal("offline cancellation reported as delivered")
	}
	a.tick()
	a, e = load(a.dir)
	if e != nil {
		t.Fatal(e)
	}
	a.tick()
	if posted != 0 {
		t.Fatalf("replayed %d signed calls after explicit cancellation", posted)
	}
	if a.Out.Pending != nil || a.Out.Done {
		t.Fatal("wrong pending state")
	}
}
