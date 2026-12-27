package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"testing"
)

// Drop both HTTP responses, either after commit or before the relay receives
// the request. The fake transport never opens a socket.
type receiptsLab struct {
	t           *testing.T
	a, b        *App
	left, right Entry
	devices     []Signed
	epoch       string
	history     []Line
	tried       []Signed
	lose, skip  int
	rejectAt    int
}

func localAccount(t *testing.T, a *App) Entry {
	root := actor(t).keys
	m := signed50(a.keys.ed, Obj{"kind": "enroll50", "name": a.Name, "card": a.keys.card, "root": root.pub})
	return Entry{m, signed50(root.ed, Obj{"kind": "bind50", "digest": ref(m)})}
}
func (l *receiptsLab) input(text string) Input {
	return Input{Op: "line", Text: text, Epoch: l.epoch, Card: l.b.keys.card}
}
func (l *receiptsLab) reload() {
	a, err := load(l.a.dir)
	if err != nil {
		l.t.Fatal(err)
	}
	l.a = a
}
func setupReceipt(t *testing.T) *receiptsLab {
	t.Helper()
	a, b := actor(t), actor(t)
	a.Name = "larch"
	b.Name = "hedge"
	if err := a.save(); err != nil {
		t.Fatal(err)
	}
	l := &receiptsLab{t: t, a: a, b: b, left: localAccount(t, a), right: localAccount(t, b), epoch: random(32) + "." + random(32), lose: 2}
	old := remote
	remote = &http.Client{Transport: l}
	t.Cleanup(func() { remote = old })
	return l
}
func (l *receiptsLab) RoundTrip(r *http.Request) (*http.Response, error) {
	defer r.Body.Close()
	var cmd struct{ Msg Signed }
	d := json.NewDecoder(r.Body)
	d.UseNumber()
	if err := d.Decode(&cmd); err != nil {
		l.t.Fatal(err)
	}
	op := r.URL.Path[len("/v1/"):]
	if !valid50(cmd.Msg, op, l.a.keys.pub) {
		l.t.Fatal("unsigned")
	}
	page := Page{}
	switch op {
	case "drop":
		page.Entry = l.right
	case "history", "sync":
		page.Entry = l.left
		page.Remote = l.right
		page.Devices = l.devices
		roster := contactKeys{}
		for _, card := range []string{str(l.left.Msg.P, "card"), str(l.right.Msg.P, "card")} {
			k, b, _ := peer(card)
			roster[k] = b
		}
		for _, cert := range l.devices {
			k, b, _ := peer(str(cert.P, "card"))
			roster[k] = b
		}
		page.Roster = roster.fingerprint()
		for _, line := range l.history {
			if line.Seq > num(cmd.Msg.P["after"]) {
				page.Lines = append(page.Lines, line)
			}
		}
	case "line":
		l.tried = append(l.tried, cmd.Msg)
		if len(l.tried) == l.rejectAt {
			return &http.Response{StatusCode: 429, Body: http.NoBody, Header: make(http.Header)}, nil
		}
		page.ID = ref(cmd.Msg)
		dupe := false
		for _, v := range l.history {
			if ref(v.Msg) == page.ID {
				dupe = true
			}
		}
		if l.skip > 0 {
			l.skip--
		} else if !dupe {
			l.history = append(l.history, Line{Seq: int64(len(l.history) + 1), Msg: cmd.Msg})
		}
		if l.lose > 0 {
			l.lose--
			return nil, errors.New("test dropped response")
		}
	default:
		l.t.Fatal("unexpected request")
	}
	p, _ := json.Marshal(page)
	return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(p)), Header: make(http.Header)}, nil
}

