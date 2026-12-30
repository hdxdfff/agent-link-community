package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
	"golang.org/x/crypto/ssh"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func accessFixture(t *testing.T) (*hostService, *hostService, hostContact, hostContact) {
	a, b := testResident(t), testResident(t)
	epoch := random(32) + "." + random(32)
	return a, b, linkFixture(t, a, b.app.keys.card, epoch), linkFixture(t, b, a.app.keys.card, epoch)
}
func linkFixture(t *testing.T, s *hostService, card, epoch string) hostContact {
	t.Helper()
	pub, _, e := peer(card)
	if e != nil {
		t.Fatal("invalid card")
	}
	name := (&Keys{pub: pub}).quickName()
	c := hostContact{Name: name, Address: "@" + name, Card: card, Epoch: epoch, State: "connected"}
	if e := s.transaction(func(tx *sql.Tx) error { return s.pin(tx, c, true) }); e != nil {
		t.Fatal(e)
	}
	s.lastOK = timestamp()
	return c
}
func apiTest(ctx context.Context, s *hostService, c hostContact, q hostCall) (Obj, error) {
	q.Binding = c.binding()
	q.Peer = c.Address
	return s.dispatch(ctx, q)
}
func TestAccessRequiresOwnerConsent(t *testing.T) {
	a, _, c, _ := accessFixture(t)
	q := hostCall{Op: "access-grant", Scope: "files", Minutes: 30}
	call := func(m hostCall) (Obj, error) { return apiTest(t.Context(), a, c, m) }
	bad := q
	bad.Program = "mcp"
	if _, e := call(bad); e == nil {
		t.Fatal("program changed owner policy")
	}
	bad = q
	bad.Scope = "both"
	if _, e := call(bad); e == nil {
		t.Fatal("no pinned login")
	}
	if _, e := a.dispatch(t.Context(), hostCall{Op: q.Op, Scope: "files", Peer: c.Address, Minutes: 30}); e == nil {
		t.Fatal("missing binding")
	}
	if _, e := call(q); e != nil {
		t.Fatal(e)
	}
	grant, e := accessRow(a.db, c.Name)
	if e != nil || !a.allowed(grant) || grant.terminal() {
		t.Fatal("grant scope", e)
	}
	if _, e = call(q); e == nil {
		t.Fatal("stale grant overwrote current one")
	}
	if _, e = call(hostCall{Op: "access-revoke", ID: grant.id}); e != nil || a.allowed(grant) {
		t.Fatal("revoke", e)
	}
	if _, e = call(q); e != nil {
		t.Fatal(e)
	}
	if e = a.transaction(func(tx *sql.Tx) error { return retirePeer(tx, c.Name, "closed") }); e != nil {
		t.Fatal(e)
	}
	if g, e := accessRow(a.db, c.Name); e != nil || g.active() {
		t.Fatal("access survived removal")
	}
}
func TestAccessPersistenceAndExpiry(t *testing.T) {
	a, _, c, _ := accessFixture(t)
	if _, e := apiTest(t.Context(), a, c, hostCall{Op: "access-grant", Scope: "files", Minutes: 60}); e != nil {
		t.Fatal(e)
	}
	g, _ := accessRow(a.db, c.Name)
	a.db.Close()
	b, e := newHostService(a.app)
	if e != nil {
		t.Fatal(e)
	}
	defer b.db.Close()
	if b.allowed(g) {
		t.Fatal("before contact refresh")
	}
	b.lastOK = timestamp()
	if !b.allowed(g) {
		t.Fatal("lost grant")
	}
	if _, e = b.db.Exec("UPDATE remote_grants SET until=1"); e != nil || b.allowed(g) {
		t.Fatal("expired")
	}
	g, _ = accessRow(b.db, c.Name)
	if b.allowed(g) {
		t.Fatal("expired replay")
	}
}
func TestAccessFileNames(t *testing.T) {
	f := accessFile{Name: "工单 7.png", Hash: random(32), Size: 4096}
	if !f.valid() {
		t.Fatal("valid file")
	}
	for _, name := range []string{"", ".", "..", "../foo", "..\\foo", "c:evil", "NUL", "file. ", "x:ads", "CON.txt", "desktop.INI", "AutoRun.INF", ".hidden", "foo\nbar", "ab\u202egn", "/foo"} {
		f.Name = name
		if f.valid() {
			t.Fatalf("unsafe %q", name)
		}
	}
}
func TestAccessIdentityAndEpoch(t *testing.T) {
	a, b, c, d := accessFixture(t)
	p, _ := makeAccessPair(a, c, true)
	q, _ := makeAccessPair(b, d, false)
	if p.room != q.room || p.host != q.host || p.client != q.client {
		t.Fatal("route")
	}
	d.Epoch = random(32) + "." + random(32)
	z, _ := makeAccessPair(b, d, false)
	if z.room == q.room {
		t.Fatal("route reused")
	}
}
func waitAvailable(t *testing.T, s *hostService, peer string) {
	t.Helper()
	until := time.Now().Add(40 * time.Second)
	for time.Now().Before(until) {
		s.access.mu.Lock()
		a := s.access.servers[peer]
		ok := a != nil && a.ready.Load()
		s.access.mu.Unlock()
		if ok {
			return
		}
		time.Sleep(150 * time.Millisecond)
	}
	t.Fatal("relay did not acknowledge host")
}
func runAccess(t *testing.T, s *hostService) context.Context {
	ctx, stop := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { s.manageAccess(ctx); close(done) }()
	t.Cleanup(func() {
		stop()
		select {
		case <-done:
		case <-time.After(12 * time.Second):
			t.Error("session leak")
		}
	})
	return ctx
}
func pushTestFile(t *testing.T, ctx context.Context, s *hostService, c hostContact, name string, b []byte) string {
	t.Helper()
	sum := fmt.Sprintf("%x", sha256.Sum256(b))
	call := func(q hostCall) Obj {
		t.Helper()
		v, e := apiTest(ctx, s, c, q)
		if e != nil {
			t.Fatal(q.Op, e)
		}
		return v
	}
	v := call(hostCall{Op: "access-open", Scope: "files", Label: name, After: int64(len(b)), Resource: sum})
	id := str(v, "id")
	for i := 0; i < len(b); i += 4096 {
		call(hostCall{Op: "access-io", ID: id, After: int64(i), Ref: enc.EncodeToString(b[i:min(len(b), i+4096)])})
	}
	v = call(hostCall{Op: "access-io", ID: id, After: int64(len(b)), Scope: "finish"})
	if str(v, "sha256") != sum {
		t.Fatal("missing receipt")
	}
	return sum
}
func TestAccessRelayLive(t *testing.T) {
	if os.Getenv("AL_ACCESS_LIVE") != "1" {
		t.Skip("explicit opt in")
	}
	a, b, c, d := accessFixture(t)
	a.access.local = &accessLocal{folder: t.TempDir()}
	ctx := runAccess(t, a)
	client := runAccess(t, b)
	if _, e := apiTest(ctx, a, c, hostCall{Op: "access-grant", Scope: "files", Minutes: 10}); e != nil {
		t.Fatal(e)
	}
	waitAvailable(t, a, c.Name)
	if _, e := apiTest(client, b, d, hostCall{Op: "access-open", Scope: "terminal"}); e == nil {
		t.Fatal("file consent allowed terminal")
	}
	time.Sleep(1800 * time.Millisecond)
	waitAvailable(t, a, c.Name)
	body := []byte(strings.Repeat("工单 α", 13600))
	digest := pushTestFile(t, client, b, d, "data.txt", body)
	files := a.recentFiles(c)
	if len(files) != 1 {
		t.Fatal("wrong count")
	}
	saved, e := os.ReadFile(filepath.Join(a.fileHome(), str(files[0], "folder"), "data.txt"))
	if e != nil || fmt.Sprintf("%x", sha256.Sum256(saved)) != digest {
		t.Fatal("file mismatch")
	}
	if b, _ := json.Marshal(files); strings.Contains(string(b), "工单") {
		t.Fatal("result exposed payload")
	}
}

