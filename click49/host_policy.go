package main

import (
	"database/sql"
	"errors"
	"strings"
)

// Host owner's commands and a program's scoped operations are separate.
// A program receives no management operations or blanket inbox access.
type hostCall struct {
	Op         string      `json:"op"`
	Peer       string      `json:"peer,omitempty"`
	ID         string      `json:"id,omitempty"`
	After      int64       `json:"after,omitempty"`
	Packet     *hostPacket `json:"message,omitempty"`
	Ref        string      `json:"request_id,omitempty"`
	Scope      string      `json:"scope,omitempty"`
	Capability string      `json:"capability,omitempty"`
	Resource   string      `json:"resource,omitempty"`
	Count      int         `json:"count,omitempty"`
	Minutes    int         `json:"minutes,omitempty"`
	Program    string      `json:"program,omitempty"`
	Label      string      `json:"label,omitempty"`
	Binding    string      `json:"binding,omitempty"`
}

func (s *hostService) approveLocal(c hostCall, t hostTarget) (Obj, error) {
	if c.Count < 1 || c.Count > 10000 || c.Minutes < 1 || c.Minutes > 90*1440 || c.Program != "" {
		return nil, errHostInput
	}
	owner, scope, ok := strings.Cut(c.Scope, ".")
	if !ok || !hostLabel.MatchString(owner) {
		return nil, errHostInput
	}
	switch scope {
	case "read", "write", "status":
		if c.Resource != "" || c.Capability != "" {
			return nil, errHostInput
		}
	case "request":
		if !hostLabel.MatchString(c.Capability) || !hostResource.MatchString(c.Resource) {
			return nil, errHostInput
		}
	default:
		return nil, errHostInput
	}
	id := random(16)
	until := timestamp() + int64(60*c.Minutes)
	s.gate.Lock()
	defer s.gate.Unlock()
	e := s.transaction(func(tx *sql.Tx) error {
		r, e := activeContact(tx, t)
		if e != nil {
			return e
		}
		if c.Binding != "" && c.Binding != r.binding() {
			return errHostPin
		}
		if _, e = tx.Exec("INSERT INTO leases VALUES(?,?,?,?,?,?,?,?,0)", id, r.Name, r.Epoch, c.Scope, c.Capability, c.Resource, until, c.Count); e != nil {
			return e
		}
		return hostAudit(tx, "allow."+c.Scope, r.Name, id)
	})
	return Obj{"grant": id, "peer": c.Peer, "permission": c.Scope, "until": until, "uses": c.Count}, e
}
func (s *hostService) revokeLocal(id string) (Obj, error) {
	if !attemptPattern.MatchString(id) {
		return nil, errHostInput
	}
	s.gate.Lock()
	defer s.gate.Unlock()
	e := s.transaction(func(tx *sql.Tx) error {
		var name string
		if e := tx.QueryRow("SELECT peer FROM leases WHERE id=?", id).Scan(&name); e != nil {
			return errHostDenied
		}
		if _, e := tx.Exec("UPDATE leases SET revoked=1 WHERE id=?", id); e != nil {
			return e
		}
		if _, e := tx.Exec("UPDATE messages SET stage=CASE WHEN wire_id IS NULL THEN 'cancelled' ELSE 'unconfirmed' END,changed=? WHERE lease=? AND dir='out' AND stage IN('local_pending','sending')", timestamp(), id); e != nil {
			return e
		}
		return hostAudit(tx, "revoke", name, id)
	})
	return Obj{"revoked": id}, e
}

func (s *hostService) listLeases() (Obj, error) {
	rows, e := s.db.Query("SELECT id,peer,scope,capability,resource,expires,remaining FROM leases WHERE revoked=0 AND expires>? ORDER BY expires LIMIT 256", timestamp())
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	grants := []Obj{}
	for rows.Next() {
		var id, name, scope, capability, resource string
		var until, remaining int64
		if e = rows.Scan(&id, &name, &scope, &capability, &resource, &until, &remaining); e != nil {
			return nil, e
		}
		grants = append(grants, Obj{"grant": id, "peer": "@" + name, "permission": scope, "capability": capability, "resource": resource, "until": until, "remaining": remaining})
	}
	return Obj{"grants": grants}, rows.Err()
}

