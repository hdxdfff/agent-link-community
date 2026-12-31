package main

import (
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"fmt"
)

type resume21 struct {
	Label  string `json:"label,omitempty"`
	Ticket string `json:"ticket"`
	Until  int64  `json:"until"`
	ID     string `json:"id"`
}

func ref21(t string) string                             { return fmt.Sprintf("%x", sha256.Sum256([]byte("park21/"+t))) }
func (s *hostService) remember21(x *accessClient) error { return s.parkNamed22(x, "") }
func (s *hostService) parkNamed22(x *accessClient, label string) error {
	if !x.extended || !digestLink(x.ticket) || x.until <= timestamp() {
		return errRemoteDenied
	}
	s.gate.Lock()
	defer s.gate.Unlock()
	if _, e := s.accessCheck(hostTarget{name: x.peer}, x.binding); e != nil || !s.recentAccess() {
		return errRemoteDenied
	}
	id := ref21(x.ticket)
	raw, _ := json.Marshal(resume21{label, x.ticket, x.until, id})
	body := s.sealLine(id, x.binding, x.peer, "out", "park21", string(raw))
	return s.transaction(func(tx *sql.Tx) error {
		if _, e := tx.Exec("DELETE FROM parked21 WHERE expires<=? OR (peer=? AND binding<>?)", timestamp(), x.peer, x.binding); e != nil {
			return e
		}
		if _, e := tx.Exec("INSERT OR REPLACE INTO parked21 VALUES(?,?,?,?,?)", id, x.peer, x.binding, x.until, body); e != nil {
			return e
		}
		return hostAudit(tx, "terminal.park", x.peer, id)
	})
}
func (s *hostService) parked21(r hostContact, c hostCall) (Obj, error) {
	if c.Scope == "forget" && digestLink(c.ID) {
		_, e := s.db.Exec("DELETE FROM parked21 WHERE peer=? AND binding=? AND id=?", r.Name, c.Binding, c.ID)
		return Obj{"forgotten": e == nil}, e
	}
	if c.Scope != "list" {
		return nil, errHostInput
	}
	entries := []resume21{}
	rows, e := s.db.Query("SELECT id,expires,box FROM parked21 WHERE peer=? AND binding=? AND expires>? ORDER BY rowid DESC LIMIT 20", r.Name, c.Binding, timestamp())
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var expires int64
		var box []byte
		if rows.Scan(&id, &expires, &box) != nil {
			return nil, errHostStore
		}
		v, err := s.openLine(id, c.Binding, r.Name, "out", "park21", box)
		var entry resume21
		if err == nil && strictHostJSON([]byte(v), &entry) == nil && digestLink(entry.Ticket) && entry.ID == id && ref21(entry.Ticket) == id && expires == entry.Until {
			entries = append(entries, entry)
		}
	}
	return Obj{"items": entries}, rows.Err()
}
