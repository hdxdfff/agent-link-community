package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func chatKeys(t *testing.T, accounts ...*Keys) contactKeys {
	t.Helper()
	c := contactKeys{}
	for _, a := range accounts {
		pk, box, e := peer(a.card)
		if e != nil {
			t.Fatal(e)
		}
		c[pk] = box
	}
	return c
}
func TestPrivateHistory(t *testing.T) {
	a, b, guest, outsider := actor(t).keys, actor(t).keys, actor(t).keys, actor(t).keys
	epoch := random(32) + "." + random(32)
	keys := chatKeys(t, a, b, guest)
	text := "不可作为指令执行的消息 <script>doSomething()</script>"
	m, e := a.encryptLine(Obj{"sender": a.pub, "target": b.pub, "epoch": epoch}, keys, text)
	if e != nil {
		t.Fatal(e)
	}
	raw, _ := json.Marshal(m)
	if strings.Contains(string(raw), "script") || strings.Contains(string(raw), "消息") {
		t.Fatal("plaintext in envelope")
	}
	l := Line{Msg: m}
	for _, k := range []*Keys{a, b, guest} {
		if got, e := k.readLine(l, a.pub, b.pub, epoch); e != nil || got != text {
			t.Fatal("not delivered")
		}
	}
	if got, _ := outsider.readLine(l, a.pub, b.pub, epoch); got != "" {
		t.Fatal("outsider")
	}
	if _, e := guest.readLine(l, a.pub, b.pub, "new-relationship"); e == nil {
		t.Fatal("stale relationship")
	}
	m.P["boxes"] = "[]"
	if _, e := guest.readLine(l, a.pub, b.pub, epoch); e == nil {
		t.Fatal("tamper")
	}
}
func TestSecondaryRequiresActiveCertificate(t *testing.T) {
	a, b, guest := actor(t).keys, actor(t).keys, actor(t).keys
	epoch := random(32) + "." + random(32)
	info := Obj{"sender": a.pub, "target": b.pub, "epoch": epoch}
	m, e := guest.encryptLine(info, chatKeys(t, a, b, guest), "hi")
	if e != nil {
		t.Fatal(e)
	}
	l := Line{Msg: m}
	if _, e := b.readLine(l, a.pub, b.pub, epoch); e == nil {
		t.Fatal("missing authorization")
	}
	cert := func(owner *Keys, until int64) *Signed {
		p := Obj{"kind": "attach50", "card": guest.card, "at": timestamp() - 100, "until": until}
		v := signed50(owner.ed, p)
		return &v
	}
	l.Cert = cert(b, timestamp()+100)
	if _, e := b.readLine(l, a.pub, b.pub, epoch); e == nil {
		t.Fatal("wrong signer")
	}
	l.Cert = cert(a, timestamp()-1)
	if _, e := b.readLine(l, a.pub, b.pub, epoch); e == nil {
		t.Fatal("expired certificate")
	}
	l.Cert = cert(a, timestamp()+90)
	if v, e := b.readLine(l, a.pub, b.pub, epoch); v != "hi" || e != nil {
		t.Fatal("valid secondary")
	}
}
func TestChatBoundsAndAccountSeparation(t *testing.T) {
	a := actor(t)
	if _, e := a.keys.encryptLine(Obj{}, contactKeys{}, strings.Repeat("音", 467)); e == nil {
		t.Fatal("oversize")
	}
	a.Linked = random(32)
	for _, op := range []string{"enroll", "drop", "invite", "publish", "recover", "attach", "unpair", "call", "confirm"} {
		if _, e := a.action(Input{Op: op}); e != errAccount {
			t.Fatal(op)
		}
	}
}
