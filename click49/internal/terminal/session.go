package terminal

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

var (
	errTTY         = errors.New("open needs a local interactive terminal, redirected streams are refused")
	errCanceled    = errors.New("canceled, no SSH connection was started")
	errExpired     = errors.New("session time reached, the local SSH client stopped")
	errInterrupted = errors.New("local terminal stopped")
	errExit        = errors.New("SSH exited unsuccessfully, check connectivity, your local key and the verified host identity")
	errAudit       = errors.New("session stopped, cannot save local event")
)

func arguments(d device, p hostPin, identity string) []string {
	// No shell, no untrusted config or destinations, no command after the host.
	args := []string{"-F", "none", "-t", "-a", "-x", "-e", "none"}
	for _, setting := range []string{
		"BatchMode=yes", "NumberOfPasswordPrompts=0", "PasswordAuthentication=no",
		"KbdInteractiveAuthentication=no", "PreferredAuthentications=publickey",
		"PubkeyAuthentication=yes", "HostbasedAuthentication=no",
		"ControlMaster=no", "ControlPath=none", "ControlPersist=no",
		"ForwardAgent=no", "ForwardX11=no", "ClearAllForwardings=yes", "Tunnel=no",
		"PermitLocalCommand=no", "EnableEscapeCommandline=no", "RemoteCommand=none",
		"ProxyCommand=none", "ProxyJump=none", "CanonicalizeHostname=no",
		"StrictHostKeyChecking=yes", "VerifyHostKeyDNS=no", "CheckHostIP=no",
		"HostKeyAlias=agentlink-pinned", "UserKnownHostsFile=hostpin", "GlobalKnownHostsFile=none",
		"HostKeyAlgorithms=" + p.algorithm, "UpdateHostKeys=no", "KnownHostsCommand=none",
		"ConnectTimeout=10", "ConnectionAttempts=1", "ServerAliveInterval=15", "ServerAliveCountMax=2",
	} {
		args = append(args, "-o", setting)
	}
	if identity != "" {
		args = append(args, "-o", "IdentitiesOnly=yes", "-o", "IdentityAgent=none", "-i", identity)
	}
	return append(args, "-p", strconv.Itoa(d.Port), "-l", d.User, d.Host)
}

func ask(in io.Reader, out io.Writer, d device, limit time.Duration) error {
	fmt.Fprintf(out, "\nAgent Link    %s\n  %s\n  %s\n\n", d.Name, d.endpoint(), d.Fingerprint)
	fmt.Fprintf(out, "Full interactive access as %s for up to %d minutes.\n", d.User, int(limit/time.Minute))
	fmt.Fprintf(out, "To disconnect from another console run agentlink-terminal revoke %s\n", d.Name)
	fmt.Fprintf(out, "Type %s to connect once, or press Enter to cancel > ", d.Name)
	line, e := bufio.NewReader(io.LimitReader(in, 65)).ReadString('\n')
	if e != nil || strings.TrimSuffix(strings.TrimSuffix(line, "\n"), "\r") != d.Name {
		return errCanceled
	}
	return nil
}

func supervise(ctx context.Context, cmd *exec.Cmd, limit time.Duration, valid func() bool) (string, error) {
	if limit <= 0 || !valid() {
		return "denied", errChanged
	}
	stop, err := begin(cmd)
	if err != nil {
		return "ssh_error", errExit
	}
	defer stop()
	done := make(chan error, 1)
	go func() { done <- cmd.Wait() }()
	revoke := time.NewTicker(200 * time.Millisecond)
	defer revoke.Stop()
	expired := time.NewTimer(limit)
	defer expired.Stop()
	for {
		var kind string
		select {
		case e := <-done:
			if e == nil {
				return "closed", nil
			}
			if cmd.ProcessState != nil && cmd.ProcessState.ExitCode() != 255 {
				return "exited", errExit
			}
			return "ssh_error", errExit
		case <-revoke.C:
			if valid() {
				continue
			}
			kind, err = "disconnected", errChanged
		case <-ctx.Done():
			kind, err = "interrupted", errInterrupted
		case <-expired.C:
			kind, err = "expired", errExpired
		}
		// Only this direct child, never a PID from a file or a remote command.
		_ = cmd.Process.Kill()
		<-done
		return kind, err
	}
}

