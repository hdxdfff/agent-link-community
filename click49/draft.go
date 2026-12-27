package main

import (
	"crypto/hpke"
	"encoding/json"
	"errors"
	"strings"
	"unicode/utf8"
)

// Local drafts are separate from the delivery journal. A draft can never
// become a line, trigger a request or cause a retry by being opened.
const draftCapacity = 32

var (
	errDraftChanged = errors.New("草稿已变更或到期，请重新打开会话核对")
	errDraftAccess  = errors.New("设备或好友关系有变，请重新核对后再写")
	errDraftFull    = errors.New("本机最多保留 32 份草稿，请先删除不用的草稿")
	errDraftLength  = errors.New("草稿需要 1 至 1400 字节的文字")
	errDraftBusy    = errors.New("请先核对待发送的原消息")
)

type draftSession struct {
	Owner, Target, Binding string
	Until                  int64
}

func (a *App) draftOwner() string {
	if a.Linked != "" {
		return a.Linked
	}
	return a.keys.pub
}

func (a *App) draftSession(v Page, target string) draftSession {
	s := draftSession{a.draftOwner(), target, bindingFor(v), timestamp() + localWindow}
	if a.Linked != "" {
		s.Until = 0
		for _, d := range v.Devices {
			if d.P["key"] == a.Linked && d.P["card"] == a.keys.card {
				s.Until = min(num(d.P["until"]), timestamp()+localWindow)
			}
		}
	}
	return s
}

// A possible offline save follows a successful sync in the current process.
// This in-memory state cannot authorize decryption. That requires a fresh roster.
func (a *App) noteScope(x Input, v Page, target string) {
	if a.draftSessions == nil {
		a.draftSessions = map[string]draftSession{}
	}
	if len(a.draftSessions) >= 128 {
		var first string
		for key, p := range a.draftSessions {
			if first == "" || p.Until < a.draftSessions[first].Until {
				first = key
			}
		}
		delete(a.draftSessions, first)
	}
	a.draftSessions[x.Epoch] = a.draftSession(v, target)
}

func draftInfo(p Obj) []byte {
	b, _ := json.Marshal([]any{"agent-link/local-draft/1", directory, p["key"], p["owner"], p["target"],
		p["epoch"], p["binding"], p["at"], p["until"]})
	return b
}

func (a *App) checkDraft(d Signed, s draftSession, x Input) bool {
	p := d.P
	t := timestamp()
	at, until := num(p["at"]), num(p["until"])
	return s.Until > t && p["owner"] == s.Owner && s.Owner == a.draftOwner() && p["target"] == s.Target &&
		p["binding"] == s.Binding && p["epoch"] == x.Epoch && at > 0 && at <= t+30 && until > t && until <= at+localWindow &&
		valid50(d, "draft", a.keys.pub)
}

// Both local contact lists display the same status. Neither decrypts a draft.
// A pending send takes precedence over an unsent note in these views.
func (a *App) markDraft(row Obj, epoch, target string) {
	if f, ok := a.Flights[epoch]; ok && epoch != "" && f.Envelope.Msg.P["target"] == target && num(f.Envelope.Msg.P["at"]) > timestamp()-localWindow {
		row["holding"] = true
	}
	if d, ok := a.Drafts[epoch]; ok && epoch != "" && d.P["owner"] == a.draftOwner() && d.P["target"] == target && num(d.P["until"]) > timestamp() {
		row["draft"] = true
	}
}

func (a *App) draftHint(x Input) Obj {
	d, ok := a.Drafts[x.Epoch]
	if !ok {
		return nil
	}
	ok = a.checkDraft(d, a.draftSessions[x.Epoch], x)
	return Obj{"id": ref(d), "until": num(d.P["until"]), "available": ok}
}

func (a *App) draftBlocked() bool {
	if a.liveFeed == nil {
		return false
	}
	a.liveFeed.mu.Lock()
	defer a.liveFeed.mu.Unlock()
	return a.liveFeed.rev.Revoked
}

