package main

import (
	"context"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestRelayPolicy30(t *testing.T) {
	for _, failure := range []error{transportDown30, errRemoteDenied, errRemoteOffline} {
		attempts := []string{}
		_, _ = client30(t.Context(), accessEndpoint, func(_ context.Context, url string, _ func(bool)) (net.Conn, error) {
			attempts = append(attempts, url)
			return nil, failure
		})
		if (failure == transportDown30 && (len(attempts) != 2 || attempts[1] != backup30)) || (failure != transportDown30 && len(attempts) != 1) {
			t.Fatal(attempts)
		}
	}
}
func TestSimultaneous30(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	started := make(chan struct{}, 2)
	proceed := make(chan struct{})
	go func() { <-started; <-started; close(proceed) }()
	peers := make(chan net.Conn, 2)
	ready := false
	c, e := wait30(ctx, func(v bool) { ready = v }, func(ctx context.Context, url string, r func(bool)) (net.Conn, error) {
		r(true)
		defer r(false)
		a, b := net.Pipe()
		peers <- b
		started <- struct{}{}
		<-proceed
		return a, nil
	})
	if e != nil || ready {
		t.Fatal(e, ready)
	}
	defer c.Close()
	open := 0
	for range 2 {
		p := <-peers
		defer p.Close()
		p.SetReadDeadline(time.Now().Add(15 * time.Millisecond))
		if _, err := p.Read(make([]byte, 1)); os.IsTimeout(err) {
			open++
		}
	}
	if open != 1 {
		t.Fatal("live sessions", open)
	}
}
func TestStop30(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	_, e := wait30(ctx, func(v bool) {
		if v {
			cancel()
		}
	}, func(sub context.Context, url string, r func(bool)) (net.Conn, error) {
		r(true)
		<-sub.Done()
		return nil, errRemoteOffline
	})
	if e != errRemoteOffline {
		t.Fatal(e)
	}
}
func seed30(t *testing.T, root string, count int, local bool) []hostCall {
	dir := filepath.Join(root, "Snapshot")
	if e := os.MkdirAll(dir, 0700); e != nil {
		t.Fatal(e)
	}
	jobs := make([]hostCall, count)
	for i := range jobs {
		name := fmt.Sprintf("doc%04d.txt", i)
		b := []byte("original")
		if i == count-1 && local {
			b = []byte("modified")
		}
		if e := os.WriteFile(filepath.Join(dir, name), b, 0600); e != nil {
			t.Fatal(e)
		}
		jobs[i] = hostCall{Ref: "sync22", Scope: "get", Capability: "Snapshot", Label: name, After: 8}
	}
	return jobs
}
func large30(t *testing.T, ctx context.Context, s *hostService, r hostContact, count int) {
	w, e := s.watchGet23(r)
	if e != nil {
		t.Fatal(e)
	}
	jobs := seed30(t, filepath.Join(s.fileHome(), root22(r.binding())), count, true)
	for i := range jobs {
		jobs[i].Binding = r.binding()
	}
	start := time.Now()
	pending := s.changed28(ctx, r, w, jobs, false)
	if len(pending) != 1 || pending[0].Label != jobs[count-1].Label {
		t.Fatal("unexpected pending", len(pending))
	}
	t.Logf("LINK30 SHA256 comparison files=%d unchanged=%d same_size_edits=1 elapsed_ms=%d", count, count-1, time.Since(start).Milliseconds())
}

// Separate the 4096-file benchmark from the duplex conflict test. Each obtains
// a fresh disposable pair, with the production five-minute freshness gate.
func TestDirectory30(t *testing.T) {
	a, b, c, d := accessFixture(t)
	a.access.local = &accessLocal{folder: t.TempDir()}
	b.access.local = &accessLocal{folder: t.TempDir()}
	ctx := runAccess(t, a)
	if _, e := apiTest(ctx, a, c, hostCall{Op: "access-grant", Scope: "share+large+tree", Minutes: 5}); e != nil {
		t.Fatal(e)
	}
	g, e := accessRow(a.db, c.Name)
	if e != nil {
		t.Fatal(e)
	}
	seed30(t, a.share19(g), entries30, false)
	waitAvailable(t, a, c.Name)
	if _, e := apiTest(ctx, b, d, hostCall{Op: "access-watch23", Scope: "start", Capability: "Snapshot", Minutes: 5}); e != nil {
		t.Fatal(e)
	}
	w, e := b.watchGet23(d)
	if e != nil {
		t.Fatal(e)
	}
	rows, e := b.list31(ctx, d, w, "Snapshot", false, func() bool { return true })
	if e != nil || len(rows) != entries30 {
		t.Fatal("remote snapshot", len(rows), e)
	}
	t.Logf("LINK31 verified remote snapshot %d entries in one encrypted listing", len(rows))
	large30(t, ctx, b, d, entries30)
}
