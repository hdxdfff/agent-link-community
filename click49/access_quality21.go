package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"golang.org/x/crypto/ssh"
	"io"
	"net"
	"sort"
	"strings"
	"sync"
	"time"
)

const ping21 = "quality21@agentlink"

type point25 struct {
	At     int64  `json:"at"`
	Route  string `json:"route"`
	RTT    int64  `json:"rtt"`
	Spread int64  `json:"spread"`
}
type metrics21 struct {
	history                             []point25
	network22                           [32]byte
	streak                              int
	failureAt22                         int64
	mu                                  sync.Mutex
	opened, failed, relay, direct       int
	probes                              []int64
	probeRoute                          string
	setupMS, measured                   int64
	route                               string
	cooldown, at, speed, sent, received int64
}

func (s *hostService) meter21(r hostContact) *metrics21 {
	v, _ := s.access.meters.LoadOrStore(r.binding(), &metrics21{})
	return v.(*metrics21)
}
func (m *metrics21) finished(path string, auto, ok bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !ok {
		m.failed++
		m.failureAt22 = timestamp()
		return
	}
	m.opened++
	m.failureAt22 = 0
	m.route = path
	m.at = timestamp()
	if path == "relay" {
		m.relay++
		if auto {
			m.streak = min(4, m.streak+1)
			m.cooldown = m.at + (30 << (m.streak - 1))
		}
	} else {
		m.direct++
		m.streak = 0
		m.cooldown = 0
	}
}
func (m *metrics21) wait() int64 {
	m.mu.Lock()
	defer m.mu.Unlock()
	return max(m.cooldown-timestamp(), 0)
}
func (m *metrics21) transfer(n int64, push bool, d time.Duration) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if push {
		m.sent += n
	} else {
		m.received += n
	}
	m.speed = n * 1000 / max(d.Milliseconds(), 1)
}
func (m *metrics21) report() Obj {
	m.mu.Lock()
	defer m.mu.Unlock()
	v := Obj{"connections": m.opened, "failures": m.failed, "direct": m.direct, "relay": m.relay, "route": m.route, "at": m.at, "cooldown": max(m.cooldown-timestamp(), 0), "speed": m.speed, "sent": m.sent, "received": m.received}
	v["history"] = append([]point25{}, m.history...)
	if len(m.probes) == 5 && m.route == m.probeRoute {
		v["samples"] = append([]int64(nil), m.probes...)
		v["setup"] = m.setupMS
		v["at"] = m.measured
	}
	return v
}
func servePing21(ch ssh.NewChannel, valid func() bool) error {
	if len(ch.ExtraData()) != 0 || !valid() {
		ch.Reject(ssh.Prohibited, "denied")
		return errRemoteDenied
	}
	a, requests, e := ch.Accept()
	if e != nil {
		return e
	}
	defer a.Close()
	go ssh.DiscardRequests(requests)
	for i := byte(1); i <= 5; i++ {
		var b [1]byte
		if _, e = io.ReadFull(a, b[:]); e != nil || b[0] != i || !valid() {
			return errRemoteDenied
		}
		if _, e = a.Write(b[:]); e != nil {
			return e
		}
	}
	a.CloseWrite()
	var end [1]byte
	_, e = a.Read(end[:])
	if !errors.Is(e, io.EOF) {
		return errTransfer
	}
	return nil
}
func (s *hostService) quality21(ctx context.Context, c hostCall, r hostContact) (Obj, error) {
	m := s.meter21(r)
	if c.Scope == "info" {
		return m.report(), nil
	}
	if c.Scope != "test" || !s.recentAccess() {
		return nil, errRemoteDenied
	}
	if _, busy := s.access.locks.LoadOrStore(r.Name, true); busy {
		return nil, errHostConflict
	}
	defer s.access.locks.Delete(r.Name)
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	p, e := makeAccessPair(s, r, false)
	if e != nil {
		return nil, e
	}
	begin := time.Now()
	ch, sock, path, e := s.open19(ctx, r, p, ping21, nil)
	if e != nil {
		return nil, e
	}
	defer sock.Close()
	defer ch.Close()
	stop := context.AfterFunc(ctx, func() { sock.Close() })
	defer stop()
	setup := time.Since(begin).Milliseconds()
	values := []int64{}
	for i := byte(1); i <= 5; i++ {
		if _, e := s.accessCheck(hostTarget{name: r.Name}, c.Binding); e != nil || !s.recentAccess() {
			return nil, errRemoteDenied
		}
		var b [1]byte
		now := time.Now()
		if _, e = ch.Write([]byte{i}); e != nil {
			return nil, errRemoteOffline
		}
		if _, e = io.ReadFull(ch, b[:]); e != nil || b[0] != i {
			return nil, errRemoteOffline
		}
		values = append(values, time.Since(now).Microseconds())
	}
	ch.CloseWrite()
	m.mu.Lock()
	m.probes, m.probeRoute, m.setupMS, m.measured = values, path, setup, timestamp()
	ordered := append([]int64(nil), values...)
	sort.Slice(ordered, func(i, j int) bool { return ordered[i] < ordered[j] })
	m.history = append(m.history, point25{m.measured, path, ordered[2], ordered[4] - ordered[0]})
	if len(m.history) > 12 {
		m.history = m.history[1:]
	}
	m.mu.Unlock()
	result := m.report()
	result["samples"] = values
	result["setup"] = setup
	result["route"] = path
	return result, nil
}

func (m *metrics21) relayHealthy22() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.route == "relay" && m.failureAt22 < m.at
}

// Detect interface changes locally. Never include interface addresses in reports.
func networkStamp22() [32]byte {
	a, e := net.InterfaceAddrs()
	if e != nil {
		return [32]byte{}
	}
	var b []string
	for _, v := range a {
		if n, ok := v.(*net.IPNet); ok && n.IP.IsGlobalUnicast() {
			b = append(b, n.String())
		}
	}
	sort.Strings(b)
	return sha256.Sum256([]byte(strings.Join(b, "|")))
}
func (m *metrics21) observeNetwork22(stamp [32]byte) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if stamp == ([32]byte{}) || stamp == m.network22 {
		return
	}
	m.network22 = stamp
	m.streak = 0
	m.cooldown = 0
	m.probes = nil
	m.route = ""
	m.at = 0
	m.speed = 0
}
