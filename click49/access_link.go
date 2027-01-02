package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/coder/websocket"
	"golang.org/x/crypto/ssh"
)

const accessEndpoint = "wss://agent-link-access.agentlink-lab.workers.dev/v1/link"
const accessVersion = "agent-link-access-1"
const maxAccessTime = 15 * time.Minute

var (
	errRemoteOffline   = errors.New("remote_unavailable")
	errAutoUnavailable = errors.New("auto_disabled")
	errRemoteDenied    = errors.New("remote_not_allowed")
	errRemoteLogin     = errors.New("local_ssh_not_ready")
	errTransfer        = errors.New("file_not_confirmed")
	noncePattern       = regexp.MustCompile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
)

type accessPair struct {
	role, host, client, room string
	key                      ed25519.PrivateKey
}

func makeAccessPair(s *hostService, c hostContact, host bool) (accessPair, error) {
	pk, _, e := peer(c.Card)
	if e != nil || c.State != "connected" || pk == s.app.keys.pub || !epochPattern.MatchString(c.Epoch) {
		return accessPair{}, errHostPin
	}
	p := accessPair{role: "client", host: pk, client: s.app.keys.pub, key: s.app.keys.ed}
	if host {
		p.role = "host"
		p.host, p.client = p.client, p.host
	}
	sum := sha256.Sum256([]byte(strings.Join([]string{accessVersion, p.host, p.client, c.Epoch}, "|")))
	p.room = hex.EncodeToString(sum[:])
	return p, nil
}
func accessPublic(raw string) (ssh.PublicKey, error) {
	b, e := unpack(raw, ed25519.PublicKeySize)
	if e != nil {
		return nil, e
	}
	return ssh.NewPublicKey(ed25519.PublicKey(b))
}

// The relay only matches participants. The SSH handshake independently checks
// both device keys and the current pairing generation, even on a dishonest relay.
var relayDial30 = websocket.Dial

func (p accessPair) connect(ctx context.Context, endpoint string, ready func(bool)) (net.Conn, error) {
	start, stop := context.WithTimeout(ctx, 15*time.Second)
	defer stop()
	h := http.Header{}
	h.Set("X-Link-Side", p.role)
	h.Set("X-Link-Room", p.room)
	w, resp, e := relayDial30(start, endpoint, &websocket.DialOptions{HTTPHeader: h, HTTPClient: &http.Client{CheckRedirect: noRedirect}})
	if e != nil {
		if resp == nil || resp.StatusCode >= 500 {
			return nil, transportDown30
		}
		return nil, errRemoteDenied
	}
	ok := false
	defer func() {
		if !ok {
			w.CloseNow()
		}
	}()
	w.SetReadLimit(65536)
	read := func(ctx context.Context) string {
		t, b, e := w.Read(ctx)
		if e != nil || t != websocket.MessageText || len(b) > 64 {
			return ""
		}
		return string(b)
	}
	nonce := read(start)
	if !noncePattern.MatchString(nonce) {
		return nil, errRemoteOffline
	}
	signed := strings.Join([]string{accessVersion, p.room, p.role, nonce, p.host, p.client}, "|")
	sig := enc.EncodeToString(ed25519.Sign(p.key, []byte(signed)))
	if w.Write(start, websocket.MessageText, []byte(p.host+"."+p.client+"."+sig)) != nil {
		return nil, errRemoteOffline
	}
	if p.role == "host" {
		if read(start) != "ready" {
			return nil, errRemoteOffline
		}
		ready(true)
		defer ready(false)
		if read(ctx) != "start" {
			return nil, errRemoteOffline
		}
	} else {
		switch read(start) {
		case "unavailable":
			return nil, transportDown30
		case "start":
		default:
			return nil, errRemoteOffline
		}
	}
	conn := websocket.NetConn(ctx, w, websocket.MessageBinary)
	if b, ok := ctx.Value(deskKey27{}).(*deskBudget27); ok {
		conn = &counted27{conn, b}
	}
	w.SetReadLimit(65536)
	ok = true
	return conn, nil
}

