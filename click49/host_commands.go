package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const hostResidentUsage = `
Agent Link Host for Workspace 2.3  ·  no interactive sign-in
  agentlink-host open                         open this computer's inbox
  agentlink-host once init                    activate a profile without a background service
  agentlink-host once sync [@address]         one HTTPS exchange, then exit
  agentlink-host once COMMAND ...             no listener; send/post only queue until once sync
  agentlink-host start | serve | stop         start in background, foreground, stop
  agentlink-host status | list | sync         offline status, contacts, signed pull
  agentlink-host pair @address                invite one host (does not accept)
  agentlink-host rename @address [label]      local display name; omit to clear
  agentlink-host accept @address              confirm one independently checked host
  agentlink-host reject | disconnect | block | unblock @address
  agentlink-host send @address [text]         queue UTF-8 text or read from stdin
  agentlink-host post @address [request_id]   one Host/1 JSON message on stdin
  agentlink-host inbox | history [@address] [after_cursor]
  agentlink-host delivery | cancel ID         inspect or cancel a local message
  agentlink-host test @address [seconds]      send one test line and await a signed receipt
  agentlink-host grants | audit
  agentlink-host allow @address app.scope uses minutes [capability resource]
  agentlink-host revoke GRANT_ID
  agentlink-host rpc                          one scoped program request on stdin
  agentlink-host --help
Use AgentLink host in place of agentlink-host in the desktop distribution.
Host stores data separately from the legacy desktop. Use another profile for
older one-shot commands. Starting does not install a service or a login item.
`

func (s *hostService) manage(op string, t hostTarget, binding string) (Obj, error) {
	if op == "disconnect" || op == "block" || op == "reject" {
		return s.retire(op, t, binding)
	}
	s.netMu.Lock()
	defer s.netMu.Unlock()
	if t.name == s.app.Name {
		return nil, errHostAddress
	}
	prev, e := contact(s.db, t.name)
	if e != nil && !errors.Is(e, sql.ErrNoRows) {
		return nil, e
	}
	if prev.Name != "" && !t.matches(prev.Name, prev.Card) {
		return nil, errHostAddress
	}
	if binding != "" && (prev.Name == "" || prev.binding() != binding) {
		return nil, errHostPin
	}
	if op == "unblock" {
		if prev.State != "blocked" {
			return nil, errHostDenied
		}
		e = s.transaction(func(tx *sql.Tx) error {
			if _, e := tx.Exec("DELETE FROM peers WHERE name=? AND state='blocked'", t.name); e != nil {
				return e
			}
			return hostAudit(tx, "unblocked", t.name, "")
		})
		return Obj{"state": "unblocked"}, e
	}
	if prev.RemovalPending || prev.State == "blocked" && op != "block" {
		return nil, errHostDenied
	}
	row, e := s.app.hostLookup(t)
	if e != nil {
		return nil, e
	}
	if op == "pair" && row != nil && row["incoming"] == true && row["sent"] != true {
		return nil, errHostDenied
	}
	if op == "pair" && row != nil && row["sent"] == true && prev.State != "connected" && prev.State != "outgoing" && row["incoming"] == true {
		return nil, errHostPin
	}
	if op == "accept" && (row == nil || row["incoming"] != true) {
		return nil, errHostPeer
	}
	if op == "accept" && prev.State != "incoming" && prev.State != "verify" && prev.State != "connected" && prev.Name != "" {
		return nil, errHostPin
	}
	// Re-check the full address before sending an invitation. Do not turn a
	// newly arrived incoming request into an implicit acceptance by polling.
	if row == nil || row["sent"] != true {
		found, e := s.app.action(Input{Op: "find", Name: t.name})
		if e != nil {
			return nil, e
		}
		card := str(found.(Obj), "card")
		if !t.matches(t.name, card) || row != nil && row["card"] != card {
			return nil, errHostAddress
		}
		if _, e = s.app.action(Input{Op: "invite", Card: card}); e != nil {
			return nil, e
		}
		row, e = s.app.hostLookup(t)
		if e != nil {
			return nil, e
		}
	}
	if row == nil || row["sent"] != true {
		return nil, errHostPeer
	}
	c := contactRow(row)
	if e = s.transaction(func(tx *sql.Tx) error {
		if prev.Name != "" {
			now, e := contact(tx, prev.Name)
			if e != nil || now.binding() != prev.binding() {
				return errHostPin
			}
		}
		return s.pin(tx, c, true)
	}); e != nil {
		return nil, e
	}
	s.trigger()
	return Obj{"state": c.State, "peer": "@" + c.Name}, nil
}

