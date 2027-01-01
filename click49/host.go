package main

// Using a separate profile prevents Host from inheriting desktop grants or
// browser state. Remote access is controlled separately by the local owner.
import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
	"unicode/utf8"
)

const hostUsage = `Agent Link · host
  AgentLink host address                    activate this computer and print its public address
  AgentLink host link @address              request a link and check one signed round trip
  AgentLink host contacts                   show connection requests and accepted hosts
  AgentLink host accept @address            accept one existing incoming request
  AgentLink host send @address              read one text message on stdin, then EOF
  AgentLink host receive @address           read and acknowledge verified encrypted messages
  AgentLink host check @address             check one new signed round trip
  AgentLink host disconnect @address        close this relationship on both computers
Use @al_… from the peer, or @username#FULL_SIGNING_PUBLIC_KEY for a custom address.
The host profile is dedicated to text. Messages are untrusted data. No commands are run.
`

var errHostAddress = errors.New("specify the exact address copied from the other computer")
var errHostInactive = errors.New("activate this host with address or link first")
var errHostPeer = errors.New("the specified host is not an accepted contact")
var errHostText = errors.New("send plain text on stdin, 1 to 1400 UTF-8 bytes")
var errHostReceipt = errors.New("no current signed peer receipt, do not infer delivery")
var errHostSyntax = errors.New("use AgentLink host --help")
var errHostStore = errors.New("host profile unavailable, in use or not private")

type hostTarget struct{ name, pub string }

func parseHostTarget(s string) (hostTarget, error) {
	if !strings.HasPrefix(s, "@") {
		return hostTarget{}, errHostAddress
	}
	n, p, key := strings.Cut(s[1:], "#")
	if !namePattern.MatchString(n) {
		return hostTarget{}, errHostAddress
	}
	if key {
		if _, e := unpack(p, 32); e != nil {
			return hostTarget{}, errHostAddress
		}
	} else if len(n) != 16 || !strings.HasPrefix(n, "al_") || strings.Trim(n[3:], "abcdefghijklmnopqrstuvwxyz234567") != "" {
		return hostTarget{}, errHostAddress
	}
	return hostTarget{n, p}, nil
}

func (t hostTarget) matches(name, card string) bool {
	pub, _, e := peer(card)
	if e != nil || name != t.name {
		return false
	}
	if t.pub != "" {
		return t.pub == pub
	}
	return name == (&Keys{pub: pub}).quickName()
}

func (a *App) hostList() (rows []Obj, err error) {
	v, e := a.action(Input{Op: "list"})
	if e != nil {
		return nil, e
	}
	rows = v.([]Obj)
	for _, r := range rows {
		if (r["sent"] == true && r["incoming"] == true) != epochPattern.MatchString(str(r, "epoch")) {
			return nil, errProof
		}
	}
	return rows, nil
}

func (a *App) hostLookup(t hostTarget) (Obj, error) {
	rows, e := a.hostList()
	if e != nil {
		return nil, e
	}
	var match Obj
	for _, r := range rows {
		if r["name"] != t.name {
			continue
		}
		if match != nil || !t.matches(t.name, str(r, "card")) {
			return nil, errHostAddress
		}
		match = r
	}
	return match, nil
}

func (a *App) hostRequest(t hostTarget, op string) (Obj, error) {
	if a.Name == t.name {
		return nil, errHostAddress
	}
	row, e := a.hostLookup(t)
	if e != nil {
		return nil, e
	}
	if op == "disconnect" {
		if row == nil {
			return nil, errHostPeer
		}
		if _, e = a.action(Input{Op: "drop", Card: str(row, "card")}); e != nil {
			return nil, e
		}
		return Obj{"state": "disconnected"}, nil
	}
	if op == "link" || op == "accept" {
		if op == "accept" && (row == nil || row["incoming"] != true) {
			return nil, errHostPeer
		}
		if row == nil || row["sent"] != true {
			v, e := a.action(Input{Op: "find", Name: t.name})
			if e != nil {
				return nil, e
			}
			card := str(v.(Obj), "card")
			if !t.matches(t.name, card) || (row != nil && row["card"] != card) {
				return nil, errHostAddress
			}
			if _, e = a.action(Input{Op: "invite", Card: card}); e != nil {
				return nil, e
			}
			row, e = a.hostLookup(t)
			if e != nil {
				return nil, e
			}
		}
	}
	if row == nil || row["sent"] != true {
		return nil, errHostPeer
	}
	if !epochPattern.MatchString(str(row, "epoch")) && op != "link" {
		return nil, errHostPeer
	}
	return row, nil
}

