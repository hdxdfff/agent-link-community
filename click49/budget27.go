package main

import (
	"context"
	"net"
	"sync"
	"time"
)

// A desktop window has one allowance across all automatic dials, including
// failed negotiations. Never persist the right to reconnect across a new host.
type deskKey27 struct{}
type deskBudget27 struct {
	mu            sync.Mutex
	id            string
	until         time.Time
	bytes, frames [2]int
	retries       int
}

const traffic27 = 48 << 20
const frames27 = 60000

func (b *deskBudget27) deadline(relay bool) time.Time {
	b.mu.Lock()
	defer b.mu.Unlock()
	if limit := time.Now().Add(maxAccessTime); relay && limit.Before(b.until) {
		b.until = limit
	}
	return b.until
}
func (b *deskBudget27) resume(id string, until time.Time) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.id != id || b.retries >= 3 || !time.Now().Before(b.until) {
		return false
	}
	for i := range b.bytes {
		if b.bytes[i] >= traffic27 || b.frames[i] >= frames27 {
			return false
		}
	}
	b.retries++
	if until.Before(b.until) {
		b.until = until
	}
	return true
}
func (b *deskBudget27) charge(dir, n int) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if n <= 0 || n > traffic27-b.bytes[dir] || b.frames[dir] >= frames27 || !time.Now().Before(b.until) {
		return false
	}
	b.bytes[dir] += n
	b.frames[dir]++
	return true
}

type counted27 struct {
	net.Conn
	b *deskBudget27
}

func (s *counted27) Read(p []byte) (int, error) {
	n, e := s.Conn.Read(p)
	if n > 0 && !s.b.charge(0, n) {
		s.Close()
		return 0, errRemoteDenied
	}
	return n, e
}
func (s *counted27) Write(p []byte) (int, error) {
	if len(p) > 0 && !s.b.charge(1, len(p)) {
		s.Close()
		return 0, errRemoteDenied
	}
	return s.Conn.Write(p)
}
func (s *hostService) admit27(ctx context.Context, c hostCall, until time.Time) (context.Context, *deskBudget27, error) {
	if c.Scope != "embed21" || !attemptPattern.MatchString(c.ID) {
		if c.After != 0 {
			return ctx, nil, errRemoteDenied
		}
		return ctx, nil, nil
	}
	key := c.Binding
	b := &deskBudget27{id: c.ID, until: until}
	if c.After != 0 {
		v, ok := s.access.budgets27.Load(key)
		if !ok {
			return ctx, nil, errRemoteDenied
		}
		b = v.(*deskBudget27)
		if !b.resume(c.ID, until) {
			return ctx, nil, errRemoteDenied
		}
	} else {
		s.access.budgets27.Store(key, b)
		time.AfterFunc(time.Until(until), func() { s.access.budgets27.CompareAndDelete(key, b) })
	}
	return context.WithValue(ctx, deskKey27{}, b), b, nil
}
