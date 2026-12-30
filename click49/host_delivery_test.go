package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"
)

func TestResidentRelayWindowReservesCapacityForReplies(t *testing.T) {
	f := hostPairFixture(t, testResident(t))
	var first string
	for i := 0; i < hostRelayWindow; i++ {
		if _, e := f.dispatch(textCall("queued")); e != nil {
			t.Fatal(e)
		}
		d := f.prepare(t)
		if i == 0 {
			first = d.wire
		}
		if e := f.s.transaction(func(tx *sql.Tx) error { return advanceHost(tx, f.c, d.wire, "relay_saved") }); e != nil {
			t.Fatal(e)
		}
	}
	v, e := f.dispatch(textCall("must not discard the oldest"))
	if e != nil {
		t.Fatal(e)
	}
	d := f.prepare(t)
	if d.id != "" || f.status(t, str(v, "id")) != "local_pending" {
		t.Fatal("advanced despite backlog")
	}
	status, e := f.s.status()
	if e != nil || status["held"] != 1 {
		t.Fatal(e)
	}
	if e = f.s.transaction(func(tx *sql.Tx) error { return advanceHost(tx, f.c, first, "device_received") }); e != nil {
		t.Fatal(e)
	}
	d = f.prepare(t)
	if d.id != str(v, "id") || d.wire == "" {
		t.Fatal("failed to resume")
	}
	if e = f.s.expireMessages(timestamp() + hostRetention + 10); e != nil {
		t.Fatal(e)
	}
	var n int
	if e = f.s.db.QueryRow("SELECT count(*) FROM messages WHERE stage='receipt_timeout'").Scan(&n); e != nil || n != hostRelayWindow-1 {
		t.Fatal(e, n)
	}
	if f.status(t, d.id) != "unconfirmed" {
		t.Fatal("timeout inferred something not observed")
	}
}
func TestResidentOfflineExpiryWithoutRelay(t *testing.T) {
	f := hostPairFixture(t, testResident(t))
	f.lease(t, "write", 2)
	c := textCall("short grant")
	c.Program = "python"
	v, e := f.dispatch(c)
	if e != nil {
		t.Fatal(e)
	}
	other, e := f.dispatch(textCall("owner message"))
	if e != nil {
		t.Fatal(e)
	}
	if e = f.s.expireMessages(timestamp() + 61); e != nil {
		t.Fatal(e)
	}
	if f.status(t, str(v, "id")) != "cancelled" || f.status(t, str(other, "id")) != "local_pending" {
		t.Fatal("wrong expiry class")
	}
	if e = f.s.expireMessages(timestamp() + hostRetention + 1); e != nil {
		t.Fatal(e)
	}
	if f.status(t, str(other, "id")) != "expired" {
		t.Fatal("expired owner item")
	}
}
func TestResidentPlanIsFairAndBounded(t *testing.T) {
	s := testResident(t)
	var peers []hostContact
	for i := 0; i < 24; i++ {
		r := hostContact{Name: fmt.Sprintf("peer_%02d", i), State: "connected", Epoch: random(32) + "." + random(32)}
		peers = append(peers, r)
	}
	for _, r := range peers[:2] {
		if _, e := s.db.Exec("INSERT INTO messages(local_id,peer,epoch,dir,kind,body,stage,created,changed) VALUES(?,?,?,'out','text',?,'local_pending',?,?)", random(32), r.Name, r.Epoch, []byte("invalid"), timestamp(), timestamp()); e != nil {
			t.Fatal(e)
		}
	}
	visited := map[string]bool{}
	for i := 0; i < 6; i++ {
		next, e := s.schedule(peers)
		if e != nil || len(next) != 6 {
			t.Fatal(e)
		}
		seen := map[string]bool{}
		for _, r := range next {
			if seen[r.Name] {
				t.Fatal("duplicate turn")
			}
			visited[r.Name] = true
			seen[r.Name] = true
			s.nextPeer = r.Name
		}
	}
	if len(visited) != 24 {
		t.Fatal("starved", len(visited))
	}
	now := timestamp()
	for range 48 {
		if !s.admitPull(now) {
			t.Fatal("early cap")
		}
	}
	if s.admitPull(now) || !s.admitPull(now+61) {
		t.Fatal("budget reset")
	}
}
func TestResidentCapabilityResponsesAreLinkedOnce(t *testing.T) {
	f := hostPairFixture(t, testResident(t))
	accepted := func(stage string, until int64) (string, string) {
		req := hostPacket{Kind: "cap.request", Capability: "git.summary", Resource: "demo", Until: until}
		v, e := f.dispatch(hostCall{Op: "post", Packet: &req})
		if e != nil {
			t.Fatal(e)
		}
		d := f.prepare(t)
		decision := hostPacket{Kind: "cap.decision", Stage: stage, Parent: d.wire}
		line, e := decision.line(timestamp())
		if e != nil {
			t.Fatal(e)
		}
		return str(v, "id"), line
	}
	id, line := accepted("accepted", timestamp()+220)
	dec, e := parseHostLine(line, timestamp())
	if e != nil {
		t.Fatal(e)
	}
	result := hostPacket{Kind: "cap.result", Data: json.RawMessage(`{"status":"reported"}`), Parent: dec.Parent}
	payload, e := result.line(timestamp())
	if e != nil {
		t.Fatal(e)
	}
	ingest := func(b string) int {
		ids, e := f.s.ingest(f.c, f.remote.pub, Page{Lines: []Line{f.makeLine(t, 1, b)}})
		if e != nil {
			t.Fatal(e)
		}
		return len(ids)
	}
	if ingest(payload) != 0 || f.status(t, id) != "sending" {
		t.Fatal("accepted before decision")
	}
	if ingest(line) != 1 || ingest(line) != 0 || f.status(t, id) != "program_processed" {
		t.Fatal("double decision")
	}
	if ingest(payload) != 1 || ingest(payload) != 0 || f.status(t, id) != "operation_completed" {
		t.Fatal("wrong result")
	}
	id, line = accepted("declined", timestamp()+220)
	dec, e = parseHostLine(line, timestamp())
	if e != nil {
		t.Fatal(e)
	}
	result.Parent = dec.Parent
	payload, e = result.line(timestamp())
	if e != nil {
		t.Fatal(e)
	}
	if ingest(line) != 1 || ingest(payload) != 0 || f.status(t, id) != "program_processed" {
		t.Fatal("declined request accepted a result")
	}
}
func TestResidentPolicyCannotUseStaleWindow(t *testing.T) {
	f := hostPairFixture(t, testResident(t))
	apply := func(op string, binding string) error {
		c := hostCall{Op: op, Label: "笔记本", Binding: binding, Scope: "python.write", Count: 1, Minutes: 1}
		if op == "post" {
			c.Packet = &hostPacket{Kind: "text", Text: "old draft"}
		}
		_, e := f.dispatch(c)
		return e
	}
	first := f.c.binding()
	if e := apply("rename", first); e != nil {
		t.Fatal(e)
	}
	r := f.c
	r.Epoch = random(32) + "." + random(32)
	if e := f.s.transaction(func(tx *sql.Tx) error { return f.s.pin(tx, r, true) }); e != nil {
		t.Fatal(e)
	}
	for _, op := range []string{"rename", "allow", "post", "block", "disconnect", "accept", "seen"} {
		if e := apply(op, first); !errors.Is(e, errHostPin) {
			t.Fatal(op, e)
		}
	}
	if title, _, e := f.s.preference(f.s.db, r); e != nil || title != "" {
		t.Fatal("prior label carried over")
	}
	for _, op := range []string{"panel", "seen", "rename", "allow", "audit", "sync", "stop"} {
		if _, e := f.s.dispatch(context.Background(), hostCall{Op: op, Program: "mcp"}); e != errHostDenied {
			t.Fatal("program attempted management", op)
		}
	}
	if e := apply("rename", strings.Repeat("0", 64)); e == nil {
		t.Fatal("binding rejected")
	}
}

func TestResidentTwoPrimaryDevicesOnly(t *testing.T) {
	f := hostPairFixture(t, testResident(t))
	third, e := identity(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	trio := chatKeys(t, f.remote, f.s.app.keys, third)
	for _, pair := range []struct {
		name string
		keys contactKeys
	}{
		{third.quickName(), f.roster}, {f.c.Name, trio},
	} {
		m, e := f.remote.encryptLine(Obj{"name": pair.name, "sender": f.remote.pub, "epoch": f.c.Epoch, "target": f.s.app.keys.pub}, pair.keys, "unsigned association")
		if e != nil {
			t.Fatal(e)
		}
		ids, e := f.s.ingest(f.c, f.remote.pub, Page{Lines: []Line{{Seq: 1, Msg: m}}})
		if e != nil || len(ids) != 0 {
			t.Fatal("unexpected acknowledgement", e)
		}
	}
	if _, e = f.s.ingest(f.c, third.pub, Page{}); e != errHostPin {
		t.Fatal("wrong roster")
	}
	f.lease(t, "write", 1)
	q := textCall("missing request id")
	q.Program = "python"
	q.Ref = ""
	if _, e := f.dispatch(q); e != errHostInput {
		t.Fatal("anonymous retry accepted", e)
	}
}