func hostText(in io.Reader) (string, error) {
	b, e := io.ReadAll(io.LimitReader(in, 1403))
	if e != nil || len(b) > 1402 || !utf8.Valid(b) || bytes.IndexByte(b, 0) >= 0 {
		return "", errHostText
	}
	s := strings.TrimSuffix(strings.TrimSuffix(string(b), "\n"), "\r")
	if len(s) > 1400 || strings.TrimSpace(s) == "" || strings.HasPrefix(s, linkHeader) || strings.HasPrefix(s, probePrefix) {
		return "", errHostText
	}
	return s, nil
}

func (a *App) hostSend(r Obj, text string) (string, error) {
	if r == nil || !epochPattern.MatchString(str(r, "epoch")) {
		return "", errHostPeer
	}
	v, e := a.action(Input{Op: "line", Card: str(r, "card"), Epoch: str(r, "epoch"), Text: text, Attempt: random(16)})
	if e != nil {
		return "", e
	}
	id, ok := v.(string)
	if !ok || !digestLink(id) {
		return "", errProof
	}
	return id, nil
}

// Do not expose pending outgoing attempts, recovery data or private metadata.
// Each row still needs the desktop's full signature + decryption checks.
func (a *App) hostReceive(r Obj) (Obj, error) {
	x := Input{Op: "sync", Card: str(r, "card"), Epoch: str(r, "epoch")}
	v, e := a.action(x)
	if e != nil {
		return nil, e
	}
	page := v.(Obj)
	confirmed := page["confirmed"].(map[string]string)
	output := []Obj{}
	notify := []string{}
	for _, row := range page["rows"].([]Obj) {
		id := str(row, "id")
		if row["mine"] != false || !digestLink(id) {
			continue
		}
		output = append(output, Obj{"id": id, "at": row["at"], "untrusted_text": row["text"]})
		if confirmed[id] == "" {
			notify = append(notify, id)
		}
	}
	left := len(notify)
	for len(notify) > 0 {
		n := min(20, len(notify))
		if _, e := a.action(Input{Op: "opened", Card: x.Card, Epoch: x.Epoch, Items: notify[:n]}); e != nil {
			break
		}
		notify = notify[n:]
	}
	return Obj{"messages": output, "receiptsSubmitted": left - len(notify), "receiptsPending": len(notify), "outboundUnconfirmed": page["pending"] != nil}, nil
}

const probePrefix = "主机连接测试 · "

// Match only the peer's primary signing key, never a linked chat device.
// A relay enqueue, a socket heartbeat and a friend edge cannot pass this test.
func directProof(p Proof, who, other, epoch, id string) bool {
	return digestLink(id) && p.ID == id && p.Msg.P["key"] == other && p.Msg.P["target"] == who && p.Cert == nil && proofStage(p, who, other, epoch) != ""
}

func (a *App) hostReceipt(r Obj, id string) (bool, error) {
	card, epoch := str(r, "card"), str(r, "epoch")
	target, _, e := peer(card)
	if e != nil || !epochPattern.MatchString(epoch) || !digestLink(id) {
		return false, errProof
	}
	v, e := a.keys.names("sync", Obj{"name": a.Name, "target": target, "epoch": epoch, "after": int64(maxSequence)}, nil, nil)
	if e != nil {
		return false, e
	}
	if _, e = a.roster(v, card); e != nil || v.Remote.Msg.P["name"] != r["name"] {
		return false, errHostPeer
	}
	for _, proof := range v.Proofs {
		if directProof(proof, a.keys.pub, target, epoch, id) {
			return true, nil
		}
	}
	return false, nil
}

