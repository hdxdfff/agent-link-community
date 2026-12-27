package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

const memoText = "明晚准备两份观测记录，下一步再确认。"

// Exercise the same local operations as the desktop. The relay is in memory.
func (l *receiptsLab) draftInput(op, text, id string) Input {
	x := l.input(text)
	x.Op = op
	x.DraftID = id
	return x
}
func (l *receiptsLab) draftAPI(op, text, id string) Obj {
	l.t.Helper()
	v, e := l.a.action(l.draftInput(op, text, id))
	if e != nil {
		l.t.Fatal(op, e)
	}
	return v.(Obj)
}
func (l *receiptsLab) saveMemo() string {
	l.t.Helper()
	l.draftAPI("sync", "", "")
	d := l.draftAPI("saveDraft", memoText, "")
	if len(str(d, "id")) != 64 || num(d["until"]) <= timestamp() {
		l.t.Fatal("missing draft metadata")
	}
	return str(d, "id")
}

func TestDraftIsExplicitAndLocal(t *testing.T) {
	l := setupReceipt(t)
	if _, e := l.a.action(l.draftInput("saveDraft", memoText, "")); e == nil {
		t.Fatal("unverified contact")
	}
	l.draftAPI("sync", "", "")
	if len(l.a.Drafts) != 0 {
		t.Fatal("sync must not save")
	}
	link := remote
	remote = &http.Client{Transport: denyDraftIO{t}}
	d := l.draftAPI("saveDraft", memoText, "")
	remote = link
	l.reload()
	file, e := os.ReadFile(filepath.Join(l.a.dir, "state.json"))
	if e != nil || bytes.Contains(file, []byte(memoText)) || len(l.a.Flights) > 0 || len(l.history) > 0 {
		t.Fatal("unencrypted data or send")
	}
	for _, op := range []string{"sync", "state"} {
		data, e := l.a.action(l.draftInput(op, "", ""))
		if e != nil {
			t.Fatal(e)
		}
		b, _ := json.Marshal(data)
		if bytes.Contains(b, []byte(memoText)) {
			t.Fatal("unexpected cleartext")
		}
	}
	if got := l.draftAPI("openDraft", "", str(d, "id")); got["text"] != memoText {
		t.Fatal("restart")
	}
	if len(l.tried) > 0 {
		t.Fatal("draft generated traffic")
	}
}

type denyDraftIO struct{ t *testing.T }

func (d denyDraftIO) RoundTrip(*http.Request) (*http.Response, error) {
	d.t.Fatal("saving a draft must never use a network request")
	return nil, nil
}

func TestDraftOnlyCurrentThreadAndRoster(t *testing.T) {
	l := setupReceipt(t)
	id := l.saveMemo()
	x := l.draftInput("openDraft", "", id)
	x.Epoch = random(32) + "." + random(32)
	if _, e := l.a.action(x); e == nil {
		t.Fatal("other relationship")
	}
	l.attach(l.b.keys, actor(t).keys)
	for _, op := range []string{"openDraft", "line"} {
		body := ""
		if op == "line" {
			body = memoText
		}
		if _, e := l.a.action(l.draftInput(op, body, id)); e == nil {
			t.Fatal("changed roster", op)
		}
	}
	if len(l.tried) != 0 {
		t.Fatal("a new device was included")
	}
}

func TestDraftCASAndClear(t *testing.T) {
	l := setupReceipt(t)
	initial := l.saveMemo()
	second := str(l.draftAPI("saveDraft", "后一份", initial), "id")
	if second == initial {
		t.Fatal("version unchanged")
	}
	for _, op := range []string{"saveDraft", "openDraft", "forgetDraft", "line"} {
		body := ""
		if op == "line" || op == "saveDraft" {
			body = "旧窗口的消息"
		}
		if _, e := l.a.action(l.draftInput(op, body, initial)); e == nil {
			t.Fatal(op)
		}
	}
	if l.draftAPI("openDraft", "", second)["text"] != "后一份" {
		t.Fatal("overwritten")
	}
	if _, e := l.a.action(l.draftInput("forgetDraft", "", second)); e != nil {
		t.Fatal(e)
	}
	l.reload()
	if len(l.a.Drafts) != 0 {
		t.Fatal("deletion was not durable")
	}
}

