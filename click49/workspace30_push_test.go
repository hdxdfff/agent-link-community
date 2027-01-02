package main

import (
	"context"
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// Populate two existing snapshots. Use the actual watch push path including
// local tree pagination, encrypted manifest and conflict-preserving save.
func TestSnapshotPush30(t *testing.T) {
	a, b, c, d := accessFixture(t)
	a.access.local = &accessLocal{folder: t.TempDir()}
	b.access.local = &accessLocal{folder: t.TempDir()}
	ctx := runAccess(t, a)
	if _, e := apiTest(ctx, a, c, hostCall{Op: "access-grant", Scope: "share+large+tree+files+folders", Minutes: 5}); e != nil {
		t.Fatal(e)
	}
	if _, e := apiTest(ctx, b, d, hostCall{Op: "access-grant", Scope: "share+large+tree", Minutes: 5}); e != nil {
		t.Fatal(e)
	}
	g, e := accessRow(b.db, d.Name)
	if e != nil {
		t.Fatal(e)
	}
	seed30(t, b.share19(g), entries30, false)
	home := filepath.Join(a.fileHome(), root22(c.binding()))
	seed30(t, home, entries30, true)
	waitAvailable(t, a, c.Name)
	if _, e := apiTest(ctx, b, d, hostCall{Op: "access-watch23", Scope: "start", Ref: "both27", Capability: "Snapshot", Minutes: 5}); e != nil {
		t.Fatal(e)
	}
	w, e := b.watchGet23(d)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = b.db.Exec("UPDATE watch23 SET state='running' WHERE id=?", w.id); e != nil {
		t.Fatal(e)
	}
	ctx = context.WithValue(ctx, watchKey23{}, w.id)
	start := time.Now()
	n, conflicts, e := b.exchangeDir27(ctx, d, w, func() bool { return b.allowed(g) && b.watchValid23(ctx) }, true)
	if e != nil || n != 1 || conflicts != 1 {
		t.Fatalf("saved=%d conflicts=%d err=%v", n, conflicts, e)
	}
	f := filepath.Join("Snapshot", fmt.Sprintf("doc%04d.txt", entries30-1))
	hash := fmt.Sprintf("%x", sha256.Sum256([]byte("original")))
	for path, want := range map[string]string{filepath.Join(home, f): "modified", filepath.Join(home, ".versions", hash, f): "original"} {
		if data, e := os.ReadFile(path); e != nil || string(data) != want {
			t.Fatal("unexpected destination")
		}
	}
	t.Logf("LINK30 push scan=%d pages=%d saved=%d conflicts=%d both copies verified elapsed_ms=%d", entries30, pages30, n, conflicts, time.Since(start).Milliseconds())
}
