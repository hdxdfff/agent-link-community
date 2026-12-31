package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"sync"
	"syscall"
	"time"
)

type hostRPCError string

func (e hostRPCError) Error() string { return string(e) }

func hostMAC(key []byte, label string, parts ...[]byte) []byte {
	m := hmac.New(sha256.New, key)
	m.Write([]byte("agent-link/host-local/1/" + label + "\x00"))
	for _, p := range parts {
		m.Write(p)
	}
	return m.Sum(nil)
}
func hostWrite(w io.Writer, p []byte) error {
	if len(p) == 0 || len(p) > 512*1024 {
		return errHostInput
	}
	b := binary.BigEndian.AppendUint32(nil, uint32(len(p)))
	b = append(b, p...)
	n, e := w.Write(b)
	if e == nil && n != len(b) {
		e = io.ErrShortWrite
	}
	return e
}
func hostRead(r io.Reader, max int) ([]byte, error) {
	var h [4]byte
	if _, e := io.ReadFull(r, h[:]); e != nil {
		return nil, e
	}
	n := binary.BigEndian.Uint32(h[:])
	if n == 0 || n > uint32(max) {
		return nil, errHostInput
	}
	b := make([]byte, n)
	_, e := io.ReadFull(r, b)
	return b, e
}
func hostNonce() []byte { b := make([]byte, 32); rand.Read(b); return b }

// A fresh, private per-process key authenticates both sides of a single RPC.
// No credential is sent on the socket. The challenge prevents replay.
func (s *hostService) handle(conn net.Conn, key []byte, ctx context.Context) {
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(6 * time.Second))
	client, e := hostRead(conn, 32)
	if e != nil || len(client) != 32 {
		return
	}
	server := hostNonce()
	if hostWrite(conn, append(server, hostMAC(key, "server", client, server)...)) != nil {
		return
	}
	b, e := hostRead(conn, 8192+32)
	if e != nil || len(b) <= 32 || !hmac.Equal(b[:32], hostMAC(key, "request", client, server, b[32:])) {
		return
	}
	conn.SetDeadline(time.Now().Add(119 * time.Second))
	var req hostCall
	var out Obj
	if strictHostJSON(b[32:], &req) != nil {
		e = errHostInput
	} else {
		out, e = s.dispatch(ctx, req)
	}
	if e != nil {
		out = Obj{"error": hostReason(e)}
	}
	data, e := json.Marshal(out)
	if e != nil {
		return
	}
	mac := hostMAC(key, "response", client, server, data)
	if hostWrite(conn, append(mac, data...)) == nil && req.Op == "stop" && out["stopping"] == true {
		s.cancel()
	}
}

func hostSession(dir string) ([]byte, error) {
	st, e := os.Lstat(dir)
	if e != nil || !st.IsDir() || runtime.GOOS != "windows" && st.Mode().Perm()&0077 != 0 {
		return nil, errHostStore
	}
	path := filepath.Join(dir, "host.session")
	st, e = os.Lstat(path)
	if e != nil || !st.Mode().IsRegular() || st.Size() != 32 || runtime.GOOS != "windows" && st.Mode().Perm()&0077 != 0 {
		return nil, errHostLocal
	}
	b, e := os.ReadFile(path)
	if e != nil || len(b) != 32 {
		return nil, errHostLocal
	}
	return b, nil
}
func callHost(dir string, c hostCall) (json.RawMessage, error) {
	key, e := hostSession(dir)
	if e != nil {
		return nil, e
	}
	defer clear(key)
	return hostRoundTrip(dir, key, c)
}
func hostRoundTrip(dir string, key []byte, c hostCall) (json.RawMessage, error) {
	conn, e := hostDial(dir, key)
	if e != nil {
		return nil, errHostLocal
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(6 * time.Second))
	client := hostNonce()
	if e = hostWrite(conn, client); e != nil {
		return nil, errHostLocal
	}
	a, e := hostRead(conn, 64)
	if e != nil || len(a) != 64 || !hmac.Equal(a[32:], hostMAC(key, "server", client, a[:32])) {
		return nil, errHostLocal
	}
	b, e := json.Marshal(c)
	if e != nil || len(b) > 8192 {
		return nil, errHostInput
	}
	server := a[:32]
	mac := hostMAC(key, "request", client, server, b)
	conn.SetDeadline(time.Now().Add(120 * time.Second))
	if hostWrite(conn, append(mac, b...)) != nil {
		return nil, errUncertain
	}
	ans, e := hostRead(conn, 512*1024)
	if e != nil || len(ans) <= 32 || !hmac.Equal(ans[:32], hostMAC(key, "response", client, server, ans[32:])) {
		return nil, errUncertain
	}
	var state struct {
		Error string `json:"error"`
	}
	if json.Unmarshal(ans[32:], &state) != nil {
		return nil, errUncertain
	}
	if state.Error != "" {
		return nil, hostRPCError(state.Error)
	}
	return json.RawMessage(ans[32:]), nil
}

