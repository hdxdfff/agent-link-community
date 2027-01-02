package main

import (
	"context"
	"errors"
	"net/http"
	"time"
)

// All page hints belong to one resident and are only accessed under netMu.
// One per peer, discarded on restart, epoch change, or unsuccessful ingestion.
type pageHint29 struct {
	epoch, tag string
	until      time.Time
}

func (s *hostService) takePage29(c hostContact) string {
	h := s.pages29[c.Name]
	delete(s.pages29, c.Name)
	if h.epoch == c.Epoch && time.Now().Before(h.until) {
		return h.tag
	}
	return ""
}
func (s *hostService) keepPage29(c hostContact, tag string) {
	if !digestLink(tag) {
		return
	}
	if s.pages29 == nil || len(s.pages29) >= 100 {
		s.pages29 = make(map[string]pageHint29)
	}
	s.pages29[c.Name] = pageHint29{c.Epoch, tag, time.Now().Add(10 * time.Minute)}
}
func validPage29(v Page, sent string) bool {
	if v.Unchanged {
		return digestLink(sent) && sent == v.SyncTag && len(v.Lines) == 0 && len(v.Proofs) == 0
	}
	return v.SyncTag == "" || digestLink(v.SyncTag)
}

type directoryPause29 struct{ until time.Time }

func (d directoryPause29) Error() string { return errChatNetwork.Error() }
func (d directoryPause29) Unwrap() error { return errChatNetwork }
func directoryWait29(h http.Header, now time.Time) error {
	if r, ok := refusedRead(errChatNetwork, h, now).(rateRefusal); ok {
		return directoryPause29{r.until}
	}
	return directoryPause29{now.Add(time.Minute)}
}
func serverDelay29(e error) time.Duration {
	var d directoryPause29
	if errors.As(e, &d) {
		return max(0, time.Until(d.until))
	}
	return 0
}

// A fresh authenticated stream can shorten a transport outage. A socket
// event must never bypass a server cooldown or an identity refusal.
func (s *hostService) retrySync29(ctx context.Context, e error, delay time.Duration, ready <-chan struct{}) bool {
	wake := s.wake
	if pause := serverDelay29(e); pause > 0 || errors.Is(e, errNameRate) {
		delay = max(delay, pause)
		ready = nil
		wake = nil
	} else if !errors.Is(e, errChatNetwork) {
		ready = nil
	}
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
	case <-ready:
	case <-wake:
	}
	return ctx.Err() == nil
}

var errPath29 = errors.New("default network changed")

// The Android activity signals only a change of route, never readiness.
// Join the old signed watcher before sending a new handshake. A simultaneous
// revocation, replacement, or explicit cooldown always wins.
func watchPath29(ctx context.Context, path <-chan struct{}, watch func(context.Context) error) error {
	if path == nil {
		return watch(ctx)
	}
	c, cancel := context.WithCancel(ctx)
	defer cancel()
	done := make(chan error, 1)
	go func() { done <- watch(c) }()
	select {
	case e := <-done:
		return e
	case <-path:
		cancel()
		e := <-done
		if e == errChatNetwork || e == context.Canceled {
			return errPath29
		}
		return e
	case <-ctx.Done():
		cancel()
		<-done
		return ctx.Err()
	}
}
