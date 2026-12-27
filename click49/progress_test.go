package main

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func fakeInbox(t *testing.T, rows ...Obj) {
	t.Helper()
	old := remote
	t.Cleanup(func() { remote = old })
	data, e := json.Marshal(Obj{"inbox": rows})
	if e != nil {
		t.Fatal(e)
	}
	remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
		if r.URL.Path != "/v1/inbox" {
			t.Fatalf("unexpected outbound request %s", r.URL.Path)
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(data)))}, nil
	})}
}
func seenLine(a *App, b *App, epoch string, seq int64) Input {
	x := Input{Op: "shown", Epoch: epoch, Card: b.keys.card, Items: []string{random(32)}}
	a.observe(x.Items[0], x, Line{Seq: seq, Msg: Signed{P: Obj{"at": timestamp()}}})
	return x
}
func TestScrollingPastMessagesKeepsHolesAfterRestart(t *testing.T) {
	a, b := actor(t), actor(t)
	a.Name = "alpha"
	ep := random(32) + "." + random(32)
	other := random(32) + "." + random(32)
	fakeInbox(t, Obj{"epoch": ep, "seq": 31}, Obj{"epoch": other, "seq": 32}, Obj{"epoch": ep, "seq": 40}, Obj{"epoch": ep, "seq": 80})
	x := seenLine(a, b, ep, 80)
	if _, e := a.action(x); e != nil {
		t.Fatal(e)
	}
	d, e := os.ReadFile(filepath.Join(a.dir, "state.json"))
	if e != nil || strings.Contains(string(d), x.Card) || strings.Contains(string(d), x.Items[0]) {
		t.Fatal("stored peer card or message ID")
	}
	again, e := load(a.dir)
	if e != nil {
		t.Fatal(e)
	}
	for i, seq := range []int64{40, 40, 31, 80} {
		counts, hi, e := again.pending()
		if e != nil || counts[ep] != []int{2, 1, 1, 0}[i] || counts[other] != 1 || hi != []int64{40, 32, 32, 32}[i] {
			t.Fatalf("step %d: unread=%d other=%d newest=%d error=%v", i, counts[ep], counts[other], hi, e)
		}
		if _, e := again.action(seenLine(again, b, ep, seq)); e != nil {
			t.Fatal(e)
		}
	}
}
func TestSharedDisplayHintSuppressesOnlyMatchingReminder(t *testing.T) {
	a := actor(t)
	a.Name = "alpha"
	a.Prefs.Alerts = true
	a.Notified = 6
	ep := random(32) + "." + random(32)
	fakeInbox(t, Obj{"epoch": ep, "seq": 6}, Obj{"epoch": ep, "seq": 8, "shown": true})
	counts, hi, e := a.pending()
	if e != nil || counts[ep] != 1 || hi != 6 || a.notifyNew() {
		t.Fatalf("unread=%d newest=%d error=%v", counts[ep], hi, e)
	}
	if a.Notified != 6 || len(a.Read) != 0 {
		t.Fatal("mailbox rewrote local state")
	}
	fakeInbox(t, Obj{"epoch": ep, "seq": 6}, Obj{"epoch": ep, "seq": 8})
	if !a.notifyNew() || a.notifyNew() || a.Notified != 8 {
		t.Fatal("transient hint persisted or duplicated")
	}
}
func TestShownRowsStillValidateOrder(t *testing.T) {
	a := actor(t)
	a.Name = "alpha"
	ep := random(32) + "." + random(32)
	for _, i := range []int64{2, 3, 9007199254740992} {
		fakeInbox(t, Obj{"epoch": ep, "seq": 3, "shown": true}, Obj{"epoch": ep, "seq": i})
		if _, _, e := a.pending(); e != errProof {
			t.Fatal("invalid row accepted", i)
		}
	}
}
func TestFailedLocalSaveDoesNotAcknowledge(t *testing.T) {
	a, b := actor(t), actor(t)
	a.Name = "alpha"
	ep := random(32) + "." + random(32)
	fakeInbox(t, Obj{"epoch": ep, "seq": 2}, Obj{"epoch": ep, "seq": 3})
	if _, e := a.action(seenLine(a, b, ep, 2)); e != nil {
		t.Fatal(e)
	}
	a.dir = filepath.Join(a.dir, "absent")
	a.Prefs.ReadReceipts = true
	if _, e := a.action(seenLine(a, b, ep, 3)); e == nil {
		t.Fatal("write failure ignored")
	}
	counts, hi, e := a.pending()
	if e != nil || counts[ep] != 1 || hi != 3 || a.Read[ep] != 2 {
		t.Fatal("in-memory state advanced after failed write")
	}
}

