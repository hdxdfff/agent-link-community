package main

import (
	"os"
	"testing"
)

func TestInvite25(t *testing.T) {
	a := testResident(t)
	for _, v := range []hostCall{{Op: "invite25", Scope: "issue", Program: "sdk"}, {Op: "invite25", Scope: "lookup", ID: "000"}, {Op: "invite25", Scope: "lookup", ID: "1234567890 "}, {Op: "invite25", Scope: "other"}} {
		if _, e := a.dispatch(t.Context(), v); e == nil {
			t.Fatal("invalid code request")
		}
	}
	if os.Getenv("LINK25_LIVE") != "1" {
		return
	}
	b := testResident(t)
	issued, e := a.dispatch(t.Context(), hostCall{Op: "invite25", Scope: "issue"})
	if e != nil {
		t.Fatal(e)
	}
	q := hostCall{Op: "invite25", Scope: "lookup", ID: str(issued, "code")}
	resolved, e := b.dispatch(t.Context(), q)
	if e != nil || resolved["address"] != "@"+a.app.Name {
		t.Fatal("resolve", e)
	}
	if _, e = b.dispatch(t.Context(), q); e == nil {
		t.Fatal("reused code")
	}
	if peers, e := b.contacts(); e != nil || len(peers) != 0 {
		t.Fatal("unexpected pair")
	}
	t.Log("LINK25 public one-time lookup verified, replay denied, no automatic pairing")
}
