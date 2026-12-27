package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"maps"
	"regexp"
	"slices"
)

// A flight is a copy of the original signed ciphertext. Only the sending
// installation stores it. No plaintext, per-message private key or plaintext
// hash is written to disk. Loading this journal is never a send operation.
type flight struct {
	Envelope Line
	Binding  Signed
}

type localAck struct {
	ID, Epoch, Target string
	At                int64
}

var attemptPattern = regexp.MustCompile("^[a-f0-9]{32}$")
var errUncertain = errors.New("请先核对上一条消息的入队状态")
var errChanged = errors.New("请核对设备与时间，原消息已不能重试")

var journalTime = timestamp

const localWindow = 86400
const repeatWindow = 75 // leave margin inside the relay's 90-second acceptance window

// Include certificate identities. Re-pairing the same device key is a new
// grant even when the sorted encryption targets are byte-for-byte unchanged.
func bindingFor(v Page) string {
	refs := []string{ref(v.Entry.Msg), ref(v.Remote.Msg), v.Roster}
	for _, d := range v.Devices {
		refs = append(refs, ref(d))
	}
	slices.Sort(refs[3:])
	b, _ := json.Marshal(refs)
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}

// Copy the maps before writing. A disk error must not remove the old
// guard in memory or permit new traffic before the record is durable.
func (a *App) changeJournal(update func()) error {
	before, prev, drafts := a.Flights, a.Acks, a.Drafts
	a.Drafts = maps.Clone(drafts)
	if a.Drafts == nil {
		a.Drafts = map[string]Signed{}
	}
	a.Flights = maps.Clone(before)
	a.Acks = maps.Clone(prev)
	if a.Flights == nil {
		a.Flights = make(map[string]flight)
	}
	if a.Acks == nil {
		a.Acks = make(map[string]localAck)
	}
	update()
	if err := a.save(); err != nil {
		a.Flights, a.Acks, a.Drafts = before, prev, drafts
		return err
	}
	return nil
}

func (a *App) pruneJournal(t int64) error {
	expire := func(at int64) bool {
		return at > 0 && at <= t-localWindow
	}
	remove := false
	for _, d := range a.Drafts {
		if num(d.P["until"]) <= t {
			remove = true
			break
		}
	}
	for _, f := range a.Flights {
		if expire(num(f.Envelope.Msg.P["at"])) {
			remove = true
			break
		}
	}
	for _, r := range a.Acks {
		if expire(r.At) {
			remove = true
			break
		}
	}
	if !remove {
		return nil
	}
	return a.changeJournal(func() {
		for epoch, d := range a.Drafts {
			if num(d.P["until"]) <= t {
				delete(a.Drafts, epoch)
			}
		}
		for epoch, f := range a.Flights {
			if expire(num(f.Envelope.Msg.P["at"])) {
				delete(a.Flights, epoch)
			}
		}
		for action, r := range a.Acks {
			if expire(r.At) {
				delete(a.Acks, action)
			}
		}
	})
}

func (a *App) forgetChat(target string) error {
	for epoch, s := range a.draftSessions {
		if s.Target == target {
			delete(a.draftSessions, epoch)
		}
	}
	return a.changeJournal(func() {
		for epoch, d := range a.Drafts {
			if d.P["target"] == target {
				delete(a.Drafts, epoch)
			}
		}
		for epoch, f := range a.Flights {
			if f.Envelope.Msg.P["target"] == target {
				delete(a.Flights, epoch)
			}
		}
		for attempt, r := range a.Acks {
			if r.Target == target {
				delete(a.Acks, attempt)
			}
		}
	})
}

func (a *App) original(f flight, owner, target, epoch string) (string, error) {
	m := f.Envelope.Msg
	p, b := m.P, f.Binding.P
	if !valid50(f.Binding, "journal", a.keys.pub) || b["id"] != ref(m) || !attemptPattern.MatchString(str(b, "attempt")) ||
		p["name"] != a.Name || p["sender"] != owner || p["target"] != target || p["key"] != a.keys.pub ||
		p["epoch"] != epoch || !valid50(m, "line", a.keys.pub) {
		return "", errProof
	}
	return ref(m), nil
}