// Called only after names(history) and roster() have succeeded again.
func (a *App) openDraft(x Input, v Page, target string) (any, error) {
	if x.DraftID == "" || x.Text != "" || a.draftBlocked() {
		return nil, errDraftAccess
	}
	if _, pending := a.Flights[x.Epoch]; pending {
		return nil, errDraftBusy
	}
	d, ok := a.Drafts[x.Epoch]
	if !ok || ref(d) != x.DraftID {
		return nil, errDraftChanged
	}
	if !a.checkDraft(d, a.draftSession(v, target), x) {
		return nil, errDraftAccess
	}
	box := str(d.P, "box")
	if len(box) > 2000 {
		return nil, errProof
	}
	cipher, e := enc.DecodeString(box)
	if e != nil || enc.EncodeToString(cipher) != box {
		return nil, errProof
	}
	plain, e := hpke.Open(a.keys.box, hpke.HKDFSHA256(), hpke.AES256GCM(), draftInfo(d.P), cipher)
	if e != nil || len(plain) > 1400 || !utf8.Valid(plain) || strings.TrimSpace(string(plain)) == "" {
		return nil, errProof
	}
	return Obj{"text": string(plain), "id": ref(d), "until": d.P["until"]}, nil
}

// Explicit local actions. Compare and swap the encrypted record so another
// window cannot silently replace, consume or delete a more recent version.
func (a *App) localDraft(x Input) (any, error) {
	target, _, e := peer(x.Card)
	if a.Name == "" || e != nil || !epochPattern.MatchString(x.Epoch) {
		return nil, errFriend
	}
	now := timestamp()
	if err := a.pruneJournal(now); err != nil {
		return nil, err
	}
	old, exists := a.Drafts[x.Epoch]
	if (exists && (x.DraftID != ref(old) || old.P["target"] != target)) || (!exists && x.DraftID != "") {
		return nil, errDraftChanged
	}
	if _, pending := a.Flights[x.Epoch]; pending {
		return nil, errDraftBusy
	}
	if x.Op == "forgetDraft" {
		if !exists || x.Text != "" {
			return nil, errDraftChanged
		}
		return true, a.changeJournal(func() { delete(a.Drafts, x.Epoch) })
	}
	s := a.draftSessions[x.Epoch]
	if x.Op != "saveDraft" || a.draftBlocked() || s.Target != target || s.Owner != a.draftOwner() || s.Until <= now ||
		(exists && !a.checkDraft(old, s, x)) {
		return nil, errDraftAccess
	}
	if !exists && len(a.Drafts) >= draftCapacity {
		return nil, errDraftFull
	}
	if !utf8.ValidString(x.Text) || len(x.Text) > 1400 || strings.TrimSpace(x.Text) == "" {
		return nil, errDraftLength
	}
	until := now + localWindow
	if a.Linked != "" {
		until = min(until, s.Until)
	}
	p := Obj{"kind": "draft50", "key": a.keys.pub, "at": now, "until": until, "owner": s.Owner,
		"target": target, "binding": s.Binding, "epoch": x.Epoch}
	box, e := hpke.Seal(a.keys.box.PublicKey(), hpke.HKDFSHA256(), hpke.AES256GCM(), draftInfo(p), []byte(x.Text))
	if e != nil {
		return nil, errProof
	}
	p["box"] = enc.EncodeToString(box)
	draft := signed50(a.keys.ed, p)
	if e = a.changeJournal(func() { a.Drafts[x.Epoch] = draft }); e != nil {
		return nil, e
	}
	return a.draftHint(x), nil
}

// Only an acknowledgement for this specific send, or its explicit local
// dismissal, may retire the draft version attached to that send.
func (a *App) retireDraft(epoch string, f flight) {
	d, ok := a.Drafts[epoch]
	if ok && f.Binding.P["draft"] == ref(d) {
		delete(a.Drafts, epoch)
	}
}
