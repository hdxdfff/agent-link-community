package main

import (
	"context"
	"fmt"
	"golang.org/x/crypto/ssh"
	"io"
	"net"
	"sync/atomic"
	"time"
)

const term19 = "session19@agentlink"

// A single live SSH session, held only in memory. A resume never creates a shell.
type lease19 struct {
	g       accessGrant
	ticket  string
	ctx     context.Context
	cancel  context.CancelFunc
	input   io.Writer
	session *ssh.Session
	ready   chan bool
	output  chan []byte
	busy    atomic.Bool
	last    atomic.Int64
	parked  atomic.Bool
}

func (s *hostService) start19(l *lease19) error {
	ctx, g := l.ctx, l.g
	defer l.cancel()
	defer s.access.terms.CompareAndDelete(l.ticket, l)
	loc, e := s.accessLocal()
	if e != nil || g.account != loc.account || g.pin != loc.pin || loc.host == nil || !s.allowed(g) {
		return errRemoteLogin
	}
	signer, _, e := s.localSigner(g.binding)
	if e != nil {
		return errRemoteLogin
	}
	d := net.Dialer{Timeout: 5 * time.Second}
	loop, e := d.DialContext(ctx, "tcp4", loc.addr)
	if e != nil {
		return errRemoteLogin
	}
	defer loop.Close()
	stop := context.AfterFunc(ctx, func() { loop.Close() })
	defer stop()
	loop.SetDeadline(time.Now().Add(10 * time.Second))
	conn, chans, req, e := ssh.NewClientConn(loop, loc.addr, &ssh.ClientConfig{User: loc.account, HostKeyCallback: ssh.FixedHostKey(loc.host), Auth: []ssh.AuthMethod{ssh.PublicKeys(signer)}})
	if e != nil {
		return errRemoteLogin
	}
	client := ssh.NewClient(conn, chans, req)
	defer client.Close()
	session, e := client.NewSession()
	if e != nil {
		return errRemoteLogin
	}
	defer session.Close()
	input, e := session.StdinPipe()
	if e != nil {
		return errRemoteLogin
	}
	output, e := session.StdoutPipe()
	if e != nil {
		return errRemoteLogin
	}
	if session.RequestPty("xterm-256color", 24, 80, ssh.TerminalModes{ssh.ECHO: 1}) != nil {
		return errRemoteLogin
	}
	if !s.allowed(g) || s.accessEvent("terminal.open", g.peer, g.id) != nil {
		return errRemoteLogin
	}
	if e = session.Shell(); e != nil {
		return errRemoteLogin
	}
	loop.SetDeadline(time.Time{})

	l.input = input
	l.session = session
	l.ready <- true
	for {
		b := make([]byte, 16384)
		n, e := output.Read(b)
		if n > 0 {
			select {
			case l.output <- b[:n]:
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		if e != nil {
			return e
		}
	}
}
func (s *hostService) lease19(ctx context.Context, ch ssh.NewChannel, g accessGrant, valid func() bool) error {
	deny := func() error { ch.Reject(ssh.Prohibited, "ended"); return errRemoteDenied }
	tag := string(ch.ExtraData())
	if len(tag) != 65 || !digestLink(tag[1:]) || !valid() {
		return deny()
	}
	var l *lease19
	switch tag[0] {
	case 'N', 'T':
		limit := maxAccessTime
		if tag[0] == 'T' {
			if !g.has("tabs") {
				return deny()
			}
			limit = 8 * time.Hour
		}
		life, cancel := context.WithTimeout(context.Background(), limit)
		l = &lease19{ctx: life, cancel: cancel, g: g, ticket: tag[1:], ready: make(chan bool, 1), output: make(chan []byte, 16)}
		l.busy.Store(true)
		s.access.tabMu.Lock()
		count := 0
		s.access.terms.Range(func(_, v any) bool {
			if v.(*lease19).g.peer == g.peer {
				count++
			}
			return true
		})
		maxTabs := 1
		if g.has("tabs") {
			maxTabs = 4
		}
		if count >= maxTabs {
			s.access.tabMu.Unlock()
			cancel()
			return deny()
		}
		_, loaded := s.access.terms.LoadOrStore(l.ticket, l)
		s.access.tabMu.Unlock()
		if loaded {
			cancel()
			return deny()
		}
		go func() {
			ticker := time.NewTicker(400 * time.Millisecond)
			defer ticker.Stop()
			for {
				select {
				case <-life.Done():
					return
				case <-ticker.C:
					if !s.allowed(g) || (!l.busy.Load() && (!l.parked.Load() && timestamp()-l.last.Load() > 60)) {
						cancel()
						return
					}
				}
			}
		}()
		go s.start19(l)
		select {
		case <-l.ready:
		case <-life.Done():
			ch.Reject(ssh.Prohibited, "login")
			return errRemoteLogin
		case <-ctx.Done():
			cancel()
			return ctx.Err()
		}
	case 'R':
		v, ok := s.access.terms.Load(tag[1:])
		if !ok {
			return deny()
		}
		l = v.(*lease19)
		if l.g != g || l.ticket != tag[1:] || l.ctx.Err() != nil || (!l.parked.Load() && timestamp()-l.last.Load() > 60) || !l.busy.CompareAndSwap(false, true) {
			return deny()
		}
		l.parked.Store(false)
		if s.accessEvent("terminal.resume", g.peer, g.id) != nil {
			l.cancel()
			return deny()
		}
	default:
		return deny()
	}
	defer func() { l.last.Store(timestamp()); l.busy.Store(false) }()
	if !valid() || l.ctx.Err() != nil {
		return deny()
	}
	stream, requests, e := ch.Accept()
	if e != nil {
		return e
	}
	defer stream.Close()
	// Never buffer or replay keyboard input across attachments.
	ended := make(chan struct{})
	go func() {
		defer close(ended)
		buf := make([]byte, 4096)
		for {
			n, e := stream.Read(buf)
			if n > 0 {
				if !valid() || l.ctx.Err() != nil {
					return
				}
				if _, err := l.input.Write(buf[:n]); err != nil {
					l.cancel()
					return
				}
			}
			if e != nil {
				return
			}
		}
	}()
	defer func() {
		stream.Close()
		select {
		case <-ended:
		case <-time.After(time.Second):
			l.cancel()
		}
	}()
	for {
		select {
		case <-l.ctx.Done():
			return nil
		case <-ctx.Done():
			return ctx.Err()
		case <-ended:
			return nil
		case r, ok := <-requests:
			if !ok {
				return nil
			}
			if r.Type == "ping19" {
				if !valid() {
					return errRemoteDenied
				}
				r.Reply(true, nil)
				continue
			}
			if r.Type == "park20" && g.has("tabs") && valid() {
				l.parked.Store(true)
				r.Reply(true, nil)
				return nil
			}
			if r.Type == "finish19" {
				r.Reply(true, nil)
				l.cancel()
				return nil
			}
			var w, h int
			if r.Type == "window-change" && len(r.Payload) <= 12 {
				if n, e := fmt.Sscanf(string(r.Payload), "%d,%d", &w, &h); e == nil && n == 2 && sshDimensions(w, h) {
					l.session.WindowChange(h, w)
				}
			}
		case b := <-l.output:
			if !valid() {
				return errRemoteDenied
			}
			if _, e := stream.Write(b); e != nil {
				return e
			}
		}
	}
}
