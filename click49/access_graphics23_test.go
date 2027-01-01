package main

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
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
	// A real resident keeps validating the contact while a view is open.
	// This fixture owns no UI pump. Run the same signed sync, not a mock clock.
	monitor, stop := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		tick := time.NewTicker(35 * time.Second)
		defer tick.Stop()
		for {
			select {
			case <-monitor.Done():
				return
			case <-tick.C:
				if s.runSync(monitor) == nil {
					t.Log("LINK27 resident sync confirmed")
				}
			}
		}
	}()
	defer func() { stop(); <-done }()
	q := hostCall{Op: "access-desktop20", Scope: "embed21", Binding: c.binding(), Peer: c.Address, ID: random(16)}
	// Warm up the authorized path before measuring a desktop interruption.
	for probe := 0; probe < 3; probe++ {
		if measurement, err := apiTest(ctx, s, c, hostCall{Op: "access-quality21", Scope: "test"}); err == nil {
			t.Log("LINK26 quality route", measurement["route"])
			if measurement["route"] == "ice" {
				break
			}
		} else {
			break
		}
		if probe < 2 {
			time.Sleep(2 * time.Second)
		}
	}
	v, e := s.dispatch(ctx, q)
	if e != nil {
		t.Fatal(e)
	}
	t.Log("LINK26 initial desktop route", v["route"])
	defer apiTest(ctx, s, c, hostCall{Op: "access-desktop20", Scope: "close"})
	a, p, e := net.SplitHostPort(str(v, "endpoint"))
	if e != nil || a != "127.0.0.1" {
		t.Fatal("endpoint")
	}
	f := filepath.Join(t.TempDir(), "peer.crt")
	if os.WriteFile(f, []byte(certificate), 0600) != nil {
		t.Fatal("certificate")
	}
	hour := os.Getenv("AL_HOUR28") == "1"
	limit := 8 * time.Minute
	if hour {
		if v["route"] != "ice" {
			t.Fatal("hour requires direct ICE")
		}
		limit = 66 * time.Minute
	}
	life, cancel := context.WithTimeout(ctx, limit)
	defer cancel()
	exe, _ := filepath.Abs("viewer.exe")
	cmd := exec.CommandContext(life, exe, p, f)
	out, e := cmd.StdoutPipe()
	if e != nil {
		t.Fatal(e)
	}
	in, e := cmd.StdinPipe()
	if e != nil {
		t.Fatal(e)
	}
	defer in.Close()
	cmd.Stderr = os.Stderr
	if e = cmd.Start(); e != nil {
		t.Fatal(e)
	}
	w := new(deskWindow26)
	w.bind(q, func(c hostCall) (json.RawMessage, error) {
		data, e := s.dispatch(ctx, c)
		if e != nil {
			t.Log("LINK26 retry result", hostReason(e))
			return nil, e
		}
		t.Log("LINK26 redial", data["route"])
		if data["route"] != "relay" {
			t.Fatal("expected relay after interruption")
		}
		return json.Marshal(data)
	}, str(v, "route"), time.Now(), 0)
	scan := bufio.NewScanner(out)
	dropped, resumed := false, false
	for scan.Scan() {
		line := scan.Text()
		fmt.Println(line)
		if line == "LINK26 interrupt" && !dropped {
			job, ok := s.access.desktops.Load(c.binding())
			if !ok || job.(*screen20).id != q.ID {
				t.Fatal("wrong desktop")
			}
			dropped = true
			job.(*screen20).cancel()
			if v["route"] == "ice" {
				if _, e := apiTest(ctx, s, c, hostCall{Op: "access-route"}); e != nil {
					t.Fatal(e)
				}
			}
		}
		if line == "LINK26 redial" && dropped && !resumed {
			next := -1
			for _, seconds := range []int{2, 5, 12} {
				time.Sleep(time.Duration(seconds) * time.Second)
				next = w.retry(q.ID, time.Now())
				if next != -1 {
					break
				}
			}
			if next >= 1024 {
				t.Log("LINK27 automatic recovery same ticket")
			}
			if next < 1024 {
				t.Fatal("resume failed", next)
			}
			if _, e = fmt.Fprintln(in, next); e != nil {
				t.Fatal(e)
			}
			resumed = true
		}
	}
	if !resumed && !hour {
		t.Fatal("missing interruption/recovery")
	}
	if e = cmd.Wait(); e != nil {
		t.Fatal("embedded kiosk", e)
	}
	t.Log("LINK23 Windows embedded RDP pixel and input roundtrip", v["route"])
}