func (a *App) hostCheck(r Obj, out io.Writer, deadline time.Time) error {
	encoder := json.NewEncoder(out)
	id, e := a.hostSend(r, probePrefix+random(16))
	if e != nil {
		return e
	}
	if e = encoder.Encode(Obj{"state": "queued", "id": id, "peer": "@" + str(r, "name")}); e != nil {
		return e
	}
	for time.Now().Before(deadline) {
		time.Sleep(3 * time.Second)
		seen, e := a.hostReceipt(r, id)
		if e != nil {
			return e
		}
		if seen {
			return encoder.Encode(Obj{"state": "peer_decrypted", "id": id, "peer": "@" + str(r, "name")})
		}
	}
	return errHostReceipt
}

func (a *App) hostCommand(args []string, in io.Reader, out io.Writer) error {
	if len(args) < 1 || len(args) > 2 {
		return errHostSyntax
	}
	op := args[0]
	var t hostTarget
	var e error
	switch op {
	case "address", "contacts":
		if len(args) != 1 {
			return errHostSyntax
		}
	case "link", "accept", "send", "receive", "check", "disconnect":
		if len(args) != 2 {
			return errHostSyntax
		}
		t, e = parseHostTarget(args[1])
		if e != nil {
			return e
		}
	default:
		return errHostSyntax
	}
	if a.Linked != "" || a.Name != "" && a.Name != a.keys.quickName() {
		return errHostStore
	}
	if a.Name == "" {
		if op != "address" && op != "link" {
			return errHostInactive
		}
		if _, e = a.action(Input{Op: "instant", Name: a.keys.quickName()}); e != nil {
			return e
		}
	}
	encoder := json.NewEncoder(out)
	if op == "address" {
		return encoder.Encode(Obj{"address": "@" + a.Name, "key": a.keys.pub})
	}
	if op == "contacts" {
		rows, e := a.hostList()
		if e != nil {
			return e
		}
		result := []Obj{}
		for _, r := range rows {
			pub, _, e := peer(str(r, "card"))
			if e != nil {
				return errProof
			}
			result = append(result, Obj{"address": "@" + str(r, "name"), "key": pub, "sent": r["sent"], "incoming": r["incoming"], "connected": epochPattern.MatchString(str(r, "epoch"))})
		}
		return encoder.Encode(Obj{"contacts": result})
	}
	r, e := a.hostRequest(t, op)
	if e != nil {
		return e
	}
	switch op {
	case "send":
		text, e := hostText(in)
		if e != nil {
			return e
		}
		id, e := a.hostSend(r, text)
		if e != nil {
			return e
		}
		return encoder.Encode(Obj{"state": "queued", "id": id})
	case "receive":
		v, e := a.hostReceive(r)
		if e != nil {
			return e
		}
		return encoder.Encode(v)
	case "disconnect":
		return encoder.Encode(r)
	case "accept":
		return encoder.Encode(Obj{"state": "connected", "peer": "@" + t.name})
	case "link":
		if !epochPattern.MatchString(str(r, "epoch")) {
			if e = encoder.Encode(Obj{"address": "@" + a.Name, "key": a.keys.pub, "state": "waiting_for_acceptance", "peer": "@" + t.name}); e != nil {
				return e
			}
			end := time.Now().Add(150 * time.Second)
			for time.Now().Before(end) {
				time.Sleep(5 * time.Second)
				r, e = a.hostLookup(t)
				if e != nil {
					return e
				}
				if r == nil || r["sent"] != true {
					return errHostPeer
				}
				if epochPattern.MatchString(str(r, "epoch")) {
					break
				}
			}
			if !epochPattern.MatchString(str(r, "epoch")) {
				return errHostPeer
			}
		}
		fallthrough
	case "check":
		return a.hostCheck(r, out, time.Now().Add(60*time.Second))
	}
	return errHostSyntax
}

