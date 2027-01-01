package main

import (
	"encoding/json"
	"errors"
	"net/netip"
	"sync"
	"time"
)

// Only the packaged Windows and Android clients connect this to its inherited pipes.
// No endpoint, peer, grant, credential or command is accepted from the viewer.
var native26 *deskWindow26

type deskWindow26 struct {
	mu      sync.Mutex
	current *view26
	notify  func(string, int)
}
type view26 struct {
	call    panelClient
	request hostCall
	until   time.Time
	tries   int
	busy    bool
}

func (w *deskWindow26) bind(c hostCall, call panelClient, route string, now time.Time, port int) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.current = &view26{call: call, request: c, until: now.Add(directDesktop23)}
	// Never use reconnection to renew a metered relay connection.
	if route == "relay" {
		w.current.until = now.Add(maxAccessTime)
	} else if route != "ice" && route != "direct" {
		w.current.tries = 3
	}
	if w.notify != nil {
		w.notify(c.ID, port)
	}
}
func (w *deskWindow26) stop(id string) {
	w.mu.Lock()
	v := w.current
	if v == nil || v.request.ID != id {
		w.mu.Unlock()
		return
	}
	w.current = nil
	w.mu.Unlock()
	v.close()
}
func (v *view26) close() {
	c := v.request
	c.Scope = "close"
	_, _ = v.call(c)
}
func endpoint26(b json.RawMessage) (int, string) {
	var d struct{ Endpoint, Route string }
	if json.Unmarshal(b, &d) != nil {
		return 0, ""
	}
	addr, e := netip.ParseAddrPort(d.Endpoint)
	if e != nil || addr.Addr() != netip.MustParseAddr("127.0.0.1") || addr.Port() < 1024 {
		return 0, ""
	}
	return int(addr.Port()), d.Route
}

// Return -1 only for a transient failure. 0 is final. Always use the same
// pinned resident and pairing. Both Hosts check access again on every open.
func (w *deskWindow26) retry(id string, now time.Time) int {
	w.mu.Lock()
	v := w.current
	if v == nil || v.request.ID != id || v.busy || v.tries >= 3 || !now.Before(v.until) {
		w.mu.Unlock()
		return 0
	}
	v.tries++
	v.busy = true
	c := v.request
	c.After = v.until.Unix()
	w.mu.Unlock()
	data, e := v.call(c)
	port, route := endpoint26(data)
	w.mu.Lock()
	v.busy = false
	if w.current != v || !time.Now().Before(v.until) {
		w.mu.Unlock()
		if e == nil {
			v.close()
		}
		return 0
	}
	defer w.mu.Unlock()
	if e != nil {
		if v.tries < 3 && (errors.Is(e, errRemoteOffline) || e.Error() == "remote_unavailable" || e.Error() == "request_id_conflict") {
			return -1
		}
		v.tries = 3
		return 0
	}
	if route == "relay" && now.Add(maxAccessTime).Before(v.until) {
		v.until = now.Add(maxAccessTime)
	}
	if route != "direct" && route != "ice" && route != "relay" || port == 0 {
		v.tries = 3
	}
	return port
}
