package main

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"agentlink.local/click49/internal/terminal"
)

//go:embed ui/*.html ui/*.css ui/*.js
var assets embed.FS

const policy = "default-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'"

func handler(addr, token string, a *App, done chan struct{}) http.Handler {
	dir, _ := fs.Sub(assets, "ui")
	static := http.FileServer(http.FS(dir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", policy)
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if r.Host != addr {
			w.WriteHeader(403)
			return
		}
		if r.URL.Path == "/v1/directory" && r.Method == "GET" {
			res, e := remote.Get(market + "directory")
			if e != nil {
				w.WriteHeader(503)
				return
			}
			defer res.Body.Close()
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(res.StatusCode)
			io.Copy(w, io.LimitReader(res.Body, 100000))
			return
		}
		if r.URL.Path == "/v1/agent" {
			a.gateway(w, r)
			return
		}
		if r.URL.Path != "/local" {
			if r.Method != "GET" {
				w.WriteHeader(405)
				return
			}
			static.ServeHTTP(w, r)
			return
		}
		if r.Method != "POST" || r.Header.Get("Origin") != "http://"+addr || r.Header.Get("Content-Type") != "application/json" || subtle.ConstantTimeCompare([]byte(r.Header.Get("X-Local")), []byte(token)) != 1 {
			w.WriteHeader(403)
			return
		}
		var x Input
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&x) != nil {
			w.WriteHeader(400)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if x.Op == "watch" && a.liveFeed != nil {
			json.NewEncoder(w).Encode(a.liveFeed.wait(r.Context(), x.After))
			return
		}
		if x.Op == "quit" {
			json.NewEncoder(w).Encode(true)
			select {
			case done <- struct{}{}:
			default:
			}
			return
		}
		v, e := a.action(x)
		if e != nil {
			w.WriteHeader(400)
			msg := "无法完成请求，请检查本机数据和输入"
			if strings.HasPrefix(e.Error(), "中继") || strings.HasPrefix(e.Error(), "请") || strings.HasPrefix(e.Error(), "请求频繁") || e == errProof ||
				e == errDraftChanged || e == errDraftAccess || e == errDraftFull || e == errDraftLength || e == errReviewPending || e == errReviewStorage ||
				e == errWithdrawPending || e == errWithdrawBlocked || e == errWithdrawDisk {
				msg = e.Error()
			}
			problem := Obj{"error": msg}
			if e == errDraftChanged {
				problem["code"] = "draft_changed"
			}
			if e == errReviewPending {
				problem["code"] = "decision_pending"
			}
			if e == errWithdrawPending {
				problem["code"] = "withdraw_pending"
			}
			json.NewEncoder(w).Encode(problem)
			return
		}
		json.NewEncoder(w).Encode(v)
	})
}
func open(url string) {
	if len(os.Args) > 1 && os.Args[1] == "--background" {
		return
	}
	switch runtime.GOOS {
	case "windows":
		newWindow()
	case "darwin":
		exec.Command("open", url).Start()
	default:
		exec.Command("xdg-open", url).Start()
	}
}

// Dispatch Windows service control only after package initialization has
// finished. SCM callbacks can arrive on native threads.
var platformService23 func()

func main() {
	if platformService23 != nil {
		platformService23()
	}
	if strings.EqualFold(strings.TrimSuffix(filepath.Base(os.Args[0]), ".exe"), "agentlink-host") {
		args := os.Args[1:]
		if len(args) > 0 && args[0] == "host" {
			args = args[1:]
		} else if len(args) == 0 && runtime.GOOS == "windows" {
			args = []string{"open"}
		}
		os.Exit(hostMain(args))
	}
	if len(os.Args) > 1 && os.Args[1] == "host" {
		os.Exit(hostMain(os.Args[2:]))
	}
	if len(os.Args) > 1 && os.Args[1] == "terminal" {
		os.Exit(terminal.Main(os.Args[2:]))
	}
	dir := os.Getenv("AL49_HOME")
	if dir == "" {
		d, e := os.UserConfigDir()
		if e != nil {
			return
		}
		dir = filepath.Join(d, "AgentLink49")
	}
	if os.MkdirAll(dir, 0700) != nil {
		return
	}
	info, e := os.Lstat(dir)
	if e != nil || !info.IsDir() || (runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0) {
		return
	}
	if desktop(dir) {
		return
	}
	if _, e := os.Lstat(filepath.Join(dir, "host-v1")); !os.IsNotExist(e) {
		return
	}
	// Never send the bootstrap secret when probing a previous listener.
	path := filepath.Join(dir, "running")
	if b, e := os.ReadFile(path); e == nil {
		url, _, _ := strings.Cut(string(b), "#")
		if strings.HasPrefix(url, "http://127.0.0.1:") {
			c := &http.Client{Timeout: time.Second, Transport: &http.Transport{Proxy: nil}, CheckRedirect: noRedirect}
			res, e := c.Get(url + "instance")
			if e == nil {
				defer res.Body.Close()
				buf, _ := io.ReadAll(io.LimitReader(res.Body, 128))
				if len(buf) == 64 && string(buf) == instance(string(b)) {
					open(string(b))
					return
				}
			}
		}
	}
	// A profile-specific listener excludes concurrent starts, including first run.
	n := sha256.Sum256([]byte(dir))
	lock, e := net.Listen("tcp4", fmt.Sprintf("127.0.0.1:%d", 20000+(int(n[0])*256+int(n[1]))%22000))
	if e != nil {
		return
	}
	defer lock.Close()
	a, e := load(dir)
	if e != nil {
		return
	}
	listener, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		return
	}
	addr := listener.Addr().String()
	a.port = listener.Addr().(*net.TCPAddr).Port
	secret := random(32)
	url := "http://" + addr + "/#" + secret
	os.Remove(path)
	if writePrivate(path, []byte(url)) != nil {
		return
	}
	defer os.Remove(path)
	done := make(chan struct{}, 1)
	mux := http.NewServeMux()
	mux.HandleFunc("/instance", func(w http.ResponseWriter, r *http.Request) {
		if r.Host == addr {
			fmt.Fprint(w, instance(url))
		}
	})
	mux.Handle("/", handler(addr, secret, a, done))
	server := http.Server{Handler: mux, ReadHeaderTimeout: 4 * time.Second, ReadTimeout: 8 * time.Second, IdleTimeout: 12 * time.Second, MaxHeaderBytes: 8192}
	go func() { server.Serve(listener); done <- struct{}{} }()
	go func() {
		for {
			a.tick()
			time.Sleep(6 * time.Second)
		}
	}()
	ctx, cancel := context.WithCancel(context.Background())
	go a.live(ctx)
	go a.reminders(ctx)
	go a.connectionWorker(ctx)
	open(url)
	<-done
	cancel()
	a.Lock()
	if a.session != nil {
		a.clearSession()
	}
	a.Unlock()
	time.Sleep(200 * time.Millisecond)
}
func instance(s string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(s))) }
