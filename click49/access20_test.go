package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestSignedDiscovery20(t *testing.T) {
	a := testResident(t)
	txt := announcement20(a.app.keys, timestamp())
	if announced20(txt, timestamp()) != "@"+a.app.Name+"#"+a.app.keys.pub {
		t.Fatal("identity mismatch")
	}
	if announced20(txt, timestamp()+121) != "" {
		t.Fatal("stale announcement")
	}
	txt[1] = "123"
	if announced20(txt, 123) != "" {
		t.Fatal("edited announcement")
	}
	if _, e := a.dispatch(t.Context(), hostCall{Op: "discover20", Program: "other", Scope: "start"}); e == nil {
		t.Fatal("discovery leaked to program")
	}
}
func TestDiscovery20(t *testing.T) {
	if os.Getenv("AL_NEAR20") != "1" {
		t.SkipNow()
	}
	a, b := testResident(t), testResident(t)
	for _, s := range []*hostService{a, b} {
		if _, e := s.discover20(t.Context(), hostCall{Scope: "start"}); e != nil {
			t.Fatal(e)
		}
		defer s.discover20(t.Context(), hostCall{Scope: "stop"})
	}
	for range 40 {
		v, _ := a.discover20(t.Context(), hostCall{})
		for _, p := range v["peers"].([]string) {
			if p == "@"+b.app.Name+"#"+b.app.keys.pub {
				t.Log("signed mDNS neighbor verified, no implicit pairing")
				return
			}
		}
		time.Sleep(200 * time.Millisecond)
	}
	t.Fatal("no announcement")
}
func TestRanges20(t *testing.T) {
	s, _, c, _ := accessFixture(t)
	s.access.local = &accessLocal{folder: t.TempDir()}
	size := int64(35<<20) + 37
	if os.Getenv("AL_GB20") == "1" {
		size = (1 << 30) + 97
	}
	f, e := os.CreateTemp(t.TempDir(), "input")
	if e != nil {
		t.Fatal(e)
	}
	defer f.Close()
	if f.Truncate(size) != nil {
		t.Fatal("truncate")
	}
	for off := int64(0); off < size; off += 1 << 20 {
		if _, e := f.WriteAt([]byte(fmt.Sprintf("offset %d", off)), off); e != nil {
			t.Fatal(e)
		}
	}
	digest, e := digest20(f, size)
	if e != nil {
		t.Fatal(e)
	}
	q := job20{Kind: "get", Name: "science.bin", Size: size, Hash: digest}
	var result answer20
	for i := int64(0); i < size; i += block20 {
		left, right := net.Pipe()
		done := make(chan error, 1)
		go func() { defer right.Close(); _, e := sendRange20(f, right, q, func() bool { return true }); done <- e }()
		result, e = s.receiveRange20(c.Name, c.binding(), left, q, func() bool { return true })
		left.Close()
		if e != nil || <-done != nil || result.Offset != min(i+block20, size) {
			t.Fatal("bad checkpoint", i, e)
		}
		if i == 0 {
			if len(s.recentFiles(c)) != 0 {
				t.Fatal("premature publish")
			}
			var payload bytes.Buffer
			write20(&payload, digest)
			if _, e = s.receiveRange20(c.Name, c.binding(), &payload, q, func() bool { return false }); e == nil {
				t.Fatal("accepted stale grant")
			}
			t.Log("Paused after first 32 MiB, invalid authorization rejected")
		}
	}
	final, e := os.Open(filepath.Join(s.fileHome(), result.Folder, q.Name))
	if e != nil {
		t.Fatal(e)
	}
	defer final.Close()
	hash := sha256.New()
	n, e := io.Copy(hash, final)
	if e != nil || n != size || fmt.Sprintf("%x", hash.Sum(nil)) != digest {
		t.Fatal("digest mismatch")
	}
	t.Log("Verified size", size, "SHA-256", digest)
}
func TestNetwork20(t *testing.T) {
	if os.Getenv("AL_ICE20") != "1" {
		t.SkipNow()
	}
	a, b, c, d := accessFixture(t)
	a.access.local = &accessLocal{folder: t.TempDir()}
	b.access.local = &accessLocal{folder: t.TempDir()}
	for _, x := range []struct {
		s *hostService
		r hostContact
	}{{a, c}, {b, d}} {
		if _, e := apiTest(t.Context(), x.s, x.r, hostCall{Op: "access-route", Resource: "auto", Label: "auto"}); e != nil {
			t.Fatal(e)
		}
	}
	for _, x := range []struct {
		s *hostService
		r hostContact
	}{{a, c}, {b, d}} {
		if _, e := apiTest(t.Context(), x.s, x.r, hostCall{Op: "access-grant", Scope: "files+share+large", Minutes: 4}); e != nil {
			t.Fatal(e)
		}
	}
	ctx := runAccess(t, a)
	client := runAccess(t, b)
	waitAvailable(t, a, c.Name)
	g, _ := accessRow(a.db, c.Name)
	makeLarge20(t, a, g)
	v, e := apiTest(client, b, d, hostCall{Op: "access-extra", Scope: "status"})
	if e != nil || str(v, "route") != "ice" {
		t.Fatal("not direct", e, str(v, "route"))
	}
	t.Log("ICE direct with signed SSH peer verified")
	waitAvailable(t, a, c.Name)
	getLarge20(t, b, d, client)
	_ = ctx
}

