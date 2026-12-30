package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func callOnce(t *testing.T, input string, args ...string) (Obj, error) {
	t.Helper()
	var b bytes.Buffer
	e := runHostCLI(append([]string{"once"}, args...), strings.NewReader(input), &b)
	if e != nil {
		if b.Len() != 0 {
			t.Fatal("error leaked partial output")
		}
		return nil, e
	}
	var v Obj
	if e := json.Unmarshal(b.Bytes(), &v); e != nil {
		t.Fatal(e)
	}
	return v, nil
}

func testOnceProfile(t *testing.T) (string, *App) {
	t.Helper()
	d := filepath.Join(t.TempDir(), "foreground")
	t.Setenv("AGENT_LINK_HOST_HOME", d)
	if _, e := callOnce(t, "", "status"); !errors.Is(e, errHostInitFirst) {
		t.Fatal("unexpected enrollment", e)
	}
	if _, e := os.Stat(d); !os.IsNotExist(e) {
		t.Fatal("created identity on read")
	}
	var app *App
	if e := ownHostProfile(func(a *App) error { app = a; return nil }); e != nil {
		t.Fatal(e)
	}
	calls := instantFixture(t, app, "")
	var fp string
	for _, op := range []string{"init", "status", "init", "address"} {
		r, e := callOnce(t, "", op)
		if e != nil || r["mode"] != "once" || r["address"] != "@"+app.keys.quickName() || r["relay_online"] != false || !digestLink(str(r, "fingerprint")) || *calls != 1 {
			t.Fatal(op, e, "activation", *calls)
		}
		if fp != "" && str(r, "fingerprint") != fp {
			t.Fatal("fingerprint changed")
		}
		fp = str(r, "fingerprint")
	}
	return d, app
}

func TestHostOnceExclusiveNoListener(t *testing.T) {
	d, _ := testOnceProfile(t)
	for _, op := range []string{"serve", "start", "stop", "open", "test", "once", "addressBackup", ""} {
		if _, e := callOnce(t, "", op); !errors.Is(e, errHostSyntax) {
			t.Fatal(op, e)
		}
	}
	for _, op := range []string{"init", "sync", "serve", "start", "allow", "pair", "accept", "stop", "audit", "grants", "status", "history"} {
		b, _ := json.Marshal(hostCall{Op: op, Program: "mcp"})
		if _, e := callOnce(t, string(b), "rpc"); e != errHostDenied {
			t.Fatal("RPC changed mode", op, e)
		}
	}
	for _, p := range []string{"host.session", "host.sock"} {
		if _, e := os.Lstat(filepath.Join(d, p)); !os.IsNotExist(e) {
			t.Fatal(p, "listener state exists")
		}
	}
	unlock, e := lockHost(d)
	if e != nil {
		t.Fatal(e)
	}
	_, e = callOnce(t, "", "status")
	unlock()
	if !errors.Is(e, errHostStore) {
		t.Fatal("multiple writers", e)
	}
	if _, e = callOnce(t, "", "status"); e != nil {
		t.Fatal("OS lock did not release", e)
	}
}

func TestHostOnceDurableQueueAndLeases(t *testing.T) {
	_, _ = testOnceProfile(t)
	var peer string
	if e := ownHostProfile(func(a *App) error {
		s, e := openHostService(a)
		if e != nil {
			return e
		}
		defer s.db.Close()
		peer = "@" + hostPairFixture(t, s).c.Name
		return nil
	}); e != nil {
		t.Fatal(e)
	}
	req := textCall("offline message")
	req.Program = "mcp"
	req.Peer = peer
	b, _ := json.Marshal(req)
	if _, e := callOnce(t, string(b), "rpc"); e != errHostDenied {
		t.Fatal("ungranted", e)
	}
	allow, e := callOnce(t, "", "allow", peer, "mcp.write", "1", "1")
	if e != nil {
		t.Fatal(e)
	}
	sent, e := callOnce(t, string(b), "rpc")
	if e != nil || sent["status"] != "local_pending" {
		t.Fatal("post", e)
	}
	again, e := callOnce(t, string(b), "rpc")
	if e != nil || again["duplicate"] != true || again["id"] != sent["id"] {
		t.Fatal("duplicate", e)
	}
	if _, e = callOnce(t, "", "revoke", str(allow, "grant")); e != nil {
		t.Fatal(e)
	}
	if _, e := callOnce(t, string(b), "rpc"); e != errHostDenied {
		t.Fatal("revoked retry", e)
	}
	d, e := callOnce(t, "", "delivery", str(sent, "id"))
	if e != nil || d["delivery"].(map[string]any)["status"] != "cancelled" {
		t.Fatal(e)
	}
	q, e := callOnce(t, "", "send", peer, "durable")
	if e != nil || q["requires_sync"] != true {
		t.Fatal("send silently claimed delivery", e)
	}
	remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
		defer r.Body.Close()
		if r.URL.String() != directory+"/v1/list" {
			t.Fatal("unexpected endpoint", r.URL.Path)
		}
		return nil, io.ErrUnexpectedEOF
	})}
	if _, e = callOnce(t, "", "sync", peer); e != errChatNetwork {
		t.Fatal("missing network", e)
	}
	pending, e := callOnce(t, "", "status")
	if e != nil || pending["pending"] != float64(1) {
		t.Fatal("lost pending", e)
	}
	cancelled, e := callOnce(t, "", "cancel", str(q, "id"))
	if e != nil || cancelled["cancelled"] != str(q, "id") {
		t.Fatal("cancel", e)
	}
}

func TestHostOnceSyncDoesNotImplyLive(t *testing.T) {
	_, _ = testOnceProfile(t)
	remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
		defer r.Body.Close()
		if r.URL.String() != directory+"/v1/list" {
			t.Fatal("unexpected remote operation")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("{}"))}, nil
	})}
	v, e := callOnce(t, "", "sync")
	if e != nil || v["sync_completed"] != true || v["relay_online"] != false || v["mode"] != "once" {
		t.Fatal("wrong state", e)
	}
	if _, e = callOnce(t, "", "sync", "@invalid"); e != errHostAddress {
		t.Fatal(e)
	}
	if _, e = callOnce(t, "", "sync", "@al_"+strings.Repeat("c", 13)); e != errHostPeer {
		t.Fatal("unpaired", e)
	}
}
