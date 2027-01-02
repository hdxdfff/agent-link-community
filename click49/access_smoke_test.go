package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"fmt"
	"github.com/coder/websocket"
	"golang.org/x/crypto/ssh"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
	"time"
)

// A disposable, loopback-only OpenSSH process. The remote side can only
// complete the random PTY challenge, never run a supplied command.
func restrictedPTY(t *testing.T, s *hostService, c hostContact) {
	t.Helper()
	home, e := os.UserHomeDir()
	if e != nil {
		t.Fatal(e)
	}
	dir, e := os.MkdirTemp(home, ".agent-link-pty-")
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { os.RemoveAll(dir) })
	account, e := user.Current()
	if e != nil || account.Uid == "0" || !accountPattern.MatchString(account.Username) || !regexp.MustCompile("^/[a-zA-Z0-9/_.-]+$").MatchString(dir) {
		t.Fatal("need unprivileged Linux user and a simple temporary path")
	}
	put := func(name, content string) {
		if e := os.WriteFile(filepath.Join(dir, name), []byte(content), 0600); e != nil {
			t.Fatal(e)
		}
	}
	key := filepath.Join(dir, "host")
	if e := exec.Command("/usr/bin/ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", key).Run(); e != nil {
		t.Fatal(e)
	}
	data, _ := os.ReadFile(key + ".pub")
	pk, _, _, _, e := ssh.ParseAuthorizedKey(data)
	if e != nil {
		t.Fatal(e)
	}
	_, line, e := s.localSigner(c.binding())
	if e != nil {
		t.Fatal(e)
	}
	put("authorized", line+"\n")
	put("check.py", `import os, secrets, sys
if not (os.isatty(0) and os.isatty(1)) or os.getenv('SSH_ORIGINAL_COMMAND'):
    sys.exit(1)
nonce = secrets.token_hex(10)
print('HELLO ' + nonce, flush=True)
if sys.stdin.readline(80).strip() == 'VERIFY ' + nonce:
    print('MATCHED ' + nonce[::-1], os.get_terminal_size().columns, flush=True)
    sys.stdin.readline(32)
`)
	ln, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	addr := ln.Addr().String()
	port := ln.Addr().(*net.TCPAddr).Port
	ln.Close()
	put("sshd_config", fmt.Sprintf(`ListenAddress 127.0.0.1
Port %d
AddressFamily inet
PidFile %[2]s/pid
HostKey %[2]s/host
AuthorizedKeysFile %[2]s/authorized
AuthenticationMethods publickey
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
AllowUsers %[3]s
PermitRootLogin no
PermitTTY yes
PermitUserEnvironment no
PermitUserRC no
DisableForwarding yes
UsePAM no
UseDNS no
PrintMotd no
MaxSessions 1
LoginGraceTime 10
ForceCommand /usr/bin/python3 -IB %[2]s/check.py
`, port, dir, account.Username))
	cmd := exec.Command("/usr/sbin/sshd", "-D", "-e", "-f", filepath.Join(dir, "sshd_config"))
	cmd.Env = []string{"PATH=/usr/bin:/bin", "LANG=C"}
	if os.Getenv("AL_SSH_DEBUG") == "1" {
		cmd.Stderr = os.Stderr
	}
	if e := cmd.Start(); e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { cmd.Process.Kill(); cmd.Wait() })
	for i := 0; i < 60; i++ {
		if _, e := os.Stat(filepath.Join(dir, "pid")); e == nil {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	s.access.local = &accessLocal{folder: t.TempDir(), account: account.Username, pin: ssh.FingerprintSHA256(pk), host: pk, addr: addr}
}
func challengePTY(t *testing.T, ctx context.Context, b *hostService, d hostContact) {
	t.Helper()
	resumable := os.Getenv("AL_WORKSPACE19") == "1"
	scope := "terminal"
	if resumable {
		scope = "terminal19"
		if os.Getenv("AL_WORKSPACE20") == "1" {
			scope = "tabs20"
		}
	}
	var v Obj
	var e error
	for i := 0; i < 8; i++ {
		v, e = apiTest(ctx, b, d, hostCall{Op: "access-open", Scope: scope})
		if e == nil {
			break
		}
		if e != errRemoteOffline {
			t.Fatal(e)
		}
		time.Sleep(2 * time.Second)
	}
	if e != nil {
		t.Fatal(e)
	}
	id := str(v, "id")
	ticket := str(v, "ticket")
	defer func() { apiTest(ctx, b, d, hostCall{Op: "access-close", ID: id}) }()
	var text, send, want string
	re := regexp.MustCompile("HELLO ([0-9a-f]{20})")
	deadline := time.Now().Add(time.Minute)
	for i := int64(0); time.Now().Before(deadline); i++ {
		q := hostCall{Op: "access-io", ID: id, After: i, Ref: enc.EncodeToString([]byte(send))}
		if i == 0 {
			q.Count = 101
			q.Minutes = 29
		}
		send = ""
		v, e = apiTest(ctx, b, d, q)
		if e != nil || v["closed"] == true {
			t.Fatal("PTY closed", e)
		}
		raw, _ := enc.DecodeString(str(v, "data"))
		text += string(raw)
		if len(text) > 4096 {
			t.Fatal("unexpected response")
		}
		if want == "" {
			if m := re.FindStringSubmatch(text); m != nil {
				send = "VERIFY " + m[1] + "\r"
				want = "MATCHED "
				for j := len(m[1]) - 1; j >= 0; j-- {
					want += m[1][j : j+1]
				}
				want += " 101"
				time.Sleep(250 * time.Millisecond)
				if resumable {
					if !digestLink(ticket) {
						t.Fatal("no lease")
					}
					if scope == "tabs20" {
						if _, e = apiTest(ctx, b, d, hostCall{Op: "access-park20", ID: id}); e != nil {
							t.Fatal("parking", e)
						}
						resumeChild21(t)
						time.Sleep(2500 * time.Millisecond)
						other, err := apiTest(ctx, b, d, hostCall{Op: "access-open", Scope: "tabs20"})
						if err != nil || str(other, "ticket") == ticket || !digestLink(str(other, "ticket")) {
							t.Fatal("second tab", err)
						}
						if _, err = apiTest(ctx, b, d, hostCall{Op: "access-close", ID: str(other, "id")}); err != nil {
							t.Fatal("finish second", err)
						}
						time.Sleep(2500 * time.Millisecond)
						v, e = apiTest(ctx, b, d, hostCall{Op: "access-open", Scope: "retab20", Ref: ticket})
						if e != nil || str(v, "ticket") != ticket {
							t.Fatal("park resume", e)
						}
						id = str(v, "id")
						t.Log("LINK20 parked first PTY, opened and closed second, resumed first")
					}
					b.access.mu.Lock()
					client := b.access.clients[id]
					b.access.mu.Unlock()
					client.conn.Close()
					client.cancel()
					time.Sleep(2400 * time.Millisecond)
					v, e = apiTest(ctx, b, d, hostCall{Op: "access-open", Scope: "resume19", Ref: ticket})
					if e != nil || str(v, "ticket") != ticket {
						t.Fatal("session resume", e)
					}
					id = str(v, "id")
					i = -1
					t.Log("LINK19 transport interrupted and resumed prior to nonce answer")
				}
			}
		} else if strings.Contains(text, want) {
			t.Log("OpenSSH PTY challenge and window resize verified")
			return
		}
	}
	t.Fatal("PTY challenge timeout")
}
func grantTest(t *testing.T, ctx context.Context, a *hostService, c hostContact) accessGrant {
	loc := a.access.local
	scope := "both"
	if os.Getenv("AL_WORKSPACE19") == "1" {
		scope = "files+terminal+share+clip"
		if os.Getenv("AL_WORKSPACE20") == "1" {
			scope += "+large+tabs"
			if os.Getenv("AL_WORKSPACE21") == "1" {
				scope += "+tree+manage"
				if os.Getenv("AL_DUPLEX27") == "1" {
					scope += "+folders"
				}
			}
			if checkScreen20() {
				scope += "+desktop"
			}
		}
	}
	if _, e := apiTest(ctx, a, c, hostCall{Op: "access-grant", Scope: scope, Minutes: 12, Resource: loc.pin, Label: loc.account}); e != nil {
		t.Fatal(e)
	}
	g, e := accessRow(a.db, c.Name)
	if e != nil {
		t.Fatal(e)
	}
	waitAvailable(t, a, c.Name)
	return g
}
func TestAccessPTYLive(t *testing.T) {
	if os.Getenv("AL_PTY_LIVE") != "1" || runtime.GOOS != "linux" {
		t.SkipNow()
	}
	a, b, c, d := accessFixture(t)
	restrictedPTY(t, a, c)
	ctx := runAccess(t, a)
	client := runAccess(t, b)
	grantTest(t, ctx, a, c)
	challengePTY(t, client, b, d)
}

// Only the disposable public address is exchanged through the workflow.
// The invitation, message, receipt and contact pin go through Host itself.
// Test-only inbound pacing, scoped to the Windows relay TCP stream.
type pacedFixture31 struct{ net.Conn }

func (c pacedFixture31) Read(b []byte) (int, error) {
	n, e := c.Conn.Read(b)
	if n > 0 {
		time.Sleep(time.Duration(n) * time.Second / 250000)
	}
	return n, e
}

func TestAccessPeer(t *testing.T) {
	role := os.Getenv("AL_TEST_SIDE")
	if role != "windows" && role != "ubuntu" {
		t.SkipNow()
	}
	if os.Getenv("AL_RELAY27") == "1" {
		relayDial30 = func(ctx context.Context, u string, o *websocket.DialOptions) (*websocket.Conn, *http.Response, error) {
			if u == accessEndpoint && role == "ubuntu" {
				return nil, nil, errRemoteOffline
			}
			if role == "windows" && os.Getenv("AL_WEAK31") == "1" && u == backup30 {
				tr := http.DefaultTransport.(*http.Transport).Clone()
				tr.DialContext = func(ctx context.Context, network, addr string) (net.Conn, error) {
					c, e := (&net.Dialer{}).DialContext(ctx, network, addr)
					if e != nil {
						return nil, e
					}
					t.Log("LINK31 disposable Windows backup inbound TCP paced at 250000 bytes per second")
					return pacedFixture31{c}, nil
				}
				o.HTTPClient.Transport = tr
			}
			return websocket.Dial(ctx, u, o)
		}
		t.Log("LINK31 Ubuntu primary disabled only; Windows contacts the real primary before alternate")
	}
	server := role == "ubuntu"
	upgraded := os.Getenv("AL_WORKSPACE19") == "1"
	if server != (runtime.GOOS == "linux") {
		t.Fatal("wrong OS")
	}
	folder := os.Getenv("AL_TEST_HOME")
	if !filepath.IsAbs(folder) {
		t.Fatal("private fixture directory required")
	}
	profile := filepath.Join(folder, "disposable")
	if e := os.Mkdir(profile, 0700); e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { os.RemoveAll(profile) })
	app, e := load(profile)
	if e != nil {
		t.Fatal(e)
	}
	s, e := openHostService(app)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { s.db.Close() })
	mine := "@" + app.Name + "#" + app.keys.pub
	if e := os.WriteFile(filepath.Join(folder, "public.txt"), []byte(mine), 0600); e != nil {
		t.Fatal(e)
	}
	other := os.Getenv("AL_TEST_PARTNER")
	until := time.Now().Add(20 * time.Minute)
	for other == "" && time.Now().Before(until) {
		raw, _ := os.ReadFile(filepath.Join(folder, "partner.txt"))
		other = strings.TrimSpace(string(raw))
		time.Sleep(time.Second)
	}
	dest, e := parseHostTarget(other)
	if e != nil || dest.pub == "" || dest.name != (&Keys{pub: dest.pub}).quickName() {
		t.Fatal("invalid public address")
	}
	ctx := t.Context()
	if !server {
		if _, e = s.manage("pair", dest, ""); e != nil {
			t.Fatal("invite", e)
		}
	}
	var c hostContact
	wait := func(phase string, condition func() bool) {
		deadline := time.Now().Add(14 * time.Minute)
		if phase == "Revoked " {
			deadline = time.Now().Add(2 * time.Minute)
		}
		if os.Getenv("AL_HOUR28") == "1" {
			deadline = time.Now().Add(70 * time.Minute)
		}
		for time.Now().Before(deadline) {
			e = s.runSync(ctx)
			if e == nil && condition() {
				return
			}
			time.Sleep(3 * time.Second)
		}
		t.Fatal(phase, e)
	}
	wait("contact", func() bool {
		r, _ := contact(s.db, dest.name)
		if r.Name == "" || !dest.matches(r.Name, r.Card) {
			return false
		}
		if server && r.State == "incoming" {
			if _, e := s.manage("accept", dest, r.binding()); e != nil {
				t.Fatal("accept", e)
			}
			return false
		}
		c = r
		return r.State == "connected"
	})
	t.Log("verified paired identities", runtime.GOOS)
	if os.Getenv("AL_SYNC29") == "1" {
		for i := 0; i < 3 && s.unchanged29 == 0; i++ {
			if err := s.runSync(ctx); err != nil {
				t.Fatal("conditional sync", err)
			}
		}
		if s.unchanged29 == 0 {
			t.Fatal("no authenticated unchanged page")
		}
		t.Log("LINK29 conditional sync confirmed", runtime.GOOS)
	}
	send := func(line string) {
		if _, e := apiTest(ctx, s, c, textCall(line)); e != nil {
			t.Fatal(e)
		}
		if e := s.runSync(ctx); e != nil {
			t.Fatal(e)
		}
	}
	receive := func(prefix string) string {
		var value string
		wait(prefix, func() bool {
			return s.transaction(func(tx *sql.Tx) error {
				rows, e := s.history(tx, c.Name, "in", "", 0)
				for _, m := range rows {
					if m.Packet != nil && strings.HasPrefix(m.Packet.Text, prefix) {
						value = m.Packet.Text
					}
				}
				return e
			}) == nil && value != ""
		})
		return strings.TrimPrefix(value, prefix)
	}
	if os.Getenv("AL_SCREEN_ONLY23") == "1" && checkScreen20() && os.Getenv("AL_WORKSPACE23") == "1" {
		worker := runAccess(t, s)
		route := "auto"
		if os.Getenv("AL_RELAY27") == "1" {
			route = ""
		}
		if _, e := apiTest(worker, s, c, hostCall{Op: "access-route", Label: route, Resource: route}); e != nil {
			t.Fatal(e)
		}
		if server {
			cert, err := os.ReadFile(filepath.Join(folder, "isolated-rdp", "cert.pem"))
			if err != nil {
				t.Fatal(err)
			}
			if _, e = apiTest(worker, s, c, hostCall{Op: "access-grant", Scope: "desktop", Minutes: map[bool]int{false: 10, true: 72}[os.Getenv("AL_HOUR28") == "1"]}); e != nil {
				t.Fatal(e)
			}
			waitAvailable(t, s, c.Name)
			send("Screen " + strings.TrimSpace(string(cert)))
			if receive("Closed ") != "ok" {
				t.Fatal("viewer failed")
			}
			if _, err := os.Stat(filepath.Join(folder, "isolated-rdp", "confirmed")); err != nil {
				t.Fatal("remote app not confirmed")
			}
			g, _ := accessRow(s.db, c.Name)
			if _, e = apiTest(worker, s, c, hostCall{Op: "access-revoke", ID: g.id}); e != nil {
				t.Fatal(e)
			}
		} else {
			cert := receive("Screen ")
			defer func() {
				if t.Failed() {
					send("Closed failed")
				} else {
					send("Closed ok")
				}
			}()
			verifyScreen23(t, worker, s, c, cert)
		}
		return
	}
	body := func(challenge string) []byte { return []byte(strings.Repeat("Agent Link 0.2 / "+challenge+"\n", 2048)) }
	if server {
		token := receive("Windows ")
		restrictedPTY(t, s, c)
		worker := runAccess(t, s)
		g := grantTest(t, worker, s, c)
		if upgraded {
			if e := os.WriteFile(filepath.Join(s.share19(g), "reply.txt"), []byte("return "+token), 0600); e != nil {
				t.Fatal(e)
			}
		}
		if os.Getenv("AL_WORKSPACE20") == "1" {
			if _, e := apiTest(worker, s, c, hostCall{Op: "access-route", Label: "auto", Resource: "auto"}); e != nil {
				t.Fatal(e)
			}
			makeLarge20(t, s, g)
			if os.Getenv("AL_WORKSPACE22") == "1" {
				makeSync22(t, s, g)
				if os.Getenv("AL_DUPLEX27") == "1" {
					writeBoth27(t, s, g, "server")
					seed30(t, s.share19(g), entries30, false)
				}
			}
		}
		response := token
		if checkScreen20() {
			cert, err := os.ReadFile(filepath.Join(folder, "isolated-rdp", "cert.pem"))
			if err != nil {
				t.Fatal(err)
			}
			response += " " + strings.TrimSpace(string(cert))
		}
		send("Ubuntu " + response)
		wait("saved", func() bool { return len(s.recentFiles(c)) > 0 })
		file := s.recentFiles(c)[0]
		b, e := os.ReadFile(filepath.Join(s.fileHome(), str(file, "folder"), "test.txt"))
		if e != nil || string(b) != string(body(token)) {
			t.Fatal("wrong file")
		}
		t.Logf("Ubuntu saved %d bytes SHA256 %x", len(b), sha256.Sum256(b))
		if receive("Complete ") != token {
			t.Fatal("missing client confirmation")
		}
		if upgraded {
			info, e := apiTest(ctx, s, c, hostCall{Op: "access-info"})
			if e != nil || str(info, "clip") != "copy "+token {
				t.Fatal("clipboard delivery", e)
			}
			t.Log("LINK19 same peer clipboard received in preview only")
			if os.Getenv("AL_DUPLEX27") == "1" {
				checkBoth27(t, s, c, "client")
			}
		}
		if _, e = apiTest(ctx, s, c, hostCall{Op: "access-revoke", ID: g.id}); e != nil || s.allowed(g) {
			t.Fatal("failed to revoke")
		}
		send("Revoked " + token)
		t.Log("grant revoked")
	} else {
		token := random(12)
		send("Windows " + token)
		response, cert, ok := strings.Cut(receive("Ubuntu "), " ")
		if response != token || ok != checkScreen20() {
			t.Fatal("wrong challenge")
		}
		t.Log("bidirectional encrypted messages verified")
		if upgraded {
			s.access.local = &accessLocal{folder: t.TempDir()}
		}
		client := runAccess(t, s)
		challengePTY(t, client, s, c)
		time.Sleep(6 * time.Second)
		data := body(token)
		digest := pushTestFile(t, client, s, c, "test.txt", data)
		t.Logf("Windows received saved receipt %d bytes SHA256 %s", len(data), digest)
		if upgraded {
			call := func(q hostCall) Obj {
				time.Sleep(2 * time.Second)
				q.Op = "access-extra"
				var v Obj
				var e error
				if q.Scope == "status" {
					// The test supplies an unavailable isolated path, without probing a LAN.
					q.Binding = c.binding()
					tried := false
					v, e = s.exchange19(client, q, c, func(context.Context, accessPair, []byte) (net.Conn, error) {
						tried = true
						return nil, errRemoteOffline
					})
					if !tried {
						t.Fatal("private path not tried")
					}
					if e == nil && str(v, "route") == "relay" {
						t.Log("LINK19 injected private path outage, public fallback verified")
					}
				} else {
					v, e = apiTest(client, s, c, q)
				}
				if e != nil || str(v, "route") != "relay" {
					t.Fatal(q.Scope, e)
				}
				return v
			}
			expected := "files+terminal+share+clip"
			if os.Getenv("AL_WORKSPACE20") == "1" {
				expected += "+large+tabs"
				if os.Getenv("AL_WORKSPACE21") == "1" {
					expected += "+tree+manage"
					if os.Getenv("AL_DUPLEX27") == "1" {
						expected += "+folders"
					}
				}
				if checkScreen20() {
					expected += "+desktop"
				}
			}
			if str(call(hostCall{Scope: "status"}), "allowed") != expected {
				t.Fatal("wrong capability report")
			}
			t.Log("LINK19 verified remote capabilities")
			list := call(hostCall{Scope: "list"})["files"].([]accessFile)
			if len(list) != 1 || list[0].Name != "reply.txt" {
				t.Fatal("invalid share")
			}
			call(hostCall{Scope: "pull", Label: "reply.txt", After: list[0].Size})
			files := s.recentFiles(c)
			if len(files) != 1 {
				t.Fatal("file count")
			}
			reply, e := os.ReadFile(filepath.Join(s.fileHome(), str(files[0], "folder"), "reply.txt"))
			if e != nil || string(reply) != "return "+token {
				t.Fatal("download", e)
			}
			t.Log("LINK19 shared directory and reverse file via encrypted relay verified")

		}
		if os.Getenv("AL_WORKSPACE20") == "1" {
			if _, e := apiTest(client, s, c, hostCall{Op: "access-route", Label: "auto", Resource: "auto"}); e != nil {
				t.Fatal(e)
			}
			if os.Getenv("AL_GIB_PUBLIC20") == "1" {
				for probe := 0; probe < 4; probe++ {
					time.Sleep(3 * time.Second)
					v, e := apiTest(client, s, c, hostCall{Op: "access-quality21", Scope: "test"})
					if e == nil && v["route"] == "ice" {
						t.Log("LINK28 direct path verified before archive")
						break
					}
					if probe == 3 {
						send("Complete unavailable")
						t.Fatal("no direct path before archive")
					}
				}
			}
			getLarge20(t, s, c, client)
			cross21(t, client, s, c)
			if os.Getenv("AL_DUPLEX27") == "1" {
				time.Sleep(2200 * time.Millisecond)
				startBoth27(t, client, s, c)
				measure28(t, client, s, c)
				w, e := s.watchGet23(c)
				if e != nil {
					t.Fatal(e)
				}
				rows, e := s.list31(client, c, w, "Snapshot", false, func() bool { return s.recentAccess() })
				if e != nil || len(rows) != entries30 {
					t.Fatal("public scan", e, len(rows))
				}
				t.Logf("LINK31 Windows read %d Ubuntu entries over one directory channel", len(rows))
				large30(t, client, s, c, entries30)
			}
			if checkScreen20() {
				time.Sleep(2500 * time.Millisecond)
				if os.Getenv("AL_WORKSPACE23") == "1" {
					verifyScreen23(t, client, s, c, cert)
				} else {
					negotiateTestDesktop20(t, client, s, c, cert)
				}
			}
		}
		// The preview expires in five minutes. Exercise it after the potentially
		// slow GiB transfer rather than extending a user's clipboard lifetime.
		if upgraded {
			if e := s.runSync(client); e != nil {
				t.Fatal(e)
			}
			time.Sleep(2200 * time.Millisecond)
			if _, e := apiTest(client, s, c, hostCall{Op: "access-extra", Scope: "clip", Ref: enc.EncodeToString([]byte("copy " + token))}); e != nil {
				t.Fatal("clip", e)
			}
		}
		send("Complete " + token)
		if receive("Revoked ") != token {
			t.Fatal("missing revocation")
		}
		if _, e = apiTest(ctx, s, c, hostCall{Op: "access-open", Scope: "terminal"}); e == nil {
			t.Fatal("unauthorized reconnect")
		}
		t.Log("reconnect after revocation rejected")
	}
}