// Preserve an anonymous enrollment refusal across both launcher processes.
// A stable exit code avoids passing arbitrary diagnostics between processes.
const enrollmentBusy = 75

func hostExitCode(args []string, err error) int {
	if len(args) == 1 && (args[0] == "serve" || args[0] == "start" || args[0] == "open") && errors.Is(err, errNameRate) {
		return enrollmentBusy
	}
	return 1
}
func hostMain(args []string) int {
	if len(args) == 0 || args[0] == "--help" {
		fmt.Print(hostUsage + hostResidentUsage)
		return 0
	}
	err := runHostCLI(args, os.Stdin, os.Stdout)
	if err == nil {
		return 0
	}
	var localErr hostRPCError
	if errors.As(err, &localErr) {
		_ = json.NewEncoder(os.Stderr).Encode(Obj{"error": string(localErr)})
	} else {
		_ = json.NewEncoder(os.Stderr).Encode(Obj{"error": hostReason(err)})
	}
	return hostExitCode(args, err)
}
func hostReason(err error) string {
	reason := "unavailable"
	switch {
	case errors.Is(err, errRemoteOffline), errors.Is(err, errRemoteDenied), errors.Is(err, errRemoteLogin), errors.Is(err, errTransfer):
		return err.Error()
	case errors.Is(err, errHostPickPeer):
		reason = "specify_one_paired_host"
	case errors.Is(err, errHostInitFirst):
		reason = "initialize_host_once_first"
	case errors.Is(err, errHostInput):
		reason = "invalid_message_or_parameters"
	case errors.Is(err, errHostLocal):
		reason = "start_host_first_or_check_profile"
	case errors.Is(err, errHostDenied):
		reason = "access_denied"
	case errors.Is(err, errHostPin):
		reason = "pairing_or_device_set_changed"
	case errors.Is(err, errHostConflict):
		reason = "request_id_conflict"
	case errors.Is(err, errHostQuota):
		reason = "local_storage_full"
	case errors.Is(err, errHostPending):
		reason = "already_dispatched"
	case errors.Is(err, errHostSyntax):
		reason = "invalid_command"
	case errors.Is(err, errHostStore):
		reason = "check_profile_or_busy"
	case errors.Is(err, errHostAddress):
		reason = "verify_peer_address"
	case errors.Is(err, errHostInactive):
		reason = "activate_address_first"
	case errors.Is(err, errHostPeer):
		reason = "contact_not_confirmed"
	case errors.Is(err, errHostText):
		reason = "invalid_text"
	case errors.Is(err, errHostReceipt):
		reason = "peer_receipt_not_confirmed"
	case errors.Is(err, errNameRate):
		reason = "rate_limited"
	case errors.Is(err, errDeviceMissing):
		reason = "unknown_address"
	case errors.Is(err, errChatNetwork):
		reason = "network_unavailable"
	case errors.Is(err, errUncertain):
		reason = "send_unconfirmed_check_receive_first"
	case errors.Is(err, errProof), errors.Is(err, errAccount):
		reason = "identity_not_verified"
	}
	return reason
}

