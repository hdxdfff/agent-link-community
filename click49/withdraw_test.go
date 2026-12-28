package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"
)

// Own both authorities and force failures after a selected signed request.
type withdrawalLab struct {
	a                      *App
	service, epoch, target string
	wire                   []string
	requestIDs             map[string]bool
	answers                []string
}

func withdrawalFixture(t *testing.T, answers ...string) *withdrawalLab {
	t.Helper()
	x := newListenerLab(t, 2)
	a := x.a
	l := &withdrawalLab{a: a, service: a.Host.ID, epoch: a.Host.Epoch, target: x.b.keys.pub, answers: answers, requestIDs: map[string]bool{}}
	remote = &http.Client{CheckRedirect: noRedirect, Transport: responder(func(r *http.Request) (*http.Response, error) {
		defer r.Body.Close()
		d := json.NewDecoder(r.Body)
		d.UseNumber()
		var ack Obj
		var request string
		if r.Method != http.MethodPost || !l.a.Host.Stopped || l.a.session != nil {
			t.Error("a request left before local shutdown")
			return nil, errProof
		}
		persisted, e := load(l.a.dir)
		if e != nil || !persisted.validWithdrawal() || persisted.Host.ID != l.service {
			t.Error("a request left before durable owner intent")
			return nil, errProof
		}
		switch r.URL.String() {
		case market + "withdraw":
			var m Signed
			if d.Decode(&m) != nil || len(m.P) != 6 || !valid(m, "withdraw", a.keys.pub) || m.P["service"] != l.service ||
				persisted.Withdrawal.P["stage"] != revokeRelay {
				t.Error("wrong withdrawal")
			}
			l.wire = append(l.wire, "relay")
			request = ref(m)
			ack = Obj{"request": request, "service": l.service, "withdrawn": true}
		case directory + "/v1/unshare":
			var body struct{ Msg Signed }
			if d.Decode(&body) != nil {
				t.Error("missing contact proof")
			}
			m := body.Msg
			if len(m.P) != 9 || !valid50(m, "unshare", a.keys.pub) || m.P["offer"] != l.service || m.P["name"] != a.Name ||
				m.P["target"] != l.target || m.P["epoch"] != l.epoch || persisted.Withdrawal.P["stage"] != revokeContact {
				t.Error("unscoped contact removal")
			}
			l.wire = append(l.wire, "contact")
			request = ref(m)
			ack = Obj{"request": request, "retired": l.service, "changed": false}
		default:
			t.Error("recovery attempted an unrelated operation")
			return nil, errProof
		}
		if l.requestIDs[request] {
			t.Error("stale signed nonce")
		}
		l.requestIDs[request] = true
		if len(l.answers) == 0 {
			t.Error("unexpected retry")
			return nil, errProof
		}
		answer := l.answers[0]
		l.answers = l.answers[1:]
		status := 200
		h := http.Header{}
		switch answer {
		case "ok":
		case "offline":
			return nil, errors.New("offline")
		case "rejected":
			status = 403
		case "notfound":
			status = 410
		case "busy":
			status = 503
		case "wait":
			status = 429
			h.Set("Retry-After", "19")
		case "missing":
			status = 429
		case "bad-delay":
			status = 429
			h["Retry-After"] = []string{"1", "2"}
		case "busy-long":
			status = 503
			h.Set("Retry-After", "300")
		case "stale":
			ack["request"] = random(32)
		case "other":
			ack["service"] = random(32)
		case "alias":
			ack["retired"] = random(32)
		case "legacy":
			ack = Obj{"withdrawn": true}
		case "false":
			ack["withdrawn"] = false
		case "oversize":
			ack["padding"] = strings.Repeat("x", 1100)
		case "redirect":
			status = 307
			h.Set("Location", "https://test.invalid")
		default:
			t.Error("bad fixture")
		}
		raw, _ := json.Marshal(ack)
		return &http.Response{StatusCode: status, Header: h, Body: io.NopCloser(bytes.NewReader(raw))}, nil
	})}
	return l
}

func (l *withdrawalLab) click() error {
	_, e := l.a.action(Input{Op: "withdraw", ID: l.service})
	return e
}
func (l *withdrawalLab) restart(t *testing.T) {
	t.Helper()
	next, e := load(l.a.dir)
	if e != nil {
		t.Fatal(e)
	}
	l.a = next
}
func (l *withdrawalLab) expect(t *testing.T, sequence, stage string) {
	t.Helper()
	if strings.Join(l.wire, ",") != sequence {
		t.Fatalf("expected %s got %v", sequence, l.wire)
	}
	if stage == "" {
		if l.a.Host.ID != "" || l.a.Withdrawal != nil || l.a.session != nil {
			t.Fatal("did not finish")
		}
	} else if !l.a.Host.Stopped || l.a.session != nil || !l.a.validWithdrawal() || l.a.Withdrawal.P["stage"] != stage {
		t.Fatal("not durably stopped")
	}
}

