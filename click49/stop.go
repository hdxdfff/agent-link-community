package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"time"
)

// Losing the confirmation of a call must not let a subsequent cancellation
// race with the local retry queue. Persist the signed intent in lieu of the
// pending call, including when the relay has yet to see the call.
type cancellation struct {
	Intent  Signed
	Stage   string
	Claim   *Signed `json:",omitempty"`
	Noticed *Signed `json:",omitempty"`
}

const pendingStop = "已停止重投，等待中继确认取消"

func stopSignature(m Signed, key, sid, job string, until int64) bool {
	if len(str(m.P, "nonce")) != 32 || m.P["job"] != job || num(m.P["at"]) >= until || num(m.P["at"]) > timestamp()+30 {
		return false
	}
	if m.P["kind"] == "cancel48" {
		return len(m.P) == 6 && valid(m, "cancel", key)
	}
	return len(m.P) == 7 && valid(m, "stop", key) && m.P["service"] == sid
}

func (c cancellation) verify(r *Request, caller string) (string, error) {
	pk, _, e := peer(r.Card)
	if e != nil || len(r.Job) != 64 || len(r.ID) != 64 || !stopSignature(c.Intent, caller, r.ID, r.Job, r.Until) {
		return "", errProof
	}
	if c.Claim == nil {
		if c.Noticed != nil {
			return "", errProof
		}
		switch c.Stage {
		case "pending":
			return pendingStop, nil
		case "blocked":
			return "已取消，迟到的请求将被拒绝", nil
		case "cancelled":
			return "中继已取消，未收到签收记录", nil
		}
		return "", errProof
	}
	claim := *c.Claim
	if !valid(claim, "claim", pk) || len(claim.P) != 6 || claim.P["job"] != r.Job || num(claim.P["at"]) >= r.Until || num(claim.P["at"]) > timestamp()+30 || c.Stage != "cancelled" {
		return "", errProof
	}
	if c.Noticed == nil {
		return "中继已取消，尚无提供端确认", nil
	}
	n := *c.Noticed
	if !valid(n, "noticed", pk) || len(n.P) != 8 || n.P["job"] != r.Job || n.P["claim"] != ref(claim) || n.P["stop"] != ref(c.Intent) ||
		num(n.P["at"]) < num(c.Intent.P["at"])-30 || num(n.P["at"]) < num(claim.P["at"])-30 ||
		num(n.P["at"]) >= r.Until || num(n.P["at"]) > timestamp()+30 {
		return "", errProof
	}
	return "已取消，提供端已确认收到", nil
}

func (a *App) restoreStop() error {
	r := &a.Out
	if r.Stop == nil {
		return nil
	}
	label, e := r.Stop.verify(r, a.keys.pub)
	if e != nil || r.Pending != nil || r.Receipt != nil || r.Done != (r.Stop.Stage != "pending") {
		return errProof
	}
	r.Status = label
	return nil
}

func (a *App) beginStop() error {
	r := &a.Out
	if r.Decision != nil {
		return errReviewPending
	}
	if r.Stop == nil {
		if r.Done || r.Job == "" || r.Receipt != nil || r.Until <= timestamp() {
			return errProof
		}
		r.Pending = nil
		r.CheckAfter = 0
		r.Stop = &cancellation{Stage: "pending", Intent: a.keys.sign("stop", Obj{"service": r.ID, "job": r.Job})}
		r.Status = pendingStop
		a.nextStopCheck = 0
	}
	if e := a.restoreStop(); e != nil {
		return e
	}
	if e := a.save(); e != nil {
		return errors.New("请勿关闭客户端。取消意图未能保存，请检查本机存储后重试")
	}
	return a.deliverStop()
}

func (a *App) acceptStop(v Response) error {
	r := &a.Out
	if v.Stop == nil || !(v.State == "blocked" || v.State == "cancelled") {
		return errProof
	}
	receipt := &cancellation{Intent: *v.Stop, Stage: v.State, Claim: v.Claim, Noticed: v.Noticed}
	label, e := receipt.verify(r, a.keys.pub)
	if e != nil {
		return e
	}
	if old := r.Stop; old != nil && old.Claim != nil {
		if receipt.Claim == nil || ref(*old.Claim) != ref(*receipt.Claim) || ref(old.Intent) != ref(receipt.Intent) ||
			(old.Noticed != nil && (receipt.Noticed == nil || ref(*old.Noticed) != ref(*receipt.Noticed))) {
			return errProof
		}
	}
	r.Pending, r.Stop, r.Done, r.Status = nil, receipt, true, label
	a.result, a.preview = "", ""
	return nil
}

