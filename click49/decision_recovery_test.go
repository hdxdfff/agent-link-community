package main

import (
	"bytes"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

type decisionLab struct {
	a, b                  *App
	r                     *Record
	attempts              []Signed
	reads                 int
	closed                bool
	loseBefore, loseAfter bool
	recordBad             bool
	onCommit              func()
	expire                bool
}

func decisionSetup(t *testing.T) *decisionLab {
	t.Helper()
	a, b, r := answeredFixture(t)
	l := &decisionLab{a: a, b: b, r: r}
	relayOnly(t, l.reply)
	a.tick()
	if a.result != "local-preview-private" || a.preview != ref(r.Answer) {
		t.Fatal("initial proof")
	}
	return l
}
func (l *decisionLab) reply(op string, q Signed) (*http.Response, error) {
	switch op {
	case "read":
		l.reads++
		if l.expire {
			return &http.Response{StatusCode: 410, Body: io.NopCloser(strings.NewReader("{}"))}, nil
		}
		state := "answered"
		if l.closed {
			state = "closed"
		}
		return testReply(Response{State: state, Record: l.r})
	case "confirm":
		l.attempts = append(l.attempts, q)
		if l.loseBefore {
			return nil, errors.New("outbound interrupted")
		}
		if l.closed || !valid(q, "confirm", l.a.keys.pub) || q.P["answer"] != ref(l.r.Answer) || q.P["job"] != l.a.Out.Job {
			return nil, errProof
		}
		l.closed = true
		l.r.Confirm = q
		if l.onCommit != nil {
			l.onCommit()
		}
		if l.loseAfter {
			return nil, errors.New("inbound interrupted")
		}
		if l.recordBad {
			copy := *l.r
			copy.Confirm = l.a.keys.sign("confirm", Obj{"answer": ref(copy.Answer), "job": l.a.Out.Job, "decision": "dispute"})
			return testReply(Response{Record: &copy})
		}
		return testReply(Response{Record: l.r})
	}
	return nil, errProof
}
func (l *decisionLab) click(d string) error {
	_, e := l.a.action(Input{Op: "confirm", ID: l.a.Out.Job, Attempt: l.a.preview, Decision: d})
	return e
}
func (l *decisionLab) reopen(t *testing.T) {
	t.Helper()
	a, e := load(l.a.dir)
	if e != nil {
		t.Fatal(e)
	}
	l.a = a
}
func (l *decisionLab) mustWait(t *testing.T) {
	t.Helper()
	if l.a.Out.Decision == nil || l.a.Out.Receipt != nil || l.a.Out.Done || !l.a.decisionValid() {
		t.Fatal("premature confirmation")
	}
}
func (l *decisionLab) final(t *testing.T, choice string, n int) {
	t.Helper()
	r := l.a.Out
	if !r.Done || r.Status != map[string]string{"accept": "已验收", "dispute": "已确认争议"}[choice] ||
		len(l.attempts) != n || r.Decision != nil || r.Receipt == nil || r.Receipt.Confirm.P["decision"] != choice ||
		l.a.result != "local-preview-private" || ref(r.Receipt.Confirm) != ref(l.attempts[0]) {
		t.Fatal("incorrect final state")
	}
}

func TestDecisionSameBytesOnInterruptedSendAndAfterRestart(t *testing.T) {
	for _, d := range []string{"accept", "dispute"} {
		t.Run(d, func(t *testing.T) {
			l := decisionSetup(t)
			l.loseBefore = true
			if e := l.click(d); e != errReviewPending {
				t.Fatal(e)
			}
			l.mustWait(t)
			blob, e := os.ReadFile(filepath.Join(l.a.dir, "state.json"))
			if e != nil || bytes.Contains(blob, []byte(l.a.result)) || !bytes.Contains(blob, []byte(l.attempts[0].Sig)) {
				t.Fatal("private journal")
			}
			v, e := l.a.action(Input{Op: "state"})
			if e != nil {
				t.Fatal(e)
			}
			state, _ := json.Marshal(v)
			if bytes.Contains(state, []byte(l.attempts[0].Sig)) || !bytes.Contains(state, []byte("\"confirming\":true")) {
				t.Fatal("vote exposed")
			}
			l.reopen(t)
			l.mustWait(t)
			if l.a.result != "" {
				t.Fatal("preview persisted in plaintext")
			}
			l.loseBefore = false
			l.a.tick()
			l.final(t, d, 2)
			if l.attempts[0].Sig != l.attempts[1].Sig || !bytes.Equal(canonical(l.attempts[0].P), canonical(l.attempts[1].P)) {
				t.Fatal("new signature on retry")
			}
			l.reopen(t)
			l.a.tick()
			l.final(t, d, 2)
		})
	}
}

func TestDecisionLostAcknowledgmentReopensReadOnly(t *testing.T) {
	l := decisionSetup(t)
	l.loseAfter = true
	if e := l.click("accept"); e != errReviewPending {
		t.Fatal(e)
	}
	l.mustWait(t)
	l.reopen(t)
	l.mustWait(t)
	l.a.tick()
	l.final(t, "accept", 1)
}

func TestDecisionPreviewRejectsNewCiphertextWithSameText(t *testing.T) {
	l := decisionSetup(t)
	_, to, _ := peer(l.a.keys.card)
	l.r.Answer, _ = l.b.keys.seal("answer", Obj{"job": l.a.Out.Job, "claim": ref(l.r.Claim)}, to, l.a.result)
	if e := l.click("accept"); e == nil || len(l.attempts) != 0 || l.a.Out.Done {
		t.Fatal("substituted ciphertext")
	}
	if _, e := l.a.action(Input{Op: "confirm", ID: l.a.Out.Job, Attempt: random(32), Decision: "accept"}); e == nil || len(l.attempts) != 0 {
		t.Fatal("stale view")
	}
}

func TestDecisionMismatchAfterPostMustReadOriginal(t *testing.T) {
	l := decisionSetup(t)
	l.recordBad = true
	if e := l.click("accept"); e == nil {
		t.Fatal("response confused")
	}
	l.mustWait(t)
	l.a.tick()
	l.final(t, "accept", 1)
}

func TestDecisionNoOverwriteFromSecondWindowOrCancel(t *testing.T) {
	l := decisionSetup(t)
	l.loseBefore = true
	job, view := l.a.Out.Job, l.a.preview
	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func(n int) {
			defer wg.Done()
			_, e := l.a.action(Input{Op: "confirm", ID: job, Decision: []string{"accept", "dispute"}[n%2], Attempt: view})
			if e != errReviewPending {
				t.Errorf("unexpected result %v", e)
			}
		}(i)
	}
	wg.Wait()
	l.mustWait(t)
	if len(l.attempts) != 1 {
		t.Fatal("multiple votes")
	}
	if _, e := l.a.action(Input{Op: "cancel", ID: job}); e == nil {
		t.Fatal("cancel replaced decision")
	}
	l.reopen(t)
	l.loseBefore = false
	l.a.tick()
	l.final(t, str(l.attempts[0].P, "decision"), 2)
}