func TestWithdrawalRestartsAtExactStage(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		l := withdrawalFixture(t, "wait", "ok", "offline", "ok")
		cancelled := 0
		l.a.stop = func() { cancelled++ }
		if l.click() != errWithdrawPending || cancelled != 1 {
			t.Fatal("work still active")
		}
		l.expect(t, "relay", revokeRelay)
		if _, e := os.Stat(filepath.Join(l.a.dir, "service52.json")); !os.IsNotExist(e) {
			t.Fatal("descriptor survived")
		}
		l.restart(t)
		time.Sleep(19 * time.Second)
		l.a.tick()
		if l.click() != errWithdrawPending {
			t.Fatal("second window")
		}
		l.expect(t, "relay", revokeRelay)
		time.Sleep(2 * time.Second)
		l.a.tick()
		l.expect(t, "relay,relay,contact", revokeContact)
		l.restart(t)
		if !strings.Contains(l.a.Host.Status, "中继已撤回") {
			t.Fatal("stage not visible")
		}
		l.a.tick()
		l.expect(t, "relay,relay,contact", revokeContact)
		time.Sleep(6 * time.Second)
		l.a.tick()
		l.restart(t)
		l.a.tick()
		l.expect(t, "relay,relay,contact,contact", "")
	})
}

func TestWithdrawalRetryBoundaries(t *testing.T) {
	for _, tc := range []struct {
		name  string
		delay int
	}{
		{"offline", 6}, {"busy", 6}, {"missing", 61}, {"wait", 20},
	} {
		t.Run(tc.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				l := withdrawalFixture(t, tc.name, "ok", "ok")
				if l.click() != errWithdrawPending {
					t.Fatal("lost intent")
				}
				time.Sleep(time.Second * time.Duration(tc.delay-1))
				l.a.tick()
				l.restart(t)
				l.expect(t, "relay", revokeRelay)
				time.Sleep(time.Second)
				l.a.tick()
				l.expect(t, "relay,relay,contact", "")
			})
		})
	}
}

func TestWithdrawalNoBlindRetry(t *testing.T) {
	for _, answer := range []string{"rejected", "notfound", "bad-delay", "stale", "other", "legacy", "false", "oversize", "redirect"} {
		t.Run(answer, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				l := withdrawalFixture(t, answer, "ok", "ok")
				if l.click() != errWithdrawBlocked {
					t.Fatal("ambiguous success")
				}
				l.restart(t)
				time.Sleep(2 * time.Minute)
				l.a.tick()
				l.expect(t, "relay", revokeRelay)
				if e := l.click(); e != nil {
					t.Fatal(e)
				}
				l.expect(t, "relay,relay,contact", "")
			})
		})
	}
	for _, bad := range []string{"stale", "alias", "rejected", "bad-delay"} {
		t.Run("contact_"+bad, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				l := withdrawalFixture(t, "ok", bad, "ok")
				if l.click() != errWithdrawBlocked {
					t.Fatal("unconfirmed contact removal")
				}
				l.restart(t)
				time.Sleep(time.Minute)
				l.a.tick()
				l.expect(t, "relay,contact", revokeContact)
				if e := l.click(); e != nil {
					t.Fatal(e)
				}
				l.expect(t, "relay,contact,contact", "")
			})
		})
	}
}

func TestWithdrawalBoundToOwnerAndPair(t *testing.T) {
	for _, field := range []string{"service", "epoch", "card", "until", "account", "after", "attempts", "stage", "key", "nonce", "linked", "local-grant", "local-pair", "name"} {
		t.Run(field, func(t *testing.T) {
			l := withdrawalFixture(t, "offline")
			if l.click() != errWithdrawPending {
				t.Fatal("missing intent")
			}
			a := l.a
			switch field {
			case "linked":
				a.Linked = random(32)
			case "local-grant":
				a.Host.ID = random(32)
			case "local-pair":
				a.Host.Epoch = random(32) + "." + random(32)
			case "name":
				a.Name = "someone"
			default:
				a.Withdrawal.P[field] = random(32)
			}
			if a.persist() != nil {
				t.Fatal("write fixture")
			}
			if _, e := load(a.dir); e != errProof {
				t.Fatal("unsigned changes authorized")
			}
			if a.retryWithdrawal(true) != errProof || len(l.wire) != 1 {
				t.Fatal("in-memory substitution")
			}
		})
	}
}

