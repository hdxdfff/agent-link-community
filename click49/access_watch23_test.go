package main

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"
)

func TestWatch23(t *testing.T) {
	a, b, c, d := accessFixture(t)
	a.access.local = &accessLocal{folder: t.TempDir()}
	b.access.local = &accessLocal{folder: t.TempDir()}
	ctx := runAccess(t, a)
	if _, e := apiTest(ctx, a, c, hostCall{Op: "access-grant", Scope: "share+large+tree", Minutes: 10}); e != nil {
		t.Fatal(e)
	}
	g, _ := accessRow(a.db, c.Name)
	waitAvailable(t, a, c.Name)
	makeSync22(t, a, g)
	q := hostCall{Op: "access-watch23", Scope: "start", Capability: "../escape", Minutes: 10}
	if _, e := apiTest(ctx, b, d, q); e == nil {
		t.Fatal("accepted traversal")
	}
	q.Capability = "Journal/day"
	if _, e := apiTest(ctx, b, d, q); e != nil {
		t.Fatal(e)
	}
	if _, e := apiTest(ctx, b, d, q); e == nil {
		t.Fatal("replaced active subscription")
	}
	w, e := b.watchGet23(d)
	if e != nil || w.dir != q.Capability {
		t.Fatal(e)
	}
	var box []byte
	if b.db.QueryRow("SELECT box FROM watch23").Scan(&box) != nil || string(box) == q.Capability {
		t.Fatal("missing sealed subscription")
	}
	tick := func() {
		b.db.Exec("UPDATE watch23 SET due=0")
		if e := b.watchTick23(ctx); e != nil {
			t.Fatal("tick", e)
		}
	}
	tick()
	f := filepath.Join(b.fileHome(), root22(d.binding()), "Journal", "day", "index.txt")
	if data, _ := os.ReadFile(f); string(data) != "shared" {
		t.Fatal("missing download")
	}
	if e := os.WriteFile(filepath.Join(a.share19(g), "Journal", "day", "index.txt"), []byte("change"), 0600); e != nil {
		t.Fatal(e)
	}
	tick()
	tick()
	if data, _ := os.ReadFile(f); string(data) != "shared" {
		t.Fatal("overwrote original")
	}
	w, e = b.watchGet23(d)
	if e != nil || w.conflicts != 1 || w.received != 2 {
		t.Fatal(w.state, w.conflicts, w.received, e)
	}
	if _, e = apiTest(ctx, b, d, hostCall{Op: q.Op, Scope: "stop", ID: "stale"}); e == nil {
		t.Fatal("stale stop")
	}
	if _, e = apiTest(ctx, b, d, hostCall{Op: q.Op, Scope: "stop", ID: w.id}); e != nil {
		t.Fatal(e)
	}
	if b.watchValid23(context.WithValue(ctx, watchKey23{}, w.id)) {
		t.Fatal("still running")
	}
	if _, e = apiTest(ctx, b, d, q); e != nil {
		t.Fatal(e)
	}
	if e = b.transaction(func(tx *sql.Tx) error { return retirePeer(tx, d.Name, "removed") }); e != nil {
		t.Fatal(e)
	}
	if _, e = b.watchGet23(d); e == nil {
		t.Fatal("survived unpair")
	}
	t.Log("LINK23 scoped pull, same-size edit kept as a version, duplicate skipped, stop and retirement verified")
}
