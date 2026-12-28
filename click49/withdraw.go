package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"
)

// Only an owner action arms recovery. A stopped SDK, expired session or
// missing friendship on its own is never consent to erase online work.
const (
	revokeRelay         = "relay"
	revokeContact       = "contact"
	ownerRetry    int64 = -1
)

var (
	errWithdrawPending = errors.New("本机已停止，撤回已保存。客户端运行时会自动重试")
	errWithdrawBlocked = errors.New("本机已停止，撤回未获确认。请核对授权后再次撤回")
	errWithdrawDisk    = errors.New("请检查本机存储，撤回进度未能保存。退出前请重试")
)

func (a *App) canWithdraw() bool {
	h := &a.Host
	peerKey, _, e := peer(h.Card)
	return a.Linked == "" && receiptID.MatchString(h.ID) && e == nil && peerKey != a.keys.pub &&
		(h.Epoch == "" || (epochPattern.MatchString(h.Epoch) && namePattern.MatchString(a.Name)))
}

// The intent never goes on the wire. A stale profile cannot redirect an
// old retry toward a new service, a new pair or a different signing key.
func (a *App) validWithdrawal() bool {
	w, h := a.Withdrawal, &a.Host
	if w == nil || !h.Stopped || !a.canWithdraw() || !valid(*w, "localWithdrawal", a.keys.pub) {
		return false
	}
	p := w.P
	stage, attempts, after := str(p, "stage"), num(p["attempts"]), num(p["after"])
	return len(p) == 13 && p["service"] == h.ID && p["card"] == h.Card && p["epoch"] == h.Epoch &&
		p["account"] == a.withdrawAccount() && num(p["until"]) == h.Until &&
		num(p["at"]) < h.Until && attemptPattern.MatchString(str(p, "nonce")) &&
		(stage == revokeRelay || (stage == revokeContact && h.Epoch != "")) && attempts >= 1 && attempts <= 7 &&
		(after == ownerRetry || (after >= num(p["at"]) && after <= h.Until))
}

func (a *App) withdrawAccount() string {
	if a.Host.Epoch == "" {
		return ""
	}
	return a.Name
}

func (a *App) withdrawalStatus() string {
	if a.Withdrawal == nil {
		return ""
	}
	p := a.Withdrawal.P
	if p["stage"] == revokeContact {
		if num(p["after"]) == ownerRetry {
			return "中继已撤回，好友列表尚未更新，请再次撤回"
		}
		return "中继已撤回，正在同步好友列表"
	}
	if num(p["after"]) == ownerRetry {
		return errWithdrawBlocked.Error()
	}
	return errWithdrawPending.Error()
}

func (a *App) restoreWithdrawal() error {
	if a.Withdrawal == nil {
		return nil
	}
	if !a.validWithdrawal() {
		return errProof
	}
	a.Host.Status = a.withdrawalStatus()
	return nil
}

func (a *App) rememberWithdrawal(stage string, attempts, after int64) error {
	h := &a.Host
	w := a.keys.sign("localWithdrawal", Obj{"service": h.ID, "card": h.Card, "epoch": h.Epoch,
		"account": a.withdrawAccount(), "until": h.Until, "stage": stage, "attempts": attempts, "after": min(after, h.Until)})
	if num(w.P["at"]) >= h.Until {
		return errGone
	}
	a.Withdrawal = &w
	if !a.validWithdrawal() {
		return errProof
	}
	h.Status = a.withdrawalStatus()
	if a.save() != nil {
		h.Status = errWithdrawDisk.Error()
		return errWithdrawDisk
	}
	return nil
}

// A fresh signature is required after a disconnect. Both remote operations
// are monotone for the same offer. Never follow a redirect or fall back to
// the older unscoped hide operation.
func (a *App) postWithdrawal(stage string) error {
	h, k := &a.Host, a.keys
	if !a.validWithdrawal() || stage != str(a.Withdrawal.P, "stage") || timestamp() >= h.Until {
		return errProof
	}
	var endpoint, request string
	var body any
	switch stage {
	case revokeRelay:
		m := k.sign("withdraw", Obj{"service": h.ID})
		endpoint, request, body = market+"withdraw", ref(m), m
	case revokeContact:
		pk, _, e := peer(h.Card)
		if e != nil {
			return errProof
		}
		p := Obj{"name": a.Name, "target": pk, "offer": h.ID, "epoch": h.Epoch}
		k.fields("unshare", p)
		p["kind"] = "unshare50"
		m := signed50(k.ed, p)
		endpoint, request, body = directory+"/v1/unshare", ref(m), Obj{"msg": m}
	default:
		return errProof
	}
	data, e := json.Marshal(body)
	if e != nil {
		return errProof
	}
	ctx, done := context.WithDeadline(context.Background(), minDeadline(h.Until))
	defer done()
	req, e := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(data))
	if e != nil {
		return errProof
	}
	req.Header.Set("Content-Type", "application/json")
	res, e := remote.Do(req)
	if e != nil {
		return errRelayOffline
	}
	defer res.Body.Close()
	code := res.StatusCode
	if code == 429 || code == 408 || code >= 500 && code <= 599 {
		if code == 429 || len(res.Header.Values("Retry-After")) > 0 {
			return refusedRead(errRelayRate, res.Header, time.Now())
		}
		return errRelayOffline
	}
	if code != 200 {
		return errProof
	}
	raw, e := io.ReadAll(io.LimitReader(res.Body, 1025))
	if e != nil {
		return errRelayOffline
	}
	if !withdrawalReply(raw, stage, request, h.ID) {
		return errProof
	}
	return nil
}

