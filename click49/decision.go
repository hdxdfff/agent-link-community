package main

import (
	"errors"
	"strings"
	"time"
)

// Only the exact, already approved confirmation may leave this machine.
// Binding is a local signature over the account, relationship and offer context.
// It is never sent to the relay or included in a downloadable receipt.
type decisionIntent struct {
	Vote    Signed
	Binding Signed
}

var errReviewPending = errors.New("中继确认尚未收到，已保存决定，联网后自动核对")
var errReviewStorage = errors.New("请检查本机存储，确认记录尚未保存")

const (
	retryReviewFor    = 105 // stay inside the relay's 120 second envelope window
	expireReviewAfter = 150 // including its 30 second clock margin, require a successful read
)

func allowedDecision(d string) bool { return d == "accept" || d == "dispute" }

func signedDecisionStatus(c Signed) string {
	if c.P["decision"] == "accept" {
		return "已验收"
	}
	return "已确认争议"
}

func (r Request) matchesOffer(offer Signed) bool {
	label := str(offer.P, "label")
	if num(offer.P["until"]) != r.Until {
		return false
	}
	if r.Epoch != "" {
		return strings.HasPrefix(label, "sealed50-")
	}
	return strings.HasPrefix(label, "sealed49-") && kinds[strings.TrimPrefix(label, "sealed49-")] != ""
}

// Called before reading a decision and again at the send boundary. A temporary
// directory failure cannot authorize a retry or imply permanent revocation.
func (a *App) reviewAccess() error {
	if a.Linked != "" || timestamp() >= a.Out.Until {
		return errProof
	}
	if a.Out.Epoch != "" {
		_, changed, e := a.inspectRelation(a.Out.Card, a.Out.Epoch, "pair", nil)
		if e == errFriend && !changed {
			return errProof
		}
		return e
	}
	return nil
}

func (a *App) decisionValid() bool {
	r := &a.Out
	c := r.Decision
	if c == nil || r.Done || r.Pending != nil || r.Receipt != nil || r.Stop != nil || a.Linked != "" || len(r.ID) != 64 || len(r.Job) != 64 {
		return false
	}
	_, _, e := peer(r.Card)
	p, b := c.Vote.P, c.Binding.P
	at := num(p["at"])
	return e == nil && len(p) == 8 && valid(c.Vote, "confirm", a.keys.pub) &&
		p["job"] == r.Job && len(str(p, "answer")) == 64 && allowedDecision(str(p, "decision")) &&
		attemptPattern.MatchString(str(p, "nonce")) && at < r.Until && at <= timestamp()+30 &&
		len(b) == 10 && valid(c.Binding, "localDecision", a.keys.pub) &&
		b["vote"] == ref(c.Vote) && b["service"] == r.ID && b["card"] == r.Card && b["epoch"] == r.Epoch && num(b["until"]) == r.Until
}

func (a *App) restoreDecision() error {
	if a.Out.Decision == nil {
		return nil
	}
	if !a.decisionValid() {
		return errProof
	}
	a.Out.Status = reviewStatus(str(a.Out.Decision.Vote.P, "decision"))
	return nil
}
func reviewStatus(d string) string {
	if d == "accept" {
		return "已保存验收决定，正在核对回执"
	}
	return "已保存争议决定，正在核对回执"
}

// Once the local intent is durable, the only network retry is the same signed
// vote, preceded by a fresh read. Never sign a replacement on a timer.
func (a *App) decide(decision, answer string) error {
	r := &a.Out
	if r.Decision != nil || r.Done || r.Stop != nil || !allowedDecision(decision) || answer == "" ||
		a.preview != answer || a.result == "" || timestamp() >= r.Until || a.Linked != "" {
		return errProof
	}
	if e := a.reviewAccess(); e != nil {
		return e
	}
	prev := *r
	vote := a.keys.sign("confirm", Obj{"job": r.Job, "answer": answer, "decision": decision})
	binding := a.keys.sign("localDecision", Obj{"vote": ref(vote), "service": r.ID, "card": r.Card, "epoch": r.Epoch, "until": r.Until})
	r.Decision = &decisionIntent{Vote: vote, Binding: binding}
	r.Status = reviewStatus(decision)
	if !a.decisionValid() {
		*r = prev
		return errProof
	}
	if a.save() != nil {
		*r = prev
		return errReviewStorage
	}
	a.reviewNext, a.reviewDelay = time.Time{}, 0
	return a.sendDecision()
}

func (a *App) sendDecision() error {
	r := &a.Out
	if !a.decisionValid() || timestamp() >= r.Until {
		return errProof
	}
	vote := r.Decision.Vote
	age := timestamp() - num(vote.P["at"])
	if age < 0 || age > retryReviewFor {
		return errReviewPending
	}
	v, e := post("confirm", vote)
	if e != nil {
		return errReviewPending
	}
	return a.takeDecision(v.Record)
}

