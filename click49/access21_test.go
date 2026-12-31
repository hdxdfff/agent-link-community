package main

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTree21(t *testing.T) {
	a, _, c, _ := accessFixture(t)
	a.access.local = &accessLocal{folder: t.TempDir()}
	grant := func(scope string) accessGrant {
		g, _ := accessRow(a.db, c.Name)
		if _, e := apiTest(t.Context(), a, c, hostCall{Op: "access-grant", ID: g.id, Scope: scope, Minutes: 10}); e != nil {
			t.Fatal(e)
		}
		g, _ = accessRow(a.db, c.Name)
		return g
	}
	g := grant("share")
	if validScope19("manage+share") || validScope19("tree") {
		t.Fatal("incomplete grant")
	}
	if _, e := a.tree21(g, treeJob21{Action: "mkdir", Name: "a"}, false); e == nil {
		t.Fatal("read only")
	}
	g = grant("share+tree+manage")
	op := func(act, dir, name, dest string, ok bool) {
		t.Helper()
		_, e := a.tree21(g, treeJob21{Action: act, Dir: dir, Name: name, Dest: dest}, false)
		if (e == nil) != ok {
			t.Fatal(act, e)
		}
	}
	op("mkdir", "", "a", "", true)
	op("mkdir", "", "b", "", true)
	if e := os.WriteFile(filepath.Join(a.share19(g), "a", "one"), []byte("one"), 0600); e != nil {
		t.Fatal(e)
	}
	op("rename", "a", "one", "two", true)
	op("move", "a", "two", "b", true)
	op("trash", "b", "two", "", true)
	op("restore", "b", "two", "", true)
	for _, d := range []string{"../", "a/..", "a\\b", "/etc", "C:", "a/.link-trash21", "a//b"} {
		op("list", d, "", "", false)
	}
	op("rename", "", "a", "b", false)
	if os.Symlink(t.TempDir(), filepath.Join(a.share19(g), "symlink")) == nil {
		op("list", "symlink", "", "", false)
	}
	if _, e := apiTest(t.Context(), a, c, hostCall{Op: "access-revoke", ID: g.id}); e != nil {
		t.Fatal(e)
	}
	op("trash", "b", "two", "", false)
}
func TestParked21(t *testing.T) {
	s, _, r, _ := accessFixture(t)
	x := &accessClient{extended: true, ticket: random(32), until: timestamp() + 60, peer: r.Name, binding: r.binding()}
	if e := s.parkNamed22(x, "Release 22"); e != nil {
		t.Fatal(e)
	}
	var b []byte
	if s.db.QueryRow("select box from parked21").Scan(&b) != nil || bytes.Contains(b, []byte(x.ticket)) || bytes.Contains(b, []byte("Release 22")) {
		t.Fatal("cleartext")
	}
	s.db.Close()
	a, e := load(s.app.dir)
	if e != nil {
		t.Fatal(e)
	}
	a.Name = a.keys.quickName()
	q, e := newHostService(a)
	if e != nil {
		t.Fatal(e)
	}
	defer q.db.Close()
	list := func() []resume21 {
		v, e := apiTest(t.Context(), q, r, hostCall{Op: "access-parked21", Scope: "list"})
		if e != nil {
			t.Fatal(e)
		}
		return v["items"].([]resume21)
	}
	v := list()
	if len(v) != 1 || v[0].Ticket != x.ticket || v[0].Label != "Release 22" {
		t.Fatal("restart")
	}
	if _, e = apiTest(t.Context(), q, r, hostCall{Op: "access-parked21", Program: "test", Scope: "list"}); e == nil {
		t.Fatal("program")
	}
	b[0] ^= 1
	q.db.Exec("update parked21 set box=?", b)
	if len(list()) > 0 {
		t.Fatal("bad record")
	}
}
func TestQualityBackoff21(t *testing.T) {
	m := &metrics21{}
	m.finished("relay", true, true)
	if m.wait() <= 0 {
		t.Fatal("no cooldown")
	}
	m.finished("ice", true, true)
	if m.wait() != 0 {
		t.Fatal("not reset")
	}
	m.transfer(100, true, 10*time.Millisecond)
	if m.report()["speed"] != int64(10000) {
		t.Fatal("bad throughput")
	}
}
func TestResumeChild21(t *testing.T) {
	if os.Getenv("AL_CHILD21") != "1" || os.Getenv("GITHUB_ACTIONS") != "true" || os.Getenv("AL_TEST_SIDE") != "windows" {
		t.SkipNow()
	}
	a, e := load(filepath.Join(os.Getenv("AL_TEST_HOME"), "disposable"))
	if e != nil {
		t.Fatal(e)
	}
	s, e := newHostService(a)
	if e != nil {
		t.Fatal(e)
	}
	defer s.db.Close()
	if e = s.runSync(t.Context()); e != nil {
		t.Fatal(e)
	}
	var name string
	if s.db.QueryRow("SELECT peer FROM parked21 LIMIT 1").Scan(&name) != nil {
		t.Fatal("no row")
	}
	r, e := contact(s.db, name)
	if e != nil {
		t.Fatal(e)
	}
	v, e := apiTest(t.Context(), s, r, hostCall{Op: "access-parked21", Scope: "list"})
	if e != nil {
		t.Fatal(e)
	}
	items := v["items"].([]resume21)
	if len(items) != 1 {
		t.Fatal("no lease")
	}
	v, e = apiTest(t.Context(), s, r, hostCall{Op: "access-open", Scope: "retab20", Ref: items[0].Ticket})
	if e != nil {
		t.Fatal("resume", e)
	}
	if _, e = apiTest(t.Context(), s, r, hostCall{Op: "access-park20", ID: str(v, "id")}); e != nil {
		t.Fatal("park", e)
	}
}
func resumeChild21(t *testing.T) {
	if os.Getenv("AL_WORKSPACE21") != "1" || os.Getenv("AL_TEST_SIDE") != "windows" || os.Getenv("GITHUB_ACTIONS") != "true" {
		return
	}
	time.Sleep(2 * time.Second)
	path, e := os.Executable()
	if e != nil {
		t.Fatal(e)
	}
	cmd := exec.Command(path, "-test.run", "^TestResumeChild21$", "-test.timeout", "80s")
	cmd.Env = append(os.Environ(), "AL_CHILD21=1")
	if e := cmd.Run(); e != nil {
		t.Fatal("fresh process reattach failed")
	}
	t.Log("LINK21 fresh Windows process recovered sealed lease, attached to Ubuntu PTY and parked it again")
}
func cross21(t *testing.T, ctx context.Context, s *hostService, c hostContact) {
	if os.Getenv("AL_WORKSPACE21") != "1" {
		return
	}
	call := func(q hostCall) Obj {
		t.Helper()
		time.Sleep(2100 * time.Millisecond)
		v, e := apiTest(ctx, s, c, q)
		if e != nil {
			t.Fatal(q.Op, q.Scope, e)
		}
		return v
	}
	for _, entry := range []struct{ act, name, dest string }{{"mkdir", "sample", ""}, {"rename", "sample", "trial"}, {"trash", "trial", ""}, {"restore", "trial", ""}} {
		call(hostCall{Op: "access-tree21", Scope: entry.act, Ref: "remote", Label: entry.name, Resource: entry.dest})
	}
	list := call(hostCall{Op: "access-tree21", Scope: "list", Ref: "remote"})["items"].([]entry21)
	ok := false
	for _, x := range list {
		if x.Folder && x.Name == "trial" {
			ok = true
		}
	}
	if !ok {
		t.Fatal("folder not restored")
	}
	t.Log("LINK21 remote folder create rename recycle restore verified")
	if os.Getenv("AL_WORKSPACE22") == "1" {
		readSync22(t, s, c, call)
		if os.Getenv("AL_WORKSPACE23") == "1" {
			call(hostCall{Op: "access-watch23", Scope: "start", Capability: "Journal/day", Minutes: 5})
			before := call(hostCall{Op: "access-watch23", Scope: "status"})
			call(hostCall{Op: "access-watch23", Scope: "pause", ID: str(before, "id")})
			paused := call(hostCall{Op: "access-watch23", Scope: "status"})
			if paused["state"] != "paused" {
				t.Fatal("pause")
			}
			call(hostCall{Op: "access-watch23", Scope: "resume", ID: str(paused, "id")})
			if err := s.watchTick23(ctx); err != nil {
				t.Fatal("subscription pull", err)
			}
			info := call(hostCall{Op: "access-watch23", Scope: "status"})
			if info["id"] == before["id"] || info["until"] != before["until"] {
				t.Fatal("generation or expiry")
			}
			t.Log("LINK24 paused, resumed with fresh generation, original expiry and successful public pull")
			if info["state"] != "ok" || info["received"] != 0 {
				t.Fatal("repeat watch")
			}
			call(hostCall{Op: "access-watch23", Scope: "stop", ID: str(info, "id")})
			t.Log("LINK23 public background pull, identical skipped and subscription stopped")
		}
	}
	v := call(hostCall{Op: "access-quality21", Scope: "test"})
	if len(v["samples"].([]int64)) != 5 || !strings.Contains("direct relay ice", str(v, "route")) {
		t.Fatal("probe")
	}
	t.Log("LINK21 route", v["route"], "setup_ms", v["setup"], "RTT_us", v["samples"], "received", v["received"])
}
