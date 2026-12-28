package main

import (
	"bytes"
	"crypto/hpke"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strings"
)

// A receipt is evidence only. Never store a pending call, transport retry,
// execution handle, contact epoch or a plaintext answer in the book.
const receiptLimit = 32
const maxBookSize = 384 << 10

var (
	receiptID    = regexp.MustCompile("^[a-f0-9]{64}$")
	receiptLabel = regexp.MustCompile("^sealed(49|50)-[a-z][a-z0-9-]{0,30}$")
	errBook      = errors.New("请重新打开本机回执，核对最新状态后再操作")
	errBookSave  = errors.New("请检查本机存储，回执更改未保存")
)

type savedReceipt struct {
	Job, Service, Card string
	Until              int64
	Record             *Record
	Stop               *cancellation
}

type receiptBook struct {
	Enabled bool
	// A removed receipt must not reappear when a later unrelated change saves
	// the same active request. Enabling automatic retention is prospective.
	Skip string
	Rows []savedReceipt
}

// A malformed optional section must neither prevent startup nor disappear when
// the desktop saves an unrelated setting. Preserve it until explicit erasure.
type bookEnvelope struct {
	Signed
	unreadable json.RawMessage
}

func (v *bookEnvelope) UnmarshalJSON(raw []byte) error {
	*v = bookEnvelope{}
	var m Signed
	if len(raw) < 2*maxBookSize+1024 {
		d := json.NewDecoder(bytes.NewReader(raw))
		d.DisallowUnknownFields()
		d.UseNumber()
		if d.Decode(&m) == nil {
			canonical, e := json.Marshal(m)
			var compact bytes.Buffer
			if e == nil && json.Compact(&compact, raw) == nil && bytes.Equal(canonical, compact.Bytes()) {
				v.Signed = m
				return nil
			}
		}
	}
	v.unreadable = bytes.Clone(raw)
	return nil
}

func (v bookEnvelope) MarshalJSON() ([]byte, error) {
	if v.unreadable != nil {
		return v.unreadable, nil
	}
	return json.Marshal(v.Signed)
}

func (a *App) bookInfo() []byte {
	data, _ := json.Marshal([]string{"AgentLink/LocalReceipts/1", origin, directory, a.keys.pub})
	return data
}

func receiptMessage(m Signed, count int) bool {
	return len(m.P) == count && attemptPattern.MatchString(str(m.P, "nonce")) && num(m.P["at"]) > 0 && num(m.P["at"]) <= timestamp()+30
}

func receiptBody(m Signed) bool {
	raw, ok := strings.CutPrefix(str(m.P, "text"), "AL49:")
	if !ok || len(raw) > 1931 {
		return false
	}
	body, err := enc.DecodeString(raw)
	return err == nil && len(body) >= 49 && len(body) <= 1448 && enc.EncodeToString(body) == raw
}

func (r savedReceipt) verify(k *Keys) bool {
	provider, _, e := peer(r.Card)
	if e != nil || provider == k.pub || !receiptID.MatchString(r.Job) || !receiptID.MatchString(r.Service) || r.Until <= 0 {
		return false
	}
	if c := r.Stop; c != nil {
		if r.Record != nil || c.Claim == nil || c.Noticed == nil || c.Stage != "cancelled" || c.Intent.P["kind"] != "stop48" || !receiptMessage(c.Intent, 7) || !receiptMessage(*c.Claim, 6) || !receiptMessage(*c.Noticed, 8) {
			return false
		}
		start, taken, end := num(c.Intent.P["at"]), num(c.Claim.P["at"]), num(c.Noticed.P["at"])
		if max(start, taken, end)-min(start, taken, end) > 86460 {
			return false
		}
		_, e = c.verify(&Request{Job: r.Job, ID: r.Service, Card: r.Card, Until: r.Until}, k.pub)
		return e == nil
	}
	v := r.Record
	if !verified(v, r.Service, provider, k.pub, 5) || ref(v.Call) != r.Job || !allowedDecision(str(v.Confirm.P, "decision")) {
		return false
	}
	p := v.Offer.P
	if !receiptMessage(v.Offer, 10) || !receiptMessage(v.Call, 7) || !receiptMessage(v.Claim, 6) || !receiptMessage(v.Answer, 8) || !receiptMessage(v.Confirm, 8) ||
		num(p["until"]) != r.Until || !receiptLabel.MatchString(str(p, "label")) || num(p["limit"]) < 1 || num(p["limit"]) > 10 ||
		!(isNumber(p["listed"], 0) || isNumber(p["listed"], 1)) || !receiptBody(v.Call) || !receiptBody(v.Answer) {
		return false
	}
	_, e = k.decrypt(v.Answer)
	return e == nil
}

