package terminal

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

func example(t *testing.T) device {
	t.Helper()
	d, e := destination("desk", "fixture@127.0.0.1", 24022)
	if e != nil {
		t.Fatal(e)
	}
	d.Fingerprint = "SHA256:" + strings.Repeat("a", 43)
	return d
}

func store(t *testing.T) registry {
	t.Helper()
	base, e := filepath.EvalSymlinks(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	r, e := openRegistry(base)
	if e != nil {
		t.Fatal(e)
	}
	return r
}

func TestCLIHasNoCommandOrOptionPassThrough(t *testing.T) {
	for _, s := range []string{
		"open desk whoami", "exec desk", "open desk -L 1000:other:22", "open desk --minutes 121",
		"open desk --minutes 0", "open desk --minutes +1", "open desk --minutes 01", "open ../desk", "open desk;echo",
		"open -oProxyCommand=cmd", "open desk --minutes 1 --cmd foo", "list --host server", "history ../../a",
		"add desk -oProxyCommand=cmd", "add desk user@--invalid", "add desk x@y:z", "add desk x@y%a", "add desk x@1.2.3",
		"add desk x@host --port 0", "add desk x@host --port 65536", "add desk x@host --port 22 --port 22",
		"add desk x@host --key id_../x", "add desk x@host --key ~/.ssh/other", "add desk x@host --key id_file.pub",
		"add desk x@host --key id_a --key id_b", "add desk x@host --key id_a extra", "add desk x@host --config file",
		"add desk x@127.0.0.1 --minutes 1", "add desk x@0.0.0.0", "add desk x@[ff02::1]",
	} {
		if _, e := parse(strings.Fields(s)); e == nil {
			t.Errorf("accepted %s", s)
		}
	}
	for _, s := range []string{"add desk alice@192.0.2.5", "add desk dev@[2001:db8::1] --port 3022", "add desk alice@test.example --key id_desk --port 2200", "open desk", "open desk --minutes 120", "history", "history desk", "revoke desk", "list", "status desk"} {
		if _, e := parse(strings.Fields(s)); e != nil {
			t.Errorf("rejected %s", s)
		}
	}
}

func TestHostAndAccountBoundaries(t *testing.T) {
	for _, s := range []string{"eve@host\nfoo", "x@host\t-n", "x@host/../../file", "x@-oProxyJump", "-F@example.test", "x@y@z", "x@[fe80::1%a]", "x@host..example", "x@\x1b[2J"} {
		if _, e := destination("desk", s, 22); e == nil {
			t.Error("unsafe target")
		}
	}
	d, e := destination("desk", "owner@[2001:db8::1]", 2222)
	if e != nil || d.lookup() != "[2001:db8::1]:2222" || d.endpoint() != "owner@[2001:db8::1]:2222" {
		t.Fatal("IPv6 address not handled")
	}
}

func TestRequiresExactFreshConsent(t *testing.T) {
	d := example(t)
	for _, s := range []string{"", "DESK\n", "desk", "desk!\n", "desk \n", " desk\n", "\n", "yes\n", strings.Repeat("a", 72) + "\n"} {
		if ask(strings.NewReader(s), &bytes.Buffer{}, d, time.Minute) == nil {
			t.Error("unexpected consent")
		}
	}
	for _, s := range []string{"desk\n", "desk\r\n"} {
		var out bytes.Buffer
		if ask(strings.NewReader(s), &out, d, time.Minute) != nil || !strings.Contains(out.String(), d.Fingerprint) || !strings.Contains(out.String(), d.endpoint()) {
			t.Fatal("missing identity")
		}
	}
}

func TestOpenSSHArguments(t *testing.T) {
	d := example(t)
	args := arguments(d, hostPin{algorithm: "ssh-ed25519"}, "/local keys/id_lab")
	if args[len(args)-1] != d.Host || args[0] != "-F" || args[1] != "none" {
		t.Fatal("configuration or remote command")
	}
	for _, arg := range []string{"-t", "IdentityAgent=none", "IdentitiesOnly=yes", "/local keys/id_lab", "HostKeyAlgorithms=ssh-ed25519",
		"ClearAllForwardings=yes", "StrictHostKeyChecking=yes", "ForwardAgent=no", "BatchMode=yes", "KbdInteractiveAuthentication=no",
		"PasswordAuthentication=no", "UserKnownHostsFile=hostpin", "GlobalKnownHostsFile=none", "EnableEscapeCommandline=no",
		"PermitLocalCommand=no", "ProxyCommand=none", "ProxyJump=none", "KnownHostsCommand=none", "ControlPath=none", "RemoteCommand=none", "Tunnel=no"} {
		if !slices.Contains(args, arg) {
			t.Errorf("missing %q", arg)
		}
	}
}
func TestChildDoesNotInheritSecrets(t *testing.T) {
	t.Setenv("EXAMPLE_UNRELATED_TOKEN", "fixture-only")
	t.Setenv("SSH_ASKPASS", "example-helper")
	t.Setenv("GIT_SSH_COMMAND", "example-command")
	s := strings.Join(systemEnv(), "\n")
	if strings.Contains(s, "fixture-only") || strings.Contains(s, "example-") {
		t.Error("inherited unrelated environment")
	}
}

func testEntry(t *testing.T) string {
	t.Helper()
	pk, _, e := ed25519.GenerateKey(nil)
	if e != nil {
		t.Fatal(e)
	}
	data := binary.BigEndian.AppendUint32(nil, 11)
	data = append(data, []byte("ssh-ed25519")...)
	data = binary.BigEndian.AppendUint32(data, uint32(len(pk)))
	data = append(data, pk...)
	return "[127.0.0.1]:24022 ssh-ed25519 " + base64.StdEncoding.EncodeToString(data) + " local-test\n"
}
func TestHostKeySelection(t *testing.T) {
	a, b := testEntry(t), testEntry(t)
	for _, input := range []string{a, a + a, "# search\r\n" + a} {
		p, e := candidates([]byte(input))
		if e != nil || !pinOK.MatchString(p.fingerprint) || p.algorithm != "ssh-ed25519" || strings.Contains(p.line(), "local-test") {
			t.Error("valid host pin refused")
		}
	}
	for _, input := range []string{"", a + b, "@revoked " + a, "@cert-authority " + a, "# empty", "entry ssh-ed25519 junk", "entry ssh-ed25519 AAAA", strings.Replace(a, "ssh-ed25519", "ssh-rsa", 1)} {
		if _, e := candidates([]byte(input)); e == nil {
			t.Error("invalid or ambiguous host key accepted")
		}
	}
}

func TestConcurrentPairAndRevoke(t *testing.T) {
	r := store(t)
	d := example(t)
	var wg sync.WaitGroup
	result := make(chan error, 10)
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); result <- r.edit(d, "paired", id()) }()
	}
	wg.Wait()
	close(result)
	wins := 0
	for e := range result {
		if e == nil {
			wins++
		}
	}
	if wins != 1 || !r.active(d) {
		t.Fatalf("expected one binding, got %d", wins)
	}
	if r.edit(d, "revoked", id()) != nil || r.active(d) {
		t.Fatal("revocation not applied")
	}
	newer := d
	newer.Revision = id()
	if r.edit(newer, "paired", id()) != nil || r.active(d) || !r.active(newer) {
		t.Fatal("old consent can be reused")
	}
	if !errors.Is(r.edit(d, "confirmed", id()), errChanged) || !errors.Is(r.edit(d, "revoked", id()), errChanged) {
		t.Fatal("stale generation accepted")
	}
}

