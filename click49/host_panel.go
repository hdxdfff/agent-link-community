package main

import (
	"context"
	"crypto/subtle"
	"embed"
	"encoding/json"
	"errors"
	"net"
	"net/http"

	"strings"
	"sync/atomic"
	"time"
)

// The HTTP server belongs to the window, never to the resident. It serves
// only embedded assets over a random IPv4 loopback port for this window.

//go:embed host-ui/index.html host-ui/inbox.css host-ui/inbox.js host-ui/scene.js host-ui/access.js host-ui/access.css host-ui/vendor/*.js host-ui/vendor/*.css
var hostUI embed.FS

// Only the Windows distribution installs this private pipe handler.
var nativeScreen21 func(int)
var mobileEntry27 func(string) error

type panelClient func(hostCall) (json.RawMessage, error)

func panelAllowed(c hostCall) bool {
	if c.Program != "" {
		return false
	}
	switch c.Op {
	case "invite25", "discover20", "panel", "grants", "stop", "sync", "pair", "revoke", "cancel":
		return true
	case "access-watch23", "access-quality21", "access-parked21", "access-tree21", "access-desktop20", "access-park20", "access-files20", "access-route", "access-extra", "access-grant", "access-revoke", "access-info", "access-open", "access-io", "access-close", "rename", "seen", "disconnect", "accept", "reject", "block", "unblock", "allow":
		return digestLink(c.Binding)
	case "post":
		return digestLink(c.Binding) && attemptPattern.MatchString(c.Ref) && c.Packet != nil && c.Packet.Kind == "text"
	}
	return false
}

func panelHandler(addr, key string, call panelClient) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", policy+"; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; worker-src 'none'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Host != addr || r.URL.RawQuery != "" {
			w.WriteHeader(403)
			return
		}
		if r.Method == "GET" {
			path := r.URL.Path
			if path == "/" {
				path = "/index.html"
			}
			content := map[string]string{
				"/access.js": "text/javascript; charset=utf-8", "/access.css": "text/css; charset=utf-8",
				"/vendor/xterm.js": "text/javascript; charset=utf-8", "/vendor/addon-fit.js": "text/javascript; charset=utf-8", "/vendor/xterm.css": "text/css; charset=utf-8",
				"/index.html": "text/html; charset=utf-8", "/inbox.js": "text/javascript; charset=utf-8", "/scene.js": "text/javascript; charset=utf-8", "/inbox.css": "text/css; charset=utf-8"}[path]
			if content == "" {
				w.WriteHeader(404)
				return
			}
			b, err := hostUI.ReadFile("host-ui" + path)
			if err != nil {
				w.WriteHeader(500)
				return
			}
			w.Header().Set("Content-Type", content)
			w.Write(b)
			return
		}
		if r.Method != "POST" || r.URL.Path != "/local" || r.Header.Get("Origin") != "http://"+addr ||
			r.Header.Get("Content-Type") != "application/json" || key == "" ||
			subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Host-Window")), []byte(key)) != 1 {
			w.WriteHeader(403)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		b, e := readHostInput(r.Body)
		var c hostCall
		if e != nil || strictHostJSON(b, &c) != nil || !panelAllowed(c) {
			w.WriteHeader(400)
			json.NewEncoder(w).Encode(Obj{"error": "invalid_message_or_parameters"})
			return
		}
		embedded := c.Op == "access-desktop20" && c.Scope == "embed21" && (nativeScreen21 != nil || native26 != nil)
		if embedded && native26 != nil {
			c.ID = random(16)
		}
		started := time.Now()
		response, e := call(c)
		if e != nil {
			var local hostRPCError
			reason := hostReason(e)
			if errors.As(e, &local) {
				reason = string(local)
			}
			w.WriteHeader(409)
			json.NewEncoder(w).Encode(Obj{"error": reason})
			return
		}
		if embedded {
			port, route := endpoint26(response)
			if port > 0 {
				if native26 != nil {
					native26.bind(c, call, route, started, port)
				} else {
					nativeScreen21(port)
				}
				response, _ = json.Marshal(Obj{"embedded": true, "route": route})
			}
		}
		w.Write(response)
	})
}

func openHostPanel(dir string) error {
	// Pin an already running service, so an old window cannot silently switch
	// to another service after a restart or owner profile change.
	key, e := hostSession(dir)
	if e != nil {
		return e
	}
	digest := instance(string(key))
	clear(key)
	listener, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		return errHostLocal
	}
	defer listener.Close()
	addr := listener.Addr().String()
	if !strings.HasPrefix(addr, "127.0.0.1:") {
		return errHostLocal
	}
	token := random(32)
	var last atomic.Int64
	touch := func() { last.Store(time.Now().Unix()) }
	touch()
	handler := panelHandler(addr, token, func(c hostCall) (json.RawMessage, error) {
		touch()
		session, e := hostSession(dir)
		if e != nil {
			return nil, errHostLocal
		}
		defer clear(session)
		if instance(string(session)) != digest {
			return nil, errHostLocal
		}
		return hostRoundTrip(dir, session, c)
	})
	server := http.Server{Handler: handler, ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 8 * time.Second, WriteTimeout: 126 * time.Second, IdleTimeout: 12 * time.Second, MaxHeaderBytes: 8192}
	done := make(chan struct{})
	go func() { defer close(done); _ = server.Serve(listener) }()
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = server.Shutdown(ctx)
	}()
	return showHostWindow(dir, "http://"+addr+"/#"+token, done, &last)
}