// OS users own the profile. Program labels narrow integrations such as MCP.
// They are not isolation between malicious processes under the same OS user.
func takeLease(tx *sql.Tx, r hostContact, c hostCall, scope string, spend bool) (string, error) {
	if c.Program == "" {
		return "", nil
	}
	if !hostLabel.MatchString(c.Program) || strings.Contains(c.Program, ".") {
		return "", errHostDenied
	}
	cap, res := "", ""
	if scope == "request" && c.Packet != nil {
		cap, res = c.Packet.Capability, c.Packet.Resource
	}
	var id string
	e := tx.QueryRow("SELECT id FROM leases WHERE peer=? AND epoch=? AND scope=? AND capability=? AND resource=? AND expires>? AND revoked=0 AND remaining>0 ORDER BY expires,id LIMIT 1", r.Name, r.Epoch, c.Program+"."+scope, cap, res, timestamp()).Scan(&id)
	if e != nil {
		return "", errHostDenied
	}
	if spend {
		val, e := tx.Exec("UPDATE leases SET remaining=remaining-1 WHERE id=? AND remaining>0 AND revoked=0 AND expires>?", id, timestamp())
		if e != nil {
			return "", e
		}
		if n, e := val.RowsAffected(); e != nil || n != 1 {
			return "", errHostDenied
		}
		if e := hostAudit(tx, "use."+scope, r.Name, id); e != nil {
			return "", e
		}
	}
	return id, nil
}
func validLease(q hostQuery, lease string, r hostContact) bool {
	if lease == "" {
		return true
	}
	var current int
	return q.QueryRow("SELECT 1 FROM leases WHERE id=? AND peer=? AND epoch=? AND expires>? AND revoked=0", lease, r.Name, r.Epoch, timestamp()).Scan(&current) == nil
}

func (s *hostService) postLocal(c hostCall, t hostTarget) (Obj, error) {
	if c.Packet == nil || (c.Program != "" || c.Ref != "") && !attemptPattern.MatchString(c.Ref) {
		return nil, errHostInput
	}
	p := *c.Packet
	at := timestamp()
	text, e := p.line(at)
	if e != nil {
		return nil, e
	}
	scope := "write"
	if c.Program != "" {
		switch p.Kind {
		case "cap.request":
			scope = "request"
		case "text", "event", "data":
		default:
			return nil, errHostDenied
		}
	}
	var out Obj
	e = s.transaction(func(tx *sql.Tx) error {
		r, e := activeContact(tx, t)
		if e != nil {
			return e
		}
		if c.Binding != "" && c.Binding != r.binding() {
			return errHostPin
		}
		var ref any
		if c.Ref != "" {
			ref = c.Program + ":" + c.Ref
			var old, epoch, peerName, kind, stage, lease string
			var existing []byte
			e = tx.QueryRow("SELECT local_id,epoch,peer,kind,stage,body,coalesce(lease,'') FROM messages WHERE user_ref=?", ref).Scan(&old, &epoch, &peerName, &kind, &stage, &existing, &lease)
			if e == nil {
				if r.Epoch != epoch || peerName != r.Name || kind != p.Kind {
					return errHostConflict
				}
				if !validLease(tx, lease, r) {
					return errHostDenied
				}
				raw, e := s.openLine(old, epoch, peerName, "out", kind, existing)
				if e != nil || raw != text {
					return errHostConflict
				}
				out = Obj{"id": old, "status": stage, "duplicate": true}
				return nil
			}
			if !errors.Is(e, sql.ErrNoRows) {
				return e
			}
		}
		if p.Parent != "" {
			if e = s.checkParent(tx, r, p, "in"); e != nil {
				return e
			}
		}
		var total, pending int
		if e = tx.QueryRow("SELECT count(*),coalesce(sum(stage IN('local_pending','sending')),0) FROM messages").Scan(&total, &pending); e != nil {
			return e
		}
		if total >= 10000 || pending >= 256 {
			return errHostQuota
		}
		lease, e := takeLease(tx, r, c, scope, true)
		if e != nil {
			return e
		}
		id := random(32)
		box := s.sealLine(id, r.Epoch, r.Name, "out", p.Kind, text)
		if _, e = tx.Exec("INSERT INTO messages(local_id,peer,epoch,dir,kind,body,stage,created,changed,user_ref,lease,parent) VALUES(?,?,?,'out',?,?,'local_pending',?,?,?,?,?)", id, r.Name, r.Epoch, p.Kind, box, at, at, ref, lease, p.Parent); e != nil {
			return e
		}
		if e = hostAudit(tx, "queue."+p.Kind, r.Name, id); e != nil {
			return e
		}
		out = Obj{"id": id, "status": "local_pending", "duplicate": false}
		return nil
	})
	if e == nil {
		s.trigger()
	}
	return out, e
}