func TestExclusiveConnectionLock(t *testing.T) {
	r := store(t)
	f, e := r.lock("use-desk", false)
	if e != nil {
		t.Fatal(e)
	}
	if second, e := r.lock("use-desk", false); e == nil {
		second.Close()
		t.Fatal("duplicate lock")
	}
	f.Close()
	again, e := r.lock("use-desk", false)
	if e != nil {
		t.Fatal(e)
	}
	again.Close()
}

func TestStateRejectsUnexpectedInput(t *testing.T) {
	r := store(t)
	for _, s := range []string{"{}", "null", "{}{}", "{\"Version\":2,\"Devices\":{}}", "{\"Version\":1,\"Devices\":{},\"runner\":1}", "{\"Version\":1,\"Devices\":{\"desk\":{}}}"} {
		if e := os.WriteFile(filepath.Join(r.dir, "devices.json"), []byte(s), 0600); e != nil {
			t.Fatal(e)
		}
		if _, e := r.read(); e == nil {
			t.Error("malformed or unknown device record accepted")
		}
	}
}

func TestRecoveryDoesNotFollowLinks(t *testing.T) {
	r := store(t)
	other := t.TempDir()
	mark := filepath.Join(other, "hostpin")
	os.WriteFile(mark, []byte("keep"), 0600)
	link := filepath.Join(r.dir, "session-desk."+id())
	if e := os.Symlink(other, link); e != nil {
		if runtime.GOOS != "windows" {
			t.Fatal(e)
		}
		// A directory junction can exercise the same path check without
		// granting Developer Mode or a machine-wide symbolic-link privilege.
		exe := filepath.Join(systemPaths()[0], "WindowsPowerShell", "v1.0", "powershell.exe")
		cmd := exec.Command(exe, "-NoProfile", "-NonInteractive", "-Command",
			"$ErrorActionPreference='Stop'; New-Item -ItemType Junction -Path $env:LINK_TEST -Target $env:TARGET_TEST | Out-Null")
		cmd.Env = append(systemEnv(), "LINK_TEST="+link, "TARGET_TEST="+other)
		if e = cmd.Run(); e != nil {
			t.Fatal(e)
		}
	}
	defer os.Remove(link)
	target, e1 := os.Stat(mark)
	throughLink, e2 := os.Stat(filepath.Join(link, "hostpin"))
	if e1 != nil || e2 != nil || !os.SameFile(target, throughLink) {
		t.Fatal("test link not created")
	}
	if r.recoverPins(example(t)) == nil {
		t.Fatal("accepted a substituted directory")
	}
	if b, e := os.ReadFile(mark); e != nil || string(b) != "keep" {
		t.Fatal("changed unrelated file")
	}
}

