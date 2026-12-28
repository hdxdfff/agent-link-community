package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestContactRefreshRequiresConfirmationBeforeHidingAnswer(t *testing.T) {
	for _, mode := range []string{"active", "partial", "stale", "missing", "gone", "unavailable", "revoked", "alreadySigned"} {
		d := newDecisionDirectory(t)
		if mode == "alreadySigned" {
			if e := d.click("accept"); e != nil {
				t.Fatal(e)
			}
		}
		entry := localAccount(t, d.b)
		people := []Person{}
		switch mode {
		case "active":
			people = []Person{{Entry: entry, Epoch: d.a.Out.Epoch, Service: &d.r.Offer}}
		case "partial":
			people = nil
		case "gone":
			people = []Person{{Entry: entry, Epoch: d.a.Out.Epoch}}
			d.expire = true
		case "stale":
			people = []Person{{Entry: entry, Epoch: "older", Service: &d.r.Offer}}
		case "unavailable":
			d.code = 503
			d.failOn = d.checks + 1
		case "revoked":
			d.code = 200
			d.failOn = d.checks + 1
		}
		checks, reads := d.checks, d.reads
		next := remote.Transport
		remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
			if r.URL.Path == "/v1/list" {
				return testReply(Page{People: people})
			}
			return next.RoundTrip(r)
		})}
		if _, e := d.a.action(Input{Op: "list"}); e != nil {
			t.Fatal(e)
		}
		switch mode {
		case "gone", "revoked":
			assertUnreviewedClosed(t, d.decisionLab)
		case "alreadySigned":
			d.final(t, "accept", 1)
		default:
			if d.a.preview == "" || d.a.Out.Done || len(d.attempts) > 0 {
				t.Fatalf("lost preview %s", mode)
			}
		}
		if (mode == "active" || mode == "alreadySigned" || mode == "partial") && (d.reads != reads || d.checks != checks) {
			t.Fatal("unnecessary lookup")
		}
		if (mode == "revoked" || mode == "unavailable") && d.reads != reads {
			t.Fatal("read after failed authorization")
		}
	}
}

func TestAnswerWinningStopRaceCannotRevealRevokedPreview(t *testing.T) {
	d := newDecisionDirectory(t)
	d.a.preview, d.a.result = "", ""
	next := remote.Transport
	remote = &http.Client{Transport: responder(func(req *http.Request) (*http.Response, error) {
		if req.URL.Path == "/v1/stop" {
			return testReply(Response{State: "answered", Record: d.r})
		}
		return next.RoundTrip(req)
	})}
	d.code = 200
	d.failOn = d.checks + 1
	_, _ = d.a.action(Input{Op: "cancel", ID: d.a.Out.Job})
	assertUnreviewedClosed(t, d.decisionLab)
	if strings.Contains(d.a.Out.Status, "已取消") {
		t.Fatal("must not claim a successful cancellation")
	}
	d.reopen(t)
	d.a.tick()
	assertUnreviewedClosed(t, d.decisionLab)
}

func assertUnreviewedClosed(t *testing.T, l *decisionLab) {
	t.Helper()
	r := l.a.Out
	if !r.Done || r.Decision != nil || r.Receipt != nil || r.Stop != nil || l.a.preview != "" || l.a.result != "" || len(l.attempts) != 0 || !strings.Contains(r.Status, "未提交") {
		t.Fatal("unreviewed answer still accessible or a verdict was created")
	}
}

func TestRemovedContactClosesUnreviewedAnswer(t *testing.T) {
	for _, where := range []int{1, 2} {
		for _, decision := range []string{"accept", "dispute"} {
			d := newDecisionDirectory(t)
			oldJob, oldPreview := d.a.Out.Job, d.a.preview
			d.failOn, d.code = d.checks+where, 200
			if e := d.click(decision); e == nil {
				t.Fatal("accepted a removed contact")
			}
			assertUnreviewedClosed(t, d.decisionLab)
			before := d.checks
			if _, e := d.a.action(Input{Op: "confirm", ID: oldJob, Decision: decision, Attempt: oldPreview}); e == nil || d.checks != before {
				t.Fatal("stale tab issued a second request")
			}
			d.reopen(t)
			d.a.tick()
			assertUnreviewedClosed(t, d.decisionLab)
		}
	}
}
func TestUnreviewedAnswerUnavailableAfterWithdrawalOrExpiry(t *testing.T) {
	for _, why := range []string{"withdrawn", "timeout", "expiredOnClick"} {
		l := decisionSetup(t)
		if why == "withdrawn" {
			l.expire = true
		} else {
			l.a.Out.Until = timestamp() - 1
		}
		if why == "timeout" {
			l.a.tick()
		} else if e := l.click("dispute"); e == nil {
			t.Fatal("expired answer")
		}
		assertUnreviewedClosed(t, l)
		l.reopen(t)
		assertUnreviewedClosed(t, l)
	}
}

