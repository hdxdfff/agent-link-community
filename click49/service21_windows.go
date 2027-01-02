package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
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
	if e != nil {
		return false, 1008
	}
	if token.IsElevated() {
		return false, 740
	}
	if user.User.Sid.IsWellKnown(windows.WinLocalSystemSid) || user.User.Sid.IsWellKnown(windows.WinLocalServiceSid) || user.User.Sid.IsWellKnown(windows.WinNetworkServiceSid) {
		return false, 5
	}
	if os.Getenv("AGENT_LINK_HOST_HOME") != "" {
		return false, 87
	}
	if ok, err := svc.IsWindowsService(); err != nil {
		return false, 1063
	} else if ok {
		profile, err := token.GetUserProfileDirectory()
		if err != nil || !filepath.IsAbs(profile) {
			return false, 3
		}
		appdata := filepath.Join(profile, "AppData", "Roaming")
		if current := os.Getenv("APPDATA"); current != "" && !strings.EqualFold(filepath.Clean(current), appdata) {
			return false, 161
		}
		if err = os.Setenv("APPDATA", appdata); err != nil {
			return false, 203
		}
	}
	dir, e := hostHome()
	if e != nil {
		return false, 267
	}
	// At boot the user's profile volume may appear after SCM. Remain
	// StartPending, never seed a replacement identity or change accounts.
	for count := uint32(1); ; count++ {
		ok, err := profileReady28(dir)
		// Removable profile volumes and locked user hives may be late.
		// Other errors (invalid type, ACL, corruption) are terminal.
		if err != nil && !errors.Is(err, windows.ERROR_NOT_READY) && !errors.Is(err, windows.ERROR_SHARING_VIOLATION) {
			return false, 2
		}
		if !ok && count > 90 {
			return false, 2
		}
		if ok {
			// Lstat can succeed while an exclusive restore still owns the bytes.
			// Do not run a migration or create a replacement database during restore.
			for _, name := range []string{"identity.bin", "state.json", "host-v1.sqlite", "host.lock"} {
				file, openErr := os.Open(filepath.Join(dir, name))
				if openErr == nil {
					file.Close()
					continue
				}
				if name == "host.lock" && os.IsNotExist(openErr) {
					continue
				}
				if !errors.Is(openErr, windows.ERROR_SHARING_VIOLATION) && !errors.Is(openErr, windows.ERROR_NOT_READY) && !os.IsNotExist(openErr) {
					return false, 5
				}
				ok = false
				break
			}
			if !ok && count > 90 {
				return false, 32
			}
		}
		if ok {
			break
		}
		out <- svc.Status{State: svc.StartPending, CheckPoint: count, WaitHint: 30000}
		wake := time.NewTimer(2 * time.Second)
	waiting:
		for {
			select {
			case <-wake.C:
				break waiting
			case r, ok := <-req:
				if !ok || r.Cmd == svc.Stop || r.Cmd == svc.Shutdown {
					wake.Stop()
					return false, 0
				}
				if r.Cmd == svc.Interrogate {
					out <- svc.Status{State: svc.StartPending, CheckPoint: count, WaitHint: 30000}
				}
			}
		}
	}
	out <- svc.Status{State: svc.StartPending, CheckPoint: 91, WaitHint: 30000}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ready := make(chan struct{})
	done := make(chan error, 1)
	go func() { done <- openProfile28(true, func(a *App) error { return serveManaged21(ctx, a, ready) }) }()
	status := svc.Status{State: svc.StartPending, CheckPoint: 91, WaitHint: 30000}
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
