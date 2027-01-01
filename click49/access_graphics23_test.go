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
	life, cancel := context.WithTimeout(ctx, 75*time.Second)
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
			// The relay budget forbids implicit renewal. Exercise a
			// separate, explicitly opened lab view only after checking denial.
			if v["route"] == "relay" {
				if next != 0 {
					t.Fatal("unexpected relay renewal")
				}
				t.Log("LINK26 relay auto-retry blocked; separate explicit lab open")
				w.stop(q.ID)
				fresh := q
				fresh.ID = random(16)
				manual, err := s.dispatch(ctx, fresh)
				if err != nil {
					t.Fatal("fresh view", hostReason(err))
				}
				raw, _ := json.Marshal(manual)
				next, _ = endpoint26(raw)
				t.Log("LINK26 separate view", manual["route"])
			} else if next >= 1024 {
				t.Log("LINK26 automatic recovery path")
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
	if !resumed {
		t.Fatal("missing interruption/recovery")
	}
	if e = cmd.Wait(); e != nil {
		t.Fatal("embedded kiosk", e)
	}
	t.Log("LINK23 Windows embedded RDP pixel and input roundtrip", v["route"])
}
