package main

import (
	"context"
	"encoding/json"
	"errors"
	"math/rand/v2"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// Every window watches a local revision. A public socket carries invalidations
// only. No network payload is trusted to deliver messages or invoke a model.
type revisions struct {
	Version, Mail, Thread, Contacts int64
	Online, Revoked                 bool
}
type feed struct {
	mu       sync.Mutex
	rev      revisions
	changed  chan struct{}
	ready29  chan struct{}
	path29   <-chan struct{}
	alerts   chan struct{}
	contacts chan struct{}
}

func newFeed() *feed {
	return &feed{ready29: make(chan struct{}), rev: revisions{Version: 1}, changed: make(chan struct{}), alerts: make(chan struct{}, 1), contacts: make(chan struct{}, 1)}
}
func (f *feed) update(event string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	r := &f.rev
	if event == "ready" {
		if f.ready29 != nil {
			close(f.ready29)
		}
		f.ready29 = make(chan struct{})
	}
	switch event {
	case "ready", "revoked", "devices", "contacts":
		if event == "ready" || event == "revoked" {
			r.Online = event == "ready"
			r.Revoked = event == "revoked"
		}
		r.Mail++
		r.Thread++
		r.Contacts++
	case "chat":
		r.Mail++
		r.Thread++
	case "receipt":
		r.Mail++
		r.Thread++
	case "seen":
		r.Mail++
	case "offline":
		if !r.Online {
			return
		}
		r.Online = false
		// Switch immediately to signed pull delivery on transport loss.
		r.Thread++
		r.Mail++
	default:
		return
	}
	if event == "ready" || event == "chat" {
		select {
		case f.contacts <- struct{}{}:
		default:
		}
		select {
		case f.alerts <- struct{}{}:
		default:
		}
	}
	r.Version++
	close(f.changed)
	f.changed = make(chan struct{})
}
func (f *feed) wait(ctx context.Context, v int64) revisions {
	f.mu.Lock()
	if f.rev.Version == v {
		wake := f.changed
		f.mu.Unlock()
		timer := time.NewTimer(23 * time.Second)
		select {
		case <-ctx.Done():
		case <-timer.C:
		case <-wake:
		}
		timer.Stop()
		f.mu.Lock()
	}
	defer f.mu.Unlock()
	return f.rev
}
func (k *Keys) liveHeader(name string) http.Header {
	p := Obj{"name": name}
	k.fields("live", p)
	p["kind"] = "live50"
	data, _ := json.Marshal(signed50(k.ed, p))
	return http.Header{"Authorization": {"AgentLink " + enc.EncodeToString(data)}}
}

var (
	errDisabled = errors.New("device inactive")
	errReplaced = errors.New("device already connected")
)

func watchStream(ctx context.Context, url string, header http.Header, signal func(string)) error {
	dial, cancel := context.WithTimeout(ctx, 14*time.Second)
	c, res, e := websocket.Dial(dial, url, &websocket.DialOptions{
		HTTPClient: &http.Client{CheckRedirect: noRedirect},
		HTTPHeader: header,
	})
	cancel()
	if e != nil {
		if res != nil && (res.StatusCode == 503 || res.StatusCode == 429) {
			return directoryWait29(res.Header, time.Now())
		}
		if res != nil && (res.StatusCode == 403 || res.StatusCode == 404) {
			return errDisabled
		}
		return errChatNetwork
	}
	defer c.CloseNow()
	c.SetReadLimit(48)
	ready, stop := context.WithTimeout(ctx, 12*time.Second)
	typ, b, e := c.Read(ready)
	stop()
	if e != nil || typ != websocket.MessageText || string(b) != "ready" {
		return errChatNetwork
	}
	signal("ready")
	pingCtx, end := context.WithCancel(ctx)
	defer end()
	go func() {
		ticker := time.NewTicker(18 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-pingCtx.Done():
				return
			case <-ticker.C:
				check, finish := context.WithTimeout(pingCtx, 10*time.Second)
				err := c.Ping(check)
				finish()
				if err != nil {
					end()
					return
				}
			}
		}
	}()
	for {
		typ, b, e = c.Read(pingCtx)
		if e != nil {
			switch websocket.CloseStatus(e) {
			case 4003:
				return errDisabled
			case 4001:
				return errReplaced
			}
			return errChatNetwork
		}
		if typ != websocket.MessageText {
			return errProof
		}
		switch string(b) {
		case "chat", "contacts", "receipt", "devices":
			signal(string(b))
		default:
			return errProof
		}
	}
}
func (a *App) live(ctx context.Context) {
	delay := time.Duration(0)
	failures := 0
	var blockedUntil time.Time
	for {
		t := time.NewTimer(delay)
		select {
		case <-ctx.Done():
			t.Stop()
			return
		case <-t.C:
		case <-a.liveFeed.path29:
			t.Stop()
			if time.Now().Before(blockedUntil) {
				delay = time.Until(blockedUntil)
				continue
			}
		}
		a.Lock()
		name := a.Name
		a.Unlock()
		if name == "" {
			delay = time.Second * 2
			continue
		}
		start := time.Now()
		e := watchPath29(ctx, a.liveFeed.path29, func(c context.Context) error {
			return watchStream(c, "wss://agent-link-names.agentlink-lab.workers.dev/v1/live", a.keys.liveHeader(name), a.liveFeed.update)
		})
		if ctx.Err() != nil {
			return
		}
		if time.Since(start) > time.Minute {
			failures = 0
		}
		if e == errDisabled {
			a.liveFeed.update("revoked")
		} else {
			a.liveFeed.update("offline")
		}
		// At most one active stream per device. A copied profile must not fight
		// another client in a tight loop.
		if e == errReplaced {
			return
		}
		if e == errDisabled {
			delay = 5 * time.Minute
			blockedUntil = time.Now().Add(delay)
			continue
		}
		if e == errPath29 {
			failures = 0
			delay = 350 * time.Millisecond
			blockedUntil = time.Now().Add(delay)
			continue
		}
		delay = time.Second << min(failures, 6)
		delay = max(delay, serverDelay29(e))
		delay += time.Duration(rand.Int64N(int64(delay / 3)))
		if serverDelay29(e) > 0 {
			blockedUntil = time.Now().Add(delay)
		}
		failures++
	}
}