func TestDraftConcurrentUpdates(t *testing.T) {
	l := setupReceipt(t)
	id := l.saveMemo()
	var wg sync.WaitGroup
	result := make(chan bool, 2)
	for _, body := range []string{"甲", "乙"} {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, e := l.a.action(l.draftInput("saveDraft", body, id))
			result <- e == nil
		}()
	}
	wg.Wait()
	if (<-result) == (<-result) {
		t.Fatal("one stale window must lose")
	}
}
func TestDraftRollbackOnFailedWrite(t *testing.T) {
	l := setupReceipt(t)
	id := l.saveMemo()
	dir := l.a.dir
	l.a.dir = filepath.Join(dir, "not-here")
	for _, op := range []string{"saveDraft", "forgetDraft"} {
		x := l.draftInput(op, "changed", id)
		if op == "forgetDraft" {
			x.Text = ""
		}
		if _, e := l.a.action(x); e == nil {
			t.Fatal(op)
		}
	}
	l.a.dir = dir
	if l.draftAPI("openDraft", "", id)["text"] != memoText {
		t.Fatal("memory ahead of disk")
	}
	l.reload()
	if l.draftAPI("openDraft", "", id)["text"] != memoText {
		t.Fatal("disk changed")
	}
}

func TestDraftDocumentIntegrity(t *testing.T) {
	l := setupReceipt(t)
	id := l.saveMemo()
	f := l.a.Drafts[l.epoch]
	f.P["box"] = "tampered"
	if _, e := l.a.action(l.draftInput("openDraft", "", id)); e == nil {
		t.Fatal("old ID on altered draft")
	}
	if _, e := l.a.action(l.draftInput("openDraft", "", ref(f))); e == nil {
		t.Fatal("edited body accepted")
	}
	if _, e := l.a.action(l.draftInput("line", memoText, ref(f))); e == nil {
		t.Fatal("edited body sent")
	}
}
func TestDraftRetirement(t *testing.T) {
	l := setupReceipt(t)
	l.saveMemo()
	if e := l.a.pruneJournal(timestamp() + localWindow); e != nil {
		t.Fatal(e)
	}
	l.reload()
	if len(l.a.Drafts) > 0 {
		t.Fatal("expired draft remained")
	}
	l.saveMemo()
	if e := l.a.forgetChat(l.b.keys.pub); e != nil {
		t.Fatal(e)
	}
	l.reload()
	if len(l.a.Drafts) > 0 {
		t.Fatal("dropped chat")
	}
}
func TestDraftLimitsAndCapacity(t *testing.T) {
	l := setupReceipt(t)
	l.draftAPI("sync", "", "")
	for _, text := range []string{"", " \t \n", strings.Repeat("春", 467)} {
		if _, e := l.a.action(l.draftInput("saveDraft", text, "")); e == nil {
			t.Fatal("invalid text")
		}
	}
	for i := 0; i < draftCapacity; i++ {
		l.epoch = random(32) + "." + random(32)
		l.draftAPI("sync", "", "")
		l.draftAPI("saveDraft", strings.Repeat("x", 1400), "")
	}
	l.epoch = random(32) + "." + random(32)
	l.draftAPI("sync", "", "")
	if _, e := l.a.action(l.draftInput("saveDraft", "extra", "")); e == nil || len(l.a.Drafts) != draftCapacity {
		t.Fatal("unexpected eviction")
	}
}

