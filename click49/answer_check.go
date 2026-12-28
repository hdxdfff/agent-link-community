package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"slices"
	"time"
)

// This local intent can authorize only a bounded lookup of an original reply.
// Neither the answer nor a digest of the plaintext is retained. ref(answer)
// covers the randomized, encrypted envelope, including its nonce.
const checkLimit = int64(4)
const (
	checkWaiting = "pending"
	checkStored  = "stored"
	checkUnknown = "unknown"
)

// This observation has no receipt payload. Reject extra keys (even null),
// duplicates and appended documents before changing a persistent status.
func readAnswerStatus(body io.Reader) (Response, error) {
	limited := &io.LimitedReader{R: body, N: 1025}
	d := json.NewDecoder(limited)
	if v, err := d.Token(); err != nil || v != json.Delim('{') {
		return Response{}, errProof
	}
	var r Response
	fields := map[string]*string{"job": &r.Job, "request": &r.Request, "service": &r.Service, "state": &r.State}
	for d.More() {
		k, err := d.Token()
		name, ok := k.(string)
		if err != nil || !ok || fields[name] == nil || d.Decode(fields[name]) != nil || *fields[name] == "" {
			return Response{}, errProof
		}
		delete(fields, name)
	}
	if v, err := d.Token(); err != nil || v != json.Delim('}') || len(fields) != 0 {
		return Response{}, errProof
	}
	if _, err := d.Token(); err != io.EOF || limited.N == 0 {
		return Response{}, errProof
	}
	return r, nil
}

func (a *App) validAnswerCheck(job string, m Signed) bool {
	h, p := &a.Host, m.P
	if !a.canWithdraw() || !valid(m, "localAnswerCheck", a.keys.pub) || len(p) != 18 ||
		!attemptPattern.MatchString(str(p, "nonce")) || p["job"] != job || !h.Seen[job] ||
		!receiptID.MatchString(job) || !receiptID.MatchString(str(p, "answer")) ||
		!receiptID.MatchString(str(p, "claim")) || p["service"] != h.ID ||
		p["card"] != h.Card || p["account"] != a.withdrawAccount() || p["epoch"] != h.Epoch ||
		p["engine"] != h.Engine || !isNumber(p["until"], h.Until) || num(p["at"]) >= h.Until {
		return false
	}
	left, tries, after := num(p["left"]), num(p["tries"]), num(p["after"])
	if left < h.Left || h.Left < 0 || left >= 10 || tries < 0 || tries > checkLimit ||
		!isNumber(p["left"], left) || !isNumber(p["tries"], tries) || !isNumber(p["after"], after) {
		return false
	}
	switch p["phase"] {
	case checkWaiting:
		return after >= num(p["at"]) && after <= h.Until
	case checkStored, checkUnknown:
		return after == 0 && tries > 0
	}
	return false
}

func (a *App) putAnswerCheck(job string, p Obj) error {
	if p != nil && p["phase"] == checkWaiting {
		p["after"] = max(num(p["after"]), timestamp())
	}
	previous := a.AnswerChecks
	next := maps.Clone(previous)
	if p == nil {
		delete(next, job)
	} else {
		signed := a.keys.sign("localAnswerCheck", p)
		if !a.validAnswerCheck(job, signed) {
			return errProof
		}
		if next == nil {
			next = map[string]Signed{}
		}
		next[job] = signed
		if len(next) > 10 {
			return errProof
		}
	}
	a.AnswerChecks = next
	if err := a.save(); err != nil {
		a.AnswerChecks = previous
		return err
	}
	return nil
}

// The local handler can still retry an in-memory envelope. Never replace
// an uncertain reply with a second ciphertext or spend a second allowance.
func (a *App) prepareAnswer(m Signed) error {
	h := &a.Host
	job, claim := str(m.P, "job"), str(m.P, "claim")
	if h.Stopped || a.Withdrawal != nil || timestamp() >= h.Until || !valid(m, "answer", a.keys.pub) {
		return errProof
	}
	if old, ok := a.AnswerChecks[job]; ok {
		if !a.validAnswerCheck(job, old) || old.P["phase"] != checkWaiting ||
			old.P["answer"] != ref(m) || old.P["claim"] != claim {
			return errProof
		}
		return nil
	}
	return a.putAnswerCheck(job, Obj{
		"service": h.ID, "card": h.Card, "epoch": h.Epoch, "account": a.withdrawAccount(),
		"engine": h.Engine, "until": h.Until, "left": h.Left, "job": job, "claim": claim,
		"answer": ref(m), "phase": checkWaiting, "tries": int64(0), "after": timestamp(),
	})
}

