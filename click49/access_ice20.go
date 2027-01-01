package main

import (
	"context"
	"encoding/binary"
	"github.com/pion/webrtc/v4"
	"golang.org/x/crypto/ssh"
	"io"
	"net"
	"strings"
	"time"
)

const upgrade20 = "ice20@agentlink"

type inner20 struct{}
type signal20 struct {
	net.Conn
	stream ssh.Channel
}

func (c *signal20) Read(b []byte) (int, error)  { return c.stream.Read(b) }
func (c *signal20) Write(b []byte) (int, error) { return c.stream.Write(b) }
func write20(w io.Writer, s string) error {
	if len(s) > 32768 {
		return errHostInput
	}
	if e := binary.Write(w, binary.BigEndian, uint32(len(s))); e != nil {
		return e
	}
	_, e := io.WriteString(w, s)
	return e
}
func read20(r io.Reader) (string, error) {
	var n uint32
	if binary.Read(r, binary.BigEndian, &n) != nil || n > 32768 {
		return "", errHostInput
	}
	b := make([]byte, n)
	_, e := io.ReadFull(r, b)
	return string(b), e
}

// The only signaling path is the already authenticated, pinned peer session.
// The chosen path then runs a fresh SSH handshake with exactly the same pins.
func negotiate20(ctx context.Context, signal net.Conn, caller bool) (net.Conn, bool, error) {
	signal.SetDeadline(time.Now().Add(17 * time.Second))
	var se webrtc.SettingEngine
	se.SetNetworkTypes([]webrtc.NetworkType{webrtc.NetworkTypeUDP4, webrtc.NetworkTypeUDP6})
	filter := func(ip net.IP) bool {
		return (ip.To4() != nil || ip.To16() != nil) && ip.IsGlobalUnicast() && !ip.IsLoopback() && !ip.IsLinkLocalUnicast()
	}
	se.SetIPFilter(filter)
	se.SetRemoteIPFilter(filter)
	se.SetSTUNGatherTimeout(1300 * time.Millisecond)
	se.DetachDataChannels()
	se.EnableDataChannelBlockWrite(true)
	pc, e := webrtc.NewAPI(webrtc.WithSettingEngine(se)).NewPeerConnection(webrtc.Configuration{ICEServers: []webrtc.ICEServer{{URLs: []string{"stun:stun.cloudflare.com:3478"}}}})
	if e != nil {
		return nil, false, e
	}
	used := false
	defer func() {
		if !used {
			pc.Close()
		}
	}()
	opened := make(chan io.ReadWriteCloser, 1)
	watch := func(dc *webrtc.DataChannel) {
		if dc.Label() != "link20" || !dc.Ordered() {
			return
		}
		dc.OnOpen(func() {
			raw, err := dc.Detach()
			if err == nil {
				select {
				case opened <- raw:
				default:
					raw.Close()
				}
			}
		})
	}
	send := func(desc webrtc.SessionDescription) error {
		done := webrtc.GatheringCompletePromise(pc)
		if err := pc.SetLocalDescription(desc); err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-done:
		case <-time.After(2900 * time.Millisecond):
		}
		return write20(signal, pc.LocalDescription().SDP)
	}
	recv := func(kind webrtc.SDPType) error {
		text, err := read20(signal)
		if err != nil || strings.Count(text, "\nm=") != 1 || !strings.Contains(text, "m=application ") || strings.Count(text, "a=candidate:") > 24 {
			return errHostInput
		}
		return pc.SetRemoteDescription(webrtc.SessionDescription{Type: kind, SDP: text})
	}
	if caller {
		dc, err := pc.CreateDataChannel("link20", nil)
		if err != nil {
			return nil, false, err
		}
		watch(dc)
		o, err := pc.CreateOffer(nil)
		if err != nil {
			return nil, false, err
		}
		if err = send(o); err != nil {
			return nil, false, err
		}
		if err = recv(webrtc.SDPTypeAnswer); err != nil {
			return nil, false, err
		}
	} else {
		pc.OnDataChannel(watch)
		if err := recv(webrtc.SDPTypeOffer); err != nil {
			return nil, false, err
		}
		a, err := pc.CreateAnswer(nil)
		if err != nil {
			return nil, false, err
		}
		if err = send(a); err != nil {
			return nil, false, err
		}
	}
	var raw io.ReadWriteCloser
	choice := "relay"
	select {
	case <-ctx.Done():
		return nil, false, ctx.Err()
	case raw = <-opened:
		choice = "direct"
	case <-time.After(3600 * time.Millisecond):
	}
	var other string
	if caller {
		e = write20(signal, choice)
		if e == nil {
			other, e = read20(signal)
		}
	} else {
		other, e = read20(signal)
		if e == nil {
			e = write20(signal, choice)
		}
	}
	if e != nil || (other != "direct" && other != "relay") {
		return nil, false, errRemoteOffline
	}
	signal.SetDeadline(time.Time{})
	if raw == nil || other != "direct" {
		return signal, false, nil
	}
	front, back := net.Pipe()
	used = true
	closeAll := func() { back.Close(); pc.Close() }
	pc.OnConnectionStateChange(func(v webrtc.PeerConnectionState) {
		// A brief handoff may recover in place. A sustained loss must wake
		// the viewer even if ICE never reaches Failed.
		if v == webrtc.PeerConnectionStateDisconnected {
			time.AfterFunc(6*time.Second, func() {
				if pc.ConnectionState() == webrtc.PeerConnectionStateDisconnected {
					back.Close()
				}
			})
		}
		if v == webrtc.PeerConnectionStateFailed || v == webrtc.PeerConnectionStateClosed {
			back.Close()
		}
	})
	go func() { defer closeAll(); io.CopyBuffer(back, raw, make([]byte, 65536)) }()
	go func() { defer closeAll(); io.CopyBuffer(raw, back, make([]byte, 16384)) }()
	context.AfterFunc(ctx, func() { front.Close() })
	return front, true, nil
}
func (s *hostService) acceptUpgrade20(ctx context.Context, p accessPair, g accessGrant, sock net.Conn, ch ssh.NewChannel, valid func() bool) error {
	if ctx.Value(inner20{}) != nil || len(ch.ExtraData()) != 0 || !valid() {
		ch.Reject(ssh.Prohibited, "denied")
		return errRemoteDenied
	}
	r, e := s.accessCheck(hostTarget{name: g.peer}, g.binding)
	if e != nil || s.route19(r).local != "auto" {
		ch.Reject(ssh.Prohibited, "disabled")
		return errRemoteDenied
	}
	stream, req, e := ch.Accept()
	if e != nil {
		return e
	}
	defer stream.Close()
	go ssh.DiscardRequests(req)
	conn, _, e := negotiate20(ctx, &signal20{sock, stream}, false)
	if e != nil {
		return e
	}
	if !valid() {
		conn.Close()
		return errRemoteDenied
	}
	return s.serveAccess(context.WithValue(ctx, inner20{}, true), p, g, conn, valid)
}
func (p accessPair) auto20(ctx context.Context, kind string, extra []byte) (ssh.Channel, net.Conn, string, error) {
	stream, sock, e := p.open(ctx, accessEndpoint, upgrade20, nil)
	if e != nil {
		return nil, nil, "", e
	}
	conn, ok, e := negotiate20(ctx, &signal20{sock, stream}, true)
	if e != nil {
		sock.Close()
		return nil, nil, "", errRemoteDenied
	}
	cfg, e := p.clientAuth()
	if e != nil {
		conn.Close()
		sock.Close()
		return nil, nil, "", e
	}
	ch, _, e := p.openSocket19(conn, cfg, kind, extra)
	if e != nil {
		sock.Close()
		return nil, nil, "", e
	}
	if ok {
		sock.Close()
		return ch, conn, "ice", nil
	}
	return ch, conn, "relay", nil
}
