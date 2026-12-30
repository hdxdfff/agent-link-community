package main

import (
	"crypto/sha256"
	"encoding/hex"
	"net"
	"os/exec"
	"syscall"
	"time"

	"github.com/Microsoft/go-winio"
	"golang.org/x/sys/windows"
)

func hostPipeName(n []byte) string {
	sum := sha256.Sum256(n)
	return `\\.\pipe\AgentLink.Host.1.` + hex.EncodeToString(sum[:16])
}
func hostListen(_ string, n []byte) (net.Listener, error) {
	u, e := windows.GetCurrentProcessToken().GetTokenUser()
	if e != nil {
		return nil, e
	}
	// Local only. go-winio also sets FILE_PIPE_REJECT_REMOTE_CLIENTS.
	return winio.ListenPipe(hostPipeName(n), &winio.PipeConfig{SecurityDescriptor: "D:P(A;;GA;;;" + u.User.Sid.String() + ")", InputBufferSize: 8192, OutputBufferSize: 8192})
}
func hostDial(_ string, n []byte) (net.Conn, error) {
	d := 2 * time.Second
	return winio.DialPipe(hostPipeName(n), &d)
}
func detachHost(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW | windows.CREATE_NEW_PROCESS_GROUP}
}
