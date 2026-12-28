package main

import (
	"context"
	"errors"
	"time"
)

var errJobStopped = errors.New("请求方已取消，已停止本机提交")
var errWorkUnclear = errors.New("无法核对任务状态，已停止本机处理")
var errWorkLimited = errors.New("中继限流，无法核对任务状态。已停止本次处理，不会重复执行")

func (a *App) watchJob(job, claim string) claimWatch {
	h := &a.Host
	pk, _, _ := peer(h.Card)
	return claimWatch{key: a.keys, caller: pk, service: h.ID, job: job, claim: claim, until: h.Until,
		account: a.Name, card: h.Card, epoch: h.Epoch}
}

// Use only immutable values captured before unlocking the app. This
// checks the same account and relationship epoch, even after re-pairing.
func (w claimWatch) contact(ctx context.Context) error {
	if w.epoch == "" {
		return nil
	}
	if w.account == "" || w.caller == "" {
		return errFriend
	}
	p := Obj{"name": w.account, "target": w.caller}
	w.key.fields("pair", p)
	p["kind"] = "pair50"
	msg := signed50(w.key.ed, p)
	ctx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	page, e := w.key.postNameContext(ctx, "pair", Obj{"msg": msg})
	if e != nil {
		return e
	}
	if !page.Entry.ok() || page.Entry.Msg.P["key"] != w.caller || page.Entry.Msg.P["card"] != w.card || page.Epoch != w.epoch {
		return errFriend
	}
	return nil
}

func (w claimWatch) permission(ctx context.Context, contact bool) (*Signed, error) {
	stop, e := w.check(ctx)
	if e == errRelayRate {
		return nil, errWorkLimited
	}
	if e != nil {
		return nil, errWorkUnclear
	}
	if stop != nil {
		return stop, errJobStopped
	}
	if contact {
		if e = w.contact(ctx); e != nil {
			if e == errFriend || e == errAccount {
				return nil, e
			}
			return nil, errWorkUnclear
		}
	}
	if ctx.Err() != nil || timestamp() >= w.until {
		return nil, errWorkUnclear
	}
	return nil, nil
}

// If the caller withdrew, stop the actual HTTP inference request before
// reporting receipt. If contact with either authority is lost, give up the
// work. Claim ownership and the computation allowance are never recycled.
func (w claimWatch) supervise(ctx context.Context, period time.Duration, run func(context.Context) (string, error)) (string, *Signed, error) {
	if m, e := w.permission(ctx, false); e != nil {
		return "", m, e
	}
	ctx, end := context.WithCancel(ctx)
	defer end()
	type verdict struct {
		stop *Signed
		err  error
	}
	checked := make(chan verdict, 1)
	go func() {
		timer := time.NewTicker(period)
		defer timer.Stop()
		for {
			select {
			case <-ctx.Done():
				checked <- verdict{}
				return
			case <-timer.C:
				m, e := w.permission(ctx, true)
				if e != nil {
					if ctx.Err() != nil && m == nil {
						checked <- verdict{}
						return
					}
					end()
					checked <- verdict{m, e}
					return
				}
			}
		}
	}()
	text, e := run(ctx)
	deadline := ctx.Err()
	end()
	v := <-checked
	if v.err != nil {
		return "", v.stop, v.err
	}
	if deadline != nil {
		return "", nil, errWorkUnclear
	}
	return text, nil, e
}

// Called only under the app lock. Stop accepting output before sending an
// acknowledgement. It describes receipt of the stop, not provider billing.
func (a *App) endJob(w claimWatch, m *Signed, cause error) error {
	h := &a.Host
	if h.ID != w.service {
		return cause
	}
	if s := a.session; s != nil && s.current != nil && s.current.job == w.job {
		s.closeListener()
		s.current = nil
	}
	if cause == errFriend || cause == errAccount {
		a.AnswerChecks = nil
		h.Stopped = true
		h.Status = "关系或设备已变更，停止服务"
		if a.session != nil {
			a.clearSession()
		}
	} else if cause == errJobStopped && m != nil {
		delete(a.AnswerChecks, w.job)
		h.Status = errJobStopped.Error()
	} else if cause == errWorkLimited {
		h.Status = errWorkLimited.Error()
	} else {
		h.Status = errWorkUnclear.Error()
	}
	_ = a.save()
	if cause == errJobStopped && m != nil {
		w.notice(*m)
	}
	return cause
}

func (a *App) checkJob(w claimWatch, contact bool) error {
	m, e := w.permission(context.Background(), contact)
	if e != nil {
		return a.endJob(w, m, e)
	}
	return nil
}

func (a *App) checkDelegated() {
	s := a.session
	if s != nil {
		a.pruneListener(timestamp())
	}
	if s == nil || s.current == nil {
		return
	}
	j := s.current
	if timestamp() >= j.until {
		s.current = nil
		a.Host.Status = "本机程序处理时限已到"
		return
	}
	if j.pending != nil {
		return
	} // Only a retry of this same sealed answer remains possible.
	if a.checkJob(a.watchJob(j.job, j.claim), true) == nil {
		j.checked = timestamp()
	}
}
