package main

import (
	"context"
	"os"
	"path/filepath"
	"time"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
)

const serviceName21 = "LinkWorkspaceHost"

type service21 struct{}

func init() { platformService23 = runService23 }
func runService23() {
	serviceCopy := len(os.Args) == 1 && filepath.Base(os.Args[0]) == "LinkWorkspaceService.exe"
	if !serviceCopy && (len(os.Args) != 2 || os.Args[1] != "windows-service21") {
		return
	}
	if ok, err := svc.IsWindowsService(); err != nil || !ok {
		os.Exit(2)
	}
	if svc.Run(serviceName21, service21{}) != nil {
		os.Exit(1)
	}
	os.Exit(0)
}

func (service21) Execute(_ []string, req <-chan svc.ChangeRequest, out chan<- svc.Status) (bool, uint32) {
	out <- svc.Status{State: svc.StartPending, WaitHint: 30000}
	token := windows.GetCurrentProcessToken()
	user, e := token.GetTokenUser()
	if e != nil || token.IsElevated() || user.User.Sid.IsWellKnown(windows.WinLocalSystemSid) || user.User.Sid.IsWellKnown(windows.WinLocalServiceSid) || user.User.Sid.IsWellKnown(windows.WinNetworkServiceSid) {
		return false, 5
	}
	dir, e := hostHome()
	if e != nil || os.Getenv("AGENT_LINK_HOST_HOME") != "" {
		return false, 5
	}
	if st, e := os.Lstat(filepath.Join(dir, "identity.bin")); e != nil || !st.Mode().IsRegular() {
		return false, 2
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ready := make(chan struct{})
	done := make(chan error, 1)
	go func() { done <- ownHostProfile(func(a *App) error { return serveManaged21(ctx, a, ready) }) }()
	status := svc.Status{State: svc.StartPending, WaitHint: 30000}
	timeout := time.After(28 * time.Second)
	for {
		select {
		case <-ready:
			ready = nil
			timeout = nil
			status = svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
			out <- status
		case e := <-done:
			if e != nil {
				return true, uint32(hostExitCode([]string{"serve"}, e))
			}
			return false, 0
		case <-timeout:
			return false, 1053
		case r, ok := <-req:
			if !ok || r.Cmd == svc.Stop || r.Cmd == svc.Shutdown {
				out <- svc.Status{State: svc.StopPending, WaitHint: 20000}
				cancel()
				select {
				case <-done:
					return false, 0
				case <-time.After(18 * time.Second):
					return false, 1053
				}
			}
			if r.Cmd == svc.Interrogate {
				out <- status
			}
		}
	}
}