// A local stop takes effect even while a pull is waiting on the network.
// Only the already admitted delivery can finish. The independent remote drop
// must still refer to the same peer and never to a newly accepted invitation.
func (s *hostService) retire(op string, t hostTarget, binding string) (Obj, error) {
	state := map[string]string{"disconnect": "closed", "block": "blocked", "reject": "rejected"}[op]
	var old hostContact
	s.gate.Lock()
	e := s.transaction(func(tx *sql.Tx) error {
		var e error
		old, e = contact(tx, t.name)
		if e != nil {
			return errHostPeer
		}
		if !t.matches(old.Name, old.Card) || binding != "" && binding != old.binding() {
			return errHostPin
		}
		if old.State == "blocked" && op != "block" || op == "reject" && old.State != "incoming" && old.State != "rejected" {
			return errHostDenied
		}
		return retirePeer(tx, t.name, state)
	})
	s.gate.Unlock()
	if e != nil {
		return nil, e
	}
	out := Obj{"state": state, "peer": "@" + t.name, "relay_removed": false}
	s.netMu.Lock()
	defer s.netMu.Unlock()
	now, e := contact(s.db, t.name)
	if e != nil || now.State != state || now.Card != old.Card {
		return out, nil
	}
	if !now.RemovalPending {
		out["relay_removed"] = true
		return out, nil
	}
	row, e := s.app.hostLookup(t)
	if e != nil {
		return out, nil
	}
	if row != nil {
		if str(row, "card") != old.Card || old.Epoch != "" && str(row, "epoch") != old.Epoch ||
			op == "reject" && (row["incoming"] != true || row["sent"] == true) {
			return out, nil
		}
		if _, e = s.app.action(Input{Op: "drop", Card: old.Card}); e != nil {
			return out, nil
		}
	}
	out["relay_removed"] = true
	e = s.transaction(func(tx *sql.Tx) error {
		return confirmHostRemoval(tx, t.name, state)
	})
	return out, e
}

func (s *hostService) listForProgram(program string) (Obj, error) {
	peers, e := s.contacts()
	if e != nil {
		return nil, e
	}
	list := []hostListing{}
	for _, c := range peers {
		row := hostListing{hostContact: c}
		if program != "" {
			if c.State != "connected" {
				continue
			}
			rows, e := s.db.Query("SELECT DISTINCT scope FROM leases WHERE peer=? AND epoch=? AND substr(scope,1,?)=? AND revoked=0 AND remaining>0 AND expires>? ORDER BY scope", c.Name, c.Epoch, len(program)+1, program+".", timestamp())
			if e != nil {
				return nil, e
			}
			for rows.Next() {
				var label string
				if e = rows.Scan(&label); e != nil {
					rows.Close()
					return nil, e
				}
				row.Permissions = append(row.Permissions, strings.TrimPrefix(label, program+"."))
			}
			rows.Close()
			if e = rows.Err(); e != nil {
				return nil, e
			}
			if len(row.Permissions) == 0 {
				continue
			}
		}
		if program == "" && c.State == "connected" {
			row.Alias, _, e = s.preference(s.db, c)
			if e != nil {
				return nil, e
			}
		}
		list = append(list, row)
	}
	return Obj{"contacts": list}, nil
}