func TestDecisionPersistenceFailureNeverPosts(t *testing.T) {
	l := decisionSetup(t)
	dir := l.a.dir
	l.a.dir = filepath.Join(dir, "identity.bin")
	if e := l.click("accept"); e != errReviewStorage || len(l.attempts) != 0 || l.a.Out.Decision != nil {
		t.Fatal("sent without a journal")
	}
	l.a.dir = dir
	if e := l.click("dispute"); e != nil {
		t.Fatal(e)
	}
	l.final(t, "dispute", 1)
}

func TestDecisionCannotPublishReceiptBeforeLocalCommit(t *testing.T) {
	l := decisionSetup(t)
	dir := l.a.dir
	l.onCommit = func() { l.a.dir = filepath.Join(dir, "identity.bin") }
	if e := l.click("accept"); e != errReviewStorage {
		t.Fatal(e)
	}
	l.mustWait(t)
	l.a.dir = dir
	l.reopen(t)
	l.a.tick()
	l.final(t, "accept", 1)
}

func TestDecisionRejectsAlteredPersistedBindings(t *testing.T) {
	changes := map[string]func(a *App){
		"job":          func(a *App) { a.Out.Job = random(32) },
		"service":      func(a *App) { a.Out.ID = random(32) },
		"epoch":        func(a *App) { a.Out.Epoch = random(32) },
		"provider":     func(a *App) { a.Out.Card = a.keys.card },
		"until":        func(a *App) { a.Out.Until++ },
		"answer":       func(a *App) { a.Out.Decision.Vote.P["answer"] = random(32) },
		"vote":         func(a *App) { a.Out.Decision.Vote.P["decision"] = "dispute" },
		"no signature": func(a *App) { a.Out.Decision.Binding.Sig = "" },
		"pending":      func(a *App) { a.Out.Pending = &Signed{} },
		"secondary":    func(a *App) { a.Linked = "other" },
		"done":         func(a *App) { a.Out.Done = true },
	}
	for name, mutate := range changes {
		t.Run(name, func(t *testing.T) {
			l := decisionSetup(t)
			l.loseBefore = true
			_ = l.click("accept")
			l.mustWait(t)
			mutate(l.a)
			if l.a.save() != nil {
				t.Fatal("save fixture")
			}
			if _, e := load(l.a.dir); e == nil {
				t.Fatal("untrusted decision loaded")
			}
			if len(l.attempts) != 1 {
				t.Fatal("sent corrupt record")
			}
		})
	}
}