// Commit the locally visible outcome only after storing the complete proof.
// On a failed disk update keep the intent and look up the committed row again.
func (a *App) storeDecision(next Request, result, preview string) error {
	old, text, pin := a.Out, a.result, a.preview
	a.Out, a.result, a.preview = next, result, preview
	if a.save() != nil {
		a.Out, a.result, a.preview = old, text, pin
		return errReviewStorage
	}
	return nil
}
func (a *App) takeDecision(rec *Record) error {
	r := a.Out
	pk, _, e := peer(r.Card)
	if e != nil || !verified(rec, r.ID, pk, a.keys.pub, 5) || ref(rec.Call) != r.Job ||
		!r.matchesOffer(rec.Offer) || !allowedDecision(str(rec.Confirm.P, "decision")) {
		return errProof
	}
	if r.Decision != nil {
		if !a.decisionValid() || ref(rec.Confirm) != ref(r.Decision.Vote) || rec.Confirm.Sig != r.Decision.Vote.Sig {
			return errProof
		}
	}
	text, e := a.keys.decrypt(rec.Answer)
	if e != nil {
		return errProof
	}
	r.Receipt, r.Done, r.Decision, r.Pending = rec, true, nil, nil
	r.Status = signedDecisionStatus(rec.Confirm)
	// A competing answer can close before a pending cancellation reaches the
	// server. deliverStop clears its marker and commits the combined transition.
	if r.Stop != nil {
		if r.Stop.Stage != "pending" {
			return errProof
		}
		a.Out, a.result, a.preview = r, text, ""
		return nil
	}
	return a.storeDecision(r, text, "")
}
func (a *App) abandonDecision(label string) {
	r := a.Out
	r.Done, r.Decision, r.Status = true, nil, label
	_ = a.storeDecision(r, "", "")
}

func (a *App) mayRecoverDecision() bool {
	e := a.reviewAccess()
	if e == errFriend || e == errAccount || e == errDeviceMissing {
		a.abandonDecision("关系或设备已变更，已停止核对")
	}
	return e == nil
}

func (a *App) reconcileDecision() {
	r := &a.Out
	if !a.decisionValid() {
		return
	}
	t := timestamp()
	if t >= r.Until {
		a.abandonDecision("授权已到期，未取回确认回执")
		return
	}
	if time.Now().Before(a.reviewNext) {
		return
	}
	// Per-process backoff for uncertain outcomes. A restart starts with a
	// fresh read, never a blind replay. Always handle local expiry first.
	defer func() {
		if r.Decision == nil {
			a.reviewNext, a.reviewDelay = time.Time{}, 0
			return
		}
		a.reviewDelay = min(time.Minute, max(6*time.Second, 2*a.reviewDelay))
		a.reviewNext = time.Now().Add(a.reviewDelay)
	}()
	if !a.mayRecoverDecision() {
		return
	}
	readStarted := timestamp()
	v, e := a.keys.send("read", Obj{"job": r.Job})
	if e != nil {
		if errors.Is(e, errGone) {
			a.abandonDecision("授权已撤回或到期，未取回确认回执")
		}
		return
	}
	if v.State == "closed" {
		_ = a.takeDecision(v.Record)
		return
	}
	pk, _, e := peer(r.Card)
	c := r.Decision
	if e != nil || v.State != "answered" || !verified(v.Record, r.ID, pk, a.keys.pub, 4) ||
		ref(v.Record.Call) != r.Job || ref(v.Record.Answer) != c.Vote.P["answer"] ||
		!r.matchesOffer(v.Record.Offer) || v.Record.Confirm.P != nil || v.Record.Confirm.Sig != "" {
		return
	}
	text, e := a.keys.decrypt(v.Record.Answer)
	if e != nil {
		return
	}
	age := timestamp() - num(c.Vote.P["at"])
	if timestamp() >= r.Until || age < 0 {
		return
	}
	if age > expireReviewAfter {
		// A slow response to a read that started within the replay window
		// cannot prove the previous vote was still absent after that window.
		if readStarted-num(c.Vote.P["at"]) <= expireReviewAfter || !a.mayRecoverDecision() {
			return
		}
		next := *r
		next.Decision, next.Status = nil, "上次决定已超时，请重新核对回答"
		_ = a.storeDecision(next, text, ref(v.Record.Answer))
		return
	}
	if age > retryReviewFor {
		return
	}
	// Recheck permission at actual send, including after a slow read.
	if !a.mayRecoverDecision() {
		return
	}
	_ = a.sendDecision()
}
