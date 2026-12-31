package main

import (
	"context"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func Test19Isolation(t *testing.T) {
	a, _, c, _ := accessFixture(t)
	a.access.local = &accessLocal{folder: t.TempDir()}
	call := func(q hostCall) (Obj, error) { return apiTest(t.Context(), a, c, q) }
	for _, v := range []string{"", "both+clip", "terminal+other", "files+files", "share++clip"} {
		if _, e := call(hostCall{Op: "access-grant", Scope: v, Minutes: 1}); e == nil {
			t.Fatal("malformed policy")
		}
	}
	for _, ip := range []string{"0.0.0.0", "127.0.0.1", "1.1.1.1", "169.254.1.1", "localhost", "::1", "10.0.0.1:2222"} {
		if validLAN19(ip) {
			t.Fatal(ip)
		}
	}
	if !validLAN19("192.168.10.9") {
		t.Fatal("private range")
	}
	if _, e := call(hostCall{Op: "access-grant", Scope: "both", Minutes: 1}); e == nil {
		t.Fatal("no local login")
	}
	if _, e := call(hostCall{Op: "access-grant", Scope: "files", Minutes: 525600}); e != nil {
		t.Fatal(e)
	}
	g, _ := accessRow(a.db, c.Name)
	if _, e := a.catalog19(g); e == nil || g.has("clip") {
		t.Fatal("legacy scope escalated")
	}
	if _, e := call(hostCall{Op: "access-grant", Scope: "share+clip", Minutes: 15, ID: g.id}); e != nil {
		t.Fatal(e)
	}
	h, _ := accessRow(a.db, c.Name)
	if a.allowed(g) || h.files() || h.terminal() {
		t.Fatal("scope crossover")
	}
	path := a.share19(h)
	if e := os.WriteFile(filepath.Join(path, "hello.txt"), []byte("hello"), 0600); e != nil {
		t.Fatal(e)
	}
	_ = os.Symlink("hello.txt", filepath.Join(path, "alias"))
	for _, name := range []string{"../hello.txt", "/etc/passwd", "alias", "CON", "x:y", "\\p", "."} {
		if _, e := a.read19(h, name); e == nil {
			t.Fatal("unsafe read")
		}
	}
	list, e := a.catalog19(h)
	if e != nil || len(list) != 1 || list[0].Name != "hello.txt" {
		t.Fatal(e)
	}
	if _, e = call(hostCall{Op: "access-extra", Scope: "clear", Program: "other"}); e == nil {
		t.Fatal("program access")
	}
	if clean19([]byte(strings.Repeat("x", 4097))) || clean19([]byte{0}) {
		t.Fatal("invalid text")
	}
	if _, e = call(hostCall{Op: "access-revoke", ID: h.id}); e != nil || a.allowed(h) {
		t.Fatal("stale grant")
	}
}

func Test19Direct(t *testing.T) {
	a, b, c, d := accessFixture(t)
	a.access.local = &accessLocal{folder: t.TempDir()}
	b.access.local = &accessLocal{folder: t.TempDir()}
	if _, e := apiTest(t.Context(), a, c, hostCall{Op: "access-grant", Scope: "share+clip", Minutes: 5}); e != nil {
		t.Fatal(e)
	}
	g, _ := accessRow(a.db, c.Name)
	if e := os.WriteFile(filepath.Join(a.share19(g), "sample.txt"), []byte("test"), 0600); e != nil {
		t.Fatal(e)
	}
	pair, _ := makeAccessPair(a, c, true)
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	// An isolated loopback listener for this fixture only. UI never accepts it.
	listener, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	defer listener.Close()
	done := make(chan error, 1)
	go func() {
		for range 4 {
			sock, e := listener.Accept()
			if e != nil {
				return
			}
			done <- a.serveAccess(ctx, pair, g, sock, func() bool { return a.allowed(g) })
		}
	}()
	for _, q := range []hostCall{{Scope: "status"}, {Scope: "list"}, {Scope: "pull", Label: "sample.txt", After: 4}, {Scope: "clip", Ref: enc.EncodeToString([]byte("sample"))}} {
		q.Op = "access-extra"
		q.Binding = d.binding()
		v, e := b.exchange19(ctx, q, d, func(ctx context.Context, p accessPair, b []byte) (net.Conn, error) {
			return net.DialTimeout("tcp4", listener.Addr().String(), time.Second)
		})
		if e != nil || str(v, "route") != "direct" {
			t.Fatalf("direct %s: %v", q.Scope, e)
		}
		if q.Scope == "status" && str(v, "allowed") != "share+clip" {
			t.Fatal("probe scope widened")
		}
		if e = <-done; e != nil {
			t.Fatal(e)
		}
	}
	info, _ := apiTest(ctx, a, c, hostCall{Op: "access-info"})
	if str(info, "clip") != "sample" || len(b.recentFiles(d)) != 1 {
		t.Fatal("missing file or clipboard")
	}
	if _, e = apiTest(ctx, a, c, hostCall{Op: "access-revoke", ID: g.id}); e != nil {
		t.Fatal(e)
	}
	info, _ = apiTest(ctx, a, c, hostCall{Op: "access-info"})
	if str(info, "clip") != "" {
		t.Fatal("clip survived revocation")
	}
}
