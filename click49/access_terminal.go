package main

import (
	"context"
	"crypto/ed25519"
	"crypto/hkdf"
	"crypto/sha256"
	"fmt"
	"net"
	"os"
	"os/user"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"

	"golang.org/x/crypto/ssh"
)

// The owner exposes only a PTY for their own unprivileged system account.
// No command, login, path, forwarding destination or authentication option is
// accepted from the peer. OpenSSH must separately authorize the login key.
type accessLocal struct {
	account, pin, addr, folder string
	host                       ssh.PublicKey
}

var accountPattern = regexp.MustCompile("^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$")

func (s *hostService) accessLocal() (accessLocal, error) {
	if s.access.local != nil {
		return *s.access.local, nil
	}
	var loc accessLocal
	u, e := user.Current()
	if e != nil || u.Uid == "0" || !accountPattern.MatchString(u.Username) || strings.EqualFold(u.Username, "root") {
		return loc, errRemoteLogin
	}
	path := "/etc/ssh/ssh_host_ed25519_key.pub"
	if runtime.GOOS == "windows" {
		return loc, errRemoteLogin
	} // This release accepts PTYs on Linux only.
	data, e := os.ReadFile(path)
	if e != nil || len(data) > 4096 {
		return loc, errRemoteLogin
	}
	pub, _, options, _, e := ssh.ParseAuthorizedKey(data)
	if e != nil || pub.Type() != ssh.KeyAlgoED25519 || len(options) != 0 {
		return loc, errRemoteLogin
	}
	loc = accessLocal{account: u.Username, pin: ssh.FingerprintSHA256(pub), host: pub, addr: "127.0.0.1:22"}
	return loc, nil
}
func (s *hostService) localSigner(binding string) (ssh.Signer, string, error) {
	seed, e := hkdf.Key(sha256.New, s.app.keys.ed.Seed(), []byte(binding), "agent-link/host/local-pty-login/v1", 32)
	if e != nil {
		return nil, "", e
	}
	defer clear(seed)
	signer, e := ssh.NewSignerFromKey(ed25519.NewKeyFromSeed(seed))
	if e != nil {
		return nil, "", e
	}
	line := "from=\"127.0.0.1\",restrict,pty " + strings.TrimSpace(string(ssh.MarshalAuthorizedKey(signer.PublicKey()))) + " AgentLink-" + binding[:12]
	return signer, line, nil
}
func (s *hostService) fileHome() string {
	if s.access.local != nil {
		return s.access.local.folder
	}
	home, e := os.UserHomeDir()
	if e != nil || !filepath.IsAbs(home) {
		return ""
	}
	return filepath.Join(home, "Downloads", "Agent Link")
}

func (s *hostService) acceptTerminal(ctx context.Context, ch ssh.NewChannel, g accessGrant, valid func() bool) error {
	reject := func() error { _ = ch.Reject(ssh.Prohibited, "login"); return errRemoteLogin }
	loc, e := s.accessLocal()
	if e != nil || g.account != loc.account || g.pin != loc.pin || loc.host == nil || !valid() {
		return reject()
	}
	signer, _, e := s.localSigner(g.binding)
	if e != nil {
		return reject()
	}
	d := net.Dialer{Timeout: 5 * time.Second}
	loop, e := d.DialContext(ctx, "tcp4", loc.addr)
	if e != nil {
		return reject()
	}
	defer loop.Close()
	stop := context.AfterFunc(ctx, func() { loop.Close() })
	defer stop()
	loop.SetDeadline(time.Now().Add(10 * time.Second))
	conn, chans, req, e := ssh.NewClientConn(loop, loc.addr, &ssh.ClientConfig{User: loc.account, HostKeyCallback: ssh.FixedHostKey(loc.host), Auth: []ssh.AuthMethod{ssh.PublicKeys(signer)}})
	if e != nil {
		return reject()
	}
	client := ssh.NewClient(conn, chans, req)
	defer client.Close()
	session, e := client.NewSession()
	if e != nil {
		return reject()
	}
	defer session.Close()
	input, e := session.StdinPipe()
	if e != nil {
		return reject()
	}
	output, e := session.StdoutPipe()
	if e != nil {
		return reject()
	}
	if session.RequestPty("xterm-256color", 24, 80, ssh.TerminalModes{ssh.ECHO: 1}) != nil {
		return reject()
	}
	if !valid() || s.accessEvent("terminal.open", g.peer, g.id) != nil {
		return reject()
	}
	if e = session.Shell(); e != nil {
		return reject()
	}
	loop.SetDeadline(time.Time{})
	stream, resize, e := ch.Accept()
	if e != nil {
		return e
	}
	defer stream.Close()
	done := make(chan error, 3)
	go func() { done <- copyStream(input, stream) }()
	go func() { done <- copyStream(stream, output) }()
	go func() {
		for req := range resize {
			var w, h int
			if req.Type != "window-change" || len(req.Payload) > 12 {
				return
			}
			if n, e := fmt.Sscanf(string(req.Payload), "%d,%d", &w, &h); e == nil && n == 2 && sshDimensions(w, h) {
				_ = session.WindowChange(h, w)
			}
		}
	}()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case e := <-done:
		return e
	}
}
