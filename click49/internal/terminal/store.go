// Package terminal is the local, human-operated OpenSSH companion.
// There is deliberately no message handler, URI handler, or listening socket.
package terminal

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

const maxRecords = 200

var (
	errState   = errors.New("local device records unavailable, check the owner and private folder permissions")
	errBusy    = errors.New("another terminal is using this device")
	errUnknown = errors.New("device not paired, run list or add")
	errChanged = errors.New("binding changed or revoked, access stopped")
	aliasOK    = regexp.MustCompile("^[a-z][a-z0-9_-]{0,30}$")
	refOK      = regexp.MustCompile("^[a-f0-9]{32}$")
)

type device struct {
	Name        string
	User        string
	Host        string
	Port        int
	Fingerprint string
	Key         string
	Revision    string
	Added       int64
}

type event struct {
	Time int64
	Name string
	Kind string
	Ref  string
}
type catalog struct {
	Version int
	Devices map[string]device
	Events  []event
}
type registry struct{ dir string }

func id() string {
	var buf [16]byte
	_, _ = rand.Read(buf[:])
	return hex.EncodeToString(buf[:])
}

func alias(name string) bool {
	return aliasOK.MatchString(name) && !slices.Contains([]string{"con", "prn", "aux", "nul", "list", "open", "history", "revoke", "add", "help", "status"}, name)
}

func openRegistry(base string) (registry, error) {
	var out registry
	if !filepath.IsAbs(base) {
		return out, errState
	}
	root := filepath.Join(base, "AgentLink49", "terminal-v1")
	if err := os.MkdirAll(root, 0700); err != nil {
		return out, errState
	}
	real, err := filepath.EvalSymlinks(root)
	if err != nil || !samePath(root, real) || !privateFolder(root) {
		return out, errState
	}
	out.dir = root
	return out, nil
}

func (r registry) lock(name string, wait bool) (*os.File, error) {
	path := filepath.Join(r.dir, name+".lock")
	if fi, e := os.Lstat(path); e == nil && !fi.Mode().IsRegular() {
		return nil, errState
	}
	f, e := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if e != nil {
		return nil, errState
	}
	deadline := time.Now().Add(1500 * time.Millisecond)
	for {
		if lockFile(f) == nil {
			return f, nil
		}
		if !wait || time.Now().After(deadline) {
			f.Close()
			return nil, errBusy
		}
		time.Sleep(15 * time.Millisecond)
	}
}

func (r registry) read() (catalog, error) {
	c := catalog{Version: 1, Devices: map[string]device{}}
	path := filepath.Join(r.dir, "devices.json")
	st, e := os.Lstat(path)
	if errors.Is(e, os.ErrNotExist) {
		return c, nil
	}
	if e != nil || !st.Mode().IsRegular() || st.Size() > 512*1024 {
		return c, errState
	}
	f, e := os.Open(path)
	if e != nil {
		return c, errState
	}
	defer f.Close()
	dec := json.NewDecoder(io.LimitReader(f, 512*1024+1))
	dec.DisallowUnknownFields()
	var in catalog
	if dec.Decode(&in) != nil || dec.Decode(&struct{}{}) != io.EOF || in.Version != 1 || in.Devices == nil || len(in.Devices) > 256 || len(in.Events) > maxRecords {
		return c, errState
	}
	for k, d := range in.Devices {
		if !alias(k) || k != d.Name || !d.valid() {
			return c, errState
		}
	}
	for _, v := range in.Events {
		if !alias(v.Name) || !refOK.MatchString(v.Ref) || v.Time < 1 || !slices.Contains([]string{"paired", "revoked", "confirmed", "closed", "expired", "interrupted", "denied", "ssh_error", "canceled", "exited", "disconnected"}, v.Kind) {
			return c, errState
		}
	}
	return in, nil
}

func (r registry) save(c catalog) error {
	f, e := os.CreateTemp(r.dir, ".pending-")
	if e != nil {
		return errState
	}
	defer os.Remove(f.Name())
	e = json.NewEncoder(f).Encode(c)
	if e == nil {
		e = f.Sync()
	}
	if x := f.Close(); x != nil || e != nil {
		return errState
	}
	if os.Rename(f.Name(), filepath.Join(r.dir, "devices.json")) != nil {
		return errState
	}
	return nil
}

func (r registry) edit(d device, kind, ref string) error {
	f, e := r.lock("index", true)
	if e != nil {
		return e
	}
	defer f.Close()
	c, e := r.read()
	if e != nil {
		return e
	}
	current, exists := c.Devices[d.Name]
	switch kind {
	case "paired":
		if exists {
			return errors.New("already paired, revoke the old binding before changing it")
		}
		if len(c.Devices) >= 256 || !d.valid() {
			return errState
		}
		c.Devices[d.Name] = d
	case "revoked":
		if !exists || current != d {
			return errChanged
		}
		delete(c.Devices, d.Name)
	case "confirmed":
		if !exists || current != d {
			return errChanged
		}
	}
	c.Events = append(c.Events, event{time.Now().Unix(), d.Name, kind, ref})
	if len(c.Events) > maxRecords {
		c.Events = c.Events[len(c.Events)-maxRecords:]
	}
	return r.save(c)
}

func (r registry) get(name string) (device, error) {
	c, e := r.read()
	if e != nil {
		return device{}, e
	}
	d, ok := c.Devices[name]
	if !ok {
		return d, errUnknown
	}
	return d, nil
}
func (r registry) active(d device) bool {
	t, e := r.get(d.Name)
	return e == nil && d == t
}

func (r registry) show(history bool, only string) error {
	c, e := r.read()
	if e != nil {
		return e
	}
	if history {
		count := 0
		for _, v := range c.Events {
			if only == "" || only == v.Name {
				fmt.Printf("%s  %-15s  %-13s  %s\n", time.Unix(v.Time, 0).UTC().Format(time.RFC3339), v.Name, v.Kind, v.Ref[:12])
				count++
			}
		}
		if count == 0 {
			fmt.Println("No local events.")
		}
		return nil
	}
	if only != "" {
		if _, ok := c.Devices[only]; !ok {
			return errUnknown
		}
	}
	keys := make([]string, 0, len(c.Devices))
	for n := range c.Devices {
		keys = append(keys, n)
	}
	slices.Sort(keys)
	if len(keys) == 0 {
		fmt.Println("No paired devices. Use add after verifying the SSH host key locally.")
	}
	for _, k := range keys {
		if only != "" && only != k {
			continue
		}
		d := c.Devices[k]
		status := "paired"
		if f, er := r.lock("use-"+k, false); er == nil {
			f.Close()
		} else if errors.Is(er, errBusy) {
			status = "in use"
		} else {
			return er
		}
		fmt.Printf("%-15s  %-8s  %s  %s\n", d.Name, status, d.endpoint(), d.Fingerprint)
	}
	return nil
}

func systemEnv() []string {
	var keep []string
	for _, key := range []string{"HOME", "TERM", "COLORTERM", "LANG", "LC_CTYPE", "SSH_AUTH_SOCK", "USERPROFILE", "WINDIR", "SYSTEMROOT", "PROGRAMDATA", "TEMP", "TMP", "SYSTEMDRIVE"} {
		if v := os.Getenv(key); v != "" {
			keep = append(keep, key+"="+v)
		}
	}
	return append(keep, "SSH_ASKPASS_REQUIRE=never", "PATH="+strings.Join(systemPaths(), string(os.PathListSeparator)))
}