func (l *decisionLab) ageVote(seconds int64) {
	l.a.reviewNext = time.Time{}
	c := l.a.Out.Decision
	c.Vote.P["at"] = timestamp() - seconds
	c.Vote.Sig = enc.EncodeToString(ed25519.Sign(l.a.keys.ed, canonical(c.Vote.P)))
	c.Binding.P["vote"] = ref(c.Vote)
	c.Binding.Sig = enc.EncodeToString(ed25519.Sign(l.a.keys.ed, canonical(c.Binding.P)))
}
func TestDecisionAgedVoteNeverSilentlyRenewed(t *testing.T) {
	l := decisionSetup(t)
	l.loseBefore = true
	_ = l.click("accept")
	l.mustWait(t)
	l.loseBefore = false
	l.ageVote(115)
	l.a.tick()
	l.mustWait(t)
	if len(l.attempts) != 1 {
		t.Fatal("late replay")
	}
	l.ageVote(155)
	l.a.tick()
	if len(l.attempts) != 1 || l.a.Out.Decision != nil || l.a.Out.Done || l.a.preview != ref(l.r.Answer) {
		t.Fatal("another choice requires a fresh preview")
	}
	if e := l.click("dispute"); e != nil {
		t.Fatal(e)
	}
	if ref(l.attempts[1]) == ref(l.attempts[0]) {
		t.Fatal("expected a manual replacement")
	}
	l.finalSecond(t, "dispute")
}
func (l *decisionLab) finalSecond(t *testing.T, choice string) {
	if len(l.attempts) != 2 || l.a.Out.Receipt == nil || ref(l.a.Out.Receipt.Confirm) != ref(l.attempts[1]) ||
		l.a.Out.Receipt.Confirm.P["decision"] != choice {
		t.Fatal("invalid fresh user choice")
	}
}

func TestDecisionWithdrawnOfferNeverReposts(t *testing.T) {
	l := decisionSetup(t)
	l.loseBefore = true
	_ = l.click("accept")
	l.mustWait(t)
	l.expire = true
	l.reopen(t)
	l.a.tick()
	l.reopen(t)
	l.a.tick()
	if !l.a.Out.Done || l.a.Out.Decision != nil || l.a.Out.Receipt != nil || len(l.attempts) != 1 || l.a.result != "" {
		t.Fatal("withdrawal did not close locally")
	}
}
