package main

import (
	"context"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func verifyScreen23(t *testing.T, ctx context.Context, s *hostService, c hostContact, certificate string) {
	if os.Getenv("GITHUB_ACTIONS") != "true" || os.Getenv("RUNNER_OS") != "Windows" {
		t.Fatal("CI only")
	}
	v, e := apiTest(ctx, s, c, hostCall{Op: "access-desktop20", Scope: "embed21"})
	if e != nil {
		t.Fatal(e)
	}
	defer apiTest(ctx, s, c, hostCall{Op: "access-desktop20", Scope: "close"})
	a, p, e := net.SplitHostPort(str(v, "endpoint"))
	if e != nil || a != "127.0.0.1" {
		t.Fatal("endpoint")
	}
	f := filepath.Join(t.TempDir(), "peer.crt")
	if os.WriteFile(f, []byte(certificate), 0600) != nil {
		t.Fatal("certificate")
	}
	life, cancel := context.WithTimeout(ctx, 75*time.Second)
	defer cancel()
	exe, _ := filepath.Abs("viewer.exe")
	cmd := exec.CommandContext(life, exe, p, f)
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if e = cmd.Run(); e != nil {
		t.Fatal("embedded kiosk", e)
	}
	t.Log("LINK23 Windows embedded RDP pixel and input roundtrip", v["route"])
}