func isNumber(v any, n int64) bool {
	switch x := v.(type) {
	case int:
		return int64(x) == n
	case int64:
		return x == n
	case json.Number:
		z, e := x.Int64()
		return e == nil && z == n
	}
	return false
}

func (r savedReceipt) summary() Obj {
	o := Obj{"id": r.Job, "service": r.Service, "provider": strings.Split(r.Card, ".")[1]}
	if c := r.Stop; c != nil {
		o["status"] = "noticed"
		o["times"] = []int64{num(c.Claim.P["at"]), num(c.Intent.P["at"]), num(c.Noticed.P["at"])}
	} else {
		v := r.Record
		o["status"] = v.Confirm.P["decision"]
		o["label"] = v.Offer.P["label"]
		o["times"] = []int64{num(v.Offer.P["at"]), num(v.Call.P["at"]), num(v.Claim.P["at"]), num(v.Answer.P["at"]), num(v.Confirm.P["at"])}
	}
	return o
}

func (r savedReceipt) export() (any, error) {
	if c := r.Stop; c != nil {
		return jsonState(Obj{"format": "AgentLink/Stop/1", "intent": c.Intent, "claim": c.Claim, "noticed": c.Noticed})
	}
	return jsonState(r.Record)
}

func (b *receiptBook) find(id string) int {
	return slices.IndexFunc(b.Rows, func(row savedReceipt) bool { return row.Job == id })
}

// Authenticate the whole encrypted file section with this device's signing
// key. Encryption to a public recipient key alone cannot authenticate an
// opt-in. A damaged section cannot enable retention or affect live grants.
func (a *App) restoreBook() {
	a.book = receiptBook{}
	a.bookBroken = a.LocalReceipts != nil
	m := a.LocalReceipts
	if m == nil || m.unreadable != nil || a.Linked != "" || len(m.P) != 4 || !valid50(m.Signed, "localReceipts", a.keys.pub) {
		return
	}
	data := str(m.P, "box")
	if len(data) > 2*maxBookSize {
		return
	}
	raw, e := enc.DecodeString(data)
	if e != nil || enc.EncodeToString(raw) != data {
		return
	}
	plain, e := hpke.Open(a.keys.box, hpke.HKDFSHA256(), hpke.AES256GCM(), a.bookInfo(), raw)
	if e != nil || len(plain) > maxBookSize {
		return
	}
	var b receiptBook
	d := json.NewDecoder(bytes.NewReader(plain))
	d.UseNumber()
	d.DisallowUnknownFields()
	if d.Decode(&b) != nil || len(b.Rows) > receiptLimit || b.Skip != "" && !receiptID.MatchString(b.Skip) {
		return
	}
	stable, e := json.Marshal(b)
	if e != nil || !bytes.Equal(stable, plain) {
		return
	}
	for i, r := range b.Rows {
		if !r.verify(a.keys) || b.find(r.Job) != i || r.Job == b.Skip {
			return
		}
	}
	a.book = b
	a.bookBroken = false
}

// Write the shelf and the current task with the existing single atomic
// replacement. Publish the new in-memory view only after that replacement.
func (a *App) storeBook(b receiptBook) error {
	if a.Linked != "" || len(b.Rows) > receiptLimit {
		return errBook
	}
	var envelope *bookEnvelope
	if b.Enabled || len(b.Rows) > 0 {
		plain, e := json.Marshal(b)
		if e != nil || len(plain) > maxBookSize {
			return errBookSave
		}
		raw, e := hpke.Seal(a.keys.box.PublicKey(), hpke.HKDFSHA256(), hpke.AES256GCM(), a.bookInfo(), plain)
		if e != nil {
			return errBookSave
		}
		m := signed50(a.keys.ed, Obj{"kind": "localReceipts50", "box": enc.EncodeToString(raw)})
		envelope = &bookEnvelope{Signed: m}
	}
	old := a.LocalReceipts
	a.LocalReceipts = envelope
	if e := a.persist(); e != nil {
		a.LocalReceipts = old
		return errBookSave
	}
	a.book, a.bookBroken = b, false
	a.bookSession = random(16)
	return nil
}

func (a *App) terminal() bool {
	r := &a.Out
	return a.Linked == "" && r.Done && r.Pending == nil && r.Decision == nil && receiptID.MatchString(r.Job) &&
		(r.Receipt != nil && r.Stop == nil || r.Receipt == nil && r.Stop != nil && r.Stop.Noticed != nil && r.Stop.Intent.P["kind"] == "stop48")
}

