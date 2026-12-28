package main

import (
	"errors"
	"net/http"
	"strings"
	"testing"
)

// The callback can run in the same second as the previous good observation.
// Do not advance the background monitor before these calls.
func TestActiveBeforeNextStep(t *testing.T) {
	for _, style := range []string{"single", "session"} {
		for _, changed := range []string{"caller", "contact", "offline", "unreadable", "delayed-stop", "job-expires"} {
			t.Run(style+"/"+changed, func(t *testing.T) {
				x := newListenerLab(t, 1)
				var id string
				if style == "session" {
					id = x.open(1)
					x.next(200, id, 1)
					x.use(200, "start", id)
				} else {
					x.ask(200, "next", nil)
				}
				q := Obj{"job": ref(x.row.Call)}
				if id != "" {
					q["listener"] = id
				}
				x.ask(200, "active", q)
				previous := remote
				s := x.a.session
				j := s.current
				checks := 0
				switch changed {
				case "caller":
					x.stopped = true
				case "contact":
					x.revoked = true
				default:
					remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
						if r.URL.String() == directory+"/v1/pair" {
							checks++
							switch changed {
							case "offline":
								return nil, errors.New("offline")
							case "delayed-stop":
								x.stopped = true
							case "job-expires":
								j.until = timestamp()
							}
						}
						if changed == "unreadable" && strings.HasSuffix(r.URL.Path, "/working") {
							return testReply(Response{State: "claimed", Request: "different"})
						}
						return previous.Transport.RoundTrip(r)
					})}
				}
				x.ask(410, "active", q)
				if s.current != nil || s.listener != nil || x.claims != 1 || x.writes != 0 || x.a.Host.Left != 0 {
					t.Fatal("withdrawn permission was reused or refunded")
				}
				if (changed == "caller" || changed == "delayed-stop") && x.notices != 1 {
					t.Fatal("missing acknowledgement")
				}
				if (changed == "delayed-stop" || changed == "offline" || changed == "job-expires") && checks != 1 {
					t.Fatal("did not check current contact")
				}
				if x.a.session != nil {
					x.ask(409, "active", q)
					q["text"] = "no"
					x.ask(409, "answer", q)
				}
				if x.writes != 0 || x.notices > 1 {
					t.Fatal("duplicate operation")
				}
			})
		}
	}
}

func TestFreshProfileIsLocalAndBound(t *testing.T) {
	x := newListenerLab(t, 1)
	id := x.open(1)
	x.next(200, id, 1)
	x.use(200, "start", id)
	base := remote
	var pairs, claims int
	remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
		switch r.URL.Path {
		case "/v1/pair":
			pairs++
		case "/v1/working":
			claims++
		}
		return base.Transport.RoundTrip(r)
	})}
	profile := x.ask(200, "checks", nil)
	if len(profile) != 1 || profile["active"] != "pair-then-claim/1" {
		t.Fatal("unknown checkpoint mode")
	}
	if got := requestStatus(x.a, random(32), "", "/v1/agent", `{"op":"checks"}`); got != 403 {
		t.Fatal("anonymous profile request")
	}
	for _, q := range []string{`{"op":"checks","text":"yes"}`, `{"op":"checks","job":"a"}`} {
		if _, ok := serviceCommand(strings.NewReader(q)); ok {
			t.Fatal("unexpected input")
		}
	}
	x.ask(200, "status", nil)
	x.use(409, "active", random(32))
	if pairs != 0 || claims != 0 {
		t.Fatal("observation or mismatched session touched a relay")
	}
	for i := 1; i <= 3; i++ {
		permission := x.use(200, "active", id)
		if pairs != i || claims != i || permission["active"] != true || permission["until"] != x.a.session.current.until {
			t.Fatal("cached authorization")
		}
	}
	x.use(200, "answer", id)
	if x.claims != 1 || x.writes != 1 {
		t.Fatal("wrong operation counts")
	}
}