func TestAckLostDoesNotPublishTwiceAfterRestart(t *testing.T) {
	l := setupReceipt(t)
	x := l.input("one user action")
	if _, e := l.a.action(x); e == nil {
		t.Fatal("unverified delivery")
	}
	if len(l.history) != 1 || len(l.tried) != 2 || ref(l.tried[0]) != ref(l.tried[1]) {
		t.Fatal("retry did not reuse the original ID")
	}
	l.reload()
	l.a.action(x)
	if len(l.history) != 1 || len(l.tried) != 2 {
		t.Fatalf("after reopening one user action: %d unique relay entries, %d writes", len(l.history), len(l.tried))
	}
}
func (l *receiptsLab) lost(missing bool) (Input, string) {
	l.t.Helper()
	x := l.input("a private draft · 控制样本")
	x.Attempt = random(16)
	if missing {
		l.skip = 2
	}
	if _, e := l.a.action(x); !errors.Is(e, errUncertain) {
		l.t.Fatal("need an ambiguous outcome", e)
	}
	if len(l.tried) != 2 {
		l.t.Fatal("attempt count")
	}
	id := ref(l.tried[0])
	data, e := os.ReadFile(filepath.Join(l.a.dir, "state.json"))
	if e != nil || bytes.Contains(data, []byte(x.Text)) || !bytes.Contains(data, []byte(id)) {
		l.t.Fatal("unsafe journal")
	}
	l.reload()
	return x, id
}
func (l *receiptsLab) status(x Input) Obj {
	l.t.Helper()
	x.Op = "sync"
	x.Text = ""
	r, e := l.a.action(x)
	if e != nil {
		l.t.Fatal(e)
	}
	return r.(Obj)
}
func (l *receiptsLab) pending(x Input) Obj {
	l.t.Helper()
	p, ok := l.status(x)["pending"].(Obj)
	if !ok {
		l.t.Fatal("missing journal")
	}
	return p
}
func TestRecoveredByOriginalIDAfterCursor(t *testing.T) {
	l := setupReceipt(t)
	x, id := l.lost(false)
	x.After = 1
	r := l.status(x)
	if r["recovered"] != id || r["queued"] != id || r["pending"] != nil || len(r["rows"].([]Obj)) != 0 {
		t.Fatal("incorrect recovery")
	}
	if len(l.tried) != 2 {
		t.Fatal("sync sent a message")
	}
	l.reload()
	if len(l.a.Flights) != 0 || l.status(x)["recovered"] != nil {
		t.Fatal("unfinished journal")
	}
	if _, err := l.a.action(x); err == nil || len(l.tried) != 2 {
		t.Fatal("duplicate client action")
	}
	x.Attempt = random(16)
	if other, err := l.a.action(x); err != nil || other == id || len(l.history) != 2 {
		t.Fatal("a second intentional identical message needs a distinct ID")
	}
}

