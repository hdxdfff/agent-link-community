//go:build !windows

package main

import (
	"os"
	"path/filepath"
	"syscall"
)

func lockHost(dir string) (func(), error) {
	f, e := os.OpenFile(filepath.Join(dir, "host.lock"), os.O_CREATE|os.O_RDWR|syscall.O_NOFOLLOW, 0600)
	if e != nil {
		return nil, e
	}
	if e = syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB); e != nil {
		f.Close()
		return nil, e
	}
	return func() { f.Close() }, nil
}
