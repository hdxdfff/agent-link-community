package main

import (
	"bytes"
	"crypto/hpke"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
)

func bookCommand(t *testing.T, a *App, x Input) any {
	t.Helper()
	x.Attempt = a.bookVersion()
	value, e := a.action(x)
	if e != nil {
		t.Fatal(x.Op, e)
	}
	return value
}
func bookSetting(t *testing.T, a *App, value string) {
	t.Helper()
	bookCommand(t, a, Input{Op: "receiptSettings", Decision: value})
}
func reloadBook(t *testing.T, a *App) *App {
	t.Helper()
	b, e := load(a.dir)
	if e != nil {
		t.Fatal(e)
	}
	return b
}
func terminalJob(t *testing.T, a, b *App, verdict string, text string) Request {
	t.Helper()
	until := timestamp() + 600
	offer := b.keys.sign("publish", Obj{"peer": a.keys.pub, "label": "sealed50-sdk-agent", "listed": 0, "limit": 2, "until": until})
	call, e := a.keys.seal("call", Obj{"service": ref(offer)}, b.keys.box.PublicKey(), "request that is not shown")
	if e != nil {
		t.Fatal(e)
	}
	job := ref(call)
	claim := b.keys.sign("claim", Obj{"job": job})
	r := Request{ID: ref(offer), Job: job, Card: b.keys.card, Until: until, Done: true}
	if verdict == "stop" {
		stop := a.keys.sign("stop", Obj{"service": r.ID, "job": job})
		notice := b.keys.sign("noticed", Obj{"job": job, "claim": ref(claim), "stop": ref(stop)})
		r.Stop = &cancellation{Intent: stop, Stage: "cancelled", Claim: &claim, Noticed: &notice}
	} else {
		answer, e := b.keys.seal("answer", Obj{"job": job, "claim": ref(claim)}, a.keys.box.PublicKey(), text)
		if e != nil {
			t.Fatal(e)
		}
		confirm := a.keys.sign("confirm", Obj{"job": job, "answer": ref(answer), "decision": verdict})
		r.Receipt = &Record{Offer: offer, Call: call, Claim: claim, Answer: answer, Confirm: confirm}
	}
	return r
}
func recordBook(t *testing.T, a *App, r Request) {
	t.Helper()
	a.Out = r
	if e := a.save(); e != nil {
		t.Fatal(e)
	}
}

func TestReceiptsOptInAndKeepCurrentSeparately(t *testing.T) {
	a, b := actor(t), actor(t)
	r := terminalJob(t, a, b, "accept", "first only")
	recordBook(t, a, r)
	never := a.bookVersion()
	if a.LocalReceipts != nil || a.book.Enabled || len(a.book.Rows) > 0 {
		t.Fatal("silent retention")
	}
	bookSetting(t, a, "enable")
	a = reloadBook(t, a)
	recordBook(t, a, r)
	if !a.book.Enabled || len(a.book.Rows) != 0 {
		t.Fatal("retroactive capture")
	}
	bookCommand(t, a, Input{Op: "receiptSave", ID: r.Job})
	if _, e := a.action(Input{Op: "receiptSave", ID: r.Job, Attempt: a.bookVersion()}); e == nil {
		t.Fatal("duplicate")
	}
	bookSetting(t, a, "pause")
	r2 := terminalJob(t, a, b, "dispute", "ignored answer")
	recordBook(t, a, r2)
	a = reloadBook(t, a)
	if a.book.Enabled || len(a.book.Rows) != 1 || a.book.find(r2.Job) != -1 {
		t.Fatal("ignored pause")
	}
	if _, e := a.action(Input{Op: "receiptSave", ID: r.Job, Attempt: a.bookVersion()}); e == nil {
		t.Fatal("prior request")
	}
	bookCommand(t, a, Input{Op: "receiptSave", ID: r2.Job})
	if a.book.Enabled || len(a.book.Rows) != 2 {
		t.Fatal("manual retention altered policy")
	}
	bookSetting(t, a, "erase")
	a = reloadBook(t, a)
	if a.LocalReceipts != nil || a.book.Enabled || a.Out.Job != r2.Job || a.result != "ignored answer" {
		t.Fatal("erasure affected the current job")
	}
	if _, e := a.action(Input{Op: "receiptSettings", Decision: "enable", Attempt: never}); e == nil {
		t.Fatal("stale pre-erase window")
	}
}

