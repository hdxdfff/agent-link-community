package main

import (
	"encoding/json"
	"errors"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func missingProviderAck(t *testing.T) *listenerLab {
	t.Helper()
	x := newListenerLab(t, 1)
	id := x.open(1)
	x.next(200, id, 1)
	x.use(200, "start", id)
	x.lostAnswer = true
	x.ask(503, "answer", Obj{"job": ref(x.row.Call), "listener": id, "text": "private answer, never persist"})
	if x.writes != 1 || x.claims != 1 || !verified(x.row, x.a.Host.ID, x.a.keys.pub, x.b.keys.pub, 4) {
		t.Fatal("missing committed answer")
	}
	if len(x.a.AnswerChecks) != 1 {
		t.Fatal("no saved intent")
	}
	return x
}

func reopenForCheck(t *testing.T, x *listenerLab) *App {
	t.Helper()
	app, err := load(x.a.dir)
	if err != nil {
		t.Fatal(err)
	}
	if app.session != nil || !app.Host.Stopped || app.Host.Left != 0 {
		t.Fatal("reopened the local executor")
	}
	return app
}

func TestAnswerLookupSurvivesProviderRestartWithoutAnotherCallback(t *testing.T) {
	x := missingProviderAck(t)
	file := filepath.Join(x.a.dir, "state.json")
	verifyPrivate := func() {
		state, e := os.ReadFile(file)
		if e != nil {
			t.Fatal(e)
		}
		for _, forbidden := range []string{"private answer", "trial-1", str(x.row.Answer.P, "text"), x.token, x.row.Answer.Sig} {
			if strings.Contains(string(state), forbidden) {
				t.Fatal("sensitive local field in persisted status")
			}
		}
	}
	verifyPrivate()
	// The live reader can retry the original envelope, so leave it alone.
	x.a.tick()
	if x.checks != 0 {
		t.Fatal("interfered with the live reader")
	}
	for i := 0; i < 3; i++ {
		a := reopenForCheck(t, x)
		a.tick()
		if !strings.Contains(a.Host.Status, "中继已收到加密回答") || !strings.Contains(a.Host.Status, "停用") ||
			!a.Host.Stopped || a.session != nil || x.checks != 1 || x.writes != 1 || x.claims != 1 || x.pulls != 1 ||
			a.Host.Left != 0 || a.AnswerChecks[ref(x.row.Call)].P["phase"] != checkStored {
			t.Fatal("observer changed the task, issued an extra read or failed to remember the receipt")
		}
		verifyPrivate()
	}
}
func TestAnswerStatusStrictObject(t *testing.T) {
	const base = `{"service":"s","request":"q","job":"j","state":"stored"`
	good := base + "}"
	if v, err := readAnswerStatus(strings.NewReader(good + " \r\n")); err != nil || v.Job != "j" || v.State != "stored" || v.Request != "q" || v.Service != "s" {
		t.Fatal("well formed status")
	}
	for _, s := range []string{
		"", "null", "[]", "{", base, good + "{}", good + "x", good + strings.Repeat(" ", 1000),
		base + `,"claim":null}`, base + `,"cancelled":true}`, base + `,"state":"stored"}`,
		base + `,"\u0073tate":"stored"}`, strings.Replace(good, "job", "Job", 1),
		strings.Replace(good, `"s"`, "null", 1), strings.Replace(good, `"j"`, "1", 1),
		strings.Replace(good, `"service":"s",`, "", 1),
	} {
		if _, err := readAnswerStatus(strings.NewReader(s)); err == nil {
			t.Fatal("accepted ambiguous observation")
		}
	}
}
func TestAnswerLookupRefusesUnboundOrContradictoryResponse(t *testing.T) {
	for _, test := range []string{"request", "job", "service", "record", "stop", "state", "offline", "cancelled"} {
		t.Run(test, func(t *testing.T) {
			x := missingProviderAck(t)
			job := ref(x.row.Call)
			x.onCheck = func(m Signed) (*http.Response, error) {
				v := Obj{"request": ref(m), "service": x.a.Host.ID, "job": job, "state": "stored"}
				switch test {
				case "request":
					v["request"] = random(32)
				case "job":
					v["job"] = random(32)
				case "service":
					v["service"] = random(32)
				case "record":
					v["record"] = x.row
				case "stop":
					v["stop"] = &x.row.Claim
				case "state":
					v["state"] = "closed"
				case "cancelled":
					v["state"] = "cancelled"
				case "offline":
					return nil, errors.New("connection lost")
				}
				return testReply(v)
			}
			a := reopenForCheck(t, x)
			a.tick()
			b := reopenForCheck(t, x)
			b.tick()
			if x.checks != 1 || x.writes != 1 || x.claims != 1 || b.AnswerChecks[job].P["phase"] == checkStored ||
				strings.Contains(b.Host.Status, "中继已收到") {
				t.Fatal("unverified positive or early retry")
			}
		})
	}
}
func TestAnswerLookupRejectsTamperedIntentAndNoLongerAuthorizedContact(t *testing.T) {
	for _, field := range []string{"service", "job", "claim", "answer", "engine", "account", "card", "epoch", "phase", "until", "tries", "after", "left"} {
		t.Run(field, func(t *testing.T) {
			x := missingProviderAck(t)
			v := x.a.AnswerChecks[ref(x.row.Call)]
			v.P[field] = "changed"
			if x.a.save() != nil {
				t.Fatal("fixture")
			}
			if _, err := load(x.a.dir); err == nil || x.checks != 0 {
				t.Fatal("tampered intent accepted")
			}
		})
	}
	t.Run("relationship changed", func(t *testing.T) {
		x := missingProviderAck(t)
		x.revoked = true
		a := reopenForCheck(t, x)
		a.tick()
		if x.checks != 0 || x.writes != 1 || len(a.AnswerChecks) != 0 || !a.Host.Stopped {
			t.Fatal("read after revocation")
		}
	})
	t.Run("expired", func(t *testing.T) {
		x := missingProviderAck(t)
		a := reopenForCheck(t, x)
		a.Host.Until = timestamp()
		a.tick()
		if x.checks != 0 || len(a.AnswerChecks) != 0 {
			t.Fatal("read after expiry")
		}
	})
}
func TestAnswerLookupCommitsBudgetBeforeIOAndHonorsRetryAfter(t *testing.T) {
	x := missingProviderAck(t)
	job := ref(x.row.Call)
	x.onCheck = func(m Signed) (*http.Response, error) {
		other := reopenForCheck(t, x)
		if num(other.AnswerChecks[job].P["tries"]) != int64(x.checks) {
			t.Fatal("read before durable budget")
		}
		res, e := testReply(Response{})
		res.StatusCode = 429
		res.Header = make(http.Header)
		res.Header.Set("Retry-After", "63")
		return res, e
	}
	begin := timestamp()
	a := reopenForCheck(t, x)
	a.tick()
	b := reopenForCheck(t, x)
	b.tick()
	if x.checks != 1 || num(b.AnswerChecks[job].P["after"]) < begin+63 {
		t.Fatal("rate refusal ignored on restart")
	}
	// Use the fixture's local owner to advance only the isolated retry schedule.
	for i := 1; i < int(checkLimit); i++ {
		current := reopenForCheck(t, x)
		current.Host.PollAfter = 0
		p := maps.Clone(current.AnswerChecks[job].P)
		p["after"] = timestamp()
		if e := current.putAnswerCheck(job, p); e != nil {
			t.Fatal(e)
		}
		current.tick()
	}
	for range 2 {
		reopenForCheck(t, x).tick()
	}
	if x.checks != int(checkLimit) || x.writes != 1 || x.claims != 1 || reopenForCheck(t, x).AnswerChecks[job].P["phase"] != checkUnknown {
		t.Fatal("retry budget exceeded or incorrectly credited")
	}
}
func TestAnswerLookupPausesTheWholeGrant(t *testing.T) {
	for _, target := range []string{"pair", "relay", "malformed-pair", "last-try"} {
		t.Run(target, func(t *testing.T) {
			x := missingProviderAck(t)
			job := ref(x.row.Call)
			a := reopenForCheck(t, x)
			// A second unresolved reply from the same authorized service.
			other := random(32)
			p := maps.Clone(a.AnswerChecks[job].P)
			if target == "last-try" {
				p["tries"] = checkLimit - 1
				if err := a.putAnswerCheck(job, maps.Clone(p)); err != nil {
					t.Fatal(err)
				}
			}
			p["job"], p["left"], p["answer"], p["claim"] = other, int64(1), random(32), random(32)
			a.Host.Seen[other] = true
			if err := a.putAnswerCheck(other, p); err != nil {
				t.Fatal(err)
			}
			previous := remote
			contacts, observations := 0, 0
			remote = &http.Client{Transport: responder(func(q *http.Request) (*http.Response, error) {
				pair := q.URL.String() == directory+"/v1/pair"
				if pair {
					contacts++
					if !strings.Contains(target, "pair") {
						return previous.Transport.RoundTrip(q)
					}
				} else if q.URL.String() == market+"answercheck" {
					observations++
				} else {
					t.Fatal("additional remote operation")
				}
				res, e := testReply(Obj{})
				res.StatusCode = 429
				res.Header = make(http.Header)
				res.Header.Set("Retry-After", "63")
				if target == "malformed-pair" {
					res.Header.Add("Retry-After", "1")
				}
				return res, e
			})}
			begin := timestamp()
			a.tick()
			b := reopenForCheck(t, x)
			b.tick()
			wait := int64(63)
			if target == "malformed-pair" {
				wait = 60
			}
			if contacts != 1 || observations > 1 || strings.Contains(target, "pair") && observations != 0 ||
				b.Host.PollAfter < begin+wait || x.writes != 1 || x.claims != 1 {
				t.Fatal("second recovery attempted inside a shared pause")
			}
			if target == "malformed-pair" || target == "last-try" {
				stopped := 0
				for _, v := range b.AnswerChecks {
					if v.P["phase"] == checkUnknown {
						stopped++
					}
				}
				if stopped != 1 {
					t.Fatal("uncertain retry instruction")
				}
			}
		})
	}
}
func TestAnswerStorageFailurePreventsSendOrRead(t *testing.T) {
	t.Run("before send", func(t *testing.T) {
		x := newListenerLab(t, 1)
		id := x.open(1)
		x.next(200, id, 1)
		x.use(200, "start", id)
		path := x.a.dir
		x.a.dir = filepath.Join(path, "missing")
		x.use(503, "answer", id)
		if x.writes != 0 || len(x.a.AnswerChecks) != 0 {
			t.Fatal("sent before persistence")
		}
		x.a.dir = path
		x.stopped = true
		x.use(410, "answer", id)
		if x.writes != 0 || x.notices != 1 {
			t.Fatal("submitted a cancelled task after storage recovered")
		}
	})
	t.Run("before read", func(t *testing.T) {
		x := missingProviderAck(t)
		a := reopenForCheck(t, x)
		a.dir = filepath.Join(a.dir, "missing")
		a.tick()
		if x.checks != 0 || num(a.AnswerChecks[ref(x.row.Call)].P["tries"]) != 0 {
			t.Fatal("read before local commit")
		}
	})
}
func TestAnswerLookupNormalAckAndWithdrawalDoNotTrigger(t *testing.T) {
	t.Run("normal", func(t *testing.T) {
		x := newListenerLab(t, 1)
		id := x.open(1)
		x.next(200, id, 1)
		x.use(200, "start", id)
		x.use(200, "answer", id)
		a := reopenForCheck(t, x)
		a.tick()
		if x.checks != 0 || len(a.AnswerChecks) != 0 || x.writes != 1 {
			t.Fatal("unnecessary recovery")
		}
	})
	t.Run("withdrawal", func(t *testing.T) {
		x := missingProviderAck(t)
		// No withdrawal response in this fixture. Even pending withdrawal wins.
		a := reopenForCheck(t, x)
		_ = a.beginWithdrawal(a.Host.ID)
		a.tick()
		if x.checks != 0 || len(a.AnswerChecks) != 0 || x.writes != 1 || !a.Host.Stopped {
			t.Fatal("read after withdrawal intent")
		}
	})
	t.Run("no status export", func(t *testing.T) {
		x := missingProviderAck(t)
		h, _ := json.Marshal(x.a.Host)
		if strings.Contains(string(h), ref(x.row.Answer)) || strings.Contains(string(h), "localAnswerCheck") {
			t.Fatal("private binding exposed")
		}
	})
}
