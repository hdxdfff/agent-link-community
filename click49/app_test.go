package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func actor(t *testing.T) *App {
	t.Helper()
	a, e := load(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	return a
}
func TestIdentityRestartAndForgedCard(t *testing.T) {
	a, b := actor(t), actor(t)
	k, e := identity(a.dir)
	if e != nil || k.card != a.keys.card {
		t.Fatal("identity drift")
	}
	fake := strings.Replace(k.card, k.pub, b.keys.pub, 1)
	if _, _, e := peer(fake); e == nil {
		t.Fatal("forged identity")
	}
	for _, x := range []Input{{Op: "publish", Card: b.keys.card, Kind: "bytes", Limit: 4, Minutes: 15}, {Op: "publish", Card: k.card, Kind: "bytes", Limit: 1, Minutes: 15}, {Op: "publish", Card: fake, Kind: "summary", Limit: 1, Minutes: 15}, {Op: "call", Card: "invalid"}, {Op: "withdraw"}, {Op: "cancel"}} {
		if _, e := a.action(x); e == nil {
			t.Fatal(x.Op)
		}
	}
}
func TestPinnedEncryption(t *testing.T) {
	a, b, c := actor(t).keys, actor(t).keys, actor(t).keys
	_, pk, _ := peer(b.card)
	m, e := a.seal("call", Obj{"service": "A"}, pk, "do not log 明文")
	if e != nil {
		t.Fatal(e)
	}
	if _, e = c.decrypt(m); e == nil {
		t.Fatal("wrong device")
	}
	if s, e := b.decrypt(m); e != nil || s != "do not log 明文" {
		t.Fatal("delivery")
	}
	if valid(m, "call", c.pub) {
		t.Fatal("impersonation")
	}
	m.P["service"] = "B"
	if valid(m, "call", a.pub) {
		t.Fatal("tampering")
	}
	if _, e = b.decrypt(m); e == nil {
		t.Fatal("context swap")
	}
	m.P["text"] = "plaintext"
	if _, e = b.decrypt(m); e == nil {
		t.Fatal("downgrade")
	}
	if _, e = a.seal("call", Obj{}, pk, strings.Repeat("文", 467)); e == nil {
		t.Fatal("byte bound")
	}
}
func TestProofAndDisk(t *testing.T) {
	app := actor(t)
	a, b := app.keys, actor(t).keys
	_, pk, _ := peer(b.card)
	_, mine, _ := peer(a.card)
	r := new(Record)
	r.Offer = b.sign("publish", Obj{"peer": a.pub, "until": timestamp() + 90})
	sid := ref(r.Offer)
	r.Call, _ = a.seal("call", Obj{"service": sid}, pk, "input-privacy")
	j := ref(r.Call)
	r.Claim = b.sign("claim", Obj{"job": j})
	r.Answer, _ = b.seal("answer", Obj{"job": j, "claim": ref(r.Claim)}, mine, "output-privacy")
	r.Confirm = a.sign("confirm", Obj{"job": j, "answer": ref(r.Answer), "decision": "accept"})
	if !verified(r, sid, b.pub, a.pub, 5) {
		t.Fatal("chain")
	}
	app.Out = Request{ID: sid, Job: j, Card: b.card, Done: true, Receipt: r}
	app.result = "output-privacy"
	app.Host = Grant{Seen: map[string]bool{j: true}, Stopped: true}
	if app.save() != nil {
		t.Fatal("save")
	}
	raw, _ := os.ReadFile(filepath.Join(app.dir, "state.json"))
	if bytes.Contains(raw, []byte("privacy")) || !json.Valid(raw) {
		t.Fatal("plaintext on disk")
	}
	next, e := load(app.dir)
	if e != nil || next.result != app.result || !next.Host.Seen[j] || !next.Host.Stopped {
		t.Fatal("state")
	}
	next.tick()
	r.Confirm = a.sign("confirm", Obj{"job": j, "answer": ref(r.Call), "decision": "accept"})
	if verified(r, sid, b.pub, a.pub, 5) {
		t.Fatal("substitution")
	}
}
func TestLocalOrigin(t *testing.T) {
	const addr = "127.0.0.1:23919"
	k := random(32)
	h := handler(addr, k, actor(t), make(chan struct{}, 1))
	for _, v := range [][3]string{{addr, addr, ""}, {addr, "bad.example", k}, {"bad.example", addr, k}, {addr, addr, k}} {
		req := httptest.NewRequest("POST", "http://"+v[0]+"/local", strings.NewReader(`{"op":"state"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Local", v[2])
		req.Header.Set("Origin", "http://"+v[1])
		w := httptest.NewRecorder()
		h.ServeHTTP(w, req)
		if (w.Code == 200) != (v == [3]string{addr, addr, k}) {
			t.Fatal(w.Code)
		}
	}
}