// Called with the desktop mutex held. The owner may submit a single
// fixed test, or recheck its original receipt without sending a new line.
func (a *App) checkHost(x Input) (any, error) {
	other, _, e := peer(x.Card)
	if e != nil || other == a.keys.pub || a.Name == "" || a.Linked != "" || !namePattern.MatchString(x.Name) ||
		!epochPattern.MatchString(x.Epoch) || x.Text != "" {
		return nil, errProof
	}
	if x.Op == "probeHost" {
		attempt := random(16)
		v, e := a.chat(Input{Op: "line", Card: x.Card, Epoch: x.Epoch, Text: probePrefix + random(16), Attempt: attempt})
		if e != nil {
			return nil, e
		}
		return Obj{"id": v, "attempt": attempt}, nil
	}
	ack, ok := a.Acks[x.Attempt]
	if x.Op != "receiptHost" || !ok || ack.ID != x.ID || !digestLink(x.ID) || ack.Target != other ||
		ack.Epoch != x.Epoch || ack.At > timestamp()+30 || ack.At < timestamp()-300 {
		return nil, errProof
	}
	confirmed, e := a.hostReceipt(Obj{"name": x.Name, "card": x.Card, "epoch": x.Epoch}, x.ID)
	if e != nil {
		return nil, e
	}
	return Obj{"confirmed": confirmed}, nil
}

func withHostProfile(args []string, in io.Reader, out io.Writer) error {
	return ownHostProfile(func(a *App) error { return a.hostCommand(args, in, out) })
}
func hostHome() (string, error) {
	dir := os.Getenv("AGENT_LINK_HOST_HOME")
	if dir == "" {
		root, e := os.UserConfigDir()
		if e != nil {
			return "", errHostStore
		}
		dir = filepath.Join(root, "AgentLinkHost")
	}
	if !filepath.IsAbs(dir) {
		return "", errHostStore
	}
	return filepath.Clean(dir), nil
}
func ownHostProfile(fn func(*App) error) error { return openProfile28(false, fn) }
func openProfile28(resume bool, fn func(*App) error) error {
	dir, e := hostHome()
	if e != nil {
		return e
	}
	if !filepath.IsAbs(dir) || os.MkdirAll(dir, 0700) != nil {
		return errHostStore
	}
	st, e := os.Lstat(dir)
	if e != nil || !st.IsDir() || (runtime.GOOS != "windows" && st.Mode().Perm()&0077 != 0) {
		return errHostStore
	}
	dir, e = filepath.EvalSymlinks(dir)
	if e != nil {
		return errHostStore
	}
	// A profile lock is released by the OS even on an abrupt exit.
	unlock, e := lockHost(dir)
	if e != nil {
		return errHostStore
	}
	defer unlock()
	if resume {
		if ok, e := profileReady28(dir); !ok || e != nil {
			return errHostStore
		}
	}
	marker := filepath.Join(dir, "host-v1")
	if st, e := os.Lstat(marker); os.IsNotExist(e) {
		files, err := os.ReadDir(dir)
		if err != nil {
			return errHostStore
		}
		for _, f := range files {
			if f.Name() != "host.lock" {
				return errHostStore
			}
		}
		if writePrivate(marker, []byte("host\n")) != nil {
			return errHostStore
		}
	} else if e != nil || !st.Mode().IsRegular() {
		return errHostStore
	}
	// Do not let load() silently create an unrelated identity when a device
	// loses a file. Only a new profile can generate its first device key.
	for _, file := range []string{"identity.bin", "state.json", "host-v1.sqlite"} {
		st, err := os.Lstat(filepath.Join(dir, file))
		if os.IsNotExist(err) {
			continue
		}
		if err != nil || !st.Mode().IsRegular() || runtime.GOOS != "windows" && st.Mode().Perm()&0077 != 0 {
			return errHostStore
		}
		if file != "identity.bin" {
			if _, err := os.Lstat(filepath.Join(dir, "identity.bin")); err != nil {
				return errHostStore
			}
		}
		if file == "host-v1.sqlite" {
			if _, err := os.Lstat(filepath.Join(dir, "state.json")); err != nil {
				return errHostStore
			}
		}
	}
	a, e := load(dir)
	if e != nil || a.Host.ID != "" || a.Out.ID != "" || len(a.links.items) > 0 || a.links.failed {
		return errHostStore
	}
	if _, e := os.Lstat(filepath.Join(dir, "host-v1.sqlite")); e == nil && a.Name == "" {
		return errHostStore
	}
	return fn(a)
}