func (s *hostService) dispatch(ctx context.Context, c hostCall) (Obj, error) {
	if c.Program != "" {
		if !hostLabel.MatchString(c.Program) || strings.Contains(c.Program, ".") {
			return nil, errHostDenied
		}
		switch c.Op {
		case "list", "post", "inbox", "delivery":
		default:
			return nil, errHostDenied
		}
	}
	var t hostTarget
	var e error
	if c.Peer != "" {
		t, e = parseHostTarget(c.Peer)
		if e != nil {
			return nil, e
		}
	}
	switch c.Op {
	case "invite25":
		return s.invite25(ctx, c)
	case "discover20":
		return s.discover20(ctx, c)
	case "access-watch23", "access-quality21", "access-parked21", "access-tree21", "access-desktop20", "access-park20", "access-files20", "access-route", "access-extra", "access-grant", "access-revoke", "access-info", "access-open", "access-io", "access-close":
		return s.accessCall(ctx, c, t)
	case "panel":
		return s.snapshot(t, c.After, c.Binding)
	case "rename", "seen":
		return s.setPreference(c, t)
	case "status", "address":
		return s.status()
	case "list", "contacts":
		return s.listForProgram(c.Program)
	case "stop":
		return Obj{"stopping": true}, nil
	case "sync":
		if e = s.runSync(ctx); e != nil {
			return nil, e
		}
		return s.status()
	case "post", "pair", "accept", "reject", "block", "unblock", "disconnect", "allow":
		if t.name == "" {
			return nil, errHostAddress
		}
		switch c.Op {
		case "post":
			return s.postLocal(c, t)
		case "allow":
			return s.approveLocal(c, t)
		default:
			return s.manage(c.Op, t, c.Binding)
		}
	case "inbox", "history", "delivery":
		return s.readLocal(c, t)
	case "revoke":
		return s.revokeLocal(c.ID)
	case "grants":
		return s.listLeases()
	case "audit":
		return s.auditLog()
	case "cancel":
		if !digestLink(c.ID) {
			return nil, errHostInput
		}
		s.gate.Lock()
		defer s.gate.Unlock()
		e = s.transaction(func(tx *sql.Tx) error {
			var name string
			if e := tx.QueryRow("UPDATE messages SET stage='cancelled',changed=? WHERE local_id=? AND stage='local_pending' AND wire_id IS NULL AND dir='out' RETURNING peer", timestamp(), c.ID).Scan(&name); e != nil {
				return errHostPending
			}
			return hostAudit(tx, "cancelled", name, c.ID)
		})
		return Obj{"cancelled": c.ID}, e
	}
	return nil, errHostSyntax
}

func readHostInput(in io.Reader) ([]byte, error) {
	b, e := io.ReadAll(io.LimitReader(in, 8193))
	if e != nil || len(b) > 8192 {
		return nil, errHostInput
	}
	return b, nil
}

func parseHostCall(args []string, in io.Reader) (hostCall, error) {
	c := hostCall{}
	if len(args) == 0 {
		return c, errHostSyntax
	}
	c.Op = args[0]
	args = args[1:]
	switch c.Op {
	case "rename":
		if len(args) < 1 || len(args) > 2 {
			return c, errHostSyntax
		}
		c.Peer = args[0]
		if len(args) == 2 {
			c.Label = args[1]
		}
	case "list", "sync", "address", "status", "stop", "contacts", "grants", "audit":
		if len(args) != 0 {
			return c, errHostSyntax
		}
	case "pair", "accept", "reject", "block", "unblock", "disconnect":
		if len(args) != 1 {
			return c, errHostSyntax
		}
		c.Peer = args[0]
	case "revoke", "cancel", "delivery":
		if len(args) != 1 {
			return c, errHostSyntax
		}
		c.ID = args[0]
	case "allow":
		if len(args) != 4 && len(args) != 6 {
			return c, errHostSyntax
		}
		c.Peer = args[0]
		c.Scope = args[1]
		var e error
		if c.Count, e = strconv.Atoi(args[2]); e != nil {
			return c, errHostSyntax
		}
		if c.Minutes, e = strconv.Atoi(args[3]); e != nil {
			return c, errHostSyntax
		}
		if len(args) == 6 {
			c.Capability = args[4]
			c.Resource = args[5]
		}
	case "inbox", "history":
		if len(args) > 0 && strings.HasPrefix(args[0], "@") {
			c.Peer = args[0]
			args = args[1:]
		}
		if len(args) > 1 {
			return c, errHostSyntax
		}
		if len(args) == 1 {
			n, e := strconv.ParseInt(args[0], 10, 64)
			if e != nil {
				return c, errHostSyntax
			}
			c.After = n
		}
	case "post", "send":
		if len(args) != 1 && len(args) != 2 {
			return c, errHostSyntax
		}
		c.Peer = args[0]
		if c.Op == "send" {
			if len(args) == 2 {
				in = strings.NewReader(args[1])
			}
			msg, e := hostText(in)
			if e != nil {
				return c, e
			}
			c.Op = "post"
			c.Packet = &hostPacket{Kind: "text", Text: msg}
		} else {
			if len(args) == 2 {
				c.Ref = args[1]
			}
			b, e := readHostInput(in)
			if e != nil || strictHostJSON(b, &c.Packet) != nil || c.Packet == nil {
				return c, errHostInput
			}
		}
	case "rpc":
		if len(args) != 0 {
			return c, errHostSyntax
		}
		b, e := readHostInput(in)
		c = hostCall{}
		if e != nil || strictHostJSON(b, &c) != nil || c.Program == "" {
			return c, errHostDenied
		}
	default:
		return c, errHostSyntax
	}
	return c, nil
}