func TestReceiptsTwoReadersThreeOutcomesOffline(t *testing.T) {
	a, b := actor(t), actor(t)
	bookSetting(t, a, "enable")
	var rows []Request
	for _, s := range []string{"accept", "dispute", "stop"} {
		r := terminalJob(t, a, b, s, "private receipt answer")
		rows = append(rows, r)
		recordBook(t, a, r)
		recordBook(t, a, r)
	}
	a = reloadBook(t, a)
	raw, e := os.ReadFile(filepath.Join(a.dir, "state.json"))
	if e != nil || bytes.Contains(raw, []byte(rows[0].Job)) || bytes.Contains(raw, []byte(rows[1].ID)) || bytes.Contains(raw, []byte("private receipt answer")) {
		t.Fatal("archive leaked prior content")
	}
	if len(a.book.Rows) != 3 || a.bookBroken || !a.book.Enabled {
		t.Fatal("failed to restore signed book")
	}
	old := remote
	t.Cleanup(func() { remote = old })
	remote = &http.Client{Transport: responder(func(*http.Request) (*http.Response, error) { t.Fatal("network on evidence read"); return nil, errProof })}
	listing := bookCommand(t, a, Input{Op: "receipts"}).(Obj)
	data, _ := json.Marshal(listing)
	all := listing["rows"].([]Obj)
	for i, r := range rows {
		pin := requestCode(a.keys.pub, b.keys.pub, r.ID, r.Job)
		if all[2-i]["id"] != r.Job || all[2-i]["status"] != []string{"accept", "dispute", "noticed"}[i] {
			t.Fatal("incorrect ordering")
		}
		if bytes.Contains(data, []byte(pin)) || bytes.Contains(data, []byte("AL49:")) || bytes.Contains(data, []byte("private receipt answer")) {
			t.Fatal("index must not reveal answers, code or ciphertext")
		}
		if bookCommand(t, a, Input{Op: "receiptCheck", ID: r.Job, Code: pin}) != true {
			t.Fatal("same record rejected")
		}
		for j, o := range rows {
			if i != j && bookCommand(t, a, Input{Op: "receiptCheck", ID: o.Job, Code: pin}) != false {
				t.Fatal("crossed verification code")
			}
		}
		out := bookCommand(t, a, Input{Op: "receiptExport", ID: r.Job}).(json.RawMessage)
		var original []byte
		if r.Stop != nil {
			original, _ = json.Marshal(Obj{"format": "AgentLink/Stop/1", "intent": r.Stop.Intent, "claim": r.Stop.Claim, "noticed": r.Stop.Noticed})
			if _, e := a.action(Input{Op: "receiptAnswer", ID: r.Job, Attempt: a.bookVersion()}); e == nil {
				t.Fatal("cancellation has no answer")
			}
		} else {
			original, _ = json.Marshal(r.Receipt)
			if bookCommand(t, a, Input{Op: "receiptAnswer", ID: r.Job}) != "private receipt answer" {
				t.Fatal("wrong historical answer")
			}
		}
		if !bytes.Equal(out, original) {
			t.Fatal("export differs from original proof")
		}
	}
	after, _ := os.ReadFile(filepath.Join(a.dir, "state.json"))
	if !bytes.Equal(raw, after) || a.Host.ID != "" || a.session != nil || a.result != "" {
		t.Fatal("history affected runtime")
	}
}
func TestReceiptsCompletionAndCancellationBoundaries(t *testing.T) {
	l := decisionSetup(t)
	bookSetting(t, l.a, "enable")
	l.loseAfter = true
	if !errors.Is(l.click("accept"), errReviewPending) || len(l.a.book.Rows) != 0 {
		t.Fatal("unconfirmed vote")
	}
	l.reopen(t)
	l.a.tick()
	if len(l.a.book.Rows) != 1 || len(l.attempts) != 1 {
		t.Fatal("lost acknowledgment must resolve once")
	}
	a, b, _, cancel := issuedStop(t)
	bookSetting(t, a, "enable")
	a.Out.Done = true
	a.Out.Stop = &cancellation{Intent: cancel.Intent, Stage: "cancelled", Claim: cancel.Claim}
	recordBook(t, a, a.Out)
	if len(a.book.Rows) != 0 {
		t.Fatal("missing provider acknowledgment")
	}
	a.Out.Stop = cancel
	recordBook(t, a, a.Out)
	if len(a.book.Rows) != 1 || a.book.Rows[0].Stop.Noticed.P["key"] != b.keys.pub {
		t.Fatal("lost verified notice")
	}
}

