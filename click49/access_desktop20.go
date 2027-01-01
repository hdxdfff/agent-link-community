package main

import (
	"context"
	"golang.org/x/crypto/ssh"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

// Only a pre-existing local RDP service is eligible. The peer cannot specify
// an address, credentials, executable, or a destination port.
const directDesktop23 = 4 * time.Hour
const desk20 = "rdp20@agentlink"
const rdpTarget20 = "127.0.0.1:3389"

func (s *hostService) serveDesktop20(ctx context.Context, g accessGrant, ch ssh.NewChannel, valid func() bool, sock net.Conn) error {
	deny := func() error { ch.Reject(ssh.Prohibited, "desktop"); return errRemoteDenied }
	if !g.has("desktop") || len(ch.ExtraData()) != 0 || !valid() {
		return deny()
	}
	dial := net.Dialer{Timeout: 4 * time.Second}
	screen, err := dial.DialContext(ctx, "tcp4", rdpTarget20)
	if err != nil {
		return deny()
	}
	defer screen.Close()
	if !valid() || s.accessEvent("desktop.open", g.peer, g.id) != nil {
		return deny()
	}
	stream, req, err := ch.Accept()
	if err != nil {
		return err
	}
	defer stream.Close()
	go ssh.DiscardRequests(req)
	watch, cancel := context.WithCancel(ctx)
	defer cancel()
	go monitorLink28(watch, 3*time.Second, 6*time.Second, func() error {
		// Both old and new peers explicitly reject unknown channel requests.
		// An authenticated negative reply proves liveness just as a positive reply does.
		_, e := stream.SendRequest("keepalive@openssh.com", true, nil)
		return e
	}, func() { sock.Close() })
	return pumpDesktop20(ctx, screen, stream, valid)
}
func pumpDesktop20(ctx context.Context, a net.Conn, b ssh.Channel, valid func() bool) error {
	end := make(chan error, 2)
	relay := func(dst io.Writer, src io.Reader) { _, err := io.CopyBuffer(dst, src, make([]byte, 32768)); end <- err }
	go relay(a, b)
	go relay(b, a)
	timer := time.NewTicker(500 * time.Millisecond)
	defer timer.Stop()
	for {
		select {
		case e := <-end:
			return e
		case <-ctx.Done():
			return ctx.Err()
		case <-timer.C:
			if !valid() {
				return errRemoteDenied
			}
		}
	}
}
func (s *hostService) desktop20(parent context.Context, c hostCall, r hostContact) (Obj, error) {
	if c.Scope == "close" {
		if v, ok := s.access.budgets27.Load(r.binding()); ok && (c.ID == "" || v.(*deskBudget27).id == c.ID) {
			s.access.budgets27.CompareAndDelete(r.binding(), v)
		}
		if v, ok := s.access.desktops.Load(r.binding()); ok {
			screen := v.(*screen20)
			if c.ID == "" || c.ID == screen.id {
				screen.cancel()
			}
		}
		return Obj{"closed": true}, nil
	}
	if (c.Scope != "open" && c.Scope != "embed21") || !s.recentAccess() {
		return nil, errRemoteDenied
	}
	deadline := time.Now().Add(directDesktop23)
	if c.After != 0 && time.Unix(c.After, 0).Before(deadline) {
		deadline = time.Unix(c.After, 0)
	}
	if !time.Now().Before(deadline) {
		return nil, errRemoteDenied
	}
	ctx, cancel := context.WithDeadline(parent, deadline)
	job := &screen20{cancel: cancel, id: c.ID}
	if _, loaded := s.access.desktops.LoadOrStore(r.binding(), job); loaded {
		cancel()
		return nil, errHostConflict
	}
	finish := func() { cancel(); s.access.desktops.CompareAndDelete(r.binding(), job) }
	ready := false
	defer func() {
		if !ready {
			finish()
		}
	}()
	ctx, budget, e := s.admit27(ctx, c, deadline)
	if e != nil {
		return nil, e
	}
	if budget != nil {
		timer := time.AfterFunc(time.Until(budget.deadline(false)), cancel)
		context.AfterFunc(ctx, func() { timer.Stop() })
	}
	if s.accessEvent("desktop.request", r.Name, random(12)) != nil {
		return nil, errHostStore
	}
	p, e := makeAccessPair(s, r, false)
	if e != nil {
		return nil, e
	}
	stream, sock, path, e := s.open19(ctx, r, p, desk20, nil)
	if e != nil {
		return nil, e
	}
	if budget != nil {
		limit := budget.deadline(path == "relay")
		if !time.Now().Before(limit) {
			sock.Close()
			return nil, errRemoteDenied
		}
		sock.SetDeadline(limit)
		timer := time.AfterFunc(time.Until(limit), cancel)
		context.AfterFunc(ctx, func() { timer.Stop() })
	} else if path == "relay" {
		sock.SetDeadline(time.Now().Add(maxAccessTime))
	}
	listener, e := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if e != nil {
		sock.Close()
		return nil, e
	}
	listener.SetDeadline(time.Now().Add(40 * time.Second))
	addr := listener.Addr().String()
	stop := context.AfterFunc(ctx, func() { listener.Close(); sock.Close() })
	ready = true
	go func() {
		defer finish()
		defer stop()
		defer sock.Close()
		defer stream.Close()
		defer listener.Close()
		local, e := listener.AcceptTCP()
		if e != nil {
			return
		}
		listener.Close()
		defer local.Close()
		valid := func() bool {
			_, err := s.accessCheck(hostTarget{name: r.Name}, c.Binding)
			return err == nil && s.recentAccess()
		}
		if valid() {
			pumpDesktop20(ctx, local, stream, valid)
		}
	}()
	launched := false
	if runtime.GOOS == "windows" && c.Scope == "open" {
		// The system viewer handles certificate checks and interactive login.
		root := os.Getenv("SystemRoot")
		viewer := filepath.Join(root, "System32", "mstsc.exe")
		if filepath.IsAbs(root) {
			config := filepath.Join(s.app.dir, "view-"+random(10)+".rdp")
			settings := "full address:s:" + addr + "\r\nauthentication level:i:2\r\nprompt for credentials:i:1\r\nredirectclipboard:i:0\r\nredirectprinters:i:0\r\nredirectsmartcards:i:0\r\ndrivestoredirect:s:\r\n"
			if writePrivate(config, []byte(settings)) == nil {
				cmd := exec.Command(viewer, config)
				if cmd.Start() == nil {
					launched = true
					go func() { cmd.Wait(); os.Remove(config) }()
				} else {
					os.Remove(config)
				}
			}
		}
	}
	return Obj{"endpoint": addr, "launched": launched, "route": path}, nil
}

type screen20 struct {
	cancel context.CancelFunc
	id     string
}

// A vanished mobile network can leave the other end waiting on a half-open
// relay. One outstanding ping at most. A timeout closes only this transport,
// allowing the paired client to request a new channel with fresh checks.
func monitorLink28(ctx context.Context, interval, timeout time.Duration, ping func() error, expire func()) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(interval):
		}
		done := make(chan error, 1)
		go func() { done <- ping() }()
		select {
		case <-ctx.Done():
			return
		case e := <-done:
			if e == nil {
				continue
			}
		case <-time.After(timeout):
		}
		if ctx.Err() == nil {
			expire()
		}
		return
	}
}