func TestSessionSupervisor(t *testing.T) {
	if os.Getenv("AL_TERMINAL_TEST_CHILD") == "1" {
		time.Sleep(6 * time.Second)
		return
	}
	for _, mode := range []string{"expired", "interrupted", "disconnected", "denied"} {
		t.Run(mode, func(t *testing.T) {
			exe, e := os.Executable()
			if e != nil {
				t.Fatal(e)
			}
			cmd := exec.Command(exe, "-test.run=^TestSessionSupervisor$")
			cmd.Env = append(systemEnv(), "AL_TERMINAL_TEST_CHILD=1")
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			limit := 2 * time.Second
			if mode == "expired" {
				limit = 100 * time.Millisecond
			}
			if mode == "interrupted" {
				time.AfterFunc(100*time.Millisecond, cancel)
			}
			n := 0
			got, e := supervise(ctx, cmd, limit, func() bool { n++; return mode != "denied" && (n < 2 || mode != "disconnected") })
			if got != mode || e == nil {
				t.Fatal(fmt.Sprintf("expected %s, got %s", mode, got))
			}
			if mode == "denied" && cmd.Process != nil {
				t.Fatal("revoked before start")
			}
			if mode != "denied" && cmd.ProcessState == nil {
				t.Fatal("unreaped child")
			}
		})
	}
}
