package main

import (
	"context"
	"database/sql"
	"errors"
	"sync"
	"testing"
)

func TestWatch24Lifecycle(t *testing.T) {
	s, _, r, _ := accessFixture(t)
	call := func(scope, id string) error {
		_, err := apiTest(t.Context(), s, r, hostCall{Op: "access-watch23", Scope: scope, ID: id, Capability: "Journal/day", Minutes: 5})
		return err
	}
	must := func(e error) {
		t.Helper()
		if e != nil {
			t.Fatal(e)
		}
	}
	must(call("start", ""))
	old, e := s.claimWatch24(t.Context())
	must(e)
	active := context.WithValue(t.Context(), watchKey23{}, old.id)
	if !s.watchValid23(active) || call("now", old.id) == nil || call("pause", "wrong") == nil {
		t.Fatal("claim guard")
	}
	must(call("pause", old.id))
	if s.watchValid23(active) {
		t.Fatal("pause did not invalidate transfer")
	}
	must(s.finishWatch24(old, nil))
	must(s.recoverWatches24())
	w, e := s.watchGet23(r)
	must(e)
	if w.state != "paused" || w.due < w.until || w.last != 0 || call("now", old.id) == nil {
		t.Fatal("lost pause")
	}
	must(call("resume", old.id))
	current, e := s.claimWatch24(t.Context())
	must(e)
	if s.watchValid23(active) || current.id == old.id || call("stop", old.id) == nil {
		t.Fatal("stale task revived")
	}
	must(s.finishWatch24(old, errHostQuota))
	w, e = s.watchGet23(r)
	must(e)
	if w.state != "running" || w.dir != "Journal/day" || w.until != old.until {
		t.Fatal("resumed context changed")
	}
	must(s.recoverWatches24())
	restored, e := s.claimWatch24(t.Context())
	must(e)
	must(s.finishWatch24(restored, errRemoteOffline))
	w, e = s.watchGet23(r)
	must(e)
	if w.state != "offline" || w.due <= timestamp() {
		t.Fatal("offline retry")
	}
	must(call("now", w.id))
	if call("now", w.id) == nil {
		t.Fatal("duplicate immediate pull")
	}
	lease, e := s.claimWatch24(t.Context())
	must(e)
	must(s.finishWatch24(lease, errHostQuota))
	if call("now", lease.id) == nil {
		t.Fatal("ignores limit")
	}
	_, e = s.db.Exec("UPDATE watch23 SET until=?", timestamp()-1)
	must(e)
	if call("pause", lease.id) == nil || call("resume", lease.id) == nil {
		t.Fatal("expired watch")
	}
	var n int
	must(s.db.QueryRow("SELECT count(*) FROM audit WHERE op='watch.recover'").Scan(&n))
	if n != 1 {
		t.Fatal(n)
	}
}
func TestWatch24DualClaim(t *testing.T) {
	s, _, r, _ := accessFixture(t)
	other := testResident(t)
	r2 := linkFixture(t, s, other.app.keys.card, random(32)+"."+random(32))
	for _, peer := range []hostContact{r, r2} {
		if _, e := apiTest(t.Context(), s, peer, hostCall{Op: "access-watch23", Scope: "start", Capability: "Journal/day", Minutes: 10}); e != nil {
			t.Fatal(e)
		}
	}
	var wg sync.WaitGroup
	ids := make(chan string, 16)
	for range 16 {
		wg.Go(func() {
			w, e := s.claimWatch24(t.Context())
			if e == nil {
				ids <- w.peer
			} else if !errors.Is(e, sql.ErrNoRows) {
				t.Error(e)
			}
		})
	}
	wg.Wait()
	close(ids)
	got := map[string]int{}
	for id := range ids {
		got[id]++
	}
	if got[r.Name] != 1 || got[r2.Name] != 1 {
		t.Fatal("claim counts", len(got))
	}
}
func TestWatch24CorruptDoesNotBlock(t *testing.T) {
	s, _, r, _ := accessFixture(t)
	other := testResident(t)
	r2 := linkFixture(t, s, other.app.keys.card, random(32)+"."+random(32))
	for _, peer := range []hostContact{r, r2} {
		if _, e := apiTest(t.Context(), s, peer, hostCall{Op: "access-watch23", Scope: "start", Capability: "Journal/day", Minutes: 10}); e != nil {
			t.Fatal(e)
		}
	}
	if _, e := s.db.Exec("UPDATE watch23 SET due=-1,box=x'00' WHERE peer=?", r.Name); e != nil {
		t.Fatal(e)
	}
	if e := s.watchTick23(t.Context()); !errors.Is(e, errHostStore) {
		t.Fatal(e)
	}
	next, e := s.claimWatch24(t.Context())
	if e != nil || next.peer != r2.Name {
		t.Fatal("head of line blocked", e)
	}
}

func TestWatch24Reopen(t *testing.T) {
	s, _, r, _ := accessFixture(t)
	o := testResident(t)
	r2 := linkFixture(t, s, o.app.keys.card, random(32)+"."+random(32))
	for _, peer := range []hostContact{r, r2} {
		if _, e := apiTest(t.Context(), s, peer, hostCall{Op: "access-watch23", Scope: "start", Capability: "Journal/day", Minutes: 10}); e != nil {
			t.Fatal(e)
		}
	}
	paused, e := s.watchGet23(r)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = apiTest(t.Context(), s, r, hostCall{Op: "access-watch23", Scope: "pause", ID: paused.id}); e != nil {
		t.Fatal(e)
	}
	inFlight, e := s.claimWatch24(t.Context())
	if e != nil || inFlight.peer != r2.Name {
		t.Fatal(e)
	}
	if e = s.db.Close(); e != nil {
		t.Fatal(e)
	}
	app, e := load(s.app.dir)
	if e != nil {
		t.Fatal(e)
	}
	app.Name = app.keys.quickName()
	restored, e := newHostService(app)
	if e != nil {
		t.Fatal(e)
	}
	defer restored.db.Close()
	if e = restored.recoverWatches24(); e != nil {
		t.Fatal(e)
	}
	w, e := restored.watchGet23(r)
	if e != nil || w.state != "paused" || w.dir != paused.dir || w.until != paused.until {
		t.Fatal("pause lost", e)
	}
	ready, e := restored.claimWatch24(t.Context())
	if e != nil || ready.id != inFlight.id || ready.until != inFlight.until {
		t.Fatal("did not recover in-flight watch", e)
	}
	if _, e = restored.claimWatch24(t.Context()); !errors.Is(e, sql.ErrNoRows) {
		t.Fatal("extra claim", e)
	}
}
