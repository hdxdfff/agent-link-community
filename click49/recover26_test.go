package main

import (
	"context"
	"encoding/json"
	"testing"
	"time"
)

func TestRetry26(t *testing.T) {
	now := time.Now()
	w := new(deskWindow26)
	calls := 0
	c := hostCall{Op: "access-desktop20", Scope: "embed21", Peer: "@lab", Binding: random(32), ID: random(16)}
	reply := func(q hostCall) (json.RawMessage, error) {
		calls++
		if q.After != now.Add(directDesktop23).Unix() || q.Binding != c.Binding || q.Peer != c.Peer || q.ID != c.ID || q.Scope != "embed21" {
			t.Fatal("changed authority")
		}
		if calls == 1 {
			return nil, hostRPCError("remote_unavailable")
		}
		return json.Marshal(Obj{"endpoint": "127.0.0.1:4242", "route": "ice"})
	}
	w.bind(c, reply, "ice", now, 4000)
	if w.retry("stale", now) != 0 || w.retry(c.ID, now.Add(4*time.Hour)) != 0 || calls != 0 {
		t.Fatal("stale")
	}
	if w.retry(c.ID, now) != -1 || w.retry(c.ID, now) != 4242 || w.retry(c.ID, now) != 4242 || w.retry(c.ID, now) != 0 || calls != 3 {
		t.Fatal("budget")
	}
	w.bind(c, reply, "relay", now, 4000)
	if w.retry(c.ID, now.Add(maxAccessTime)) != 0 || calls != 3 {
		t.Fatal("relay renewal")
	}
	w.bind(c, func(hostCall) (json.RawMessage, error) { calls++; return nil, errRemoteDenied }, "direct", now, 4000)
	if w.retry(c.ID, now) != 0 || w.retry(c.ID, now) != 0 || calls != 4 {
		t.Fatal("denied")
	}
}
func TestRetry26CloseDuringDial(t *testing.T) {
	w := new(deskWindow26)
	started, done := make(chan struct{}), make(chan struct{})
	closed := make(chan string, 2)
	result := make(chan int, 1)
	c := hostCall{ID: random(16), Scope: "embed21"}
	w.bind(c, func(q hostCall) (json.RawMessage, error) {
		if q.Scope == "close" {
			closed <- q.ID
			return nil, nil
		}
		close(started)
		<-done
		return json.Marshal(Obj{"endpoint": "127.0.0.1:3456", "route": "ice"})
	}, "ice", time.Now(), 3333)
	go func() { result <- w.retry(c.ID, time.Now()) }()
	<-started
	if w.retry(c.ID, time.Now()) != 0 {
		t.Fatal("parallel")
	}
	w.stop(c.ID)
	close(done)
	if <-result != 0 || len(closed) != 2 || <-closed != c.ID || <-closed != c.ID {
		t.Fatal("late dial survived")
	}
}
func TestRetry26PeerAndSession(t *testing.T) {
	s, _, r, _ := accessFixture(t)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	job := &screen20{cancel: cancel, id: "new"}
	s.access.desktops.Store(r.binding(), job)
	for _, id := range []string{"old", "new"} {
		if _, err := apiTest(t.Context(), s, r, hostCall{Op: "access-desktop20", Scope: "close", ID: id}); err != nil || (ctx.Err() != nil) != (id == "new") {
			t.Fatal("stale close", err)
		}
	}
}
func TestNetwork26(t *testing.T) {
	s, _, r, _ := accessFixture(t)
	_, err := apiTest(t.Context(), s, r, hostCall{Op: "access-watch23", Scope: "start", Capability: "Journal/day", Minutes: 5})
	if err != nil {
		t.Fatal(err)
	}
	for _, state := range []string{"offline", "retry", "paused", "denied", "busy", "limit", "running", "ok", "invalid"} {
		now := timestamp()
		if _, err = s.db.Exec("UPDATE watch23 SET state=?,due=?", state, now+90); err != nil {
			t.Fatal(err)
		}
		if err = s.networkRecovered26(t.Context()); err != nil {
			t.Fatal(err)
		}
		w, e := s.watchGet23(r)
		if e != nil || w.state != state || (w.due <= timestamp()) != (state == "offline" || state == "retry") {
			t.Fatal("invalid recovery", state, e)
		}
	}
}
