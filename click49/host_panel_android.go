package main

import (
	"context"
	"fmt"
	"os"
	"sync/atomic"
	"time"
)

// The app owns the resident. No detached service, argv secret or network listener
// outside loopback. Closing the parent pipe also ends the foreground profile.
func init() {
	mobileEntry27 = func(dir string) error {
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		ready := make(chan struct{})
		exit := make(chan error, 1)
		go func() { exit <- ownHostProfile(func(a *App) error { return serveManaged21(ctx, a, ready) }) }()
		select {
		case <-ready:
		case e := <-exit:
			return e
		case <-time.After(65 * time.Second):
			return errHostLocal
		}
		return openHostPanel(dir)
	}
}
func showHostWindow(_ string, address string, done <-chan struct{}, _ *atomic.Int64) error {
	for _, stream := range []*os.File{os.Stdin, os.Stdout} {
		info, err := stream.Stat()
		if err != nil || info.Mode()&os.ModeNamedPipe == 0 {
			return errHostLocal
		}
	}
	if _, e := fmt.Fprintln(os.Stdout, address); e != nil {
		return e
	}
	eof := make(chan struct{})
	go func() { var c [1]byte; _, _ = os.Stdin.Read(c[:]); close(eof) }()
	select {
	case <-done:
	case <-eof:
	}
	return nil
}
