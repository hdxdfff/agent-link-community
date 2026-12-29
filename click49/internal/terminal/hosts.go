package terminal

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
)

var (
	keyName     = regexp.MustCompile("^id_[a-zA-Z0-9][a-zA-Z0-9_-]{0,56}$")
	errIdentity = errors.New("the selected local key is missing or not private")
	userOK      = regexp.MustCompile("^[A-Za-z_][A-Za-z0-9._-]{0,63}$")
	labelOK     = regexp.MustCompile("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")
	pinOK       = regexp.MustCompile("^SHA256:[A-Za-z0-9+/]{43}$")
	errKey      = errors.New("no single trusted host key in your OpenSSH known_hosts, verify it independently before pairing")
	errPin      = errors.New("stored host identity no longer matches known_hosts, connection refused")
	errHost     = errors.New("expected user@hostname, user@IPv4 or user@[IPv6] and a port from 1 to 65535")
	errSSH      = errors.New("system OpenSSH client tools are required")
)

func hostName(s string) (string, error) {
	if s == "" || len(s) > 253 || strings.ContainsAny(s, "%/\\@*!?~") {
		return "", errHost
	}
	if a, e := netip.ParseAddr(s); e == nil {
		if a.Zone() != "" || a.IsUnspecified() || a.IsMulticast() {
			return "", errHost
		}
		return a.String(), nil
	}
	if strings.Trim(s, "0123456789.") == "" {
		return "", errHost
	}
	for _, label := range strings.Split(s, ".") {
		if !labelOK.MatchString(label) {
			return "", errHost
		}
	}
	return s, nil
}

func (d device) valid() bool {
	h, e := hostName(d.Host)
	return alias(d.Name) && userOK.MatchString(d.User) && e == nil && h == d.Host && d.Port > 0 && d.Port <= 65535 && pinOK.MatchString(d.Fingerprint) && refOK.MatchString(d.Revision) && d.Added > 0 && (d.Key == "" || keyName.MatchString(d.Key))
}

// Check names and owner metadata only. OpenSSH is solely responsible for key use.
func identityFile(d device) (string, error) {
	if d.Key == "" {
		return "", nil
	}
	home, e := os.UserHomeDir()
	if e != nil || !keyName.MatchString(d.Key) || !filepath.IsAbs(home) {
		return "", errIdentity
	}
	path := filepath.Join(home, ".ssh", d.Key)
	real, e := filepath.EvalSymlinks(path)
	if e != nil || !samePath(real, path) || strings.ContainsAny(path, "\r\n%") {
		return "", errIdentity
	}
	st, e := os.Lstat(path)
	if e != nil || !st.Mode().IsRegular() || !privateIdentity(path, st) {
		return "", errIdentity
	}
	return path, nil
}
func destination(name, addr string, port int) (device, error) {
	user, h, ok := strings.Cut(addr, "@")
	if !ok || !userOK.MatchString(user) || !alias(name) || port < 1 || port > 65535 {
		return device{}, errHost
	}
	if strings.HasPrefix(h, "[") && strings.HasSuffix(h, "]") && strings.Contains(h, ":") {
		h = h[1 : len(h)-1]
	}
	if strings.ToLower(h) != h {
		for _, c := range h {
			if c > 127 {
				return device{}, errHost
			}
		}
		h = strings.ToLower(h)
	}
	host, e := hostName(h)
	if e != nil {
		return device{}, e
	}
	return device{Name: name, User: user, Host: host, Port: port, Added: time.Now().Unix(), Revision: id()}, nil
}

func (d device) lookup() string {
	if d.Port == 22 {
		return d.Host
	}
	return fmt.Sprintf("[%s]:%d", d.Host, d.Port)
}
func (d device) endpoint() string {
	return d.User + "@" + net.JoinHostPort(d.Host, strconv.Itoa(d.Port))
}

type hostPin struct{ algorithm, key, fingerprint string }

func (p hostPin) line() string { return "agentlink-pinned " + p.key + "\n" }

// Use the system key parser and lookup, including hashed host names. Never
// fetch a key from an unverified network endpoint or trust a first sighting.
func candidates(data []byte) (hostPin, error) {
	ranks := map[string]int{"ssh-ed25519": 1, "ecdsa-sha2-nistp256": 2, "ecdsa-sha2-nistp384": 3, "ecdsa-sha2-nistp521": 4, "ssh-rsa": 5}
	best := 100
	var out hostPin
	seen := map[string]string{}
	for _, s := range strings.Split(string(data), "\n") {
		v := strings.Fields(s)
		if len(v) == 0 || strings.HasPrefix(v[0], "#") {
			continue
		}
		if strings.HasPrefix(v[0], "@") || len(v) < 3 {
			return hostPin{}, errKey
		}
		rank, ok := ranks[v[1]]
		if !ok {
			continue
		}
		b, e := base64.StdEncoding.Strict().DecodeString(v[2])
		size := len(v[1])
		if e != nil || len(b) < 4+size+4 || len(b) > 16384 || binary.BigEndian.Uint32(b) != uint32(size) || string(b[4:4+size]) != v[1] {
			return hostPin{}, errKey
		}
		if prev := seen[v[1]]; prev != "" && prev != v[2] {
			return hostPin{}, errKey
		}
		seen[v[1]] = v[2]
		if rank >= best {
			continue
		}
		alg := v[1]
		if alg == "ssh-rsa" {
			alg = "rsa-sha2-512,rsa-sha2-256"
		}
		hash := sha256.Sum256(b)
		out = hostPin{alg, v[1] + " " + v[2], "SHA256:" + base64.RawStdEncoding.EncodeToString(hash[:])}
		best = rank
	}
	if best == 100 {
		return hostPin{}, errKey
	}
	return out, nil
}

func keyTool(input []byte, args ...string) ([]byte, error) {
	name, err := tool("ssh-keygen")
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Env = systemEnv()
	if input != nil {
		cmd.Stdin = bytes.NewReader(input)
	}
	data, err := cmd.Output()
	if err != nil || len(data) > 256*1024 {
		return nil, errKey
	}
	return data, nil
}

func trusted(d device) (hostPin, error) {
	home, e := os.UserHomeDir()
	if e != nil || !filepath.IsAbs(home) {
		return hostPin{}, errKey
	}
	path := filepath.Join(home, ".ssh", "known_hosts")
	st, e := os.Lstat(path)
	if e != nil || !st.Mode().IsRegular() || st.Size() > 8<<20 || !safeHosts(path, st) {
		return hostPin{}, errKey
	}
	data, e := keyTool(nil, "-F", d.lookup(), "-f", path)
	if e != nil {
		return hostPin{}, e
	}
	pin, e := candidates(data)
	if e != nil {
		return hostPin{}, e
	}
	parsed, e := keyTool([]byte(pin.key+"\n"), "-l", "-E", "sha256", "-f", "-")
	f := strings.Fields(string(parsed))
	if e != nil || len(f) < 2 || f[1] != pin.fingerprint {
		return hostPin{}, errKey
	}
	if d.Fingerprint != "" && d.Fingerprint != pin.fingerprint {
		return hostPin{}, errPin
	}
	return pin, nil
}

func tool(name string) (string, error) {
	path := systemTool(name)
	st, e := os.Stat(path)
	if e != nil || !st.Mode().IsRegular() || !filepath.IsAbs(path) {
		return "", errSSH
	}
	return path, nil
}