func TestReceiptsRemovalResistsRestartAndConcurrentWindows(t *testing.T) {
	a, b := actor(t), actor(t)
	bookSetting(t, a, "enable")
	r := terminalJob(t, a, b, "accept", "original answer")
	recordBook(t, a, r)
	version := a.bookVersion()
	var success atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, e := a.action(Input{Op: "receiptRemove", ID: r.Job, Attempt: version}); e == nil {
				success.Add(1)
			}
		}()
	}
	wg.Wait()
	if success.Load() != 1 {
		t.Fatal("expected one deletion")
	}
	for _, op := range []string{"receiptSave", "receiptExport", "receiptCheck", "receiptRemove", "receiptAnswer", "receiptSettings"} {
		if _, e := a.action(Input{Op: op, Attempt: version, ID: r.Job, Decision: "pause"}); e == nil {
			t.Fatal("stale action", op)
		}
	}
	for i := 0; i < 2; i++ {
		a = reloadBook(t, a)
		recordBook(t, a, a.Out)
		if len(a.book.Rows) != 0 || !a.book.Enabled || a.result != "original answer" {
			t.Fatal("record resurrected")
		}
	}
	recordBook(t, a, terminalJob(t, a, b, "accept", "another"))
	if len(a.book.Rows) != 1 || a.book.Rows[0].Job == r.Job {
		t.Fatal("retention did not resume")
	}
}

func TestReceiptsBoundedAndIsolatedAfterEviction(t *testing.T) {
	a, b := actor(t), actor(t)
	bookSetting(t, a, "enable")
	var ids []string
	for i := 0; i < receiptLimit+2; i++ {
		r := terminalJob(t, a, b, "accept", strings.Repeat("a", 1400))
		recordBook(t, a, r)
		ids = append(ids, r.Job)
	}
	a = reloadBook(t, a)
	if len(a.book.Rows) != receiptLimit || a.bookBroken || a.book.find(ids[0]) != -1 || a.book.find(ids[1]) != -1 {
		t.Fatal("overflow")
	}
	for i, row := range a.book.Rows {
		if row.Job != ids[len(ids)-i-1] {
			t.Fatal("row order")
		}
	}
	if raw, _ := json.Marshal(a.LocalReceipts); len(raw) > maxBookSize {
		t.Fatal("unexpected storage size")
	}
}

