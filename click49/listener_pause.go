package main

import (
	"errors"
	"net/http"
	"strconv"
	"time"
)

// A 429 is not itself a retry instruction. Only a read before the first
// claim can become a pollPause. The same pair lookup also runs AFTER claim.
type rateRefusal struct {
	cause error
	until time.Time
}

func (r rateRefusal) Error() string { return r.cause.Error() }
func (r rateRefusal) Unwrap() error { return r.cause }

type pollPause struct{ rateRefusal }

var errRelayRate = errors.New("中继请求过于频繁，请稍后再试")
var errCallPaused = errors.New("中继限流，未确认入队。稍后只查询原请求，仍可取消")

// A refused call is not permission to submit it again. Even if an earlier
// answer was lost, a later read can identify that exact job. Don't let a
// delayed status poll postpone the owner's explicit cancellation.
func (a *App) deferCallCheck(e error, refusedCall bool) bool {
	if !errors.Is(e, errRelayRate) {
		return false
	}
	r := &a.Out
	r.CheckAfter = r.Until
	if delay, ok := e.(rateRefusal); ok {
		r.CheckAfter = min(r.Until, delay.until.Unix()+1)
	}
	r.Status = "中继限流，稍后继续核对，仍可取消"
	if refusedCall {
		r.Pending = nil
		r.Status = errCallPaused.Error()
	}
	if r.CheckAfter >= r.Until {
		r.Status = "请取消原请求，授权到期前无法自动核对"
	}
	if a.save() != nil {
		r.Status = "请检查本机存储。暂停记录未保存，请在退出前取消原请求"
	}
	return true
}

// Both deployed services use 60-second windows. A longer delay
// supplied by either service is respected. Ambiguous headers stop the reader.
func refusedRead(cause error, h http.Header, now time.Time) error {
	values := h.Values("Retry-After")
	if len(values) == 0 {
		return rateRefusal{cause, now.Add(time.Minute)}
	}
	if len(values) != 1 {
		return cause
	}
	raw := values[0]
	const horizon = 24 * time.Hour
	var wait time.Duration
	if sec, err := strconv.ParseUint(raw, 10, 32); err == nil && strconv.FormatUint(sec, 10) == raw && sec <= 86400 {
		wait = time.Duration(sec) * time.Second
	} else if at, err := http.ParseTime(raw); err == nil && at.After(now) && at.Sub(now) <= horizon {
		wait = at.Sub(now)
	} else {
		return cause
	}
	return rateRefusal{cause, now.Add(max(wait, 5*time.Second))}
}

func beforeClaim(e error) error {
	if rate, ok := e.(rateRefusal); ok {
		return pollPause{rate}
	}
	if e == errRelayOffline || e == errChatNetwork {
		return errOfflinePull
	}
	return e
}

func (s *providerSession) paused(now time.Time) int64 {
	left := s.resumeAt.Sub(now)
	if left <= 0 {
		return 0
	}
	return int64((left + time.Second - 1) / time.Second)
}

// Local authenticated observation, never a fresh directory check. Calling it
// must not contact the relay, extend a lease, prune a job or wake a handler.
func (s *providerSession) observation(now time.Time) Obj {
	at := now.Unix()
	live := s.listener != nil && !s.listener.expired(at, s.current)
	stage := s.stage
	wait := s.paused(now)
	switch {
	case s.current != nil:
		j := s.current
		if j.pending != nil || at >= j.until || (s.listener != nil && !live) {
			stage = "review"
		} else if j.offered {
			stage = "offered"
		} else {
			stage = "started"
		}
	case wait > 0:
		stage = "rate_limited"
	case live && stage != "offline" && stage != "submitted" && stage != "review":
		stage = "waiting"
	case !live && (stage == "" || stage == "waiting"):
		stage = "idle"
	}
	return Obj{"stage": stage, "listening": live, "retryAfterSeconds": wait}
}