func (a *App) remember(x Input, v Page, c contactKeys, owner, target string) (flight, error) {
	if err := a.pruneJournal(timestamp()); err != nil {
		return flight{}, err
	}
	if _, pending := a.Flights[x.Epoch]; pending {
		return flight{}, errUncertain
	}
	if len(a.Flights) >= 100 {
		return flight{}, errors.New("请先核对其他会话的待确认消息")
	}
	attempt := x.Attempt
	if attempt == "" {
		attempt = random(16)
	}
	if !attemptPattern.MatchString(attempt) {
		return flight{}, errProof
	}
	if _, ok := a.Acks[attempt]; ok {
		return flight{}, errUncertain
	}
	m, e := a.keys.encryptLine(Obj{"name": a.Name, "sender": owner, "target": target, "epoch": x.Epoch}, c, x.Text)
	if e != nil {
		return flight{}, e
	}
	f := flight{Envelope: Line{Msg: m}}
	if owner != a.keys.pub {
		for _, cert := range v.Devices {
			if cert.P["key"] == owner && cert.P["card"] == a.keys.card {
				f.Envelope.Cert = &cert
				break
			}
		}
		if f.Envelope.Cert == nil {
			return flight{}, errAccount
		}
	}
	entry := Obj{"kind": "journal50", "id": ref(m), "attempt": attempt, "attachments": bindingFor(v)}
	if x.DraftID != "" {
		d, ok := a.Drafts[x.Epoch]
		if !ok || ref(d) != x.DraftID {
			return flight{}, errDraftChanged
		}
		if a.draftBlocked() || !a.checkDraft(d, a.draftSession(v, target), x) {
			return flight{}, errDraftAccess
		}
		entry["draft"] = x.DraftID
	}
	f.Binding = signed50(a.keys.ed, entry)
	return f, a.changeJournal(func() { a.Flights[x.Epoch] = f })
}

func (a *App) commitLine(epoch string, f flight) (string, error) {
	id := ref(f.Envelope.Msg)
	err := a.changeJournal(func() {
		delete(a.Flights, epoch)
		a.retireDraft(epoch, f)
		attempt := str(f.Binding.P, "attempt")
		a.Acks[attempt] = localAck{id, epoch, str(f.Envelope.Msg.P, "target"), timestamp()}
		if len(a.Acks) > 128 {
			var oldest string
			for k, r := range a.Acks {
				if k != attempt && (oldest == "" || r.At < a.Acks[oldest].At) {
					oldest = k
				}
			}
			delete(a.Acks, oldest)
		}
	})
	if err != nil {
		return "", errUncertain
	}
	return id, nil
}

// Retain the record on every ambiguous result. The only automatic retry is
// the existing in-process repeat of exactly the original signed bytes.
func (a *App) transmit(epoch string, f flight, initial bool) (string, error) {
	m := f.Envelope.Msg
	send := func() (Page, error) { return a.keys.postName("line", Obj{"msg": m}) }
	ack, e := send()
	if initial && (errors.Is(e, errAccount) || errors.Is(e, errDeviceMissing) || errors.Is(e, errNameRate)) {
		// A first explicit rejection is final. A rejection on the second
		// attempt cannot tell us what happened on the first one.
		if err := a.changeJournal(func() { delete(a.Flights, epoch) }); err != nil {
			return "", errUncertain
		}
		return "", e
	}
	if initial && errors.Is(e, errChatNetwork) {
		ack, e = send()
	}
	if e != nil || ack.ID != ref(m) {
		return "", errUncertain
	}
	return a.commitLine(epoch, f)
}

// No read receipt, model invocation or write to the relay is performed
// during reconciliation. Never infer an enqueue from a history gap.
func (a *App) reconcile(x Input, v Page, owner, target string) (Obj, string, error) {
	f, ok := a.Flights[x.Epoch]
	if !ok {
		return nil, "", nil
	}
	id, e := a.original(f, owner, target, x.Epoch)
	if e != nil {
		return nil, "", e
	}
	if x.Op == "retryLine" && x.ID != id {
		return nil, "", errProof
	}
	for _, row := range v.Lines {
		if ref(row.Msg) != id {
			continue
		}
		text, err := a.keys.readLine(row, owner, target, x.Epoch)
		if err != nil || text == "" || row.Seq <= 0 || row.Msg.Sig != f.Envelope.Msg.Sig {
			return nil, "", errProof
		}
		settled, err := a.commitLine(x.Epoch, f)
		return nil, settled, err
	}
	at := num(f.Envelope.Msg.P["at"])
	result := Obj{"id": id, "attempt": str(f.Binding.P, "attempt"), "until": at + repeatWindow, "retry": false}
	// A renewed grant cannot inherit an old send. In particular a newly
	// attached device cannot be added as an extra recipient of this envelope.
	if f.Binding.P["attachments"] != bindingFor(v) || v.Roster != f.Envelope.Msg.P["roster"] {
		return result, "", nil
	}
	text, e := a.keys.readLine(f.Envelope, owner, target, x.Epoch)
	if e != nil || text == "" {
		return nil, "", errProof
	}
	result["text"] = text
	result["retry"] = journalTime() >= at && journalTime() < at+repeatWindow
	return result, "", nil
}

func (a *App) dismiss(x Input) (any, error) {
	f, ok := a.Flights[x.Epoch]
	target, _, e := peer(x.Card)
	if !ok || e != nil || !epochPattern.MatchString(x.Epoch) {
		return nil, errProof
	}
	owner := a.keys.pub
	if a.Linked != "" {
		owner = a.Linked
	}
	id, e := a.original(f, owner, target, x.Epoch)
	if e != nil || id != x.ID {
		return nil, errProof
	}
	return true, a.changeJournal(func() {
		delete(a.Flights, x.Epoch)
		a.retireDraft(x.Epoch, f)
	})
}