func TestReceiptsRejectForeignDataWithoutBlockingActiveState(t *testing.T) {
	for _, variant := range []string{"foreign", "corrupt", "wrong-box", "no-signature", "wrong-type", "different-job", "repeated", "bad-receipt", "too-many", "extra-field"} {
		t.Run(variant, func(t *testing.T) {
			a, b := actor(t), actor(t)
			bookSetting(t, a, "enable")
			recordBook(t, a, terminalJob(t, a, b, "dispute", "private"))
			a.Out = Request{}
			switch variant {
			case "foreign":
				wrapper := signed50(b.keys.ed, Obj{"kind": "localReceipts50", "box": str(a.LocalReceipts.P, "box")})
				a.LocalReceipts = &bookEnvelope{Signed: wrapper}
			case "corrupt":
				a.LocalReceipts.P["box"] = str(a.LocalReceipts.P, "box") + "a"
			case "no-signature":
				a.LocalReceipts.Sig = ""
			case "wrong-type":
				a.LocalReceipts.P["kind"] = "other50"
			default:
				book := a.book
				box := a.keys.box.PublicKey()
				switch variant {
				case "wrong-box":
					box = b.keys.box.PublicKey()
				case "different-job":
					book.Rows[0].Job = random(32)
				case "repeated":
					book.Rows = append(book.Rows, book.Rows[0])
				case "bad-receipt":
					book.Rows[0].Record.Confirm.P["decision"] = "accept"
				case "too-many":
					book.Rows = make([]savedReceipt, receiptLimit+1)
				}
				data, _ := json.Marshal(book)
				if variant == "extra-field" {
					data = append([]byte("{\"unexpected\":1,"), data[1:]...)
				}
				ciphertext, err := hpke.Seal(box, hpke.HKDFSHA256(), hpke.AES256GCM(), a.bookInfo(), data)
				if err != nil {
					t.Fatal(err)
				}
				wrapper := signed50(a.keys.ed, Obj{"kind": "localReceipts50", "box": enc.EncodeToString(ciphertext)})
				a.LocalReceipts = &bookEnvelope{Signed: wrapper}
			}
			if e := a.persist(); e != nil {
				t.Fatal(e)
			}
			a = reloadBook(t, a)
			if !a.bookBroken || a.book.Enabled || len(a.book.Rows) != 0 {
				t.Fatal("invalid archive trusted")
			}
			if _, e := a.action(Input{Op: "receiptSettings", Decision: "enable", Attempt: a.bookVersion()}); e == nil {
				t.Fatal("silent replacement")
			}
			a.Prefs.Alerts = true
			if e := a.save(); e != nil {
				t.Fatal("unrelated change blocked")
			}
			if !reloadBook(t, a).bookBroken {
				t.Fatal("silently discarded")
			}
			bookSetting(t, a, "erase")
			if reloadBook(t, a).bookBroken || a.LocalReceipts != nil {
				t.Fatal("cannot reset")
			}
		})
	}
}
func TestReceiptsForeignDeviceAndOriginCannotRead(t *testing.T) {
	a, b := actor(t), actor(t)
	bookSetting(t, a, "enable")
	r := terminalJob(t, a, b, "accept", "sample")
	recordBook(t, a, r)
	foreign := actor(t)
	foreign.LocalReceipts = a.LocalReceipts
	if e := foreign.persist(); e != nil {
		t.Fatal(e)
	}
	if !reloadBook(t, foreign).bookBroken {
		t.Fatal("foreign owner")
	}
	serve := handler("127.0.0.1:45678", "test", a, make(chan struct{}, 1))
	for _, tc := range []struct{ key, origin string }{{"", "http://127.0.0.1:45678"}, {"test", "https://example.invalid"}, {"test", ""}} {
		req := httptest.NewRequest("POST", "http://127.0.0.1:45678/local", strings.NewReader(`{"op":"receipts"}`))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", tc.origin)
		req.Header.Set("X-Local", tc.key)
		res := httptest.NewRecorder()
		serve.ServeHTTP(res, req)
		if res.Code != 403 || res.Body.Len() != 0 {
			t.Fatal("origin bypass")
		}
	}
	a.Linked = b.keys.pub
	if a.receiptStatus() != nil {
		t.Fatal("linked profile has archive metadata")
	}
	for _, op := range []string{"receipts", "receiptSave", "receiptExport", "receiptAnswer", "receiptCheck", "receiptRemove", "receiptSettings"} {
		if _, e := a.action(Input{Op: op, ID: r.Job, Attempt: a.bookVersion(), Decision: "erase"}); e == nil {
			t.Fatal("linked profile", op)
		}
	}
}
func TestReceiptsSaveFailureRollsBackAllChanges(t *testing.T) {
	a, b := actor(t), actor(t)
	bookSetting(t, a, "enable")
	first := terminalJob(t, a, b, "accept", "kept")
	recordBook(t, a, first)
	next := terminalJob(t, a, b, "accept", "never committed")
	version, base := a.bookVersion(), a.dir
	a.dir = filepath.Join(a.dir, "not-created")
	if _, e := a.action(Input{Op: "receiptRemove", ID: first.Job, Attempt: version}); !errors.Is(e, errBookSave) {
		t.Fatal("expected write failure")
	}
	if e := a.storeDecision(next, "lost", ""); !errors.Is(e, errReviewStorage) {
		t.Fatal("decision must stay pending")
	}
	if a.Out.Job != first.Job || a.bookVersion() != version || len(a.book.Rows) != 1 {
		t.Fatal("published failed write")
	}
	a.dir = base
	a = reloadBook(t, a)
	if a.Out.Job != first.Job || len(a.book.Rows) != 1 || a.book.find(next.Job) >= 0 {
		t.Fatal("incorrect durable view")
	}
}
func TestReceiptsNeverCopyImplicitExecutionAuthority(t *testing.T) {
	a, b := actor(t), actor(t)
	bookSetting(t, a, "enable")
	r := terminalJob(t, a, b, "accept", "never promote")
	r.Done = false
	recordBook(t, a, r)
	if len(a.book.Rows) != 0 {
		t.Fatal("pending")
	}
	r.Done = true
	r.Pending = &r.Receipt.Call
	recordBook(t, a, r)
	if len(a.book.Rows) != 0 {
		t.Fatal("queued")
	}
	r.Pending = nil
	r.Receipt.Confirm.Sig = ""
	recordBook(t, a, r)
	if len(a.book.Rows) != 0 {
		t.Fatal("forged")
	}
	if a.receiptStatus()["missed"] != true {
		t.Fatal("automatic retention failure hidden")
	}
	if _, e := a.action(Input{Op: "receiptSave", ID: r.Job, Attempt: a.bookVersion()}); e == nil {
		t.Fatal("manual bypass")
	}
	if _, e := a.action(Input{Op: "receiptSettings", Decision: "enable-all", Attempt: a.bookVersion()}); e == nil {
		t.Fatal("unknown operation")
	}
}