// The first accepted cancellation wins. If an answer arrived first, check
// the signed result using the normal read path before showing it.
func (a *App) deliverStop() error {
	r := &a.Out
	if r.Stop == nil || r.Stop.Stage != "pending" || r.Done || r.Pending != nil || r.Until <= timestamp() {
		return errProof
	}
	m := r.Stop.Intent
	if timestamp()-num(m.P["at"]) > 80 {
		m = a.keys.sign("stop", Obj{"service": r.ID, "job": r.Job})
	}
	v, e := post("stop", m)
	if e != nil {
		if errors.Is(e, errGone) {
			return errors.New("中继未确认取消，请核对服务是否已撤回")
		}
		return e
	}
	if v.Cancelled {
		return a.acceptStop(v)
	}
	pk, _, e := peer(r.Card)
	if e != nil || !(v.State == "closed" || v.State == "answered") || !verified(v.Record, r.ID, pk, a.keys.pub, 4) || ref(v.Record.Call) != r.Job {
		return errProof
	}
	if e = a.read(""); e != nil {
		// The signed response won the race. If the original grant has
		// since ended, don't reveal the preview or report a cancellation.
		if r.Stop != nil && r.Stop.Stage == "pending" {
			original := r.Stop
			r.Stop = nil
			if a.retirePreview(e) {
				r.Status = "回答先到，未能取消。" + r.Status
				return a.save()
			}
			r.Stop = original
		}
		return e
	}
	if a.result == "" || r.Stop == nil || r.Stop.Stage != "pending" {
		return errProof
	}
	r.Stop = nil
	if !r.Done {
		r.Status = "回答先到，未能取消，请验收"
	}
	return nil
}

func (a *App) refreshStop() {
	r := &a.Out
	c := r.Stop
	t := timestamp()
	if c == nil || t < a.nextStopCheck || r.Until <= t {
		return
	}
	if c.Stage == "pending" {
		a.nextStopCheck = t + 6
		if t-num(c.Intent.P["at"]) > 120 {
			a.nextStopCheck = t + 60
		}
		if a.restoreStop() != nil || a.save() != nil {
			return
		}
		if a.deliverStop() == nil {
			_ = a.save()
		}
		return
	}
	if c.Claim == nil || c.Noticed != nil || t > num(c.Intent.P["at"])+180 {
		return
	}
	a.nextStopCheck = t + 6
	v, e := a.keys.send("read", Obj{"job": r.Job})
	if e == nil && v.State == "cancelled" && v.Noticed != nil && a.acceptStop(v) == nil {
		_ = a.save()
	}
}

// A working check is read-only. A successful TLS response must match
// this signed request. A stop additionally requires the original peer's
// signature. A provider acknowledgement means "observed", never "no cost".
type claimWatch struct {
	account, card, epoch        string
	key                         *Keys
	service, caller, job, claim string
	until                       int64
}

func (w claimWatch) check(ctx context.Context) (*Signed, error) {
	if ctx.Err() != nil || timestamp() >= w.until {
		return nil, errGone
	}
	m := w.key.sign("working", Obj{"job": w.job, "claim": w.claim})
	ctx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	v, e := postContext(ctx, "working", m)
	if e != nil {
		return nil, e
	}
	if v.Request != ref(m) || timestamp() >= w.until {
		return nil, errProof
	}
	if v.State == "claimed" && v.Stop == nil {
		return nil, nil
	}
	if v.State != "cancelled" || v.Stop == nil || !stopSignature(*v.Stop, w.caller, w.service, w.job, w.until) {
		return nil, errProof
	}
	return v.Stop, nil
}

func (w claimWatch) notice(m Signed) {
	if !stopSignature(m, w.caller, w.service, w.job, w.until) || timestamp() >= w.until {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ack := w.key.sign("noticed", Obj{"job": w.job, "claim": w.claim, "stop": ref(m)})
	// The requester independently retrieves and verifies a stored notice. A
	// failed POST here cannot turn the job back on or cause the model to run.
	_, _ = postContext(ctx, "noticed", ack)
}

// Can be saved independently before cancellation. The code binds both
// independently verified public keys, this grant and the original task.
func (a *App) requestPin() string {
	r := &a.Out
	if len(r.ID) != 64 || len(r.Job) != 64 {
		return ""
	}
	provider, _, e := peer(r.Card)
	if e != nil {
		return ""
	}
	return requestCode(a.keys.pub, provider, r.ID, r.Job)
}
func requestCode(caller, provider, service, job string) string {
	b, _ := json.Marshal([]string{"AgentLink/Stop/1", caller, provider, service, job})
	digest := sha256.Sum256(b)
	return hex.EncodeToString(digest[:])
}