func TestMigrationDoesNotExtendLegacyCursorOverNewHoles(t *testing.T) {
	a, b := actor(t), actor(t)
	a.Name = "alpha"
	ep := random(32) + "." + random(32)
	a.Read = map[string]int64{ep: 44}
	if e := a.save(); e != nil {
		t.Fatal(e)
	}
	fakeInbox(t, Obj{"epoch": ep, "seq": 20}, Obj{"epoch": ep, "seq": 44}, Obj{"epoch": ep, "seq": 65}, Obj{"epoch": ep, "seq": 98})
	again, e := load(a.dir)
	if e != nil {
		t.Fatal(e)
	}
	if c, _, err := again.pending(); err != nil || c[ep] != 2 {
		t.Fatal("old progress was lost")
	}
	if _, err := again.action(seenLine(again, b, ep, 98)); err != nil {
		t.Fatal(err)
	}
	next, err := load(a.dir)
	if err != nil {
		t.Fatal(err)
	}
	if c, h, err := next.pending(); err != nil || c[ep] != 1 || h != 65 || next.Views[ep].Prior != 44 || next.Read[ep] != 98 {
		t.Fatal("old cursor crossed a new hole")
	}
}
func TestWindowRetentionAndIsolation(t *testing.T) {
	a := actor(t)
	first := random(32) + "." + random(32)
	var seqs []int64
	for i := int64(125); i > 0; i-- {
		seqs = append(seqs, i*3, i*3)
	}
	if e := a.markShown(first, seqs); e != nil {
		t.Fatal(e)
	}
	if len(a.Views[first].Seqs) != 100 || !a.locallyShown(first, 78) || a.locallyShown(first, 77) || a.locallyShown(first, 75) {
		t.Fatal("window retention or gap")
	}
	for i := int64(1); i <= 128; i++ {
		ep := random(32) + "." + random(32)
		if e := a.markShown(ep, []int64{400 + i}); e != nil {
			t.Fatal(e)
		}
	}
	if len(a.Read) != 128 || len(a.Views) != 128 || a.locallyShown(first, 375) || a.Read[first] != 0 {
		t.Fatal("epoch retention or leak")
	}
}
func TestDisplayBatchRejectsUnknownIDsBeforeMarking(t *testing.T) {
	a, b := actor(t), actor(t)
	a.Name = "alpha"
	ep := random(32) + "." + random(32)
	fakeInbox(t)
	x := seenLine(a, b, ep, 25)
	x.Items = append(x.Items, random(32))
	if _, e := a.action(x); e != errProof || len(a.Read) > 0 || len(a.Views) > 0 {
		t.Fatal("partial progress from mixed batch")
	}
	for _, i := range []int64{0, -1, maxSequence + 1} {
		if _, e := a.action(seenLine(a, b, ep, i)); e != errProof {
			t.Fatal("invalid sequence")
		}
	}
}
func TestAlertCanRetryAfterWriteFailure(t *testing.T) {
	a := actor(t)
	a.Name = "alpha"
	a.Prefs.Alerts = true
	fakeInbox(t, Obj{"epoch": random(32) + "." + random(32), "seq": 12})
	dir := a.dir
	a.dir = filepath.Join(dir, "absent")
	if a.notifyNew() || a.Notified != 0 {
		t.Fatal("failed alert write advanced progress")
	}
	a.dir = dir
	if !a.notifyNew() || a.notifyNew() {
		t.Fatal("failed to retry notification once")
	}
}
