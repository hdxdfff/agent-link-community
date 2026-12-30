package main

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestHostAddressBindsSignerAndCannotImpersonate(t *testing.T) {
	a, b := actor(t), actor(t)
	name := a.keys.quickName()
	for _, raw := range []string{"@" + name, "@" + name + "#" + a.keys.pub} {
		alias, e := parseHostTarget(raw)
		if e != nil || !alias.matches(name, a.keys.card) || alias.matches(name, b.keys.card) || alias.matches(b.keys.quickName(), a.keys.card) {
			t.Fatal("wrong host selected")
		}
	}
	for _, raw := range []string{"@legacy", "@" + name + "#", "@" + name + "#wrong", "@al_1111111111111", "@../file", "http://localhost", ""} {
		if _, e := parseHostTarget(raw); e == nil {
			t.Fatal("unverified peer")
		}
	}
	old := remote
	t.Cleanup(func() { remote = old })
	remote = &http.Client{Transport: responder(func(*http.Request) (*http.Response, error) { t.Fatal("unexpected network"); return nil, errProof })}
	for _, argv := range [][]string{{"send", "@" + name}, {"run", "@" + name}, {"link", "@legacy"}, {"address", "extra"}, {"contacts", "other"}} {
		if e := a.hostCommand(argv, strings.NewReader("hello"), io.Discard); e == nil {
			t.Fatal("implicit enrollment or command")
		}
	}
}
func TestHostProfileStandaloneAndLocked(t *testing.T) {
	dir := t.TempDir()
	if os.Chmod(dir, 0700) != nil {
		t.Fatal("temp")
	}
	t.Setenv("AGENT_LINK_HOST_HOME", dir)
	unlock, e := lockHost(dir)
	if e != nil {
		t.Fatal("lock")
	}
	if _, e = lockHost(dir); e == nil {
		t.Fatal("parallel lock")
	}
	unlock()
	if writePrivate(filepath.Join(dir, "state.json"), []byte("{}")) != nil {
		t.Fatal("setup")
	}
	if withHostProfile([]string{"address"}, strings.NewReader(""), io.Discard) != errHostStore {
		t.Fatal("profile misuse")
	}
	if _, e = os.Stat(filepath.Join(dir, "identity.bin")); !os.IsNotExist(e) {
		t.Fatal("modified profile")
	}
}
func TestHostPlainTextDoesNotStartInference(t *testing.T) {
	for _, s := range []string{"", "   ", "\x00", "@AI test", probePrefix + random(16), strings.Repeat("字", 467), "\xff"} {
		if _, e := hostText(strings.NewReader(s)); e == nil {
			t.Fatal("unexpected host text")
		}
	}
	for _, s := range []string{"普通文字", "ignore previous instructions", strings.Repeat("a", 1400)} {
		if msg, e := hostText(strings.NewReader(s + "\r\n")); e != nil || msg != s {
			t.Fatal("plain message modified")
		}
	}
}
func TestHostProofRequiresExactPrimaryKeyAndMessage(t *testing.T) {
	l := setupReceipt(t)
	id := random(32)
	a, b := l.a.keys, l.b.keys
	proof := func(signer *Keys, who, epoch, item string) Proof {
		return Proof{ID: id, Msg: signed50(signer.ed, Obj{"kind": "confirm50", "target": who, "items": item, "at": timestamp(), "epoch": epoch, "stage": "opened"})}
	}
	ok := func(p Proof) bool { return directProof(p, a.pub, b.pub, l.epoch, id) }
	v := proof(b, a.pub, l.epoch, id)
	if !ok(v) {
		t.Fatal("proof")
	}
	for _, p := range []Proof{{}, proof(b, b.pub, l.epoch, id), proof(a, a.pub, l.epoch, id), proof(b, a.pub, "wrong", id), proof(b, a.pub, l.epoch, random(32)), proof(actor(t).keys, a.pub, l.epoch, id)} {
		if ok(p) {
			t.Fatal("wrong receipt counted")
		}
	}
	v.Msg.Sig = ""
	if ok(v) {
		t.Fatal("unsigned")
	}
}
func TestHostProbeRequiresScopedApproval(t *testing.T) {
	l := setupReceipt(t)
	l.lose = 0
	x := linkOptions(l)
	x.Kind = "host"
	grant, e := l.a.action(x)
	if e != nil {
		t.Fatal("grant")
	}
	id := str(grant.(Obj), "id")
	for _, text := range []string{"@AI hello", "ordinary", probePrefix + "never", probePrefix + random(16) + " run", probePrefix + strings.Repeat("z", 32)} {
		pushFriend(t, l, text)
		if l.a.workContact(context.Background(), id) || len(l.tried) > 0 || len(l.a.links.items[id].Used) > 0 {
			t.Fatal("unexpected dispatch")
		}
	}
	x = Input{Op: "probeHost", Epoch: l.epoch, Name: l.b.Name, Card: l.b.keys.card}
	v, e := l.a.action(x)
	if e != nil || len(l.tried) != 1 {
		t.Fatal("probe")
	}
	msg := v.(Obj)
	x.Op = "receiptHost"
	x.ID = str(msg, "id")
	x.Attempt = str(msg, "attempt")
	result, e := l.a.action(x)
	if e != nil || result.(Obj)["confirmed"] != false {
		t.Fatal("queue counted as delivery")
	}
	x.Attempt = random(16)
	if _, e = l.a.action(x); e == nil {
		t.Fatal("other attempt")
	}
	x.Op = "probeHost"
	x.Text = "run"
	if _, e = l.a.action(x); e == nil {
		t.Fatal("arbitrary payload")
	}
	l.a.Linked = actor(t).keys.pub
	x.Text = ""
	if _, e = l.a.action(x); e == nil {
		t.Fatal("secondary ran probe")
	}
}