var n20 = func() int64 {
	if os.Getenv("AL_GIB_PUBLIC20") == "1" {
		return 1<<30 + 97
	}
	return block20 + 65539
}()

func makeLarge20(t *testing.T, s *hostService, g accessGrant) {
	dir := s.share19(g)
	if n20 > 1<<30 && os.Getenv("AL_WORKSPACE23") == "1" {
		dir = filepath.Join(dir, "Archive", "delivery")
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	f, e := os.Create(filepath.Join(dir, "range20.bin"))
	if e != nil {
		t.Fatal(e)
	}
	defer f.Close()
	if f.Truncate(n20) != nil {
		t.Fatal("fixture")
	}
	if _, e = f.WriteAt([]byte("Link 2.0"), n20-8); e != nil {
		t.Fatal(e)
	}
}
func getLarge20(t *testing.T, b *hostService, d hostContact, ctx context.Context) {
	q := hostCall{Op: "access-files20", Scope: "get", After: n20, Label: "range20.bin"}
	if n20 > 1<<30 && os.Getenv("AL_WORKSPACE23") == "1" {
		q.Ref = "sync22"
		q.Capability = "Archive/delivery"
	}
	var v Obj
	for i := 0; int64(i)*block20 < n20; i++ {
		if i > 0 && i%8 == 0 && os.Getenv("AL_GIB_PUBLIC20") == "1" {
			if e := b.runSync(ctx); e != nil {
				t.Fatal("freshness", e)
			}
		}
		time.Sleep(1600 * time.Millisecond)
		var e error
		for retry := 0; retry < 3; retry++ {
			v, e = apiTest(ctx, b, d, q)
			if e == nil || e != errRemoteOffline && e != errTransfer {
				break
			}
			time.Sleep(2200 * time.Millisecond)
		}
		if e != nil {
			t.Fatal("range", i, e)
		}
		if v["offset"] != min(n20, int64(i+1)*block20) {
			t.Fatal("bad offset")
		}
		if n20 > 1<<30 && v["route"] != "ice" {
			t.Fatal("stop public GiB run on relay")
		}
		q.Resource = str(v, "sha256")
		t.Log("LINK20 checkpoint", v["offset"], v["route"])
	}
	f, e := os.Open(filepath.Join(b.fileHome(), str(v, "folder"), q.Label))
	if e != nil {
		t.Fatal(e)
	}
	defer f.Close()
	h, e := digest20(f, n20)
	if e != nil || h != q.Resource {
		t.Fatal("disk")
	}
	if q.Ref == "sync22" {
		if filepath.Clean(str(v, "folder")) != filepath.Join(root22(d.binding()), "Archive", "delivery") {
			t.Fatal("unexpected receiver folder")
		}
		repeat, err := apiTest(ctx, b, d, q)
		if err != nil || repeat["skipped"] != true {
			t.Fatal("directory repeat", err)
		}
		t.Log("LINK25 nested archive: repeated transfer skipped matching contents")
	}
	t.Log("LINK20 resumed and verified", n20, h)
}
