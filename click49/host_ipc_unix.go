//go:build !windows

package main

import (
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"time"
)

func hostControlPath(dir string) string { return filepath.Join(dir, "host.sock") }
func hostListen(dir string, _ []byte) (net.Listener, error) {
	p := hostControlPath(dir)
	if len(p) > 102 {
		return nil, errHostStore
	}
	if st, e := os.Lstat(p); e == nil {
		if st.Mode()&os.ModeSocket == 0 {
			return nil, errHostStore
		}
		// The OS released the previous process's lock after an unclean exit.
		if e = os.Remove(p); e != nil {
			return nil, e
		}
	} else if !os.IsNotExist(e) {
		return nil, e
	}
	l, e := net.Listen("unix", p)
	if e == nil {
		if e = os.Chmod(p, 0600); e != nil {
			l.Close()
			return nil, e
		}
	}
	return l, e
}
func hostDial(dir string, _ []byte) (net.Conn, error) {
	p := hostControlPath(dir)
	st, e := os.Lstat(p)
	if e != nil || st.Mode()&os.ModeSocket == 0 || st.Mode().Perm()&0077 != 0 {
		return nil, errHostLocal
	}
	return net.DialTimeout("unix", p, 2*time.Second)
}
func detachHost(c *exec.Cmd) { c.SysProcAttr = &syscall.SysProcAttr{Setsid: true} }
