package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestMeter27(t *testing.T) {
	s := new(hostService)
	c := hostCall{ID: random(16), Scope: "embed21", Binding: random(32)}
	until := time.Now().Add(4 * time.Hour)
	_, b, e := s.admit27(t.Context(), c, until)
	if e != nil || !b.charge(0, traffic27-3) {
		t.Fatal("initial")
	}
	cap := b.deadline(true)
	if time.Until(cap) > maxAccessTime {
		t.Fatal("relay cap")
	}
	c.After = until.Unix()
	for _, change := range []string{"ID", "binding"} {
		q := c
		if change == "ID" {
			q.ID = random(16)
		} else {
			q.Binding = random(32)
		}
		if _, _, e = s.admit27(t.Context(), q, until); e == nil {
			t.Fatal("accepted foreign window")
		}
	}
	_, v, e := s.admit27(t.Context(), c, until)
	if e != nil || v != b || !v.deadline(false).Equal(cap) || v.charge(0, 4) || !v.charge(0, 3) || !v.charge(1, 4) {
		t.Fatal("budget reset")
	}
	if _, _, e = s.admit27(t.Context(), c, until); e == nil {
		t.Fatal("exhausted window")
	}
}
func startBoth27(t *testing.T, ctx context.Context, s *hostService, c hostContact) accessGrant {
	t.Helper()
	q := hostCall{Op: "access-watch23", Scope: "start", Capability: "Duplex", Ref: "both27", Minutes: 5}
	if _, e := apiTest(ctx, s, c, q); e == nil {
		t.Fatal("missing local consent")
	}
	if _, e := apiTest(ctx, s, c, hostCall{Op: "access-grant", Scope: "share+large+tree", Minutes: 6}); e != nil {
		t.Fatal(e)
	}
	g, _ := accessRow(s.db, c.Name)
	writeBoth27(t, s, g, "client")
	if _, e := apiTest(ctx, s, c, q); e != nil {
		t.Fatal("start", e)
	}
	if w, e := s.watchGet23(c); e != nil || w.pushGrant != g.id {
		t.Fatal("pin grant", e)
	}
	if e := s.watchTick23(ctx); e != nil {
		t.Fatal("duplex", e)
	}
	checkBoth27(t, s, c, "server")
	t.Log("LINK27 bidirectional watch received verified peer data and sent private share")
	return g
}
func writeBoth27(t *testing.T, s *hostService, g accessGrant, text string) {
	dir := filepath.Join(s.share19(g), "Duplex")
	if os.MkdirAll(dir, 0700) != nil || os.WriteFile(filepath.Join(dir, "sync.txt"), []byte(text), 0600) != nil {
		t.Fatal("fixture")
	}
	if text == "server" || text == "client" {
		for _, name := range []string{"readme.txt", "project.txt", "preview.txt"} {
			if e := os.WriteFile(filepath.Join(dir, name), []byte(text), 0600); e != nil {
				t.Fatal(e)
			}
		}
	}
}
func checkBoth27(t *testing.T, s *hostService, c hostContact, want string) {
	raw, e := os.ReadFile(filepath.Join(s.fileHome(), root22(c.binding()), "Duplex", "sync.txt"))
	if e != nil || string(raw) != want {
		t.Fatal("inbox", e)
	}
	t.Log("LINK27 independent destination digest verified", want)
}
func TestDuplex27(t *testing.T) {
	a, b, c, d := accessFixture(t)
	a.access.local = &accessLocal{folder: t.TempDir()}
	b.access.local = &accessLocal{folder: t.TempDir()}
	ctx := runAccess(t, a)
	if _, e := apiTest(ctx, a, c, hostCall{Op: "access-grant", Scope: "share+large+tree+files+folders", Minutes: 10}); e != nil {
		t.Fatal(e)
	}
	g, _ := accessRow(a.db, c.Name)
	writeBoth27(t, a, g, "server")
	waitAvailable(t, a, c.Name)
	h := startBoth27(t, ctx, b, d)
	checkBoth27(t, a, c, "client")
	measure28(t, ctx, b, d)
	seed30(t, a.share19(g), entries30, false)
	large30(t, ctx, b, d, entries30)
	tick := func() error { b.db.Exec("UPDATE watch23 SET due=0"); return b.watchTick23(ctx) }
	if e := tick(); e != nil {
		t.Fatal(e)
	}
	st, _ := os.Stat(filepath.Join(a.share19(g), "Duplex", "sync.txt"))
	writeBoth27(t, a, g, "edit-A")
	writeBoth27(t, b, h, "edit-B")
	os.Chtimes(filepath.Join(a.share19(g), "Duplex", "sync.txt"), st.ModTime(), st.ModTime())
	if e := tick(); e != nil {
		t.Fatal(e)
	}
	checkBoth27(t, b, d, "server")
	checkBoth27(t, a, c, "client")
	w, _ := b.watchGet23(d)
	if w.received != 5 || w.conflicts != 1 {
		t.Fatal("delta", w.received, w.conflicts)
	}
	if _, e := apiTest(ctx, b, d, hostCall{Op: "access-revoke", ID: h.id}); e != nil {
		t.Fatal(e)
	}
	if _, e := apiTest(ctx, b, d, hostCall{Op: "access-grant", Scope: h.scope, Minutes: 5}); e != nil {
		t.Fatal(e)
	}
	if e := tick(); e == nil {
		t.Fatal("revoked grant reused")
	}
}

func TestDeltaPolicy28(t *testing.T) {
	for _, tc := range []struct {
		scope    string
		get, put bool
	}{
		{"share+large", false, false}, {"files+folders", false, false}, {"tree+share+large", true, false}, {"files+folders+large", false, true},
	} {
		g := accessGrant{scope: tc.scope}
		if permits28(g, "get") != tc.get || permits28(g, "put") != tc.put || permits28(g, "other") {
			t.Fatal(tc.scope)
		}
	}
}
func measure28(t *testing.T, ctx context.Context, s *hostService, r hostContact) {
	w, e := s.watchGet23(r)
	if e != nil {
		t.Fatal(e)
	}
	for _, push := range []bool{false, true} {
		mode := "get"
		if push {
			mode = "put"
		}
		jobs := []hostCall{}
		for _, name := range []string{"sync.txt", "readme.txt", "project.txt", "preview.txt"} {
			jobs = append(jobs, hostCall{Binding: r.binding(), Ref: "sync22", Scope: mode, Capability: "Duplex", Label: name, After: 6})
		}
		start := time.Now()
		for _, c := range jobs {
			v, e := s.fileCall20(ctx, c, r)
			if e != nil || v["skipped"] != true {
				t.Fatal("baseline", e)
			}
		}
		old := time.Since(start)
		start = time.Now()
		if rest := s.changed28(ctx, r, w, jobs, push); len(rest) != 0 {
			t.Fatal("unmatched", len(rest))
		}
		t.Logf("LINK28 %s same four SHA256 files: individual_ms=%d manifest_ms=%d comparisons=4 transfers=0", mode, old.Milliseconds(), time.Since(start).Milliseconds())
	}
}