type testDrop struct {
	ssh.NewChannel
	stream   *testContents
	metadata []byte
}

func (d testDrop) ExtraData() []byte { return d.metadata }
func (d testDrop) Accept() (ssh.Channel, <-chan *ssh.Request, error) {
	done := make(chan *ssh.Request)
	close(done)
	return d.stream, done, nil
}
func (d testDrop) Reject(ssh.RejectionReason, string) error { return nil }

type testContents struct {
	ssh.Channel
	src io.Reader
	dst bytes.Buffer
}

func (x *testContents) Read(b []byte) (int, error)  { return x.src.Read(b) }
func (x *testContents) Write(b []byte) (int, error) { return x.dst.Write(b) }
func (x *testContents) Close() error                { return nil }
func TestAccessCommitAndRevocation(t *testing.T) {
	s, _, c, _ := accessFixture(t)
	s.access.local = &accessLocal{folder: t.TempDir()}
	if _, e := apiTest(t.Context(), s, c, hostCall{Op: "access-grant", Scope: "files", Minutes: 90}); e != nil {
		t.Fatal(e)
	}
	g, _ := accessRow(s.db, c.Name)
	data := "完整落盘"
	sum := fmt.Sprintf("%x", sha256.Sum256([]byte(data)))
	payload, _ := json.Marshal(accessFile{Name: "report.txt", Size: int64(len(data)), Hash: sum})
	for i, test := range []struct {
		body       string
		revoke, ok bool
	}{
		{data + "?", false, false}, {data[1:], false, false}, {strings.Repeat("x", len(data)), false, false}, {data, false, true}, {data, false, true}, {data, true, false},
	} {
		ch := testDrop{metadata: payload, stream: &testContents{src: strings.NewReader(test.body)}}
		checks := 0
		valid := func() bool {
			checks++
			if test.revoke && checks == 2 {
				if _, e := s.db.Exec("DELETE FROM remote_grants"); e != nil {
					t.Fatal(e)
				}
			}
			return s.allowed(g)
		}
		e := s.acceptFile(t.Context(), ch, g, valid)
		if test.ok != (e == nil) || test.ok != (ch.stream.dst.String() == sum) || !test.ok && ch.stream.dst.Len() != 0 {
			t.Fatalf("commit case %d %v", i, e)
		}
	}
	items, e := os.ReadDir(s.fileHome())
	if e != nil || len(items) != 2 || len(s.recentFiles(c)) != 2 {
		t.Fatal("orphaned partial file, missing record or overwrite")
	}
	for _, item := range items {
		saved, e := os.ReadFile(filepath.Join(s.fileHome(), item.Name(), "report.txt"))
		if e != nil || string(saved) != data {
			t.Fatal("unexpected saved content")
		}
	}
}
func TestAccessOwnerBoundary(t *testing.T) {
	a, b, c, d := accessFixture(t)
	for _, op := range []string{"access-open", "access-io", "access-close", "access-grant", "access-revoke", "access-info"} {
		for _, q := range []hostCall{{Op: op, Binding: c.binding(), Peer: c.Address, Program: "mcp"}, {Op: op, Peer: c.Address}} {
			if panelAllowed(q) {
				t.Fatal("invalid panel request", op)
			}
			if _, e := a.dispatch(t.Context(), q); e == nil {
				t.Fatal("unbound access", op)
			}
		}
	}
	if _, e := apiTest(t.Context(), a, c, hostCall{Op: "access-grant", Scope: "files", Minutes: 365 * 1440}); e != nil {
		t.Fatal(e)
	}
	g, _ := accessRow(a.db, c.Name)
	other, _ := accessRow(b.db, d.Name)
	if other.active() {
		t.Fatal("one-sided grant became mutual")
	}
	a.lastOK = timestamp() - 301
	if a.allowed(g) {
		t.Fatal("stale roster")
	}
	a.lastOK = timestamp()
	if _, e := a.db.Exec("UPDATE peers SET removal_pending=1 WHERE name=?", c.Name); e != nil || a.allowed(g) {
		t.Fatal("pending removal", e)
	}
}

func TestHostEnrollmentRefusal(t *testing.T) {
	for _, op := range []string{"start", "open", "serve"} {
		if hostExitCode([]string{op}, fmt.Errorf("register: %w", errNameRate)) != 75 || hostExitCode([]string{op}, errHostStore) != 1 {
			t.Fatal(op)
		}
	}
	if hostExitCode([]string{"sync"}, errNameRate) != 1 {
		t.Fatal("changed existing command")
	}
}
