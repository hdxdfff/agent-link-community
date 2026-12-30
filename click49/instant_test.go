package main

import (
	"bytes"
	"crypto/ed25519"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func instantFixture(t *testing.T, a *App, failure string) *int {
	t.Helper()
	old := remote
	t.Cleanup(func() { remote = old })
	calls := 0
	key := a.keys.pub
	var root string
	remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
		calls++
		defer r.Body.Close()
		if r.URL.String() != directory+"/v1/enroll" || r.Method != "POST" || r.Header.Get("Authorization") != "" || r.Header.Get("Cookie") != "" {
			t.Fatal("unexpected network operation")
		}
		var envelope struct{ Msg, Recovery Signed }
		d := json.NewDecoder(r.Body)
		d.UseNumber()
		d.DisallowUnknownFields()
		if d.Decode(&envelope) != nil || d.Decode(&envelope) != io.EOF {
			t.Fatal("invalid activation envelope")
		}
		e := Entry{envelope.Msg, envelope.Recovery}
		p := e.Msg.P
		if !e.ok() || p["key"] != key || p["name"] != a.keys.quickName() || p["prior"] != "" || p["card"] != a.keys.card || p["code"] != nil {
			t.Fatal("activation is not dual signed or wrong contents")
		}
		if root == "" {
			root = str(p, "root")
		}
		if p["root"] != root || root == key {
			t.Fatal("recovery key drift")
		}
		if failure == "network" && calls == 1 {
			return nil, io.ErrUnexpectedEOF
		}
		if failure == "proof" {
			e.Recovery.Sig = ""
		}
		raw, _ := json.Marshal(Page{Person: Person{Entry: e}})
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(raw))}, nil
	})}
	return &calls
}

func TestInstantNoSignInNoRemoteOnRead(t *testing.T) {
	a, b := actor(t), actor(t)
	name := a.keys.quickName()
	calls := instantFixture(t, a, "")
	if name == b.keys.quickName() || !namePattern.MatchString(name) {
		t.Fatal("address")
	}
	q := Input{Op: "instant", Name: name}
	v, e := a.action(Input{Op: "state"})
	if e != nil || !bytes.Contains(v.(json.RawMessage), []byte(name)) || *calls != 0 || a.Name != "" {
		t.Fatal("read caused enrollment")
	}
	for _, bad := range []Input{
		{Op: "instant", Name: b.keys.quickName()}, {Op: "instant", Code: "injected", Name: name},
		{Op: "addressBackup", Name: name}, {Op: "instant", Name: ""},
	} {
		if _, e := a.action(bad); e == nil || *calls != 0 {
			t.Fatal("invalid caller activated address")
		}
	}
	if _, e := a.action(q); e != nil || *calls != 1 || a.Name != name {
		t.Fatal("first address activation")
	}
	a, e = load(a.dir)
	if e != nil || a.Name != name || a.keys.quickName() != name {
		t.Fatal("address after restart")
	}
	if _, e := a.action(q); e != nil || *calls != 1 {
		t.Fatal("duplicate remote enrollment")
	}
	result, e := a.action(Input{Op: "addressBackup", Name: name})
	if e != nil || *calls != 1 {
		t.Fatal("backup must be offline")
	}
	code := str(result.(Obj), "code")
	seed, e := unpack(code, 32)
	if e != nil || enc.EncodeToString(ed25519.NewKeyFromSeed(seed).Public().(ed25519.PublicKey)) != a.InstantRoot {
		t.Fatal("backup mismatch")
	}
	state, _ := a.action(Input{Op: "state"})
	if bytes.Contains(state.(json.RawMessage), []byte(code)) {
		t.Fatal("secret in state")
	}
	for _, f := range []string{"state.json", "address-recovery.bin"} {
		body, e := os.ReadFile(filepath.Join(a.dir, f))
		if e != nil || bytes.Contains(body, seed) || bytes.Contains(body, []byte(code)) {
			t.Fatal("unsealed recovery")
		}
	}
	a.Linked = b.keys.pub
	for _, op := range []string{"instant", "addressBackup"} {
		if _, e := a.action(Input{Op: op, Name: name}); e == nil {
			t.Fatal("guest owner operation")
		}
	}
}

func TestInstantInterruptedActivationKeepsBinding(t *testing.T) {
	a := actor(t)
	q := Input{Op: "instant", Name: a.keys.quickName()}
	calls := instantFixture(t, a, "network")
	if _, e := a.action(q); e == nil || a.Name != "" || *calls != 1 {
		t.Fatal("uncertain activation reported success")
	}
	b, e := load(a.dir)
	if e != nil {
		t.Fatal("restart")
	}
	if _, e = b.action(q); e != nil || b.Name != q.Name || *calls != 2 {
		t.Fatal("retry did not keep identity")
	}
}

func TestInstantLostStorageAndUntrustedResponses(t *testing.T) {
	for _, mode := range []string{"proof", "no-space", "replaced", "overwritten", "state-write", "existing"} {
		t.Run(mode, func(t *testing.T) {
			a := actor(t)
			calls := instantFixture(t, a, mode)
			path := filepath.Join(a.dir, "address-recovery.bin")
			q := Input{Op: "instant", Name: a.keys.quickName()}
			want := 0
			switch mode {
			case "existing":
				a.Name = "prior_user"
			case "proof":
				want = 1
			case "state-write":
				if os.Mkdir(filepath.Join(a.dir, "state.json"), 0700) != nil {
					t.Fatal("setup")
				}
				want = 1
			case "no-space":
				if os.Mkdir(path, 0700) != nil {
					t.Fatal("setup")
				}
			case "replaced", "overwritten":
				owner := a
				if mode == "replaced" {
					owner = actor(t)
				}
				if _, e := owner.quickSeed(true); e != nil {
					t.Fatal("fixture")
				}
				b, e := os.ReadFile(filepath.Join(owner.dir, "address-recovery.bin"))
				if e != nil {
					t.Fatal("fixture")
				}
				if mode == "overwritten" {
					b[len(b)/2] ^= 1
				}
				if os.WriteFile(path, b, 0600) != nil {
					t.Fatal("fixture")
				}
			}
			prior := a.Name
			if _, e := a.action(q); e == nil || a.Name != prior || *calls != want {
				t.Fatal("unsafe activation")
			}
		})
	}
}

func TestInstantRequiresLocalOwner(t *testing.T) {
	a := actor(t)
	calls := instantFixture(t, a, "")
	const addr = "127.0.0.1:45339"
	h := handler(addr, random(32), a, make(chan struct{}, 1))
	for _, op := range []string{"instant", "addressBackup", "allowContact", "stopContact", "contactLinks"} {
		req := httptest.NewRequest("POST", "http://"+addr+"/local", strings.NewReader("{\"op\":\""+op+"\",\"Name\":\""+a.keys.quickName()+"\"}"))
		req.Header.Set("Origin", "http://"+addr)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if w.Code != 403 || *calls != 0 {
			t.Fatal("local permission boundary")
		}
	}
}
