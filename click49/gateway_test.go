package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func delegated(t *testing.T) *App {
	a := actor(t)
	a.port = 31662
	a.Name = "alice"
	a.Host = Grant{Epoch: random(32) + "." + random(32), Kind: "agent", Engine: "sdk", ID: random(32), Card: actor(t).keys.card, Until: timestamp() + 90, Left: 1, Seen: map[string]bool{}}
	if e := a.openSession(); e != nil {
		t.Fatal(e)
	}
	return a
}
func requestStatus(a *App, token, origin, path, op string) int {
	const addr = "127.0.0.1:31662"
	h := handler(addr, random(32), a, make(chan struct{}, 1))
	req := httptest.NewRequest("POST", "http://"+addr+path, strings.NewReader(op))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w.Code
}
func TestGatewayDeniesOtherCapabilities(t *testing.T) {
	a := delegated(t)
	token := a.session.token
	for _, op := range []string{"state", "sync", "history", "list", "invite", "recover", "withdraw", "call", "publish", "quit", ""} {
		body, _ := json.Marshal(Obj{"op": op})
		if requestStatus(a, token, "", "/v1/agent", string(body)) != 400 || requestStatus(a, token, "http://127.0.0.1:31662", "/local", string(body)) != 403 {
			t.Fatalf("unexpected permission %s", op)
		}
	}
	if requestStatus(a, random(32), "", "/v1/agent", `{"op":"next"}`) != 403 {
		t.Fatal("unknown token")
	}
	if requestStatus(a, token, "http://127.0.0.1:31662", "/v1/agent", `{"op":"next"}`) != 403 {
		t.Fatal("browser origin")
	}
	a.Host.Until = timestamp()
	if requestStatus(a, token, "", "/v1/agent", `{"op":"next"}`) != 403 {
		t.Fatal("expired")
	}
	a.Host.Until += 20
	a.Host.Stopped = true
	if requestStatus(a, token, "", "/v1/agent", `{"op":"next"}`) != 403 {
		t.Fatal("revoked")
	}
}
func TestGatewayDoesNotPersistSecretsOrResume(t *testing.T) {
	a := delegated(t)
	if e := a.save(); e != nil {
		t.Fatal(e)
	}
	b, _ := os.ReadFile(filepath.Join(a.dir, "state.json"))
	if bytes.Contains(b, []byte(a.session.token)) {
		t.Fatal("token persisted in state")
	}
	path := filepath.Join(a.dir, "service52.json")
	info, e := os.Lstat(path)
	if e != nil || runtime.GOOS != "windows" && info.Mode().Perm() != 0600 {
		t.Fatal("descriptor permissions")
	}
	again, e := load(a.dir)
	if e != nil || !again.Host.Stopped || again.session != nil {
		t.Fatal("resumed after restart")
	}
	if _, e := os.Lstat(path); !os.IsNotExist(e) {
		t.Fatal("stale descriptor")
	}
}
func TestGatewayRefusesAmbiguousJobsAndDisallowsReplay(t *testing.T) {
	a := delegated(t)
	job := random(32)
	a.session.current = &localJob{job: job, until: timestamp() + 30}
	if n, _ := a.dispatch(serviceInput{Op: "next"}); n != http.StatusConflict {
		t.Fatal("duplicate claim")
	}
	if n, _ := a.dispatch(serviceInput{Op: "answer", Job: random(32), Text: "x"}); n != http.StatusConflict {
		t.Fatal("wrong job")
	}
	if n, _ := a.dispatch(serviceInput{Op: "answer", Job: job, Text: strings.Repeat("星", 467)}); n != 400 {
		t.Fatal("length")
	}
	a.session.current.until = timestamp() - 1
	a.Host.Left = 0
	if n, _ := a.dispatch(serviceInput{Op: "next"}); n != 410 {
		t.Fatal("quota")
	}
	a.clearSession()
}
func TestGatewayCannotBeListedOrSharedBroadly(t *testing.T) {
	a := delegated(t)
	for _, x := range []Input{{Listed: 1, Kind: "agent", Minutes: 15, Limit: 1}, {Kind: "agent", Minutes: 1440, Limit: 1}, {Kind: "agent", Minutes: 15, Limit: 10}, {Kind: "summary", Minutes: 15, Limit: 1}} {
		x.Op = "publish"
		x.Engine = "sdk"
		x.Epoch = a.Host.Epoch
		x.Card = a.Host.Card
		if _, e := a.action(x); e != errProof {
			t.Fatal("grant must be scoped")
		}
	}
}
