package main

import (
	"context"
	"database/sql"
	"fmt"
	"golang.org/x/crypto/ssh"
	"net"
	"net/netip"
	"strconv"
	"strings"
	"time"
)

func validScope19(scope string) bool {
	if scope == "both" {
		return true
	}
	seen := map[string]bool{}
	for _, key := range strings.Split(scope, "+") {
		if seen[key] || (key != "folders" && key != "files" && key != "terminal" && key != "clip" && key != "large" && key != "desktop" && key != "tree" && key != "manage" && key != "tabs" && key != "share") {
			return false
		}
		seen[key] = true
	}
	return (!seen["folders"] || seen["files"] && seen["large"]) && (!seen["manage"] || seen["tree"]) && (!seen["tree"] || seen["share"]) && (!seen["tabs"] || seen["terminal"]) && (!seen["large"] || seen["files"] || seen["share"])
}

type route19 struct{ local, remote string }
type path19 struct {
	binding, route string
	ms, at         int64
}

func validLAN19(raw string) bool {
	ip, e := netip.ParseAddr(raw)
	return e == nil && ip.Is4() && ip.IsPrivate() && raw == ip.String()
}
func (s *hostService) route19(r hostContact) route19 {
	var a route19
	if s.db.QueryRow("SELECT localip,remoteip FROM routes19 WHERE peer=? AND binding=?", r.Name, r.binding()).Scan(&a.local, &a.remote) != nil || !(a.local == "auto" && a.remote == "auto" || validLAN19(a.local) && validLAN19(a.remote)) {
		return route19{}
	}
	return a
}
func (s *hostService) configure19(c hostCall, r hostContact) (Obj, error) {
	if (c.Resource != "" || c.Label != "") && !(c.Resource == "auto" && c.Label == "auto") {
		if !validLAN19(c.Resource) || !validLAN19(c.Label) || c.Label == c.Resource {
			return nil, errHostInput
		}
		found := false
		addrs, _ := net.InterfaceAddrs()
		for _, a := range addrs {
			if p, e := netip.ParsePrefix(a.String()); e == nil && p.Addr().String() == c.Label {
				found = true
			}
		}
		if !found {
			return nil, errHostInput
		}
	}
	s.gate.Lock()
	defer s.gate.Unlock()
	if _, e := s.accessCheck(hostTarget{name: r.Name}, c.Binding); e != nil {
		return nil, e
	}
	e := s.transaction(func(tx *sql.Tx) error {
		if _, e := tx.Exec("DELETE FROM routes19 WHERE peer=?", r.Name); e != nil {
			return e
		}
		op := "access.route.relay"
		if c.Resource != "" {
			if _, e := tx.Exec("INSERT INTO routes19 VALUES(?,?,?,?)", r.Name, c.Binding, c.Label, c.Resource); e != nil {
				return e
			}
			op = "access.route.private"
			if c.Label == "auto" {
				op = "access.route.ice"
			}
		}
		return hostAudit(tx, op, r.Name, "")
	})
	if e != nil {
		return nil, e
	}
	s.access.mu.Lock()
	if a := s.access.servers[r.Name]; a != nil {
		a.cancel()
	}
	for _, x := range s.access.clients {
		if x.peer == r.Name {
			x.cancel()
		}
	}
	s.access.mu.Unlock()
	if v, ok := s.access.desktops.Load(r.binding()); ok {
		v.(*screen20).cancel()
	}
	s.access.meters.Delete(r.binding())
	s.access.routes.Delete(r.Name)
	return Obj{"saved": true}, nil
}
func addr19(ip string, p accessPair) string {
	v, _ := strconv.ParseUint(p.room[:4], 16, 16)
	return net.JoinHostPort(ip, fmt.Sprint(40000+v%8000))
}

// No discovery probes. Only the peer address entered on this machine is tried.
// Trust failures stop the connection even if a relay happens to be available.
func (s *hostService) open19(ctx context.Context, r hostContact, p accessPair, kind string, extra []byte) (ssh.Channel, net.Conn, string, error) {
	return s.dial19(ctx, r, p, kind, extra, nil)
}