func (a *App) withCurrentReceipt() (receiptBook, error) {
	b := a.book
	r := a.Out
	if a.bookBroken || !a.terminal() || b.find(r.Job) >= 0 {
		return b, errBook
	}
	item := savedReceipt{Job: r.Job, Service: r.ID, Card: r.Card, Until: r.Until, Record: r.Receipt, Stop: r.Stop}
	if !item.verify(a.keys) {
		return b, errProof
	}
	// Never share mutable maps with the live request or a returned JSON view.
	raw, e := json.Marshal(item)
	if e != nil || len(raw) > maxBookSize/receiptLimit {
		return b, errProof
	}
	var frozen savedReceipt
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if dec.Decode(&frozen) != nil {
		return b, errProof
	}
	b.Skip = ""
	b.Rows = append([]savedReceipt{frozen}, b.Rows[:min(len(b.Rows), receiptLimit-1)]...)
	return b, nil
}

func (a *App) save() error {
	if a.book.Enabled && !a.bookBroken && a.terminal() && a.book.Skip != a.Out.Job && a.book.find(a.Out.Job) < 0 {
		b, e := a.withCurrentReceipt()
		if e == nil {
			return a.storeBook(b)
		}
		// A legacy or incomplete receipt may not fit this offline format. It
		// must never block cancellation or the persistence of a revocation.
	}
	return a.persist()
}

func (a *App) bookVersion() string {
	// Compare versions before interpreting any action from a second window.
	if a.bookSession == "" {
		a.bookSession = random(16)
	}
	var sig, job string
	if a.LocalReceipts != nil {
		sig = a.LocalReceipts.Sig
	}
	if a.terminal() {
		job = a.Out.Job
	}
	raw, _ := json.Marshal([]string{a.keys.pub, a.bookSession, sig, job})
	id := sha256.Sum256(raw)
	return hex.EncodeToString(id[:])
}

func (a *App) receiptStatus() Obj {
	if a.Linked != "" {
		return nil
	}
	s := Obj{"version": a.bookVersion(), "enabled": a.book.Enabled, "count": len(a.book.Rows), "limit": receiptLimit, "broken": a.bookBroken}
	if !a.bookBroken && a.terminal() {
		s["current"] = a.Out.Job
		saved := a.book.find(a.Out.Job) >= 0
		s["saved"] = saved
		if a.book.Enabled && !saved && a.book.Skip != a.Out.Job {
			s["missed"] = true
		}
	}
	return s
}

func (a *App) savedAction(x Input) (any, error) {
	if a.Linked != "" {
		return nil, errAccount
	}
	b := a.book
	if x.Op == "receipts" {
		reply := a.receiptStatus()
		rows := []Obj{}
		if !a.bookBroken {
			for _, row := range b.Rows {
				rows = append(rows, row.summary())
			}
		}
		reply["rows"] = rows
		return reply, nil
	}
	if x.Attempt != a.bookVersion() {
		return nil, errBook
	}
	if x.Op == "receiptSettings" && x.Decision == "erase" && a.LocalReceipts != nil {
		return true, a.storeBook(receiptBook{})
	}
	if a.bookBroken {
		return nil, errBook
	}
	if x.Op == "receiptSettings" {
		switch x.Decision {
		case "enable":
			if b.Enabled {
				return nil, errBook
			}
			b.Enabled = true
			b.Skip = ""
			if a.terminal() && b.find(a.Out.Job) < 0 {
				b.Skip = a.Out.Job
			}
		case "pause":
			if !b.Enabled {
				return nil, errBook
			}
			b.Enabled = false
			b.Skip = ""
		default:
			return nil, errBook
		}
		return true, a.storeBook(b)
	}
	if x.Op == "receiptSave" && x.ID == a.Out.Job {
		next, e := a.withCurrentReceipt()
		if e != nil {
			return nil, e
		}
		return true, a.storeBook(next)
	}
	index := b.find(x.ID)
	if index < 0 {
		return nil, errBook
	}
	row := b.Rows[index]
	switch x.Op {
	case "receiptRemove":
		b.Rows = slices.Delete(slices.Clone(b.Rows), index, index+1)
		if a.terminal() && row.Job == a.Out.Job && b.Enabled {
			b.Skip = row.Job
		}
		return true, a.storeBook(b)
	case "receiptCheck", "receiptExport", "receiptAnswer":
		if !row.verify(a.keys) {
			return nil, errProof
		}
		if x.Op == "receiptExport" {
			return row.export()
		}
		if x.Op == "receiptCheck" {
			if !receiptID.MatchString(x.Code) {
				return nil, errBook
			}
			key, _, _ := peer(row.Card)
			pin := requestCode(a.keys.pub, key, row.Service, row.Job)
			return subtle.ConstantTimeCompare([]byte(pin), []byte(x.Code)) == 1, nil
		}
		if row.Record != nil {
			return a.keys.decrypt(row.Record.Answer)
		}
	}
	return nil, errBook
}
