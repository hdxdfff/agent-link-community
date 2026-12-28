package main

import (
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

// A real signed request on each side, with one deliberately throttled response.
// The mock never contacts a remote service and never replays a failed write.
func holdOperation(op string, hit int, headers http.Header) *int {
	original := remote.Transport
	seen := 0
	remote.Transport = responder(func(req *http.Request) (*http.Response, error) {
		if req.URL.Path == "/v1/"+op {
			seen++
			if seen == hit {
				req.Body.Close()
				return &http.Response{StatusCode: http.StatusTooManyRequests, Header: headers.Clone(), Body: io.NopCloser(strings.NewReader("untrusted response"))}, nil
			}
		}
		return original.RoundTrip(req)
	})
	return &seen
}

func TestListenerRateBeforeClaimKeepsSlot(t *testing.T) {
	for _, op := range []string{"pull", "pair"} {
		t.Run(op, func(t *testing.T) {
			x := newListenerLab(t, 2)
			attempts := holdOperation(op, 1, http.Header{"Retry-After": {"15"}})
			id := x.open(2)
			x.next(429, id, 1)
			x.next(429, id, 1)
			x.next(409, id, 2)
			if *attempts != 1 || x.claims != 0 || len(x.a.Host.Seen) != 0 || x.a.Host.Left != 2 || x.a.session.listener == nil || x.a.session.listener.offered != 0 || x.a.session.current != nil {
				t.Fatal("a refused read must never claim, consume, change slots or release text")
			}
		})
	}
}

func (x *listenerLab) expectStage(stage string, listening bool) int64 {
	x.t.Helper()
	v := x.ask(200, "status", nil)
	n, ok := v["retryAfterSeconds"].(int64)
	if len(v) != 3 || v["stage"] != stage || v["listening"] != listening || !ok || n < 0 || n > 86400 || (n != 0) != (stage == "rate_limited") {
		x.t.Fatal("invalid local observation", stage)
	}
	return n
}

func TestListenerPauseThenFreshRead(t *testing.T) {
	for _, op := range []string{"pull", "pair"} {
		for _, outcome := range []string{"ready", "changed", "replaced", "timeout", "cancelled"} {
			t.Run(op+"-"+outcome, func(t *testing.T) {
				x := newListenerLab(t, 2)
				attempts := holdOperation(op, 1, http.Header{})
				id := x.open(2)
				s := x.a.session
				deadline := s.listener.until
				x.expectStage("waiting", true)
				x.next(429, id, 1)
				if n := x.expectStage("rate_limited", true); n < 58 || n > 60 {
					t.Fatal("wrong default window")
				}
				// The SDK stays present, but another reader cannot take over the slot.
				s.listener.idle = timestamp() + 2
				old := *s.listener
				x.ask(409, "listen", Obj{"grant": x.a.Host.ID, "seconds": 30, "limit": 2})
				x.next(409, random(32), 1)
				x.expectStage("rate_limited", true)
				if *s.listener != old {
					t.Fatal("status or competing reader extended idle")
				}
				x.next(429, id, 1)
				if *attempts != 1 || s.listener.idle <= old.idle || s.listener.until != deadline {
					t.Fatal("invalid keepalive")
				}
				if outcome == "timeout" {
					s.listener.until = timestamp()
					x.expectStage("rate_limited", false)
					x.next(409, id, 1)
					if s.listener != nil || x.claims != 0 || *attempts != 1 {
						t.Fatal("revived expired listener")
					}
					return
				}
				if outcome == "replaced" {
					x.ask(200, "finish", Obj{"listener": id})
					x.expectStage("rate_limited", false)
					before := id
					id = x.open(2)
					x.next(409, before, 1)
					x.next(429, id, 1)
					if *attempts != 1 {
						t.Fatal("replacement bypassed pause")
					}
				}
				s.resumeAt = time.Now().Add(-time.Second)
				s.nextPoll = 0
				switch outcome {
				case "changed":
					x.revoked = true
					x.next(403, id, 1)
					if x.claims != 0 || x.writes != 0 || !x.a.Host.Stopped || x.a.session != nil {
						t.Fatal("relationship was not rechecked")
					}
				case "cancelled":
					// A newly cancelled request disappears from the pending queue.
					x.row = nil
					x.next(200, id, 1)
					if x.claims != 0 || x.writes != 0 || x.a.Host.Left != 2 || s.current != nil {
						t.Fatal("remembered old work across pause")
					}
				default:
					x.message("fresh input")
					if x.next(200, id, 1)["text"] != "fresh input" {
						t.Fatal("stale input")
					}
					x.expectStage("offered", true)
					x.use(200, "start", id)
					x.expectStage("started", true)
					x.use(200, "answer", id)
					x.expectStage("submitted", true)
					x.ask(200, "finish", Obj{"listener": id})
					x.expectStage("submitted", false)
					if x.claims != 1 || x.writes != 1 || x.a.Host.Left != 1 {
						t.Fatal("incorrect charge")
					}
				}
			})
		}
	}
}

func TestListenerPauseNeverAfterClaim(t *testing.T) {
	for _, op := range []string{"claim", "pair", "working"} {
		t.Run(op, func(t *testing.T) {
			x := newListenerLab(t, 2)
			at := 1
			if op == "pair" {
				at = 2
			}
			hits := holdOperation(op, at, http.Header{"Retry-After": {"10"}})
			id := x.open(2)
			x.next(503, id, 1)
			x.expectStage("review", false)
			x.next(409, id, 1)
			if *hits != at || x.a.session.listener != nil || x.a.session.current != nil || x.writes != 0 {
				t.Fatal("write was retried")
			}
		})
	}
}

func TestListenerPauseHint(t *testing.T) {
	now := time.Date(2026, 12, 28, 2, 30, 0, 0, time.UTC)
	for _, tc := range []struct {
		values  []string
		seconds int64
	}{
		{nil, 60}, {[]string{"0"}, 5}, {[]string{"5"}, 5}, {[]string{"86"}, 86}, {[]string{"86400"}, 86400},
		{[]string{now.Add(47 * time.Second).Format(http.TimeFormat)}, 47},
		{[]string{""}, 0}, {[]string{"86401"}, 0}, {[]string{"-1"}, 0}, {[]string{"+4"}, 0}, {[]string{"1, 3"}, 0},
		{[]string{"13", "13"}, 0}, {[]string{"001"}, 0}, {[]string{strings.Repeat("9", 255)}, 0},
		{[]string{now.Add(-time.Minute).Format(http.TimeFormat)}, 0},
	} {
		e := refusedRead(errRelayRate, http.Header{"Retry-After": tc.values}, now)
		delay, ok := beforeClaim(e).(pollPause)
		if tc.seconds == 0 {
			if ok || e != errRelayRate {
				t.Fatal("malformed delay accepted")
			}
			continue
		}
		if !ok || !delay.until.Equal(now.Add(time.Duration(tc.seconds)*time.Second)) {
			t.Fatal("wrong delay")
		}
		s := providerSession{resumeAt: delay.until}
		if s.paused(now.Add(100*time.Millisecond)) != tc.seconds || s.paused(delay.until) != 0 {
			t.Fatal("rounding")
		}
	}
}

func TestListenerStatusIsLocalAndReadOnly(t *testing.T) {
	x := newListenerLab(t, 2)
	x.expectStage("idle", false)
	a := x.a
	const query = `{"op":"status"}`
	const path = "/v1/agent"
	token := a.session.token
	for _, bad := range []string{`{"op":"status","job":""}`, `{"op":"status","slot":1}`, `{"op":"status","op":"next"}`, `{"op":"status"} {}`} {
		if requestStatus(a, token, "", path, bad) != 400 {
			t.Fatal("bad shape")
		}
	}
	id := x.open(2)
	l := *a.session.listener
	for i := 0; i < 4; i++ {
		if requestStatus(a, token, "", path, query) != 200 || requestStatus(a, random(32), "", path, query) != 403 ||
			requestStatus(a, token, "http://127.0.0.1:31662", path, query) != 403 {
			t.Fatal("local authentication")
		}
	}
	if *a.session.listener != l || x.pulls != 0 || x.claims != 0 || a.Host.Left != 2 {
		t.Fatal("status mutated the grant")
	}
	x.next(200, id, 1)
	x.use(200, "start", id)
	x.lostAnswer = true
	x.use(503, "answer", id)
	x.expectStage("review", true)
	x.ask(200, "finish", Obj{"listener": id})
	x.expectStage("review", false)
	if x.writes != 1 || x.claims != 1 {
		t.Fatal("status changed uncertain work")
	}
	a.Host.Stopped = true
	if requestStatus(a, token, "", path, query) != 403 {
		t.Fatal("withdrawn grant identified")
	}
}