func (s *hostService) checkParent(tx *sql.Tx, c hostContact, p hostPacket, direction string) error {
	var kind, id string
	var body []byte
	var at int64
	if e := tx.QueryRow("SELECT local_id,kind,body,created FROM messages WHERE peer=? AND epoch=? AND dir=? AND wire_id=?", c.Name, c.Epoch, direction, p.Parent).Scan(&id, &kind, &body, &at); e != nil {
		return errHostDenied
	}
	switch p.Kind {
	case "receipt":
		if kind != "event" && kind != "data" && kind != "text" {
			return errHostInput
		}
	case "cap.decision", "cap.result":
		if kind != "cap.request" && kind != "file.offer" {
			return errHostDenied
		}
		text, e := s.openLine(id, c.Epoch, c.Name, direction, kind, body)
		if e != nil {
			return e
		}
		parent, e := parseHostLine(text, at)
		if e != nil || parent.Until <= timestamp() {
			return errHostDenied
		}
		opposite := "out"
		if direction == "out" {
			opposite = "in"
		}
		var decision, stage string
		var b []byte
		var when int64
		e = tx.QueryRow("SELECT local_id,body,created,stage FROM messages WHERE parent=? AND epoch=? AND peer=? AND dir=? AND kind='cap.decision' AND stage NOT IN('cancelled','expired') ORDER BY n LIMIT 1", p.Parent, c.Epoch, c.Name, opposite).Scan(&decision, &b, &when, &stage)
		if p.Kind == "cap.decision" {
			if errors.Is(e, sql.ErrNoRows) {
				return nil
			}
			return errHostDenied
		}
		if e != nil || stage == "unconfirmed" || kind != "cap.request" {
			return errHostDenied
		}
		raw, e := s.openLine(decision, c.Epoch, c.Name, opposite, "cap.decision", b)
		if e != nil {
			return e
		}
		d, e := parseHostLine(raw, when)
		if e != nil || d.Stage != "accepted" {
			return errHostDenied
		}
		var n int
		if e = tx.QueryRow("SELECT count(*) FROM messages WHERE parent=? AND epoch=? AND dir=? AND kind='cap.result' AND stage NOT IN('cancelled','expired')", p.Parent, c.Epoch, opposite).Scan(&n); e != nil || n != 0 {
			return errHostDenied
		}
	default:
		return errHostInput
	}
	return nil
}

func (s *hostService) readLocal(c hostCall, t hostTarget) (Obj, error) {
	if c.After < 0 || c.Op == "delivery" && !digestLink(c.ID) {
		return nil, errHostInput
	}
	var out Obj
	e := s.transaction(func(tx *sql.Tx) error {
		name, dir, id, scope := "", "", "", "read"
		switch c.Op {
		case "inbox":
			dir = "in"
		case "history":
			if c.Program != "" {
				return errHostDenied
			}
		case "delivery":
			dir = "out"
			id = c.ID
			scope = "status"
		default:
			return errHostInput
		}
		var r hostContact
		if t.name != "" || c.Program != "" {
			var e error
			r, e = activeContact(tx, t)
			if e != nil {
				return e
			}
			name = r.Name
			if _, e = takeLease(tx, r, c, scope, false); e != nil {
				return e
			}
		}
		rows, e := s.history(tx, name, dir, id, c.After)
		if e != nil {
			return e
		}
		if c.Program != "" && len(rows) > 0 {
			if _, e = takeLease(tx, r, c, scope, true); e != nil {
				return e
			}
		}
		if c.Op == "delivery" {
			if len(rows) != 1 {
				return errHostDenied
			}
			out = Obj{"delivery": rows[0]}
		} else {
			out = Obj{"messages": rows}
		}
		return nil
	})
	return out, e
}