func openHostService(a *App) (*hostService, error) {
	if a.Linked != "" || a.Name != "" && a.Name != a.keys.quickName() {
		return nil, errHostStore
	}
	if a.Name == "" {
		if _, e := a.action(Input{Op: "instant", Name: a.keys.quickName()}); e != nil {
			return nil, e
		}
	}
	return newHostService(a)
}

func runHostProcess(a *App) error {
	return serveManaged21(context.Background(), a, nil)
}
func serveManaged21(parent context.Context, a *App, ready chan struct{}) error {
	s, e := openHostService(a)
	if e != nil {
		return e
	}
	defer s.db.Close()
	k := hostNonce()
	defer clear(k)
	socket, e := hostListen(a.dir, k)
	if e != nil {
		return e
	}
	defer socket.Close()
	name := filepath.Join(a.dir, "host.session")
	if st, err := os.Lstat(name); err == nil {
		if !st.Mode().IsRegular() || st.Size() != 32 {
			return errHostStore
		}
		if e = os.Remove(name); e != nil {
			return e
		}
	} else if !os.IsNotExist(err) {
		return err
	}
	ctx, cancel := signal.NotifyContext(parent, os.Interrupt, syscall.SIGTERM)
	defer cancel()
	s.cancel = cancel
	if e = s.recoverWatches24(); e != nil {
		return e
	}
	if e = writePrivate(name, k); e != nil {
		return e
	}
	defer os.Remove(name)
	if ready != nil {
		close(ready)
	}
	var wg sync.WaitGroup
	wg.Go(func() { a.live(ctx) })
	wg.Go(func() { s.pump(ctx) })
	wg.Go(func() { s.manageAccess(ctx) })
	wg.Go(func() { s.watches23(ctx) })
	wg.Go(func() { <-ctx.Done(); socket.Close() })
	cap := make(chan struct{}, 12)
	for {
		conn, err := socket.Accept()
		if err != nil {
			if !errors.Is(err, net.ErrClosed) {
				e = err
			}
			break
		}
		select {
		case cap <- struct{}{}:
			wg.Go(func() { defer func() { <-cap }(); s.handle(conn, k, ctx) })
		default:
			conn.Close()
		}
	}
	cancel()
	wg.Wait()
	return e
}

func startHost(dir string, out io.Writer) error {
	if b, e := callHost(dir, hostCall{Op: "status"}); e == nil {
		return json.NewEncoder(out).Encode(b)
	}
	exe, e := os.Executable()
	if e != nil {
		return e
	}
	cmd := exec.Command(exe, "host", "serve")
	detachHost(cmd)
	// No shell, inherited stdin, browser session or command from a message.
	// Remove model credentials and unrelated application configuration.
	for _, name := range []string{"AGENT_LINK_HOST_HOME", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "XDG_CONFIG_HOME", "SystemRoot", "WINDIR", "TEMP", "TMP", "TMPDIR", "HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR", "TZ", "PATH"} {
		if v, ok := os.LookupEnv(name); ok {
			cmd.Env = append(cmd.Env, name+"="+v)
		}
	}
	if e = cmd.Start(); e != nil {
		return e
	}
	ended := make(chan error, 1)
	go func() { ended <- cmd.Wait() }()
	until := time.Now().Add(50 * time.Second)
	for time.Now().Before(until) {
		select {
		case childErr := <-ended:
			if b, e := callHost(dir, hostCall{Op: "status"}); e == nil {
				return json.NewEncoder(out).Encode(b)
			}
			var exit *exec.ExitError
			if errors.As(childErr, &exit) && exit.ExitCode() == enrollmentBusy {
				return errNameRate
			}
			return errHostLocal
		case <-time.After(160 * time.Millisecond):
			if b, e := callHost(dir, hostCall{Op: "status"}); e == nil {
				return json.NewEncoder(out).Encode(b)
			}
		}
	}
	return errHostLocal
}