func (p accessPair) serverAuth() (*ssh.ServerConfig, error) {
	client, e := accessPublic(p.client)
	if e != nil {
		return nil, e
	}
	sign, e := ssh.NewSignerFromKey(p.key)
	if e != nil {
		return nil, e
	}
	cfg := &ssh.ServerConfig{MaxAuthTries: 2, PublicKeyAuthAlgorithms: []string{ssh.KeyAlgoED25519},
		PublicKeyCallback: func(m ssh.ConnMetadata, k ssh.PublicKey) (*ssh.Permissions, error) {
			if m.User() != p.room || !bytes.Equal(k.Marshal(), client.Marshal()) {
				return nil, errHostPin
			}
			return &ssh.Permissions{}, nil
		}}
	cfg.AddHostKey(sign)
	return cfg, nil
}
func (p accessPair) clientAuth() (*ssh.ClientConfig, error) {
	host, e := accessPublic(p.host)
	if e != nil {
		return nil, e
	}
	signer, e := ssh.NewSignerFromKey(p.key)
	if e != nil {
		return nil, e
	}
	return &ssh.ClientConfig{User: p.room, HostKeyCallback: ssh.FixedHostKey(host), HostKeyAlgorithms: []string{ssh.KeyAlgoED25519}, Auth: []ssh.AuthMethod{ssh.PublicKeys(signer)}}, nil
}
func rejectChannels(ch <-chan ssh.NewChannel) {
	for c := range ch {
		_ = c.Reject(ssh.Prohibited, "unsupported")
	}
}
func (p accessPair) open(ctx context.Context, url, kind string, extra []byte) (ssh.Channel, net.Conn, error) {
	cfg, e := p.clientAuth()
	if e != nil {
		return nil, nil, e
	}
	sock, e := client30(ctx, url, p.connect)
	if e != nil {
		return nil, nil, e
	}
	return p.openSocket19(sock, cfg, kind, extra)
}
func (p accessPair) openSocket19(sock net.Conn, cfg *ssh.ClientConfig, kind string, extra []byte) (ssh.Channel, net.Conn, error) {

	sock.SetDeadline(time.Now().Add(35 * time.Second))
	conn, ch, req, e := ssh.NewClientConn(sock, "host", cfg)
	if e != nil {
		sock.Close()
		return nil, nil, errHostPin
	}
	go rejectChannels(ch)
	go ssh.DiscardRequests(req)
	stream, requests, e := conn.OpenChannel(kind, extra)
	if e != nil {
		sock.Close()
		var reason *ssh.OpenChannelError
		if kind == scan31 && errors.As(e, &reason) && reason.Message == "not granted" {
			return nil, nil, errLegacy31
		}
		if kind == upgrade20 && errors.As(e, &reason) && reason.Message == "disabled" {
			return nil, nil, errAutoUnavailable
		}
		if errors.As(e, &reason) && reason.Message == "login" {
			return nil, nil, errRemoteLogin
		}
		return nil, nil, errRemoteDenied
	}
	go ssh.DiscardRequests(requests)
	sock.SetDeadline(time.Time{})
	return stream, sock, nil
}

const termChannel = "terminal@agentlink"
const fileChannel = "inbox@agentlink"

func (s *hostService) serveAccess(ctx context.Context, p accessPair, grant accessGrant, sock net.Conn, valid func() bool) error {
	defer sock.Close()
	stop := context.AfterFunc(ctx, func() { sock.Close() })
	defer stop()
	cfg, e := p.serverAuth()
	if e != nil {
		return e
	}
	sock.SetDeadline(time.Now().Add(35 * time.Second))
	c, channels, req, e := ssh.NewServerConn(sock, cfg)
	if e != nil {
		return e
	}
	defer c.Close()

	go ssh.DiscardRequests(req)
	var ch ssh.NewChannel
	select {
	case ch = <-channels:
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(15 * time.Second):
		return errRemoteOffline
	}
	if ch == nil {
		return io.EOF
	}
	go rejectChannels(channels)
	// Only the desktop and its outer ICE negotiation may outlive
	// the ordinary cap. Inner application channels keep their own deadline.
	limit := maxAccessTime
	if grant.has("desktop") && (ch.ChannelType() == desk20 || ch.ChannelType() == upgrade20) {
		limit = directDesktop23
	}
	sock.SetDeadline(time.Now().Add(limit))
	if ch.ChannelType() != upgrade20 {
		bounded, cancel := context.WithTimeout(ctx, limit)
		defer cancel()
		ctx = bounded
	}
	if len(ch.ExtraData()) > 1024 || !valid() {
		return errRemoteDenied
	}
	switch ch.ChannelType() {
	case ping21:
		return servePing21(ch, valid)
	case scan31:
		return s.serveScan31(grant, ch, valid)
	case tree21:
		return s.serveTree21(grant, ch, valid)
	case desk20:
		return s.serveDesktop20(ctx, grant, ch, valid, sock)
	case delta28, delta30, delta31:
		return s.serveDelta28(grant, ch, valid)
	case files20:
		return s.serveFiles20(ctx, grant, ch, valid)
	case upgrade20:
		return s.acceptUpgrade20(ctx, p, grant, sock, ch, valid)
	case channel19:
		return s.receive19(ctx, ch, grant, valid)
	case term19:
		if grant.terminal() {
			return s.lease19(ctx, ch, grant, valid)
		}
	case termChannel:
		if grant.terminal() && len(ch.ExtraData()) == 0 {
			return s.acceptTerminal(ctx, ch, grant, valid)
		}
	case fileChannel:
		if grant.files() {
			return s.acceptFile(ctx, ch, grant, valid)
		}
	}
	_ = ch.Reject(ssh.Prohibited, "not granted")
	return errRemoteDenied
}
func copyStream(w io.Writer, r io.Reader) error {
	_, e := io.CopyBuffer(w, r, make([]byte, 32<<10))
	return e
}
func sshDimensions(w, h int) bool { return w >= 12 && w <= 512 && h >= 2 && h <= 200 }
func resizeStream(ch ssh.Channel, w, h int) error {
	if !sshDimensions(w, h) {
		return errHostInput
	}
	_, e := ch.SendRequest("window-change", false, []byte(fmt.Sprintf("%d,%d", w, h)))
	return e
}