// A hard kill can leave the pinned public host key behind. Only reap directories
// for this alias after acquiring its kernel session lock. Never follow a link,
// descend recursively or remove a file outside a recognized session.
func (r registry) recoverPins(d device) error {
	entries, err := os.ReadDir(r.dir)
	if err != nil {
		return errState
	}
	prefix := "session-" + d.Name + "."
	for _, entry := range entries {
		ref, matched := strings.CutPrefix(entry.Name(), prefix)
		if !matched || !refOK.MatchString(ref) {
			continue
		}
		dir := filepath.Join(r.dir, entry.Name())
		real, e := filepath.EvalSymlinks(dir)
		if e != nil || !entry.IsDir() || !samePath(dir, real) || !privateFolder(dir) {
			return errState
		}
		parts, e := os.ReadDir(dir)
		if e != nil || len(parts) > 1 {
			return errState
		}
		if len(parts) == 1 {
			file := parts[0]
			if file.Name() != "hostpin" || !file.Type().IsRegular() {
				return errState
			}
			if os.Remove(filepath.Join(dir, "hostpin")) != nil {
				return errState
			}
		}
		if os.Remove(dir) != nil {
			return errState
		}
		c, e := r.read()
		if e != nil {
			return e
		}
		for i := len(c.Events) - 1; i >= 0; i-- {
			v := c.Events[i]
			if v.Name != d.Name || v.Ref != ref {
				continue
			}
			if v.Kind == "confirmed" {
				if e = r.edit(d, "interrupted", ref); e != nil {
					return e
				}
			}
			break
		}
	}
	return nil
}

func (r registry) connect(d device, minutes int) error {
	if !d.valid() || minutes < 1 || minutes > 120 {
		return errChanged
	}
	restore, ok := localConsole()
	if !ok {
		return errTTY
	}
	defer restore()
	lock, err := r.lock("use-"+d.Name, false)
	if err != nil {
		return err
	}
	defer lock.Close()
	if err = r.recoverPins(d); err != nil {
		return err
	}
	exe, err := tool("ssh")
	if err != nil {
		return err
	}
	ref := id()
	log := func(kind string, e error) error {
		if r.edit(d, kind, ref) != nil {
			return errAudit
		}
		return e
	}
	pin, err := trusted(d)
	if err != nil {
		return log("denied", err)
	}
	if !r.active(d) {
		return log("denied", errChanged)
	}
	limit := time.Duration(minutes) * time.Minute
	if err = ask(os.Stdin, os.Stdout, d, limit); err != nil {
		return log("canceled", err)
	}
	if again, e := trusted(d); e != nil || again != pin {
		return log("denied", errPin)
	}
	identity, e := identityFile(d)
	if e != nil {
		return log("denied", e)
	}
	dir := filepath.Join(r.dir, "session-"+d.Name+"."+ref)
	if os.Mkdir(dir, 0700) != nil {
		return errState
	}
	defer os.Remove(dir)
	keyfile := filepath.Join(dir, "hostpin")
	if os.WriteFile(keyfile, []byte(pin.line()), 0600) != nil {
		return errState
	}
	defer os.Remove(keyfile)
	if err = r.edit(d, "confirmed", ref); err != nil {
		return err
	}
	child := exec.Command(exe, arguments(d, pin, identity)...)
	child.Dir, child.Env = dir, systemEnv()
	child.Stdin, child.Stdout, child.Stderr = os.Stdin, os.Stdout, os.Stderr
	ctx, cancel := signal.NotifyContext(context.Background(), interrupts()...)
	defer cancel()
	fmt.Printf("Opening %s   Session %s\n", d.Name, ref[:12])
	kind, err := supervise(ctx, child, limit, func() bool { return r.active(d) })
	restore()
	if err == nil {
		fmt.Printf("\nSSH closed   Session %s\n", ref[:12])
	}
	return log(kind, err)
}
