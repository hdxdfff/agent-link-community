package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestPrivateInvitationWindow(t *testing.T) {
	a := actor(t)
	a.Name = "alice"
	response := `{"people":[],"invitationWindow":{"limit":20,"remaining":0,"observedAt":1800000000,"resetAt":1800086401}}`
	old := remote
	t.Cleanup(func() { remote = old })
	calls := 0
	remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
		calls++
		var body struct{ Msg Signed }
		d := json.NewDecoder(r.Body)
		d.UseNumber()
		if r.URL.Path != "/v1/list" || d.Decode(&body) != nil || !valid50(body.Msg, "list", a.keys.pub) || body.Msg.P["name"] != a.Name || body.Msg.P["target"] != nil {
			t.Fatal("must query only the active account")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(response))}, nil
	})}
	x := Input{Op: "invitationWindow", Name: "other", Card: "untrusted"}
	v, e := a.action(x)
	b, _ := json.Marshal(v)
	if e != nil || string(b) != `{"limit":20,"remaining":0,"observedAt":1800000000,"resetAt":1800086401}` || calls != 1 {
		t.Fatal("expected only the caller's budget")
	}
	for _, bad := range []string{
		`null`, `{}`, `"wrong type"`,
		`{"limit":20,"remaining":21,"resetAt":0,"observedAt":1}`,
		`{"limit":20,"remaining":0,"resetAt":0,"observedAt":1}`,
		`{"limit":20,"resetAt":10,"observedAt":1}`,
		`{"limit":20,"remaining":-1,"resetAt":10,"observedAt":1}`,
		`{"limit":20,"remaining":0,"resetAt":86403,"observedAt":1}`,
		`{"limit":20,"remaining":0,"resetAt":1,"observedAt":1}`,
		`{"limit":20,"remaining":20,"resetAt":11,"observedAt":1}`,
	} {
		response = `{"people":[],"invitationWindow":` + bad + "}"
		if _, e := a.action(x); e == nil {
			t.Fatal("untrusted budget")
		}
		if _, e := a.action(Input{Op: "list"}); e != nil {
			t.Fatal("optional metadata must not block contacts")
		}
	}
	response = `{"people":[]}`
	if _, e := a.action(x); e == nil {
		t.Fatal("old server cannot promise capacity")
	}
	if _, e := a.action(Input{Op: "list"}); e != nil {
		t.Fatal("old server")
	}
	response = `{"people":[],"invitationWindow":{"limit":20,"remaining":20,"resetAt":0,"observedAt":1800000000}}`
	if _, e := a.action(x); e != nil {
		t.Fatal("unused window")
	}
	count := calls
	a.Linked = "secondary"
	if _, e := a.action(x); e == nil || calls != count {
		t.Fatal("companion device must not query the primary account")
	}
	a.Linked = ""
	a.Name = ""
	if _, e := a.action(x); e == nil || calls != count {
		t.Fatal("anonymous local request")
	}
}

func TestInvitationWindowRetryClassification(t *testing.T) {
	a := actor(t)
	old := remote
	t.Cleanup(func() { remote = old })
	for _, v := range []struct {
		op, limit, delay string
		classified       bool
	}{
		{"invite", "invitation", "1", true},
		{"invite", "invitation", "86401", true},
		{"invite", "invitation", "86402", false},
		{"invite", "invitation", "0", false},
		{"invite", "invitation", "01", false},
		{"invite", "invitation", "+4", false},
		{"invite", "invitation", "10, 45", false},
		{"invite", "invitation", "user-controlled", false},
		{"list", "invitation", "120", false},
		{"invite", "", "120", false},
		{"invite", "other", "120", false},
		{"invite", "invitation", "", false},
	} {
		h := http.Header{}
		h.Set("AgentLink-Limit", v.limit)
		h.Set("Retry-After", v.delay)
		remote = &http.Client{Transport: responder(func(*http.Request) (*http.Response, error) {
			return &http.Response{StatusCode: 429, Header: h, Body: io.NopCloser(strings.NewReader("unsafe"))}, nil
		})}
		_, e := a.keys.postName(v.op, Obj{})
		if !errors.Is(e, errNameRate) || strings.Contains(e.Error(), "unsafe") || strings.Contains(e.Error(), "user-controlled") || strings.Contains(e.Error(), "好友申请") != v.classified {
			t.Fatalf("wrong retry class for %q", v.delay)
		}
		h.Add("Retry-After", "3")
		if _, e = a.keys.postName(v.op, Obj{}); e != errNameRate {
			t.Fatal("ambiguous headers")
		}
	}
}