func TestReceiptsBrokenEnvelopePreservesActiveAndBadSection(t *testing.T) {
	for _, tc := range []string{`["bad"]`, `"wrong"`, `{"p":[],"sig":42}`, `{"incompatible":true}`, `{"sig":"wrong","sig":"again"}`} {
		a, b := actor(t), actor(t)
		current := terminalJob(t, a, b, "accept", "response preserved")
		recordBook(t, a, current)
		a.LocalReceipts = &bookEnvelope{unreadable: json.RawMessage(tc)}
		if e := a.persist(); e != nil {
			t.Fatal(e)
		}
		a = reloadBook(t, a)
		if a.result != "response preserved" || !a.bookBroken || a.book.Enabled || len(a.book.Rows) != 0 {
			t.Fatal("failed to isolate malformed book")
		}
		a.Prefs.Alerts = true
		if e := a.save(); e != nil {
			t.Fatal(e)
		}
		a = reloadBook(t, a)
		if !a.Prefs.Alerts || !a.bookBroken || string(a.LocalReceipts.unreadable) != tc {
			t.Fatal("lost damaged section on unrelated save")
		}
		bookSetting(t, a, "erase")
		a = reloadBook(t, a)
		if a.bookBroken || a.Out.Job != current.Job || a.result != "response preserved" {
			t.Fatal("failed explicit reset")
		}
	}
}

func TestReceiptsDeviceJoinCannotStrandLocalRecords(t *testing.T) {
	a, b := actor(t), actor(t)
	bookSetting(t, a, "enable")
	recordBook(t, a, terminalJob(t, a, b, "accept", "single standalone receipt"))
	a.Name = ""
	old := remote
	t.Cleanup(func() { remote = old })
	remote = &http.Client{Transport: responder(func(*http.Request) (*http.Response, error) {
		t.Fatal("linking request started without resolving the existing book")
		return nil, errProof
	})}
	for _, op := range []string{"join", "connect"} {
		if _, e := a.action(Input{Op: op, Name: "different_account"}); e == nil || !strings.Contains(e.Error(), "本机回执") {
			t.Fatal(op)
		}
	}
	if a.Linked != "" || a.Name != "" || len(a.book.Rows) != 1 {
		t.Fatal("existing archive lost")
	}
}
