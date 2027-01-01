package main

import (
	"context"
	"testing"
	"time"
)

func TestDesktopMonitor28(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 2*time.Second)
	defer cancel()
	silent := make(chan struct{})
	expired := make(chan struct{})
	count := make(chan bool, 4)
	go monitorLink28(ctx, time.Millisecond, 75*time.Millisecond, func() error {
		count <- true
		if len(count) == 3 {
			<-silent
		}
		return nil
	}, func() { close(expired) })
	defer close(silent)
	select {
	case <-expired:
		if len(count) != 3 {
			t.Fatal("early timeout")
		}
	case <-ctx.Done():
		t.Fatal("stale channel retained")
	}
	ctx2, stop := context.WithCancel(ctx)
	monitorLink28(ctx2, time.Millisecond, time.Second, func() error { stop(); return nil }, func() { t.Error("closed a released connection") })
}