func TestWithdrawalNeverInferredOrExtended(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		l := withdrawalFixture(t, "busy-long")
		l.a.Host.Stopped = true
		if l.a.save() != nil {
			t.Fatal("save")
		}
		l.restart(t)
		l.a.tick()
		if _, e := l.a.action(Input{Op: "withdraw", ID: random(32)}); e == nil || len(l.wire) != 0 {
			t.Fatal("no explicit user action")
		}
		if l.click() != errWithdrawPending {
			t.Fatal("pending")
		}
		time.Sleep(239 * time.Second)
		l.a.tick()
		l.expect(t, "relay", revokeRelay)
		time.Sleep(time.Second)
		l.a.tick()
		l.restart(t)
		if len(l.wire) != 1 || l.a.Withdrawal != nil || !l.a.Host.Stopped || l.a.Host.ID == "" || l.click() == nil {
			t.Fatal("expiry claimed as withdrawal")
		}
	})
}

func TestWithdrawalPlainGrantAndStorage(t *testing.T) {
	l := withdrawalFixture(t, "ok")
	l.a.clearSession()
	h := &l.a.Host
	h.Engine = "local"
	h.Kind = "bytes"
	h.Epoch = ""
	l.a.Name = ""
	dir := l.a.dir
	l.a.dir = filepath.Join(dir, "no-such-dir")
	if l.click() != errWithdrawDisk || len(l.wire) > 0 || !h.Stopped {
		t.Fatal("unrecorded removal sent")
	}
	l.a.dir = dir
	if e := l.a.rememberWithdrawal(revokeRelay, 1, ownerRetry); e != nil {
		t.Fatal(e)
	}
	if l.click() != nil {
		t.Fatal("recovery")
	}
	l.expect(t, "relay", "")
}

func TestWithdrawalConcurrentWindows(t *testing.T) {
	l := withdrawalFixture(t, "offline")
	var g sync.WaitGroup
	for i := 0; i < 8; i++ {
		g.Go(func() {
			if l.click() != errWithdrawPending {
				t.Error("overlap")
			}
		})
	}
	g.Wait()
	l.expect(t, "relay", revokeRelay)
}

func TestWithdrawalPostClaimRateClosesWork(t *testing.T) {
	x := newListenerLab(t, 2)
	hits := holdOperation("working", 3, http.Header{"Retry-After": {"8"}})
	id := x.open(2)
	x.next(200, id, 1)
	x.use(200, "start", id)
	x.use(410, "answer", id)
	if *hits != 3 || x.claims != 1 || x.writes != 0 || len(x.a.Host.Seen) != 1 || x.a.Host.Left != 1 ||
		x.a.Host.Status != errWorkLimited.Error() || x.a.session.current != nil {
		t.Fatal("claimed job was retried or silently lost")
	}
}

func TestWithdrawalReplyIsUnambiguous(t *testing.T) {
	for _, s := range []string{
		`{"withdrawn":false,"request":"q","service":"s","withdrawn":true}`,
		`{"withdrawn":true,"request":"old","request":"q","service":"s"}`,
		`{"withdrawn":true,"Request":"q","service":"s"}`,
		`{"withdrawn":true,"request":"q","service":"s"}{}`,
		`{"withdrawn":true,"request":"q","service":"s","retired":null}`,
		`{"withdrawn":true,"request":"q","service":["s"]}`,
		`{"changed":"false","request":"q","retired":"s"}`,
		`{"changed":false,"request":"q","retired":"s","retired":"s"}`,
		`[]`,
	} {
		if withdrawalReply([]byte(s), revokeRelay, "q", "s") || withdrawalReply([]byte(s), revokeContact, "q", "s") {
			t.Fatal("ambiguous acknowledgement accepted")
		}
	}
}

func TestWithdrawalPostClaimRateSingleJob(t *testing.T) {
	x := newListenerLab(t, 2)
	hits := holdOperation("working", 2, http.Header{"Retry-After": {"8"}})
	out := x.ask(200, "next", nil)
	x.ask(410, "answer", Obj{"job": out["job"], "text": "ok"})
	x.ask(409, "answer", Obj{"job": out["job"], "text": "ok"})
	if *hits != 2 || x.claims != 1 || x.writes != 0 || len(x.a.Host.Seen) != 1 || x.a.Host.Left != 1 ||
		x.a.Host.Status != errWorkLimited.Error() || x.a.session.current != nil {
		t.Fatal("claimed job was retried or silently lost")
	}
}
