package main

import (
	"io"
	"net/http"
	"strings"
	"testing"
	"time"
)

type decisionDirectory struct {
	*decisionLab
	checks int
	code   int
	failOn int
}

func newDecisionDirectory(t *testing.T) *decisionDirectory {
	t.Helper()
	l := decisionSetup(t)
	a, b, r := l.a, l.b, l.r
	a.Name, b.Name = "larch", "hedge"
	epoch := random(32) + "." + random(32)
	a.Out.Epoch = epoch
	r.Offer = b.keys.sign("publish", Obj{"peer": a.keys.pub, "label": "sealed50-local-bytes", "listed": 0, "limit": 1, "until": a.Out.Until})
	a.Out.ID = ref(r.Offer)
	_, target, _ := peer(b.keys.card)
	_, owner, _ := peer(a.keys.card)
	r.Call, _ = a.keys.seal("call", Obj{"service": a.Out.ID}, target, "network-test-input")
	a.Out.Job = ref(r.Call)
	r.Claim = b.keys.sign("claim", Obj{"job": a.Out.Job})
	r.Answer, _ = b.keys.seal("answer", Obj{"job": a.Out.Job, "claim": ref(r.Claim)}, owner, "local-preview-private")
	a.preview, a.result = "", ""
	d := &decisionDirectory{decisionLab: l}
	next := remote.Transport
	entry := localAccount(t, b)
	remote = &http.Client{Transport: responder(func(req *http.Request) (*http.Response, error) {
		if req.URL.String() != directory+"/v1/pair" {
			return next.RoundTrip(req)
		}
		defer req.Body.Close()
		d.checks++
		when := epoch
		if d.checks == d.failOn {
			if d.code != 200 {
				return &http.Response{StatusCode: d.code, Body: io.NopCloser(strings.NewReader("{}"))}, nil
			}
			when = random(32) + "." + random(32)
		}
		return testReply(Page{Person: Person{Entry: entry, Epoch: when, Service: &r.Offer}})
	})}
	a.tick()
	if a.preview != ref(r.Answer) {
		t.Fatal("signed preview missing")
	}
	return d
}

func TestDecisionChecksRelationshipOnBothSidesOfRead(t *testing.T) {
	for _, point := range []int{1, 2} {
		for _, code := range []int{200, 403, 404} {
			d := newDecisionDirectory(t)
			d.loseBefore = true
			if d.checks != 1 {
				t.Fatal("must check before displaying the first preview")
			}
			if e := d.click("accept"); e != errReviewPending || d.checks != 3 {
				t.Fatal("must check before reading and sending", e, d.checks)
			}
			d.mustWait(t)
			d.reopen(t)
			reads := d.reads
			d.failOn, d.code = d.checks+point, code
			d.loseBefore = false
			d.a.tick()
			d.reopen(t)
			d.a.tick()
			if !d.a.Out.Done || d.a.Out.Decision != nil || d.a.Out.Receipt != nil || len(d.attempts) != 1 || d.reads-reads != point-1 || d.a.result != "" {
				t.Fatalf("recovery leaked after permission loss, phase %d code %d", point, code)
			}
		}
	}
}

func TestDecisionTemporaryDirectoryFailureBacksOffAndRecovers(t *testing.T) {
	d := newDecisionDirectory(t)
	d.loseBefore = true
	_ = d.click("dispute")
	d.mustWait(t)
	d.reopen(t)
	d.loseBefore = false
	for i, delay := range []int{6, 12, 24, 48, 60, 60} {
		d.code = []int{503, 429}[i%2]
		d.failOn = d.checks + 1
		d.a.reviewNext = time.Time{}
		d.a.tick()
		d.mustWait(t)
		d.a.tick()
		if d.checks != d.failOn || len(d.attempts) != 1 || d.a.reviewDelay != time.Duration(delay)*time.Second {
			t.Fatal("unexpected resend or backoff")
		}
	}
	d.a.reviewNext = time.Time{}
	d.a.tick()
	d.final(t, "dispute", 2)
}

func TestDecisionRequiresOriginalRelationshipEvenIfLocalEpochLost(t *testing.T) {
	d := newDecisionDirectory(t)
	d.a.Out.Epoch = ""
	if e := d.click("accept"); e == nil || len(d.attempts) != 0 || d.a.Out.Done {
		t.Fatal("downgraded grant")
	}
}

func TestDecisionBlocksNewLinkedRoleUntilResolved(t *testing.T) {
	l := decisionSetup(t)
	l.loseBefore = true
	_ = l.click("accept")
	l.mustWait(t)
	for _, op := range []string{"join", "connect"} {
		_, e := l.a.action(Input{Op: op, Name: "locked"})
		if e != errAccount {
			t.Fatal("role change during incomplete transaction")
		}
	}
	l.mustWait(t)
}

func TestDecisionSignedReceiptOverridesLocalLabel(t *testing.T) {
	l := decisionSetup(t)
	if e := l.click("dispute"); e != nil {
		t.Fatal(e)
	}
	l.a.Out.Status = "已验收"
	if e := l.a.save(); e != nil {
		t.Fatal(e)
	}
	l.reopen(t)
	l.final(t, "dispute", 1)
}

func TestDecisionRejectsUnsignedStateRollbackDuringReview(t *testing.T) {
	for _, state := range []string{"cancelled", "claimed", "queued", "unknown"} {
		l := decisionSetup(t)
		relayOnly(t, func(op string, q Signed) (*http.Response, error) {
			if op != "read" {
				t.Fatal("different operation")
			}
			return testReply(Response{State: state, Record: l.r})
		})
		if e := l.click("dispute"); e == nil || l.a.Out.Done || l.a.Out.Decision != nil || l.a.Out.Receipt != nil {
			t.Fatal("accepted state rollback", state)
		}
	}
}
