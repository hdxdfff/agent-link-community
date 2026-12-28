//go:build sdkinterop

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"testing"
	"time"
)

// A second CLI process observes whatever the listener is doing without
// becoming a reader. Exercise both languages against the actual broker.
func (x *listenerProcesses) statusClient(lang string, stage string, live bool) {
	x.t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	var cmd *exec.Cmd
	if lang == "js" {
		cmd = exec.CommandContext(ctx, "node", "sdk/agentlink52.mjs", "--status")
	} else {
		exe := "python3"
		if runtime.GOOS == "windows" {
			exe = "python"
		}
		cmd = exec.CommandContext(ctx, exe, "-IB", "sdk/agentlink52.py", "--status")
	}
	cmd.Env = []string{"AL49_HOME=" + x.a.dir, "PATH=" + os.Getenv("PATH")}
	for _, k := range []string{"SystemRoot", "TMP", "TEMP", "WINDIR", "LANG"} {
		if v := os.Getenv(k); v != "" {
			cmd.Env = append(cmd.Env, k+"="+v)
		}
	}
	var out, noise bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &noise
	err := cmd.Run()
	if ctx.Err() != nil || strings.Contains(out.String()+noise.String(), x.token) || strings.Contains(out.String()+noise.String(), "trial-1") {
		x.t.Fatal("observer failed closed-output check")
	}
	if stage == "denied" {
		if err == nil || out.Len() != 0 || !strings.HasPrefix(noise.String(), "Stopped.") {
			x.t.Fatal("expected denial")
		}
		return
	}
	var row map[string]any
	if err != nil || noise.Len() != 0 || json.Unmarshal(out.Bytes(), &row) != nil || len(row) != 4 || row["localOnly"] != true || row["stage"] != stage || row["listening"] != live {
		x.t.Fatal("unexpected local status response", stage)
	}
	sec, ok := row["retryAfterSeconds"].(float64)
	if !ok || sec < 0 || sec > 5 || (sec > 0) != (stage == "rate_limited") {
		x.t.Fatal("unexpected pause")
	}
}

func TestListenerProcessPause(t *testing.T) {
	for _, lang := range []string{"py", "js"} {
		for _, mode := range []string{"resume", "revoke", "after-claim"} {
			t.Run(fmt.Sprintf("%s-%s", lang, mode), func(t *testing.T) {
				path, hit := "pull", 1
				if lang == "js" {
					path = "pair"
				}
				if mode == "after-claim" {
					path, hit = "pair", 2
				}
				x := listenerHarness(t, "pause", 1, func() {
					holdOperation(path, hit, http.Header{"Retry-After": {"5"}})
				})
				other := map[string]string{"py": "js", "js": "py"}[lang]
				x.statusClient(lang, "idle", false)
				if mode == "after-claim" {
					outcome := x.runClient(lang, "1")
					x.statusClient(other, "review", false)
					x.server.Close()
					if outcome.success || x.starts.Load() != 0 || x.claims != 1 || x.writes != 0 || x.offers.Load() != 1 {
						t.Fatal("retried after claim")
					}
					return
				}
				ready := make(chan processReply, 1)
				go func() { ready <- x.runClient(lang, "1") }()
				// Wait for the 429, under the same lock that protects the gateway.
				end := time.Now().Add(8 * time.Second)
				for {
					x.a.Lock()
					waiting := x.a.session != nil && x.a.session.paused(time.Now()) > 0
					x.a.Unlock()
					if waiting {
						break
					}
					if time.Now().After(end) {
						x.t.Fatal("no pause observed")
					}
					time.Sleep(20 * time.Millisecond)
				}
				x.statusClient(other, "rate_limited", true)
				x.a.Lock()
				if x.claims != 0 || x.writes != 0 || x.a.Host.Left != 1 || x.a.session.current != nil || x.a.session.listener.offered != 0 {
					x.t.Error("consumed before approval")
				}
				x.revoked = mode == "revoke"
				x.a.Unlock()
				outcome := <-ready
				if mode == "revoke" {
					x.statusClient(other, "denied", false)
				} else {
					x.statusClient(other, "submitted", false)
				}
				x.server.Close()
				if x.offers.Load() != 2 || x.requests.Load() != 1 {
					t.Fatal("expected one listener and two polls")
				}
				if mode == "revoke" {
					if outcome.success || x.claims != 0 || x.starts.Load() != 0 || x.writes != 0 {
						t.Fatal("executed after revoke")
					}
				} else if !outcome.success || outcome.answered != 1 || x.claims != 1 || x.starts.Load() != 1 || x.writes != 1 {
					t.Fatal("expected a single execution after resume")
				}
			})
		}
	}
}
