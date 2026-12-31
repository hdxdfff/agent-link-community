package main

import (
	"bytes"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestSync22(t *testing.T) {
	s, _, c, _ := accessFixture(t)
	s.access.local = &accessLocal{folder: t.TempDir()}
	if validScope19("folders") || validScope19("files+folders") || !validScope19("folders+files+large") {
		t.Fatal("explicit folder grant required")
	}
	base := s.fileHome()
	for _, dir := range []string{"../out", "NUL", "dir//other", ".versions", "/abs", "a\\b", "."} {
		if (job20{Sync: true, Name: "one", Kind: "get", Dir: dir}).validFolder22() {
			t.Fatal("path accepted")
		}
	}
	syncFile := func(dir, text string, empty bool) answer20 {
		t.Helper()
		tmp := filepath.Join(t.TempDir(), "doc.txt")
		if e := os.WriteFile(tmp, []byte(text), 0600); e != nil {
			t.Fatal(e)
		}
		f, e := os.Open(tmp)
		if e != nil {
			t.Fatal(e)
		}
		defer f.Close()
		hash, e := digest20(f, int64(len(text)))
		if e != nil {
			t.Fatal(e)
		}
		q := job20{Kind: "get", Dir: dir, Name: "doc.txt", Size: int64(len(text)), Hash: hash, Sync: true, Empty: empty}
		if empty {
			q.Name = "Empty folder"
		}
		l, r := net.Pipe()
		defer l.Close()
		done := make(chan error, 1)
		go func() { defer r.Close(); _, err := sendRange20(f, r, q, func() bool { return true }); done <- err }()
		v, e := s.receiveRange20(c.Name, c.binding(), l, q, func() bool { return true })
		if e != nil {
			t.Fatal(e)
		}
		if e = <-done; e != nil {
			t.Fatal(e)
		}
		if !empty {
			got, e := os.ReadFile(filepath.Join(base, v.Folder, "doc.txt"))
			if e != nil || !bytes.Equal(got, []byte(text)) {
				t.Fatal("content")
			}
		}
		return v
	}
	first := syncFile("project/one", "old", false)
	if first.Skipped || !syncFile("project/one", "old", false).Skipped || syncFile("project/two", "old", false).Skipped {
		t.Fatal("wrong dedup key")
	}
	if v := syncFile("project/one", "new", false); !v.Changed || first.Folder == v.Folder {
		t.Fatal("overwrote")
	}
	if !syncFile("project/one", "new", false).Skipped {
		t.Fatal("changed version resent")
	}
	if b, _ := os.ReadFile(filepath.Join(base, first.Folder, "doc.txt")); string(b) != "old" {
		t.Fatal("lost original")
	}
	v := syncFile("project/empty", "", true)
	list, e := os.ReadDir(filepath.Join(base, v.Folder))
	if e != nil || len(list) != 0 {
		t.Fatal("empty folder")
	}
	if len(s.recentFiles(c)) != 4 {
		t.Fatal("wrong receipt count")
	}
}
func TestRetry22(t *testing.T) {
	m := new(metrics21)
	for _, n := range []int64{30, 60, 120, 240, 240} {
		m.finished("relay", true, true)
		if left := m.wait(); left < n-1 || left > n {
			t.Fatal(left)
		}
	}
	m.finished("relay", false, false)
	if m.relayHealthy22() {
		t.Fatal("stuck on failed relay")
	}
	m.finished("ice", true, true)
	if m.wait() > 0 {
		t.Fatal("unexpected delay")
	}
}

func makeSync22(t *testing.T, s *hostService, g accessGrant) {
	for _, dir := range []string{"day", "night", "empty"} {
		d := filepath.Join(s.share19(g), "Journal", dir)
		if e := os.MkdirAll(d, 0700); e != nil {
			t.Fatal(e)
		}
		if dir != "empty" {
			if e := os.WriteFile(filepath.Join(d, "index.txt"), []byte("shared"), 0600); e != nil {
				t.Fatal(e)
			}
		}
	}
}
func readSync22(t *testing.T, s *hostService, c hostContact, call func(hostCall) Obj) {
	for i, dir := range []string{"day", "night", "empty", "day"} {
		q := hostCall{Op: "access-files20", Scope: "get", Capability: "Journal/" + dir, Label: "index.txt", Ref: "sync22", After: 6}
		if dir == "empty" {
			q.Ref = "empty22"
			q.After = 0
			q.Label = "Empty folder"
		}
		v := call(q)
		if v["done"] != true || v["skipped"] != (i == 3) {
			t.Fatal("sync status")
		}
		target := filepath.Join(s.fileHome(), root22(c.binding()), "Journal", dir)
		if dir == "empty" {
			if ls, e := os.ReadDir(target); e != nil || len(ls) != 0 {
				t.Fatal("empty dir")
			}
		} else if b, e := os.ReadFile(filepath.Join(target, "index.txt")); e != nil || string(b) != "shared" {
			t.Fatal("tree content")
		}
	}
	t.Log("LINK22 nested directories and empty directory on Windows, repeated sync skipped matching content")
	time.Sleep(time.Second)
}

func TestSwitch22(t *testing.T) {
	m := new(metrics21)
	m.observeNetwork22([32]byte{1})
	m.finished("relay", true, true)
	m.observeNetwork22([32]byte{1})
	if m.wait() == 0 {
		t.Fatal("unexpected retry")
	}
	m.observeNetwork22([32]byte{2})
	if m.wait() != 0 || m.report()["route"] != "" {
		t.Fatal("stale path")
	}
}