func TestDraftSentOnlyOnUserActionAndRetiredAfterAck(t *testing.T) {
	l := setupReceipt(t)
	id := l.saveMemo()
	for i := 0; i < 3; i++ {
		l.reload()
		l.draftAPI("sync", "", "")
		l.draftAPI("openDraft", "", id)
	}
	if len(l.tried) != 0 || len(l.a.Flights) != 0 {
		t.Fatal("unrequested transmission")
	}
	msg := l.draftInput("line", memoText+" 确认。", id)
	if _, e := l.a.action(msg); e == nil {
		t.Fatal("expected ambiguous ACK")
	}
	if len(l.a.Drafts) != 1 || len(l.a.Flights) != 1 || len(l.history) != 1 {
		t.Fatal("incomplete journal")
	}
	if _, e := l.a.action(l.draftInput("saveDraft", "overwrite", id)); e == nil {
		t.Fatal("overwrote pending version")
	}
	if _, e := l.a.action(l.draftInput("openDraft", "", id)); e == nil {
		t.Fatal("offered draft twice")
	}
	l.reload()
	got := l.draftAPI("sync", "", "")
	if got["draft"] != nil || got["recovered"] == nil || len(l.history) != 1 {
		t.Fatal("duplicate or incomplete resolution")
	}
	l.reload()
	if len(l.a.Drafts) != 0 || len(l.a.Flights) != 0 {
		t.Fatal("draft not retired")
	}
	if _, e := l.a.action(msg); e == nil || len(l.history) != 1 {
		t.Fatal("stale window resubmitted")
	}
}
func TestDraftRetainedOnInitialRefusal(t *testing.T) {
	l := setupReceipt(t)
	id := l.saveMemo()
	l.rejectAt = 1
	if _, e := l.a.action(l.draftInput("line", memoText, id)); e == nil {
		t.Fatal("expected 429")
	}
	l.reload()
	if l.draftAPI("openDraft", "", id)["text"] != memoText || len(l.a.Flights) > 0 {
		t.Fatal("lost after refusal")
	}
}
func TestAnotherMessageDoesNotConsumeAnUnopenedDraft(t *testing.T) {
	l := setupReceipt(t)
	id := l.saveMemo()
	l.lose = 0
	if _, e := l.a.action(l.input("另一条普通消息")); e != nil {
		t.Fatal(e)
	}
	l.reload()
	if l.draftAPI("openDraft", "", id)["text"] != memoText || len(l.history) != 1 {
		t.Fatal("unrelated draft consumed")
	}
}
func TestDraftExplicitDiscardAfterAnUnconfirmedSend(t *testing.T) {
	l := setupReceipt(t)
	id := l.saveMemo()
	l.skip = 2
	if _, e := l.a.action(l.draftInput("line", memoText, id)); e == nil {
		t.Fatal("unconfirmed")
	}
	x := l.draftInput("dismissLine", "", "")
	x.ID = ref(l.a.Flights[l.epoch].Envelope.Msg)
	if _, e := l.a.action(x); e != nil {
		t.Fatal(e)
	}
	l.reload()
	if len(l.a.Drafts) != 0 || len(l.a.Flights) != 0 || len(l.history) != 0 {
		t.Fatal("dismissed original retained")
	}
}
func TestDraftBoundToGuestCertificate(t *testing.T) {
	l := setupReceipt(t)
	owner := l.a.keys
	guest := actor(t)
	guest.Linked = owner.pub
	guest.Name = l.a.Name
	l.attach(owner, guest.keys)
	l.a = guest
	id := l.saveMemo()
	if num(l.a.Drafts[l.epoch].P["until"]) != num(l.devices[0].P["until"]) {
		t.Fatal("retention past grant")
	}
	l.reload()
	if l.draftAPI("openDraft", "", id)["text"] != memoText {
		t.Fatal("missing linked draft")
	}
	l.devices = nil
	if _, e := l.a.action(l.draftInput("openDraft", "", id)); e == nil {
		t.Fatal("read after revocation")
	}
	if _, e := l.a.action(l.draftInput("saveDraft", "extra", id)); e == nil {
		t.Fatal("save after loss of access")
	}
	l.attach(owner, guest.keys)
	if _, e := l.a.action(l.draftInput("openDraft", "", id)); e == nil {
		t.Fatal("fresh grant inherited old draft")
	}
}
func TestDraftNoAccessWhenMarkedRevoked(t *testing.T) {
	l := setupReceipt(t)
	id := l.saveMemo()
	l.a.liveFeed.update("revoked")
	for _, x := range []Input{l.draftInput("openDraft", "", id), l.draftInput("saveDraft", "changed", id), l.draftInput("line", memoText, id)} {
		if _, e := l.a.action(x); e == nil {
			t.Fatal("revoked", x.Op)
		}
	}
	if len(l.tried) > 0 {
		t.Fatal("sent on revoked feed")
	}
}
func TestDraftRefusesForeignLocalIdentity(t *testing.T) {
	l := setupReceipt(t)
	id := l.saveMemo()
	copy := actor(t)
	copy.Drafts = l.a.Drafts
	copy.Name = l.a.Name
	s := l.a.draftSessions[l.epoch]
	s.Owner = copy.keys.pub
	if copy.checkDraft(copy.Drafts[l.epoch], s, l.draftInput("openDraft", "", id)) {
		t.Fatal("wrong local identity")
	}
}
