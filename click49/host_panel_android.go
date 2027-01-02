package main

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"strings"
	"sync/atomic"
	"time"
)

// The app owns the resident. No detached service, argv secret or network listener
// outside loopback. Closing the parent pipe also ends the foreground profile.
var mobilePath29 = make(chan struct{}, 1)

func init() {
	native26 = &deskWindow26{notify: func(id string, port int) {
		// Called with the view lock held. Only the authenticated panel can bind.
		fmt.Fprintln(os.Stdout, "RDP28", id, native26.current.request.Binding, port)
	}}
	mobileEntry27 = func(dir string) error {
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		ready := make(chan struct{})
		exit := make(chan error, 1)
		go func() {
			exit <- ownHostProfile(func(a *App) error { a.liveFeed.path29 = mobilePath29; return serveManaged21(ctx, a, ready) })
		}()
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
	go func() {
		defer close(eof)
		sc := bufio.NewScanner(os.Stdin)
		sc.Buffer(make([]byte, 100), 100)
		for sc.Scan() {
			if sc.Text() == "PATH29" {
				select {
				case mobilePath29 <- struct{}{}:
				default:
				}
				continue
			}
			cmd, id, ok := strings.Cut(sc.Text(), " ")
			if !ok || !attemptPattern.MatchString(id) {
				return
			}
			switch cmd {
			case "CLOSE28":
				native26.stop(id)
			case "RETRY28":
				go func(ref string) {
					port := native26.retry(ref, time.Now())
					fmt.Fprintln(os.Stdout, "PORT28", ref, port)
				}(id)
			default:
				return
			}
		}
	}()
	select {
	case <-done:
	case <-eof:
	}
	return nil
}