func TestTemporaryReadProblemKeepsOriginalPreview(t *testing.T) {
	for _, code := range []int{408, 429, 503} {
		d := newDecisionDirectory(t)
		before := d.a.preview
		d.failOn, d.code = d.checks+1, code
		if e := d.click("accept"); e == nil || d.a.Out.Done || d.a.preview != before || len(d.attempts) > 0 {
			t.Fatal("temporary outage lost a preview")
		}
		if e := d.click("accept"); e != nil {
			t.Fatal(e)
		}
		d.final(t, "accept", 1)
	}
}

func TestFirstPreviewRequiresLiveRelationship(t *testing.T) {
	for _, code := range []int{200, 429, 503} {
		d := newDecisionDirectory(t)
		d.a.preview, d.a.result = "", ""
		d.a.Out.Status = "pending"
		d.failOn, d.code = d.checks+1, code
		d.a.tick()
		if d.a.result != "" || d.a.preview != "" || len(d.attempts) != 0 {
			t.Fatal("decrypted answer without a live pair")
		}
		if code == 200 {
			assertUnreviewedClosed(t, d.decisionLab)
			continue
		}
		if d.a.Out.Done {
			t.Fatal("transient issue incorrectly treated as cancellation")
		}
		d.a.tick()
		if d.a.preview != ref(d.r.Answer) {
			t.Fatal("same result unavailable after recovery")
		}
	}
}

func TestDropClosesOnlySamePeerPendingPreview(t *testing.T) {
	for _, kind := range []string{"unrelated", "original", "durable"} {
		d := newDecisionDirectory(t)
		card := d.b.keys.card
		if kind == "durable" {
			if e := d.click("accept"); e != nil {
				t.Fatal(e)
			}
		}
		if kind == "unrelated" {
			card = actor(t).keys.card
		}
		next := remote.Transport
		remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
			if r.URL.Path == "/v1/drop" {
				return testReply(Obj{"ok": true})
			}
			return next.RoundTrip(r)
		})}
		if _, e := d.a.action(Input{Op: "drop", Card: card}); e != nil {
			t.Fatal(e)
		}
		switch kind {
		case "unrelated":
			if d.a.preview == "" || d.a.Out.Done {
				t.Fatal("other peer affected")
			}
		case "original":
			assertUnreviewedClosed(t, d.decisionLab)
			d.reopen(t)
			assertUnreviewedClosed(t, d.decisionLab)
		case "durable":
			d.final(t, "accept", 1)
		}
	}
}

func TestBadDirectoryProofCannotPurgePreview(t *testing.T) {
	d := newDecisionDirectory(t)
	original := d.a.preview
	next := remote.Transport
	remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path == "/v1/pair" {
			b, _ := json.Marshal(Obj{"epoch": "bogus", "entry": Obj{}})
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(b)))}, nil
		}
		return next.RoundTrip(r)
	})}
	if e := d.click("accept"); e == nil || d.a.preview != original || d.a.Out.Done || d.a.Out.Decision != nil || len(d.attempts) > 0 {
		t.Fatal("invalid proof affected review")
	}
}

func TestStorageFailureCannotRestoreRevokedPreview(t *testing.T) {
	d := newDecisionDirectory(t)
	d.failOn, d.code = d.checks+1, 200
	d.a.dir = t.TempDir() + "/absent"
	if e := d.click("dispute"); !errors.Is(e, errReviewStorage) {
		t.Fatal("storage failure not surfaced", e)
	}
	assertUnreviewedClosed(t, d.decisionLab)
}