func (a *App) restoreAnswerChecks() error {
	if len(a.AnswerChecks) == 0 {
		return nil
	}
	if a.Withdrawal != nil || timestamp() >= a.Host.Until {
		a.AnswerChecks = nil
		return nil
	}
	if len(a.AnswerChecks) > 10 {
		return errProof
	}
	for id, record := range a.AnswerChecks {
		if !a.validAnswerCheck(id, record) {
			return errProof
		}
	}
	for _, record := range a.AnswerChecks {
		a.describeAnswerCheck(record.P)
	}
	return nil
}

func (a *App) describeAnswerCheck(p Obj) {
	h := &a.Host
	if h.Left != num(p["left"]) || a.Withdrawal != nil {
		return
	}
	var text string
	switch p["phase"] {
	case checkStored:
		text = "中继已收到加密回答，对方验收情况未核对"
	case checkWaiting:
		text = "正在核对原回答是否送达，不会重新运行"
	case checkUnknown:
		text = "原回答送达情况未确认，已停止自动核对"
	default:
		return
	}
	if h.Stopped {
		if h.Engine != "sdk" {
			return
		}
		text += "。程序接入已停用，请撤回后重新授权"
	}
	h.Status = text
}

func (a *App) finishAnswerCheck(job string, p Obj, phase string, after int64) {
	if timestamp() >= a.Host.Until {
		return
	}
	p = maps.Clone(p)
	p["phase"], p["after"] = phase, after
	if a.putAnswerCheck(job, p) == nil {
		a.describeAnswerCheck(p)
	}
}

// Run at most one read per desktop tick. The budget is committed before
// I/O. This path cannot poll for jobs, send a reply or reopen a listener.
func (a *App) reconcileAnswer() {
	if len(a.AnswerChecks) == 0 {
		return
	}
	h := &a.Host
	if a.Withdrawal != nil || a.Linked != "" || timestamp() >= h.Until || h.Stopped && h.Engine != "sdk" {
		a.AnswerChecks = nil
		_ = a.save()
		return
	}
	if timestamp() < h.PollAfter || a.session != nil && a.session.paused(time.Now()) > 0 {
		return
	}
	for _, job := range slices.Sorted(maps.Keys(a.AnswerChecks)) {
		m := a.AnswerChecks[job]
		if !a.validAnswerCheck(job, m) || m.P["phase"] != checkWaiting || num(m.P["after"]) > timestamp() {
			continue
		}
		if s := a.session; s != nil && s.current != nil && s.current.job == job {
			continue
		}
		p := maps.Clone(m.P)
		tries := num(p["tries"])
		if tries >= checkLimit {
			a.finishAnswerCheck(job, p, checkUnknown, 0)
			return
		}
		tries++
		p["tries"] = tries
		p["after"] = min(h.Until, timestamp()+int64(5)<<(tries-1))
		if a.putAnswerCheck(job, p) != nil {
			return
		}
		a.describeAnswerCheck(p)
		w := a.watchJob(job, str(p, "claim"))
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		err := w.contact(ctx)
		if err == errDeviceMissing {
			err = errAccount
		}
		if err == errAccount || err == errFriend {
			a.AnswerChecks = nil
			_ = a.endJob(w, nil, err)
			return
		}
		if err == nil && ctx.Err() == nil && timestamp() < h.Until {
			q := a.keys.sign("answercheck", Obj{"job": job, "claim": p["claim"], "answer": p["answer"]})
			var reply Response
			reply, err = postContext(ctx, "answercheck", q)
			if err == nil && ctx.Err() == nil && timestamp() < h.Until && reply.Request == ref(q) &&
				reply.Job == job && reply.Service == h.ID && reply.Record == nil && reply.Stop == nil {
				if reply.State == "stored" {
					a.finishAnswerCheck(job, p, checkStored, 0)
					return
				}
				if reply.State == "cancelled" {
					a.finishAnswerCheck(job, p, checkUnknown, 0)
					return
				}
			}
		}
		// A rate refusal applies to the shared provider poll path. Keep
		// the pause even if this job has just exhausted its own budget.
		wait, timed := err.(rateRefusal)
		limited := errors.Is(err, errRelayRate) || errors.Is(err, errNameRate)
		if limited {
			until := timestamp() + 60
			if timed {
				until = wait.until.Unix() + 1
			}
			h.PollAfter = min(h.Until, max(h.PollAfter, until))
			if s := a.session; s != nil && s.resumeAt.Unix() < h.PollAfter {
				s.resumeAt = time.Unix(h.PollAfter, 0)
			}
		}
		if tries >= checkLimit || errors.Is(err, errGone) || limited && !timed {
			a.finishAnswerCheck(job, p, checkUnknown, 0)
		} else if timed {
			until := max(num(p["after"]), wait.until.Unix()+1)
			if until >= h.Until {
				a.finishAnswerCheck(job, p, checkUnknown, 0)
			} else {
				a.finishAnswerCheck(job, p, checkWaiting, until)
			}
		}
		return
	}
}
