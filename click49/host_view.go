package main

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"math"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// A window cannot reuse an earlier relationship's draft or owner decision
// after the other end has disconnected and paired again.
func (r hostContact) binding() string {
	state := r.State
	if r.RemovalPending {
		state += "/pending"
	}
	sum := sha256.Sum256(hostAAD("view", r.Epoch, r.Name, r.Card, state))
	return hex.EncodeToString(sum[:])
}

type hostListing struct {
	hostContact
	Alias       string   `json:"alias,omitempty"`
	Permissions []string `json:"permissions,omitempty"`
}

type hostTile struct {
	hostListing
	Binding     string       `json:"binding"`
	Unread      int          `json:"unread"`
	Scope       string       `json:"scope,omitempty"`
	Until       int64        `json:"until,omitempty"`
	Route       string       `json:"route,omitempty"`
	ConnectedAt int64        `json:"connected_at,omitempty"`
	RTT         int64        `json:"setup_ms,omitempty"`
	Latest      *hostMessage `json:"latest,omitempty"`
}

func (s *hostService) preference(q hostQuery, r hostContact) (string, int64, error) {
	var b []byte
	var n int64
	e := q.QueryRow("SELECT title,seen FROM preferences WHERE peer=? AND epoch=?", r.Name, r.Epoch).Scan(&b, &n)
	if errors.Is(e, sql.ErrNoRows) {
		return "", 0, nil
	}
	if e != nil || len(b) == 0 {
		return "", n, e
	}
	name, e := s.openLine("alias", r.Epoch, r.Name, "local", "label", b)
	return name, n, e
}

func (s *hostService) setPreference(c hostCall, t hostTarget) (Obj, error) {
	if t.name == "" || c.Program != "" {
		return nil, errHostDenied
	}
	title := strings.TrimSpace(c.Label)
	if utf8.RuneCountInString(title) > 32 || strings.IndexFunc(title, func(r rune) bool { return !unicode.IsPrint(r) }) != -1 {
		return nil, errHostInput
	}
	e := s.transaction(func(tx *sql.Tx) error {
		r, e := activeContact(tx, t)
		if e != nil {
			return e
		}
		if c.Binding != "" && c.Binding != r.binding() {
			return errHostPin
		}
		if c.Op == "seen" {
			if c.After <= 0 || c.Binding == "" {
				return errHostInput
			}
			var n int
			if e := tx.QueryRow("SELECT 1 FROM messages WHERE n=? AND peer=? AND epoch=?", c.After, r.Name, r.Epoch).Scan(&n); e != nil {
				return errHostDenied
			}
			_, e = tx.Exec("INSERT INTO preferences(peer,epoch,seen) VALUES(?,?,?) ON CONFLICT(peer,epoch) DO UPDATE SET seen=max(seen,excluded.seen)", r.Name, r.Epoch, c.After)
			return e
		}
		var body []byte
		if title != "" {
			body = s.sealLine("alias", r.Epoch, r.Name, "local", "label", title)
		}
		if _, e = tx.Exec("INSERT INTO preferences(peer,epoch,title) VALUES(?,?,?) ON CONFLICT(peer,epoch) DO UPDATE SET title=excluded.title", r.Name, r.Epoch, body); e != nil {
			return e
		}
		return hostAudit(tx, "label", r.Name, "")
	})
	return Obj{"saved": e == nil}, e
}

// All conversation previews and the visible thread share one SQLite snapshot.
// Scrolling into history never consumes a program's read grant or sends a receipt.
func (s *hostService) snapshot(t hostTarget, before int64, binding string) (Obj, error) {
	if before < 0 {
		return nil, errHostInput
	}
	status, e := s.status()
	if e != nil {
		return nil, e
	}
	items := []hostTile{}
	thread := []hostMessage{}
	more := false
	e = s.transaction(func(tx *sql.Tx) error {
		names, e := hostContactNames(tx)
		if e != nil {
			return e
		}
		for _, name := range names {
			r, e := contact(tx, name)
			if e != nil {
				return e
			}
			tile := hostTile{hostListing: hostListing{hostContact: r}, Binding: r.binding()}
			if r.State == "connected" {
				g, err := accessRow(tx, name)
				if err != nil {
					return err
				}
				if g.active() && g.binding == tile.Binding {
					tile.Scope = g.scope
					tile.Until = g.until
				}
				if raw, ok := s.access.routes.Load(name); ok {
					route := raw.(path19)
					if route.binding == tile.Binding {
						tile.Route = route.route
						tile.ConnectedAt = route.at
						tile.RTT = route.ms
					}
				}
				var seen int64
				tile.Alias, seen, e = s.preference(tx, r)
				if e != nil {
					return e
				}
				if e = tx.QueryRow("SELECT count(*) FROM messages WHERE peer=? AND epoch=? AND n>? AND dir='in'", r.Name, r.Epoch, seen).Scan(&tile.Unread); e != nil {
					return e
				}
				lines, e := s.window(tx, name, "", "", 0, math.MaxInt64, 1)
				if e != nil {
					return e
				}
				if len(lines) > 0 {
					m := lines[0]
					// The overview should stay small even with many peers.
					if m.Packet.Kind == "text" && utf8.RuneCountInString(m.Packet.Text) > 64 {
						m.Packet.Text = string([]rune(m.Packet.Text)[:64]) + "…"
					}
					m.Packet.Data = nil
					tile.Latest = &m
				}
				if name == t.name && t.matches(name, r.Card) && binding == r.binding() {
					if before == 0 {
						before = math.MaxInt64
					}
					thread, e = s.window(tx, name, "", "", 0, before, 51)
					if e != nil {
						return e
					}
					if len(thread) > 50 {
						more = true
						thread = thread[:50]
					}
					slices.Reverse(thread)
				}
			}
			items = append(items, tile)
		}
		return nil
	})
	if e != nil {
		return nil, e
	}
	return Obj{"self": status, "contacts": items, "messages": thread, "more": more}, nil
}