func runHostCLI(args []string, in io.Reader, out io.Writer) error {
	if len(args) < 1 {
		return errHostSyntax
	}
	dir, e := hostHome()
	if e != nil {
		return e
	}
	if len(args) == 1 && args[0] == "open" {
		if mobileEntry27 != nil {
			return mobileEntry27(dir)
		}
		if e = startHost(dir, io.Discard); e != nil {
			return e
		}
		return openHostPanel(dir)
	}
	if args[0] == "once" {
		return runHostOnce(dir, args[1:], in, out)
	}
	if args[0] == "test" {
		return testHostDelivery(dir, args[1:], out)
	}
	if args[0] == "start" || args[0] == "serve" {
		if len(args) != 1 {
			return errHostSyntax
		}
		if args[0] == "start" {
			return startHost(dir, out)
		}
		return ownHostProfile(runHostProcess)
	}
	_, sessionErr := os.Lstat(filepath.Join(dir, "host.session"))
	_, dbErr := os.Lstat(filepath.Join(dir, "host-v1.sqlite"))
	if os.IsNotExist(sessionErr) && os.IsNotExist(dbErr) {
		// Preserve 5.2.16 one-shot behavior for profiles that never opted into
		// durable delivery. A stopped resident must never silently skip its database.
		switch args[0] {
		case "address", "contacts", "link", "accept", "send", "receive", "check", "disconnect":
			return withHostProfile(args, in, out)
		}
	}
	c, e := parseHostCall(args, in)
	if e != nil {
		return e
	}
	reply, e := callHost(dir, c)
	if e != nil {
		return e
	}
	if c.Op == "stop" {
		deadline := time.Now().Add(42 * time.Second)
		for time.Now().Before(deadline) {
			if _, e := os.Lstat(filepath.Join(dir, "host.session")); os.IsNotExist(e) {
				if unlock, e := lockHost(dir); e == nil {
					unlock()
					return json.NewEncoder(out).Encode(Obj{"stopped": true})
				}
			}
			time.Sleep(100 * time.Millisecond)
		}
		return errHostLocal
	}
	return json.NewEncoder(out).Encode(reply)
}

// A test is an ordinary visible text message. A timeout only ends observation.
// It never retries with a new ID, links a host, prompts a model or runs code.
func testHostDelivery(dir string, args []string, out io.Writer) error {
	if len(args) < 1 || len(args) > 2 {
		return errHostSyntax
	}
	if _, e := parseHostTarget(args[0]); e != nil {
		return e
	}
	wait := 60
	if len(args) == 2 {
		n, e := strconv.Atoi(args[1])
		if e != nil || n < 1 || n > 300 {
			return errHostSyntax
		}
		wait = n
	}
	q := hostCall{Op: "post", Peer: args[0], Ref: random(16), Packet: &hostPacket{Kind: "text", Text: "Agent Link Host · 连接检查 " + random(6)}}
	b, e := callHost(dir, q)
	if e != nil {
		return e
	}
	var first struct {
		ID string `json:"id"`
	}
	if json.Unmarshal(b, &first) != nil || !digestLink(first.ID) {
		return errUncertain
	}
	until := time.Now().Add(time.Duration(wait) * time.Second)
	state := "local_pending"
	for {
		v, e := callHost(dir, hostCall{Op: "delivery", Peer: args[0], ID: first.ID})
		if e != nil {
			break
		}
		var r struct {
			Delivery hostMessage `json:"delivery"`
		}
		if json.Unmarshal(v, &r) != nil || r.Delivery.ID != first.ID {
			break
		}
		state = r.Delivery.Stage
		if state != "local_pending" && state != "sending" && state != "relay_saved" {
			break
		}
		if time.Now().After(until) {
			break
		}
		time.Sleep(min(time.Second, time.Until(until)))
	}
	confirmed := state == "device_received"
	if e = json.NewEncoder(out).Encode(Obj{"id": first.ID, "status": state, "peer": args[0], "device_receipt": confirmed}); e != nil {
		return e
	}
	if !confirmed {
		return errHostReceipt
	}
	return nil
}
