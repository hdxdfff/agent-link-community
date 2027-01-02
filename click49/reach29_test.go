package main

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"
)

func TestReach29Page(t *testing.T) {
	s := new(hostService)
	c := hostContact{Name: "alice", Epoch: "first"}
	tag := random(32)
	s.keepPage29(c, tag)
	if s.takePage29(c) != tag || s.takePage29(c) != "" {
		t.Fatal("a failure must clear the hint")
	}
	s.keepPage29(c, tag)
	c.Epoch = "second"
	if s.takePage29(c) != "" {
		t.Fatal("stale relationship")
	}
	s.keepPage29(c, tag)
	s.pages29[c.Name] = pageHint29{c.Epoch, tag, time.Now().Add(-time.Minute)}
	if s.takePage29(c) != "" {
		t.Fatal("expired")
	}
	for _, v := range []Page{{Unchanged: true}, {Unchanged: true, SyncTag: random(32)}, {Unchanged: true, SyncTag: tag, Lines: []Line{{}}}, {Unchanged: true, SyncTag: tag, Proofs: []Proof{{}}}, {SyncTag: "bogus"}} {
		if validPage29(v, tag) {
			t.Fatal("invalid hit")
		}
	}
	if !validPage29(Page{}, tag) || !validPage29(Page{Unchanged: true, SyncTag: tag}, tag) {
		t.Fatal("legacy or hit")
	}
}
func TestReach29Retry(t *testing.T) {
	s := &hostService{wake: make(chan struct{}, 1)}
	f := newFeed()
	old := f.ready29
	f.update("chat")
	select {
	case <-old:
		t.Fatal("chat is not network recovery")
	default:
	}
	f.update("ready")
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	if !s.retrySync29(ctx, errChatNetwork, time.Minute, old) {
		t.Fatal("missed recovery while pull failed")
	}
	for _, r := range []error{errHostPin, errNameRate, directoryWait29(http.Header{"Retry-After": {"300"}}, time.Now())} {
		ctx, cancel := context.WithTimeout(t.Context(), 15*time.Millisecond)
		if errors.Is(r, errNameRate) || errors.Is(r, errChatNetwork) {
			s.trigger()
		}
		if s.retrySync29(ctx, r, time.Minute, old) {
			t.Fatal("server or pin refusal bypassed")
		}
		cancel()
	}
	for _, v := range [][]string{{"300"}, {"1", "2"}, {"-1"}, {"infinite"}} {
		d := serverDelay29(directoryWait29(http.Header{"Retry-After": v}, time.Now()))
		if len(v) == 1 && v[0] == "300" {
			if d < 299*time.Second {
				t.Fatal("too short")
			}
		} else if d < 59*time.Second || d > time.Minute {
			t.Fatal("bad fallback")
		}
	}
}

func TestReach29Route(t *testing.T) {
	for _, e := range []error{errChatNetwork, errReplaced, errDisabled, directoryWait29(nil, time.Now())} {
		path := make(chan struct{}, 1)
		path <- struct{}{}
		got := watchPath29(t.Context(), path, func(ctx context.Context) error { <-ctx.Done(); return e })
		if e == errChatNetwork {
			e = errPath29
		}
		if got != e {
			t.Fatal(got)
		}
	}
}
