package main

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"time"
)

// A display hint from our authenticated directory. Never use it to authorize
// a new relation or to initiate a retry in the background.
type invitationWindow struct {
	Limit      int   `json:"limit"`
	Remaining  int   `json:"remaining"`
	ObservedAt int64 `json:"observedAt"`
	ResetAt    int64 `json:"resetAt"`
}

const maxInviteWait = 24*60*60 + 1 // The expiry second is included.

func (a *App) invitationWindow() (any, error) {
	if a.Name == "" || a.Linked != "" {
		return nil, errAccount
	}
	page, err := a.keys.names("list", Obj{"name": a.Name}, nil, nil)
	if err != nil {
		return nil, err
	}
	w := invitationWindow{Remaining: -1, ResetAt: -1}
	if json.Unmarshal(page.InvitationWindow, &w) != nil || w.Limit < 1 || w.Limit > 1000 || w.Remaining < 0 || w.Remaining > w.Limit ||
		w.ObservedAt <= 0 || w.ObservedAt > 253402300799 ||
		(w.Remaining == w.Limit && w.ResetAt != 0) ||
		(w.Remaining < w.Limit && (w.ResetAt <= w.ObservedAt || w.ResetAt-w.ObservedAt > maxInviteWait)) {
		return nil, errors.New("请稍后再查好友申请额度，当前目录未提供有效的恢复时间")
	}
	return w, nil
}

type invitationDelay struct{ at time.Time }

func (d invitationDelay) Error() string {
	return "请在 " + d.at.Format("01月02日 15:04:05 -07:00") + " 后再发送好友申请。本轮额度已用完，已添加的好友仍可联系。"
}
func (invitationDelay) Unwrap() error { return errNameRate }

func nameRateError(op string, h http.Header, now time.Time) error {
	if op != "invite" || len(h.Values("AgentLink-Limit")) != 1 || h.Get("AgentLink-Limit") != "invitation" || len(h.Values("Retry-After")) != 1 {
		return errNameRate
	}
	value := h.Get("Retry-After")
	seconds, err := strconv.Atoi(value)
	if err != nil || seconds < 1 || seconds > maxInviteWait || strconv.Itoa(seconds) != value {
		return errNameRate
	}
	return invitationDelay{now.Add(time.Duration(seconds) * time.Second)}
}
