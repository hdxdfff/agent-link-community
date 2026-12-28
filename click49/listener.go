package main

import (
	"bytes"
	"crypto/subtle"
	"encoding/json"
	"io"
	"unicode/utf8"
)

// One local reader can hold a subset of an existing desktop grant. Its handle
// lives in memory only. Leaving the reader cannot refund an already claimed job.
type localListener struct {
	handle              string
	opened, until, idle int64
	limit, offered      int
}

// Decode a small, unambiguous RPC. Keep the original one-job shapes intact.
// Encoding/json's struct decoder alone accepts duplicate and case-folded keys.
func serviceCommand(r io.Reader) (serviceInput, bool) {
	var cmd serviceInput
	raw, err := io.ReadAll(io.LimitReader(r, 10001))
	if err != nil || len(raw) > 10000 || !utf8.Valid(raw) {
		return cmd, false
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.UseNumber()
	open, err := d.Token()
	if err != nil || open != json.Delim('{') {
		return cmd, false
	}
	seen := make(map[string]bool)
	for d.More() {
		key, err := d.Token()
		name, ok := key.(string)
		if err != nil || !ok || seen[name] {
			return cmd, false
		}
		seen[name] = true
		v, err := d.Token()
		if err != nil {
			return cmd, false
		}
		if name == "limit" || name == "seconds" || name == "slot" {
			number, ok := v.(json.Number)
			if !ok {
				return cmd, false
			}
			n, e := number.Int64()
			if e != nil || n < 1 || n > 3600 {
				return cmd, false
			}
			switch name {
			case "limit":
				cmd.Limit = int(n)
			case "seconds":
				cmd.Seconds = int(n)
			case "slot":
				cmd.Slot = int(n)
			}
		} else {
			value, ok := v.(string)
			if !ok || value == "" {
				return cmd, false
			}
			switch name {
			case "op":
				cmd.Op = value
			case "job":
				cmd.Job = value
			case "text":
				cmd.Text = value
			case "grant":
				cmd.Grant = value
			case "listener":
				cmd.Listener = value
			default:
				return cmd, false
			}
		}
	}
	close, err := d.Token()
	if err != nil || close != json.Delim('}') {
		return cmd, false
	}
	if _, err = d.Token(); err != io.EOF {
		return cmd, false
	}
	shape := func(keys ...string) bool {
		if len(seen) != len(keys) {
			return false
		}
		for _, k := range keys {
			if !seen[k] {
				return false
			}
		}
		return true
	}
	switch cmd.Op {
	case "status":
		return cmd, shape("op")
	case "listen":
		return cmd, shape("op", "grant", "seconds", "limit")
	case "finish":
		return cmd, shape("op", "listener")
	case "next":
		return cmd, shape("op") || shape("op", "listener", "slot")
	case "start":
		return cmd, shape("op", "job", "listener")
	case "active":
		return cmd, shape("op", "job") || shape("op", "job", "listener")
	case "answer":
		return cmd, shape("op", "job", "text") || shape("op", "job", "text", "listener")
	}
	return cmd, false
}

func (s *providerSession) closeListener() {
	if s.listener == nil {
		return
	}
	if s.current != nil {
		s.stage = "review"
	}
	s.listener = nil
	s.current = nil
	s.lastID = ""
	s.lastSum = [32]byte{}
}

// Closing an unfinished handoff cannot prove whether the relay stored a
// pending answer. Keep that distinct from a verified submission or rollback.
func (a *App) retireListener(status string) {
	s := a.session
	if s == nil || s.listener == nil {
		return
	}
	incomplete := s.current != nil
	if incomplete && s.current.pending != nil {
		status = "程序已停止，回答是否送达待确认"
	}
	s.closeListener()
	if incomplete && a.Host.ID == s.grant && !a.Host.Stopped {
		a.Host.Status = status
		_ = a.save()
	}
}

func (l *localListener) expired(at int64, job *localJob) bool {
	return at < l.opened-1 || at >= l.until || (job == nil && at >= l.idle) || (job != nil && at >= job.until)
}

func (a *App) pruneListener(at int64) {
	s := a.session
	l := s.listener
	if l == nil {
		return
	}
	if l.expired(at, s.current) {
		a.retireListener("本机程序处理时限已到")
	}
}
func (s *providerSession) openListener(h *Grant, x serviceInput, at int64) (int, Obj) {
	if x.Grant != s.grant || x.Limit < 1 || x.Limit > 3 || x.Seconds < 1 || x.Seconds > 3600 {
		return 400, nil
	}
	if s.current != nil && s.current.until <= at {
		s.current = nil
	}
	if s.listener != nil || s.current != nil {
		return 409, nil
	}
	if h.Left < 1 || h.Until <= at {
		return 410, nil
	}
	l := &localListener{handle: random(32), opened: at, until: min(h.Until, at+int64(x.Seconds)), idle: at + 45, limit: min(int(h.Left), x.Limit)}
	s.listener = l
	s.lastID = ""
	s.lastSum = [32]byte{}
	return 200, Obj{"listener": l.handle, "limit": l.limit, "until": l.until}
}
func (s *providerSession) ownsReader(id string) bool {
	if s.listener == nil {
		return id == ""
	}
	return subtle.ConstantTimeCompare([]byte(s.listener.handle), []byte(id)) == 1
}
func (s *providerSession) idle() {
	if s.listener != nil {
		s.listener.idle = timestamp() + 45
	}
}

// Retain plaintext only up to the first acknowledged start. A lost poll may
// recover this exact offer. A lost start acknowledgement never starts it twice.
func (s *providerSession) handoff(j *localJob) (int, Obj) {
	return 200, Obj{"job": j.job, "text": j.text, "until": j.until}
}
func (a *App) startListenerJob(x serviceInput) (int, Obj) {
	s := a.session
	j := s.current
	if s.listener == nil || j == nil || j.job != x.Job || !j.offered || j.pending != nil || !a.Host.Seen[j.job] {
		return 409, nil
	}
	if timestamp() >= j.until {
		return 410, nil
	}
	if a.checkJob(a.watchJob(j.job, j.claim), true) != nil || timestamp() >= j.until {
		a.retireListener("本机程序处理时限已到")
		return 410, nil
	}
	j.offered = false
	j.text = ""
	j.checked = timestamp()
	return 200, Obj{"active": true, "until": j.until}
}