type fixtureDial19 func(context.Context, accessPair, []byte) (net.Conn, error)

func (s *hostService) dial19(ctx context.Context, r hostContact, p accessPair, kind string, extra []byte, dial fixtureDial19) (ssh.Channel, net.Conn, string, error) {
	start := time.Now()
	a := s.route19(r)
	route := "relay"
	var sock net.Conn
	var ch ssh.Channel
	meter := s.meter21(r)
	if a.local == "auto" {
		meter.observeNetwork22(networkStamp22())
	}
	if a.local == "auto" && meter.wait() > 0 && kind != ping21 && meter.relayHealthy22() {
		a = route19{}
	}
	auto := dial == nil && a.local == "auto"
	success := false
	defer func() { meter.finished(route, auto, success) }()
	if auto {
		for i := 0; i < 3; i++ {
			stream, link, path, err := p.auto20(ctx, kind, extra)
			if err == nil {
				s.access.routes.Store(r.Name, path19{r.binding(), path, time.Since(start).Milliseconds(), timestamp()})
				route = path
				success = true
				return stream, link, path, nil
			}
			if err != errRemoteOffline && err != errAutoUnavailable {
				return nil, nil, "", err
			}
			if err != errRemoteOffline {
				break
			}
			select {
			case <-time.After(1200 * time.Millisecond):
			case <-ctx.Done():
				return nil, nil, "", ctx.Err()
			}
		}
		a = route19{}
	}
	if dial != nil {
		sock, _ = dial(ctx, p, extra)
	} else if a.local != "" {
		d := net.Dialer{Timeout: 1200 * time.Millisecond, LocalAddr: &net.TCPAddr{IP: net.ParseIP(a.local)}}
		sock, _ = d.DialContext(ctx, "tcp4", addr19(a.remote, p))
	}
	var e error
	if sock != nil {
		route = "direct"
		cfg, err := p.clientAuth()
		if err != nil {
			sock.Close()
			return nil, nil, "", err
		}
		closeConn := context.AfterFunc(ctx, func() { sock.Close() })
		ch, _, e = p.openSocket19(sock, cfg, kind, extra)
		closeConn()
	} else {
		for i := 0; i < 3; i++ {
			ch, sock, e = p.open(ctx, accessEndpoint, kind, extra)
			if e != errRemoteOffline || i == 2 {
				break
			}
			select {
			case <-time.After(time.Duration(i+1) * time.Second):
			case <-ctx.Done():
				return nil, nil, "", ctx.Err()
			}
		}
	}
	if e == nil {
		success = true
		s.access.routes.Store(r.Name, path19{r.binding(), route, time.Since(start).Milliseconds(), timestamp()})
	}
	return ch, sock, route, e
}
func (s *hostService) listen19(ctx context.Context, g accessGrant) {
	r, e := s.accessCheck(hostTarget{name: g.peer}, g.binding)
	if e != nil {
		return
	}
	a := s.route19(r)
	if a.local == "" || a.local == "auto" {
		return
	}
	p, e := makeAccessPair(s, r, true)
	if e != nil {
		return
	}
	s.listenPair19(ctx, p, g, a)
}
func (s *hostService) listenPair19(ctx context.Context, p accessPair, g accessGrant, a route19) {
	listener, e := net.Listen("tcp4", addr19(a.local, p))
	if e != nil {
		return
	}
	defer listener.Close()
	stop := context.AfterFunc(ctx, func() { listener.Close() })
	defer stop()
	for ctx.Err() == nil {
		sock, e := listener.Accept()
		if e != nil {
			return
		}
		if sock.RemoteAddr().(*net.TCPAddr).IP.String() != a.remote || !s.allowed(g) {
			sock.Close()
			continue
		}
		work, cancel := context.WithTimeout(ctx, directDesktop23)
		s.serveAccess(work, p, g, sock, func() bool { return work.Err() == nil && s.allowed(g) })
		cancel()
	}
}
