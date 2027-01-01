//go:build !windows && !android

package main

import (
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync/atomic"
	"time"
)

func showHostWindow(dir, addr string, done <-chan struct{}, last *atomic.Int64) error {
	// Do not put the window credential in argv, the listener logs or an HTTP
	// request. Delete the private, temporary jump page after opening the browser.
	start := filepath.Join(dir, "launch-"+random(16)+".html")
	body := []byte(`<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Agent Link Host</title><meta http-equiv="refresh" content="0; url=` + addr + `"></html>`)
	if e := writePrivate(start, body); e != nil {
		return errHostLocal
	}
	defer os.Remove(start)
	app := "xdg-open"
	if runtime.GOOS == "darwin" {
		app = "open"
	}
	u := url.URL{Scheme: "file", Path: start}
	cmd := exec.Command(app, u.String())
	if e := cmd.Start(); e != nil {
		return errHostLocal
	}
	exited := make(chan error, 1)
	go func() { exited <- cmd.Wait() }()
	t := time.NewTicker(2 * time.Second)
	defer t.Stop()
	born := time.Now().Unix()
	for {
		select {
		case e := <-exited:
			if e != nil {
				return errHostLocal
			}
		case <-done:
			return nil
		case now := <-t.C:
			seen := last.Load()
			if seen > born || now.Unix()-born > 45 {
				_ = os.Remove(start)
			}
			if now.Unix()-seen > 480 {
				return nil
			}
		}
	}
}
