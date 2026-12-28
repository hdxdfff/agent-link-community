//go:build sdkinterop

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// Run the shipped clients, each in its own process, with a real local listener.
// The relay uses newListenerLab's in-process test transport. No Internet,
// real desktop account, persistent key, or model participates in these tests.
type listenerProcesses struct {
	*listenerLab
	server    *httptest.Server
	requests  atomic.Int32
	conflicts atomic.Int32
	starts    atomic.Int32
	offers    atomic.Int32
	answers   atomic.Int32
	barrier   chan struct{}
}

func listenerHarness(t *testing.T, mode string, n int, beforeStart ...func()) *listenerProcesses {
	t.Helper()
	x := &listenerProcesses{listenerLab: newListenerLab(t, n), barrier: make(chan struct{})}
	a := x.a
	a.clearSession()
	srv := httptest.NewUnstartedServer(nil)
	a.port = srv.Listener.Addr().(*net.TCPAddr).Port
	if e := a.openSession(); e != nil {
		t.Fatal(e)
	}
	x.token = a.session.token
	h := handler(srv.Listener.Addr().String(), random(32), a, make(chan struct{}, 1))
	if mode == "offline" {
		x.offline = true
	}
	var dropped atomic.Bool
	srv.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var v struct{ Op string }
		body, _ := io.ReadAll(io.LimitReader(r.Body, 10000))
		r.Body.Close()
		if json.Unmarshal(body, &v) != nil {
			w.WriteHeader(400)
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		if mode == "parallel" && v.Op == "next" {
			select {
			case <-x.barrier:
			case <-time.After(20 * time.Second):
				t.Error("incomplete process barrier")
				w.WriteHeader(503)
				return
			}
		}
		rr := httptest.NewRecorder()
		h.ServeHTTP(rr, r)
		if v.Op == "listen" {
			if rr.Code == 409 {
				x.conflicts.Add(1)
			}
			if x.requests.Add(1) == 12 {
				close(x.barrier)
			}
		}
		if v.Op == "start" {
			x.starts.Add(1)
		}
		if v.Op == "next" {
			x.offers.Add(1)
		}
		if v.Op == "answer" {
			x.answers.Add(1)
		}
		if rr.Code == 200 {
			a.Lock()
			if v.Op == "next" {
				switch mode {
				case "revoke":
					x.revoked = true
				case "offline":
					x.offline = false
				case "rotate":
					// Replace the synthetic descriptor. Following it would reach the wrong grant.
					data, _ := json.Marshal(registration{Grant: random(32), Token: random(32), Port: a.port, Until: a.Host.Until})
					if os.WriteFile(filepath.Join(a.dir, "service52.json"), data, 0600) != nil {
						t.Error("descriptor")
					}
				}
			}
			if v.Op == "answer" && mode == "loop" && x.writes == 1 {
				x.message("第二个请求")
				a.session.nextPoll = 0
			}
			a.Unlock()
			if v.Op == mode && dropped.CompareAndSwap(false, true) {
				conn, _, e := w.(http.Hijacker).Hijack()
				if e != nil {
					t.Error("drop response")
					return
				}
				conn.Close()
				return
			}
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(rr.Code)
		_, _ = w.Write(rr.Body.Bytes())
	})
	// Install any synthetic response schedule before accepting connections.
	for _, setup := range beforeStart {
		setup()
	}
	srv.Start()
	t.Cleanup(srv.Close)
	x.server = srv
	return x
}

type processReply struct {
	success                             bool
	answered, limit, offline, recovered int
}

func (x *listenerProcesses) runClient(lang string, n string) processReply {
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	var cmd *exec.Cmd
	if lang == "js" {
		cmd = exec.CommandContext(ctx, "node", "sdk/agentlink52.mjs", "--listen", n, "35")
	} else {
		name := "python3"
		if runtime.GOOS == "windows" {
			name = "python"
		}
		cmd = exec.CommandContext(ctx, name, "-IB", "-X", "utf8", "sdk/agentlink52.py", "--listen", n, "35")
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
	if ctx.Err() != nil || bytes.Contains(out.Bytes(), []byte(x.token)) || strings.Contains(noise.String(), "trial-1") {
		x.t.Error("client timed out or disclosed data")
	}
	if err != nil {
		if out.Len() != 0 || !strings.HasPrefix(noise.String(), "Stopped.") {
			x.t.Error("unexpected client failure")
		}
		return processReply{}
	}
	var row struct {
		Answered, Limit, OfflineWaits, RecoveredPolls int
		Reason                                        string
	}
	decoder := json.NewDecoder(&out)
	decoder.DisallowUnknownFields()
	if noise.Len() != 0 || decoder.Decode(&row) != nil || decoder.Decode(&struct{}{}) != io.EOF || row.Reason != "limit" {
		x.t.Error("unexpected client summary")
	}
	return processReply{true, row.Answered, row.Limit, row.OfflineWaits, row.RecoveredPolls}
}
func TestListenerProcessesExcludeOtherReaders(t *testing.T) {
	x := listenerHarness(t, "parallel", 3)
	var w sync.WaitGroup
	var successful atomic.Int32
	for i := 0; i < 12; i++ {
		lang := []string{"js", "py"}[i%2]
		w.Add(1)
		go func() {
			defer w.Done()
			result := x.runClient(lang, "1")
			if result.success && result.answered == 1 {
				successful.Add(1)
			}
		}()
	}
	w.Wait()
	x.server.Close()
	if successful.Load() != 1 || x.requests.Load() != 12 || x.conflicts.Load() != 11 || x.writes != 1 || x.starts.Load() != 1 || x.claims != 1 || x.a.Host.Left != 2 {
		t.Errorf("unexpected readers: accepted=%d requests=%d conflicts=%d starts=%d claims=%d answers=%d",
			successful.Load(), x.requests.Load(), x.conflicts.Load(), x.starts.Load(), x.claims, x.writes)
	}
}
func TestListenerProcessRecovery(t *testing.T) {
	for _, lang := range []string{"js", "py"} {
		for _, mode := range []string{"next", "start", "answer", "offline", "loop", "revoke", "rotate"} {
			t.Run(lang+"-"+mode, func(t *testing.T) {
				limit := 1
				if mode == "loop" {
					limit = 2
				}
				x := listenerHarness(t, mode, limit)
				result := x.runClient(lang, "3")
				x.server.Close()
				if mode == "start" || mode == "revoke" || mode == "rotate" {
					if result.success || x.writes != 0 || x.claims != 1 || x.starts.Load() > 1 {
						t.Fatal("unexpected retry or submission")
					}
					if mode == "rotate" && x.starts.Load() != 0 {
						t.Fatal("followed another descriptor")
					}
					if mode == "start" && x.starts.Load() != 1 {
						t.Fatal("start should be tried once")
					}
					return
				}
				if !result.success || result.answered != limit || result.limit != limit || x.writes != limit || x.claims != limit || x.starts.Load() != int32(limit) || x.a.Host.Left != 0 {
					t.Errorf("unexpected client result: %v starts=%d claims=%d writes=%d", result, x.starts.Load(), x.claims, x.writes)
				}
				if mode == "next" && (x.offers.Load() != 2 || result.recovered != 1) {
					t.Error("missing recovered slot")
				}
				if mode == "offline" && (x.pulls != 2 || result.offline != 1) {
					t.Error("offline pause")
				}
				if mode == "answer" && x.answers.Load() != 2 {
					t.Error("missing answer retry")
				}
			})
		}
	}
}
