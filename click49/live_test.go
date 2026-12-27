package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestSocketBoundaries(t *testing.T) {
	k := actor(t).keys
	for _, tc := range []struct {
		code websocket.StatusCode
		want error
	}{{4003, errDisabled}, {4001, errReplaced}, {1000, errChatNetwork}} {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.RawQuery != "" || r.Header.Get("Origin") != "" {
				t.Error("credential surface")
			}
			h := strings.TrimPrefix(r.Header.Get("Authorization"), "AgentLink ")
			raw, e := enc.DecodeString(h)
			d := json.NewDecoder(strings.NewReader(string(raw)))
			d.UseNumber()
			var v Signed
			if e != nil || d.Decode(&v) != nil || !valid50(v, "live", k.pub) || v.P["name"] != "tulip" {
				t.Error("bad upgrade proof")
			}
			c, e := websocket.Accept(w, r, nil)
			if e != nil {
				t.Error(e)
				return
			}
			for _, event := range []string{"ready", "chat", "receipt"} {
				c.Write(r.Context(), websocket.MessageText, []byte(event))
			}
			c.Close(tc.code, "")
		}))
		var events []string
		ctx, stop := context.WithTimeout(context.Background(), 3*time.Second)
		err := watchStream(ctx, srv.URL, k.liveHeader("tulip"), func(s string) { events = append(events, s) })
		stop()
		srv.Close()
		if err != tc.want || strings.Join(events, "/") != "ready/chat/receipt" {
			t.Fatalf("%v %v", err, events)
		}
	}
}
func TestHintsAreNotChat(t *testing.T) {
	f := newFeed()
	ctx, stop := context.WithTimeout(context.Background(), time.Second)
	defer stop()
	rev := f.wait(ctx, 0)
	f.update("execute")
	f.update("line")
	if f.wait(ctx, 0) != rev {
		t.Fatal("unknown message accepted")
	}
	go f.update("ready")
	next := f.wait(ctx, rev.Version)
	if !next.Online || next.Revoked || next.Contacts != 1 {
		t.Fatal("not ready")
	}
	f.update("chat")
	<-f.alerts
	f.update("receipt")
	if len(f.alerts) > 0 {
		t.Fatal("receipt fired an alert")
	}
	if r := f.wait(ctx, 0); r.Mail != 3 || r.Thread != 3 || r.Contacts != 1 {
		t.Fatal(r)
	}
	f.update("offline")
	lost := f.wait(ctx, 0)
	if lost.Online || lost.Thread != 4 || lost.Mail != 4 {
		t.Fatal("fallback resync missing")
	}
	f.update("offline")
	if f.wait(ctx, 0) != lost {
		t.Fatal("duplicate offline signal")
	}
	f.update("ready")
	r := f.wait(ctx, next.Version)
	if !r.Online || r.Thread != 5 || r.Mail != 5 {
		t.Fatal("reconnect must signal full resync")
	}
	f.update("revoked")
	if r := f.wait(ctx, 0); !r.Revoked || r.Online {
		t.Fatal(r)
	}
}
func TestAcknowledgementScope(t *testing.T) {
	a, b, c := actor(t).keys, actor(t).keys, actor(t).keys
	epoch := random(32) + "." + random(32)
	id := random(32)
	p := Obj{"at": timestamp(), "kind": "confirm50", "target": a.pub, "items": id, "epoch": epoch, "stage": "shown"}
	good := Proof{ID: id, Msg: signed50(b.ed, p)}
	if proofStage(good, a.pub, b.pub, epoch) != "shown" {
		t.Fatal("valid receipt")
	}
	if proofStage(good, a.pub, c.pub, epoch) != "" || proofStage(good, a.pub, b.pub, epoch+"x") != "" {
		t.Fatal("recipient or epoch mismatch")
	}
	good.ID = random(32)
	if proofStage(good, a.pub, b.pub, epoch) != "" {
		t.Fatal("wrong message")
	}
	good.ID = id
	good.Msg.P["stage"] = "opened"
	if proofStage(good, a.pub, b.pub, epoch) != "" {
		t.Fatal("changed receipt")
	}
	good.Msg = signed50(c.ed, p)
	if proofStage(good, a.pub, b.pub, epoch) != "" {
		t.Fatal("unauthorized certificate")
	}
	cert := signed50(b.ed, Obj{"kind": "attach50", "card": c.card, "at": timestamp() - 120, "until": timestamp() + 100})
	good.Cert = &cert
	if proofStage(good, a.pub, b.pub, epoch) != "opened" {
		t.Fatal("valid device signature")
	}
}
func TestReadCursorPrivateAndDurable(t *testing.T) {
	a, b := actor(t), actor(t)
	a.Name = "vigor"
	if a.Prefs.ReadReceipts || a.Prefs.Alerts {
		t.Fatal("opt-in required")
	}
	x := Input{Op: "shown", Epoch: random(32) + "." + random(32), Card: b.keys.card, Items: []string{random(32)}}
	if _, e := a.action(x); e != errProof {
		t.Fatal("receipt for unseen line")
	}
	a.observe(x.Items[0], x, Line{Seq: 42, Msg: Signed{P: Obj{"at": timestamp()}}})
	if _, e := a.action(x); e != nil {
		t.Fatal("offline local read", e)
	}
	next, e := load(a.dir)
	if e != nil || next.Read[x.Epoch] != 42 {
		t.Fatal("lost local read")
	}
	if _, e := next.action(x); e != errProof {
		t.Fatal("observed plaintext metadata must not persist")
	}
	x.Epoch = random(32) + "." + random(32)
	if _, e := a.action(x); e != errProof {
		t.Fatal("other epoch")
	}
}
func TestTransientNameFailuresDoNotRevoke(t *testing.T) {
	old := remote
	defer func() { remote = old }()
	k := actor(t).keys
	for _, tc := range []struct {
		code int
		want error
	}{{408, errChatNetwork}, {500, errChatNetwork}, {503, errChatNetwork}, {403, errAccount}} {
		remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: tc.code, Body: io.NopCloser(strings.NewReader("{}"))}, nil
		})}
		if _, got := k.postName("inbox", Obj{}); got != tc.want {
			t.Fatalf("status %d: %v", tc.code, got)
		}
	}
}
func TestAbortedPublication(t *testing.T) {
	old := remote
	defer func() { remote = old }()
	for _, ok := range []bool{false, true} {
		a := actor(t)
		a.Host = Grant{ID: random(32), Until: timestamp() + 400, Epoch: "expired", Engine: "sdk", Kind: "agent"}
		a.port = 45923
		if e := a.openSession(); e != nil {
			t.Fatal(e)
		}
		remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
			if !strings.HasSuffix(r.URL.Path, "/withdraw") {
				t.Fatal("unexpected operation")
			}
			status := 503
			if ok {
				status = 200
			}
			return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(`{"withdrawn":true}`))}, nil
		})}
		a.abortPublish("stop")
		if a.session != nil || (a.Host.ID == "") != ok || (!ok && !a.Host.Stopped) {
			t.Fatal("failed publication still active or cannot withdraw")
		}
	}
}
