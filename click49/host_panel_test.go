package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"database/sql"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestResidentIPCMutualAuthentication(t *testing.T) {
	f := hostPairFixture(t, testResident(t))
	key := hostNonce()
	listen, e := hostListen(f.s.app.dir, key)
	if e != nil {
		t.Fatal(e)
	}
	defer listen.Close()
	done := make(chan struct{})
	go func() {
		defer close(done)
		for range 3 {
			c, e := listen.Accept()
			if e != nil {
				return
			}
			f.s.handle(c, key, context.Background())
		}
	}()
	q := textCall("hello")
	q.Peer = "@" + f.c.Name
	client := hostNonce()
	requests := make([][]byte, 0, 2)
	for i := 0; i < 2; i++ {
		c, e := hostDial(f.s.app.dir, key)
		if e != nil {
			t.Fatal(e)
		}
		c.SetDeadline(time.Now().Add(4 * time.Second))
		if e = hostWrite(c, client); e != nil {
			t.Fatal(e)
		}
		data, e := hostRead(c, 64)
		if e != nil || len(data) != 64 || !hmac.Equal(hostMAC(key, "server", client, data[:32]), data[32:]) {
			t.Fatal("server proof")
		}
		b, _ := json.Marshal(q)
		requests = append(requests, append(hostMAC(key, "request", client, data[:32], b), b...))
		if e = hostWrite(c, requests[0]); e != nil {
			t.Fatal(e)
		}
		a, e := hostRead(c, 4096)
		if i == 0 {
			if e != nil || len(a) < 33 || !hmac.Equal(a[:32], hostMAC(key, "response", client, data[:32], a[32:])) {
				t.Fatal("invalid response")
			}
		} else if e == nil || bytes.Equal(requests[0], requests[1]) {
			t.Fatal("cross-session replay")
		}
		c.Close()
	}
	v, e := hostRoundTrip(f.s.app.dir, key, hostCall{Op: "list"})
	if e != nil || !bytes.Contains(v, []byte(f.c.Name)) {
		t.Fatal("owner round trip", e)
	}
	<-done
	var n int
	if e = f.s.db.QueryRow("SELECT count(*) FROM messages").Scan(&n); e != nil || n != 1 {
		t.Fatal("duplicate request")
	}
}
func TestResidentIPCShortFrames(t *testing.T) {
	for _, v := range [][]byte{{0, 0, 0, 0}, {255, 255, 255, 255}, {0, 0, 0, 4, 1}} {
		if _, e := hostRead(bytes.NewReader(v), 4096); e == nil {
			t.Fatal("length")
		}
	}
	if hostWrite(io.Discard, nil) == nil || hostWrite(io.Discard, make([]byte, 513*1024)) == nil {
		t.Fatal("length")
	}
	a, b := net.Pipe()
	defer b.Close()
	go func() { hostWrite(a, []byte("ok")); a.Close() }()
	if v, e := hostRead(b, 2); e != nil || string(v) != "ok" {
		t.Fatal(e)
	}
}
func TestResidentWindowRejectsAmbientAccess(t *testing.T) {
	addr, secret := "127.0.0.1:32222", random(32)
	var count int
	h := panelHandler(addr, secret, func(c hostCall) (json.RawMessage, error) { count++; return json.RawMessage(`{"ok":true}`), nil })
	for _, tc := range []struct {
		host, origin, key, body string
		code                    int
	}{
		{addr, "", secret, `{"op":"panel"}`, 403},
		{addr, "https://example.org", secret, `{"op":"panel"}`, 403},
		{"bad.example", "http://" + addr, secret, `{"op":"panel"}`, 403},
		{addr, "http://" + addr, "", `{"op":"stop"}`, 403},
		{addr, "http://" + addr, random(32), `{"op":"stop"}`, 403},
		{addr, "http://" + addr, secret, `{"op":"panel","program":"mcp"}`, 400},
		{addr, "http://" + addr, secret, `{"op":"panel","op":"stop"}`, 400},
		{addr, "http://" + addr, secret, `{"op":"allow","scope":"python.read"}`, 400},
		{addr, "http://" + addr, secret, `{"op":"post","message":{"kind":"cap.result"}}`, 400},
		{addr, "http://" + addr, secret, `{"op":"audit"}`, 400},
		{addr, "http://" + addr, secret, `{"op":"panel"}`, 200},
	} {
		r := httptest.NewRequest(http.MethodPost, "http://"+tc.host+"/local", strings.NewReader(tc.body))
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-Host-Window", tc.key)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != tc.code || w.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Fatal(tc.body, w.Code)
		}
	}
	for _, path := range []string{"/", "/scene.js", "/inbox.css", "/inbox.js", "/local", "/v1/agent", "/identity.bin"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", "http://"+addr+path, nil))
		allowed := path == "/" || strings.HasSuffix(path, "js") || strings.HasSuffix(path, "css")
		if allowed != (w.Code == 200) || !strings.Contains(w.Header().Get("Content-Security-Policy"), "frame-ancestors 'none'") || strings.Contains(w.Body.String(), secret) {
			t.Fatal("window exposure", path)
		}
	}
	if count != 1 {
		t.Fatal("operation escaped window controls", count)
	}
}
func TestResidentPanelLocalAliasesHistoryAndReadPoint(t *testing.T) {
	f := hostPairFixture(t, testResident(t))
	other := hostPairFixture(t, f.s)
	name := "工作站" + random(8)
	if _, e := f.dispatch(hostCall{Op: "rename", Label: name}); e != nil {
		t.Fatal(e)
	}
	if _, e := f.dispatch(hostCall{Op: "rename", Label: strings.Repeat("X", 33)}); e != errHostInput {
		t.Fatal(e)
	}
	if _, e := f.dispatch(hostCall{Op: "rename", Label: "name\u202ehidden"}); e != errHostInput {
		t.Fatal(e)
	}
	lines := []Line{}
	for i := range 53 {
		lines = append(lines, f.makeLine(t, int64(i+1), "hello"+random(4)))
	}
	if _, e := f.s.ingest(f.c, f.remote.pub, Page{Lines: lines}); e != nil {
		t.Fatal(e)
	}
	v, e := f.s.snapshot(f.tgt, 0, f.c.binding())
	if e != nil {
		t.Fatal(e)
	}
	rows := v["messages"].([]hostMessage)
	if len(rows) != 50 || v["more"] != true || rows[0].Number != 4 || rows[49].Number != 53 {
		t.Fatal("recent window")
	}
	for _, row := range v["contacts"].([]hostTile) {
		if row.Name == f.c.Name && (row.Alias != name || row.Unread != 53 || row.Latest.Number != 53 || row.Latest.Packet.Text != rows[49].Packet.Text) {
			t.Fatal("stale preview")
		}
	}
	q, e := f.s.snapshot(f.tgt, 4, f.c.binding())
	if e != nil || q["more"] != false || len(q["messages"].([]hostMessage)) != 3 {
		t.Fatal("pagination")
	}
	q, e = f.s.snapshot(f.tgt, 0, random(32))
	if e != nil || len(q["messages"].([]hostMessage)) != 0 {
		t.Fatal("stale window exposed thread")
	}
	if _, e := other.dispatch(hostCall{Op: "seen", Binding: other.c.binding(), After: 51}); e != errHostDenied {
		t.Fatal("different peer")
	}
	for _, n := range []int64{51, 4} {
		if _, e := f.dispatch(hostCall{Op: "seen", Binding: f.c.binding(), After: n}); e != nil {
			t.Fatal(e)
		}
	}
	if label, n, e := f.s.preference(f.s.db, f.c); e != nil || label != name || n != 51 {
		t.Fatal("read point moved backwards")
	}
	f.lease(t, "read", 1)
	permitted, e := f.dispatch(hostCall{Op: "list", Program: "python"})
	if e != nil {
		t.Fatal(e)
	}
	b, _ := json.Marshal(permitted)
	if bytes.Contains(b, []byte(name)) || bytes.Contains(b, []byte(other.c.Name)) || !bytes.Contains(b, []byte(f.c.Name)) {
		t.Fatal("leaked name or contact")
	}
	raw, e := os.ReadFile(filepath.Join(f.s.app.dir, "host-v1.sqlite"))
	if e != nil || bytes.Contains(raw, []byte(name)) {
		t.Fatal("cleartext preference")
	}
}
func TestResidentStoreMigrationOrMissingIdentity(t *testing.T) {
	f := hostPairFixture(t, testResident(t))
	if _, e := f.dispatch(textCall("kept across upgrade")); e != nil {
		t.Fatal(e)
	}
	if _, e := f.s.db.Exec("ALTER TABLE peers DROP COLUMN removal_pending; DROP TABLE preferences; PRAGMA user_version=1;"); e != nil {
		t.Fatal(e)
	}
	f.s.db.Close()
	s, e := newHostService(f.s.app)
	if e != nil {
		t.Fatal(e)
	}
	defer s.db.Close()
	q, e := s.snapshot(f.tgt, 0, f.c.binding())
	if e != nil || len(q["messages"].([]hostMessage)) != 1 {
		t.Fatal("lost v1 data", e)
	}
	if e = s.transaction(func(tx *sql.Tx) error { _, e := tx.Exec("PRAGMA user_version=999"); return e }); e != nil {
		t.Fatal(e)
	}
	s.db.Close()
	if _, e := newHostService(f.s.app); e != errHostStore {
		t.Fatal("future schema")
	}
	d := t.TempDir()
	t.Setenv("AGENT_LINK_HOST_HOME", d)
	if e = os.Chmod(d, 0700); e != nil {
		t.Fatal(e)
	}
	if e = writePrivate(filepath.Join(d, "host-v1"), []byte("host\n")); e != nil {
		t.Fatal(e)
	}
	if e = writePrivate(filepath.Join(d, "host-v1.sqlite"), nil); e != nil {
		t.Fatal(e)
	}
	if e = ownHostProfile(func(*App) error { return nil }); e != errHostStore {
		t.Fatal("lost identity", e)
	}
	if _, e = os.Lstat(filepath.Join(d, "identity.bin")); !os.IsNotExist(e) {
		t.Fatal("wrote new identity")
	}
}