// Each authority returns exactly three scalar fields. Reject duplicates,
// aliases and additional JSON values instead of taking the last value.
func withdrawalReply(raw []byte, stage, request, id string) bool {
	if len(raw) > 1024 || !json.Valid(raw) {
		return false
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	if start, e := d.Token(); e != nil || start != json.Delim('{') {
		return false
	}
	ack := Obj{}
	for d.More() {
		key, e := d.Token()
		name, ok := key.(string)
		if e != nil || !ok || len(ack) >= 3 {
			return false
		}
		if _, exists := ack[name]; exists {
			return false
		}
		value, e := d.Token()
		if e != nil {
			return false
		}
		switch value.(type) {
		case bool, string:
			ack[name] = value
		default:
			return false
		}
	}
	if ack["request"] != request {
		return false
	}
	if stage == revokeRelay {
		return ack["withdrawn"] == true && ack["service"] == id
	}
	_, changed := ack["changed"].(bool)
	return stage == revokeContact && ack["retired"] == id && changed
}

func minDeadline(until int64) time.Time {
	boundary := time.Unix(until, 0)
	if d := time.Now().Add(5 * time.Second); d.Before(boundary) {
		return d
	}
	return boundary
}

func (a *App) beginWithdrawal(id string) error {
	h := &a.Host
	if id == "" || id != h.ID || !a.canWithdraw() || timestamp() >= h.Until {
		return errProof
	}
	if a.Withdrawal != nil {
		if !a.validWithdrawal() {
			return errProof
		}
		return a.retryWithdrawal(true)
	}
	h.Stopped = true
	a.AnswerChecks = nil
	if a.session != nil {
		a.clearSession()
	}
	if a.stop != nil {
		a.stop()
	}
	return a.transmitWithdrawal(revokeRelay, 1)
}

func (a *App) retryWithdrawal(manual bool) error {
	if a.Withdrawal == nil {
		return nil
	}
	if !a.validWithdrawal() {
		return errProof
	}
	p := a.Withdrawal.P
	now, after := timestamp(), num(p["after"])
	if now >= a.Host.Until {
		// Expiry isn't a receipt. Never send a fresh revocation after expiry.
		a.Withdrawal = nil
		a.Host.Status = "授权已到期，未收到完整撤回确认"
		return a.save()
	}
	if after == ownerRetry && !manual {
		return errWithdrawBlocked
	}
	if now < after {
		return errWithdrawPending
	}
	return a.transmitWithdrawal(str(p, "stage"), min(7, num(p["attempts"])+1))
}

// Called under the app lock. Persist the attempt before I/O, including the
// next allowed time. A crash can repeat an idempotent removal, never a job.
func (a *App) transmitWithdrawal(stage string, attempts int64) error {
	delay := min(int64(300), int64(6)<<(attempts-1))
	if e := a.rememberWithdrawal(stage, attempts, timestamp()+delay); e != nil {
		return e
	}
	if e := a.postWithdrawal(stage); e != nil {
		after := timestamp() + delay
		switch x := e.(type) {
		case rateRefusal:
			after = max(after, x.until.Unix()+1)
		default:
			if e != errRelayOffline {
				after = ownerRetry
			}
		}
		if e := a.rememberWithdrawal(stage, attempts, after); e != nil {
			return e
		}
		if after == ownerRetry {
			return errWithdrawBlocked
		}
		return errWithdrawPending
	}
	if stage == revokeRelay && a.Host.Epoch != "" {
		return a.transmitWithdrawal(revokeContact, 1)
	}
	h, w := a.Host, a.Withdrawal
	a.Host, a.Withdrawal = Grant{}, nil
	if a.save() != nil {
		a.Host, a.Withdrawal = h, w
		a.Host.Status = errWithdrawDisk.Error()
		return errWithdrawDisk
	}
	return nil
}