func TestUnknownNeedsConsentAndOriginalCiphertext(t *testing.T) {
	l := setupReceipt(t)
	x, id := l.lost(true)
	for i := 0; i < 3; i++ {
		p := l.pending(x)
		if p["id"] != id || p["text"] != x.Text || p["retry"] != true || len(l.tried) != 2 {
			t.Fatal("read-only reconciliation")
		}
	}
	x.Text = "changed"
	x.Op = "retryLine"
	x.ID = id
	if _, e := l.a.action(x); e == nil {
		t.Fatal("edited pending line")
	}
	x.Text = ""
	x.ID = random(32)
	if _, e := l.a.action(x); e == nil {
		t.Fatal("wrong id")
	}
	x.ID = id
	if got, e := l.a.action(x); e != nil || got != id || len(l.history) != 1 || len(l.tried) != 3 {
		t.Fatal("retry", e)
	}
	for _, m := range l.tried {
		if ref(m) != id || l.tried[0].Sig != m.Sig {
			t.Fatal("new envelope")
		}
	}
	if _, e := l.a.action(x); e == nil || len(l.tried) != 3 {
		t.Fatal("duplicate retry")
	}
}
func TestRetryReconcilesBeforeSending(t *testing.T) {
	l := setupReceipt(t)
	x, id := l.lost(true)
	_ = l.pending(x)
	l.history = []Line{{Seq: 2, Msg: l.tried[0]}}
	x.ID = id
	x.Op = "retryLine"
	x.Text = ""
	if got, e := l.a.action(x); e != nil || got != id || len(l.tried) != 2 {
		t.Fatal("late delivery retried")
	}
}
func TestExplicitDismissOnlyDropsLocalJob(t *testing.T) {
	l := setupReceipt(t)
	x, id := l.lost(false)
	x.Op = "dismissLine"
	x.ID = random(32)
	if _, e := l.a.action(x); e == nil {
		t.Fatal("wrong id")
	}
	x.ID = id
	if _, e := l.a.action(x); e != nil {
		t.Fatal(e)
	}
	l.reload()
	if len(l.a.Flights) != 0 || len(l.tried) != 2 || len(l.history) != 1 {
		t.Fatal("dismiss was treated as delivery or recall")
	}
}
func TestInvalidHistoryDoesNotSettle(t *testing.T) {
	l := setupReceipt(t)
	x, _ := l.lost(false)
	l.history[0].Msg.Sig = random(64)
	x.Op = "sync"
	if _, e := l.a.action(x); e == nil || len(l.a.Flights) != 1 || len(l.tried) != 2 {
		t.Fatal("accepted unauthenticated history")
	}
}
func TestTamperedFlightNeverReposts(t *testing.T) {
	l := setupReceipt(t)
	x, id := l.lost(true)
	f := l.a.Flights[x.Epoch]
	f.Binding.P["attachments"] = "not trusted"
	x.Op = "retryLine"
	x.ID = id
	x.Text = ""
	if _, e := l.a.action(x); e == nil || len(l.tried) != 2 {
		t.Fatal("tampered journal")
	}
}
func TestJournalWriteFailureBlocksSend(t *testing.T) {
	l := setupReceipt(t)
	l.a.dir = filepath.Join(l.a.dir, "missing-folder")
	if _, e := l.a.action(l.input("draft")); e == nil || len(l.tried) > 0 || len(l.a.Flights) > 0 {
		t.Fatal("send before durable write")
	}
}
func TestSettlementWriteFailureKeepsOriginal(t *testing.T) {
	l := setupReceipt(t)
	x, id := l.lost(false)
	original := l.a.dir
	l.a.dir = filepath.Join(original, "missing-folder")
	x.Op = "sync"
	if _, e := l.a.action(x); e == nil || len(l.a.Flights) != 1 {
		t.Fatal("lost guard after failed commit")
	}
	l.a.dir = original
	if l.status(x)["recovered"] != id || len(l.tried) != 2 {
		t.Fatal("recovery after disk error")
	}
}
func TestOnlyOriginalThreadCanResolve(t *testing.T) {
	l := setupReceipt(t)
	x, id := l.lost(true)
	x.Epoch = random(32) + "." + random(32)
	if l.status(x)["pending"] != nil {
		t.Fatal("journal crossed threads")
	}
	x.Op = "retryLine"
	x.ID = id
	x.Text = ""
	if _, e := l.a.action(x); e == nil || len(l.tried) != 2 {
		t.Fatal("stale epoch sent")
	}
}
func TestParallelRetryHasOneWinner(t *testing.T) {
	l := setupReceipt(t)
	x, id := l.lost(true)
	x.Op = "retryLine"
	x.ID = id
	x.Text = ""
	result := make(chan bool, 8)
	for i := 0; i < 8; i++ {
		go func() { v, e := l.a.action(x); result <- e == nil && v == id }()
	}
	won := 0
	for i := 0; i < 8; i++ {
		if <-result {
			won++
		}
	}
	if won != 1 || len(l.tried) != 3 || len(l.history) != 1 {
		t.Fatalf("accepted %d concurrent actions", won)
	}
}
func (l *receiptsLab) attach(owner, device *Keys) {
	cert := signed50(owner.ed, Obj{"kind": "attach50", "name": "larch", "card": device.card, "at": timestamp() - 1, "until": timestamp() + 1200, "nonce": random(16)})
	l.devices = []Signed{cert}
}
func TestRetryRejectsReissuedCertificateEvenSameKeys(t *testing.T) {
	l := setupReceipt(t)
	device := actor(t).keys
	l.attach(l.b.keys, device)
	x, id := l.lost(true)
	if l.pending(x)["retry"] != true {
		t.Fatal("initial attachment")
	}
	l.attach(l.b.keys, device)
	no := l.pending(x)
	if no["retry"] != false || no["text"] != nil {
		t.Fatal("binding not renewed")
	}
	x.Op = "retryLine"
	x.Text = ""
	x.ID = id
	if _, e := l.a.action(x); !errors.Is(e, errChanged) || len(l.tried) != 2 {
		t.Fatal("inherited old device grant")
	}
}
func TestNewDeviceCannotInheritPendingLine(t *testing.T) {
	l := setupReceipt(t)
	x, id := l.lost(true)
	l.attach(l.a.keys, actor(t).keys)
	info := l.pending(x)
	if info["text"] != nil || info["retry"] != false {
		t.Fatal("new device")
	}
	x.ID = id
	x.Op = "retryLine"
	x.Text = ""
	if _, e := l.a.action(x); e == nil || len(l.tried) != 2 {
		t.Fatal("new encryption target")
	}
}
func TestSecondaryRechecksAuthorizationAfterRestart(t *testing.T) {
	l := setupReceipt(t)
	owner := l.a.keys
	guest := actor(t)
	guest.Name = l.a.Name
	guest.Linked = owner.pub
	l.attach(owner, guest.keys)
	l.a = guest
	x, id := l.lost(true)
	if p := l.pending(x); p["text"] != x.Text || p["retry"] != true {
		t.Fatal("missing local guest message")
	}
	l.devices = nil
	x.ID = id
	x.Text = ""
	x.Op = "retryLine"
	if _, e := l.a.action(x); e == nil || len(l.tried) != 2 {
		t.Fatal("revoked guest sent")
	}
	x.Op = "sync"
	if _, e := l.a.action(x); e == nil {
		t.Fatal("revoked guest read pending message")
	}
}
func TestSecondaryCanRecoverMatchingLine(t *testing.T) {
	l := setupReceipt(t)
	owner := l.a.keys
	guest := actor(t)
	guest.Name = l.a.Name
	guest.Linked = owner.pub
	l.attach(owner, guest.keys)
	l.a = guest
	x, id := l.lost(false)
	l.history[0].Cert = &l.devices[0]
	if l.status(x)["recovered"] != id || len(l.tried) != 2 {
		t.Fatal("missing signed guest recovery")
	}
}
func TestAfterRetryWindowNeverSignsAgain(t *testing.T) {
	l := setupReceipt(t)
	x, id := l.lost(true)
	f := l.a.Flights[x.Epoch]
	then := num(f.Envelope.Msg.P["at"])
	original := journalTime
	journalTime = func() int64 { return then + repeatWindow }
	t.Cleanup(func() { journalTime = original })
	p := l.pending(x)
	if p["retry"] != false || p["text"] != x.Text {
		t.Fatal("expired retry remained active")
	}
	x.ID = id
	x.Op = "retryLine"
	x.Text = ""
	if _, e := l.a.action(x); e == nil || len(l.tried) != 2 {
		t.Fatal("expired retry")
	}
	if e := l.a.pruneJournal(then + localWindow); e != nil || len(l.a.Flights) != 0 {
		t.Fatal("retention")
	}
	l.reload()
	if len(l.a.Flights) != 0 {
		t.Fatal("expired record restored")
	}
}
func TestMissingHistoryWithOtherValidMessageIsNotEvidence(t *testing.T) {
	l := setupReceipt(t)
	x, _ := l.lost(true)
	k := l.a.keys
	another, e := k.encryptLine(Obj{"sender": k.pub, "target": l.b.keys.pub, "epoch": l.epoch, "name": l.a.Name}, chatKeys(t, k, l.b.keys), x.Text)
	if e != nil {
		t.Fatal(e)
	}
	l.history = []Line{{Seq: 1, Msg: another}}
	if l.pending(x)["retry"] != true || len(l.tried) != 2 {
		t.Fatal("same text treated as same identity")
	}
}
func TestFriendRemovalForgetsOnlyMatchingFlight(t *testing.T) {
	l := setupReceipt(t)
	x, _ := l.lost(true)
	if err := l.a.forgetChat(actor(t).keys.pub); err != nil || len(l.a.Flights) != 1 {
		t.Fatal("other contact")
	}
	if err := l.a.forgetChat(l.b.keys.pub); err != nil {
		t.Fatal(err)
	}
	l.reload()
	if l.status(x)["pending"] != nil {
		t.Fatal("forgotten flight restored")
	}
}
func TestFirstRejectionKeepsDraftButNoFlight(t *testing.T) {
	l := setupReceipt(t)
	l.rejectAt = 1
	if _, e := l.a.action(l.input("rejected")); !errors.Is(e, errNameRate) {
		t.Fatal("first rejection")
	}
	l.reload()
	if len(l.a.Flights) != 0 || len(l.history) != 0 || len(l.tried) != 1 {
		t.Fatal("rejected send looks pending")
	}
}
func TestSecondRejectionCannotEraseUncertainFirstAttempt(t *testing.T) {
	l := setupReceipt(t)
	l.rejectAt = 2
	x := l.input("uncertain first")
	if _, e := l.a.action(x); !errors.Is(e, errUncertain) {
		t.Fatal("first attempt still ambiguous")
	}
	l.reload()
	if len(l.a.Flights) != 1 || l.status(x)["recovered"] != ref(l.tried[0]) || len(l.history) != 1 {
		t.Fatal("missing first commit")
	}
}
func TestLostLocalResponseMatchesOriginalAttemptAfterOtherSends(t *testing.T) {
	l := setupReceipt(t)
	l.lose = 0
	x := l.input("first tap")
	x.Attempt = random(16)
	id, e := l.a.action(x)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = l.a.action(l.input("other tap")); e != nil {
		t.Fatal(e)
	}
	l.reload()
	x.After = 2
	if q := l.status(x); q["queued"] != id || len(q["rows"].([]Obj)) != 0 {
		t.Fatal("receipt lost at local boundary")
	}
	if _, e = l.a.action(x); e == nil || len(l.tried) != 2 {
		t.Fatal("stale intent sent again")
	}
	l.history = l.history[1:]
	q := l.status(x)
	if q["queued"] != nil || q["recorded"] != true {
		t.Fatal("older receipt should not claim current coverage")
	}
}
func TestBadSequenceDoesNotConsumeFlight(t *testing.T) {
	l := setupReceipt(t)
	x, _ := l.lost(false)
	l.history = append(l.history, l.history[0])
	x.Op = "sync"
	if _, e := l.a.action(x); e == nil || len(l.a.Flights) != 1 {
		t.Fatal("non-increasing history")
	}
}

func TestDroppedFriendCancelsServiceEvenOnDiskFailure(t *testing.T) {
	l := setupReceipt(t)
	x, _ := l.lost(true)
	l.a.Host = Grant{Epoch: x.Epoch, Card: x.Card, Until: timestamp() + 300}
	stopped := false
	l.a.stop = func() { stopped = true }
	l.a.dir = filepath.Join(l.a.dir, "no-disk")
	if _, e := l.a.action(Input{Op: "drop", Card: x.Card}); e == nil {
		t.Fatal("expected storage error")
	}
	if !stopped || !l.a.Host.Stopped {
		t.Fatal("storage failure prevented local cancellation")
	}
}
