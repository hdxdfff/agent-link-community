package main

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	_ "github.com/ncruces/go-sqlite3/driver"
	"net/url"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

// The primary key, peer card and the exact two invitation IDs identify one
// relationship. Nothing queued for an old relationship crosses into a new one.
type hostService struct {
	access      accessState
	app         *App
	db          *sql.DB
	box         cipher.AEAD
	wake        chan struct{}
	netMu       sync.Mutex
	gate        sync.Mutex
	stats       sync.Mutex
	lastOK      int64
	fault       string
	nextPeer    string
	pages29     map[string]pageHint29
	unchanged29 uint64
	pulls       []int64
	sweep       int
	cancel      context.CancelFunc
}

type hostContact struct {
	Name           string `json:"name"`
	Address        string `json:"address"`
	State          string `json:"state"`
	Card           string `json:"-"`
	Epoch          string `json:"-"`
	Fingerprint    string `json:"fingerprint"`
	RemovalPending bool   `json:"removal_pending,omitempty"`
}

const hostSchema = `
CREATE TABLE profile(owner TEXT PRIMARY KEY, address TEXT NOT NULL);
CREATE TABLE peers(name TEXT PRIMARY KEY, card TEXT NOT NULL, epoch TEXT NOT NULL, state TEXT NOT NULL, checked INTEGER NOT NULL);
CREATE TABLE messages(
 n INTEGER PRIMARY KEY AUTOINCREMENT, local_id TEXT UNIQUE NOT NULL, wire_id TEXT UNIQUE,
 peer TEXT NOT NULL, epoch TEXT NOT NULL, dir TEXT NOT NULL CHECK(dir IN('in','out')),
 kind TEXT NOT NULL, body BLOB NOT NULL, stage TEXT NOT NULL,
 created INTEGER NOT NULL, changed INTEGER NOT NULL, user_ref TEXT UNIQUE,
 envelope BLOB, sent_at INTEGER, lease TEXT, parent TEXT, ack INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX by_thread ON messages(peer,epoch,n);
CREATE INDEX by_stage ON messages(dir,stage,peer);
CREATE INDEX by_parent ON messages(peer,epoch,parent,kind);
CREATE TABLE leases(
 id TEXT PRIMARY KEY,peer TEXT NOT NULL,epoch TEXT NOT NULL,scope TEXT NOT NULL,
 capability TEXT NOT NULL,resource TEXT NOT NULL,expires INTEGER NOT NULL,
 remaining INTEGER NOT NULL,revoked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX allowed ON leases(peer,epoch,scope);
CREATE TABLE audit(n INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, op TEXT NOT NULL, peer TEXT NOT NULL, ref TEXT NOT NULL);
CREATE TRIGGER trim_events AFTER INSERT ON audit BEGIN DELETE FROM audit WHERE n<=NEW.n-4096; END;
PRAGMA user_version=1;`

const hostSchema2 = `
CREATE TABLE preferences(peer TEXT NOT NULL, epoch TEXT NOT NULL, title BLOB,
 seen INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(peer,epoch));
PRAGMA user_version=2;`

// Keep a local refusal intact until the relay confirms removal. A one-way
// invitation has no relationship epoch, so an empty epoch is insufficient.
const hostSchema3 = `
ALTER TABLE peers ADD COLUMN removal_pending INTEGER NOT NULL DEFAULT 0 CHECK(removal_pending IN (0,1));
PRAGMA user_version=3;`

func newHostService(a *App) (*hostService, error) {
	if a.Linked != "" || a.Name == "" || a.Name != a.keys.quickName() {
		return nil, errHostStore
	}
	path := filepath.Join(a.dir, "host-v1.sqlite")
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		st, e := os.Lstat(path + suffix)
		if e == nil && (!st.Mode().IsRegular() || runtime.GOOS != "windows" && st.Mode().Perm()&0077 != 0) {
			return nil, errHostStore
		}
		if e != nil && !os.IsNotExist(e) {
			return nil, errHostStore
		}
		if suffix == "" && os.IsNotExist(e) {
			if e = writePrivate(path, nil); e != nil {
				return nil, e
			}
		}
	}
	p := filepath.ToSlash(path)
	if runtime.GOOS == "windows" {
		if strings.HasPrefix(p, "//") {
			return nil, errHostStore
		}
	}
	// The Go VFS treats /C:/... as a different path from C:/... on Windows.
	// Escape the filename only so '?' and '#' cannot alter SQLite parameters.
	u := url.URL{Path: p}
	db, e := sql.Open("sqlite3", "file:"+u.EscapedPath()+"?_pragma=busy_timeout(2500)&_pragma=foreign_keys(1)&_pragma=synchronous(FULL)&_pragma=trusted_schema(OFF)")
	if e != nil {
		return nil, e
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	s := &hostService{app: a, db: db, wake: make(chan struct{}, 1)}
	ok := false
	defer func() {
		if !ok {
			db.Close()
		}
	}()
	key, e := hkdf.Key(sha256.New, a.keys.ed.Seed(), nil, "Agent Link Host local messages v1", 32)
	if e != nil {
		return nil, e
	}
	defer clear(key)
	block, e := aes.NewCipher(key)
	if e != nil {
		return nil, e
	}
	s.box, e = cipher.NewGCMWithRandomNonce(block)
	if e != nil {
		return nil, e
	}
	if e = s.transaction(func(tx *sql.Tx) error {
		var version int
		if e := tx.QueryRow("PRAGMA user_version").Scan(&version); e != nil {
			return e
		}
		if version == 0 {
			if _, e = tx.Exec(hostSchema); e != nil {
				return e
			}
			if _, e = tx.Exec("INSERT INTO profile VALUES(?,?)", a.keys.pub, a.Name); e != nil {
				return e
			}
		} else if version < 1 || version > 3 {
			return errHostStore
		}
		var owner, name string
		if e := tx.QueryRow("SELECT owner,address FROM profile").Scan(&owner, &name); e != nil || owner != a.keys.pub || name != a.Name {
			return errHostStore
		}
		if _, e = tx.Exec(accessSchema); e != nil {
			return e
		}
		if version < 2 {
			if _, e := tx.Exec(hostSchema2); e != nil {
				return e
			}
		}
		if version < 3 {
			if _, e := tx.Exec(hostSchema3); e != nil {
				return e
			}
		}
		return nil
	}); e != nil {
		return nil, e
	}
	ok = true
	return s, nil
}

func (s *hostService) transaction(f func(*sql.Tx) error) error {
	tx, e := s.db.Begin()
	if e != nil {
		return e
	}
	defer tx.Rollback()
	if e = f(tx); e != nil {
		return e
	}
	return tx.Commit()
}

func hostAudit(tx *sql.Tx, op, peer, ref string) error {
	_, e := tx.Exec("INSERT INTO audit(at,op,peer,ref) VALUES(?,?,?,?)", timestamp(), op, peer, ref)
	return e
}
func (s *hostService) trigger() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

type hostQuery interface{ QueryRow(string, ...any) *sql.Row }

func contact(q hostQuery, name string) (hostContact, error) {
	var c hostContact
	e := q.QueryRow("SELECT name,card,epoch,state,removal_pending FROM peers WHERE name=?", name).Scan(&c.Name, &c.Card, &c.Epoch, &c.State, &c.RemovalPending)
	if e != nil {
		return c, e
	}
	c.Address = "@" + c.Name
	pk, _, e := peer(c.Card)
	if e != nil {
		return c, errHostPin
	}
	sum := sha256.Sum256([]byte(pk))
	c.Fingerprint = hex.EncodeToString(sum[:])
	if c.Name != (&Keys{pub: pk}).quickName() {
		c.Address += "#" + pk
	}
	return c, nil
}
func activeContact(q hostQuery, t hostTarget) (hostContact, error) {
	c, e := contact(q, t.name)
	if e != nil || c.State != "connected" || !epochPattern.MatchString(c.Epoch) || !t.matches(c.Name, c.Card) {
		return c, errHostPeer
	}
	return c, nil
}

func retirePeer(tx *sql.Tx, name, state string) error {
	if _, e := tx.Exec("DELETE FROM watch23 WHERE peer=?", name); e != nil {
		return e
	}
	if _, e := tx.Exec("DELETE FROM remote_grants WHERE peer=?", name); e != nil {
		return e
	}
	if _, e := tx.Exec("UPDATE leases SET revoked=1 WHERE peer=?", name); e != nil {
		return e
	}
	if _, e := tx.Exec("UPDATE messages SET stage=CASE WHEN wire_id IS NULL THEN 'cancelled' ELSE 'unconfirmed' END,changed=? WHERE peer=? AND dir='out' AND stage IN('local_pending','sending')", timestamp(), name); e != nil {
		return e
	}
	pending := state == "rejected" || state == "blocked" || state == "closed"
	if _, e := tx.Exec("UPDATE peers SET state=?,checked=?,removal_pending=? WHERE name=?", state, timestamp(), pending, name); e != nil {
		return e
	}
	return hostAudit(tx, state, name, "")
}

func confirmHostRemoval(tx *sql.Tx, name, state string) error {
	result, e := tx.Exec("UPDATE peers SET epoch='',removal_pending=0 WHERE name=? AND state=? AND removal_pending=1", name, state)
	if e != nil {
		return e
	}
	if n, e := result.RowsAffected(); e != nil || n != 1 {
		return errHostPin
	}
	return hostAudit(tx, "relay_removed", name, "")
}

// Do not import an existing server-side friendship silently. An owner must
// explicitly pin it here. A pending outbound invitation binds its exact card.
func (s *hostService) pin(tx *sql.Tx, c hostContact, explicit bool) error {
	if !namePattern.MatchString(c.Name) || c.Name == s.app.Name {
		return errHostAddress
	}
	if _, _, e := peer(c.Card); e != nil {
		return e
	}
	old, e := contact(tx, c.Name)
	if e != nil && !errors.Is(e, sql.ErrNoRows) {
		return e
	}
	if old.Name != "" {
		if old.State == "blocked" {
			return errHostDenied
		}
		if old.RemovalPending {
			if explicit {
				return errHostDenied
			}
			return nil
		}
		if !explicit && (old.State == "closed" || old.State == "removed" || old.State == "rejected" || old.State == "changed") {
			// After confirmed removal only a new incoming request is visible.
			// There is no automatic approval of an earlier relationship.
			if c.State != "incoming" || old.State == "changed" || c.Card != old.Card || old.Epoch != "" {
				return nil
			}
		}
		changed := old.Card != c.Card || old.Epoch != "" && old.Epoch != c.Epoch
		if changed {
			if e := retirePeer(tx, c.Name, "changed"); e != nil {
				return e
			}
			if !explicit {
				return nil
			}
		}
		if !explicit {
			switch old.State {
			case "connected":
				if c.State != "connected" {
					return retirePeer(tx, c.Name, "removed")
				}
			case "outgoing":
				if c.State != "connected" && c.State != "outgoing" {
					return retirePeer(tx, c.Name, "removed")
				}
			default:
				if c.State == "connected" || c.State == "outgoing" {
					c.State = "verify"
				}
			}
		}
	} else if !explicit && c.State != "incoming" {
		c.State = "verify"
	}
	if c.State == "connected" && !epochPattern.MatchString(c.Epoch) {
		return errHostPin
	}
	_, e = tx.Exec("INSERT INTO peers(name,card,epoch,state,checked) VALUES(?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET card=excluded.card,epoch=excluded.epoch,state=excluded.state,checked=excluded.checked", c.Name, c.Card, c.Epoch, c.State, timestamp())
	if e != nil {
		return e
	}
	if c.State != old.State || c.Epoch != old.Epoch {
		return hostAudit(tx, c.State, c.Name, "")
	}
	return nil
}

func contactRow(r Obj) hostContact {
	c := hostContact{Name: str(r, "name"), Card: str(r, "card"), Epoch: str(r, "epoch"), State: "incoming"}
	if c.Epoch != "" {
		c.State = "connected"
	} else if r["sent"] == true {
		c.State = "outgoing"
	}
	return c
}

func (s *hostService) refreshPeers() error {
	rows, e := s.app.hostList()
	if e != nil {
		return e
	}
	return s.transaction(func(tx *sql.Tx) error {
		seen := map[string]bool{}
		for _, row := range rows {
			c := contactRow(row)
			if seen[c.Name] || row["sent"] != true && row["incoming"] != true {
				return errProof
			}
			seen[c.Name] = true
			if e := s.pin(tx, c, false); e != nil && !errors.Is(e, errHostDenied) {
				return e
			}
		}
		local, e := hostContactNames(tx)
		if e != nil {
			return e
		}
		for _, n := range local {
			if seen[n] {
				continue
			}
			c, e := contact(tx, n)
			if e != nil {
				return e
			}
			if c.RemovalPending {
				if e = confirmHostRemoval(tx, n, c.State); e != nil {
					return e
				}
				continue
			}
			if c.State == "connected" || c.State == "outgoing" || c.State == "incoming" || c.State == "verify" {
				if e = retirePeer(tx, n, "removed"); e != nil {
					return e
				}
			}
			if c.Epoch != "" && c.State != "blocked" && c.State != "changed" {
				if _, e = tx.Exec("UPDATE peers SET epoch='' WHERE name=?", n); e != nil {
					return e
				}
			}
		}
		return nil
	})
}

type hostRows interface {
	Query(string, ...any) (*sql.Rows, error)
}

func hostContactNames(q hostRows) ([]string, error) {
	rows, e := q.Query("SELECT name FROM peers ORDER BY name")
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []string{}
	for rows.Next() {
		var n string
		if e = rows.Scan(&n); e != nil {
			return nil, e
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

func (s *hostService) contacts() ([]hostContact, error) {
	names, e := hostContactNames(s.db)
	if e != nil {
		return nil, e
	}
	out := []hostContact{}
	for _, name := range names {
		v, e := contact(s.db, name)
		if e != nil {
			return nil, e
		}
		out = append(out, v)
	}
	return out, nil
}

func hostAAD(id, epoch, peer, dir, kind string) []byte {
	return []byte(fmt.Sprintf("host/1\x00%s\x00%s\x00%s\x00%s\x00%s", id, epoch, peer, dir, kind))
}
func (s *hostService) sealLine(id, epoch, peer, dir, kind, text string) []byte {
	return s.box.Seal(nil, nil, []byte(text), hostAAD(id, epoch, peer, dir, kind))
}
func (s *hostService) openLine(id, epoch, peer, dir, kind string, body []byte) (string, error) {
	if len(body) < s.box.Overhead() {
		return "", errHostStore
	}
	b, e := s.box.Open(nil, nil, body, hostAAD(id, epoch, peer, dir, kind))
	if e != nil {
		return "", errHostStore
	}
	return string(b), nil
}

type hostMessage struct {
	Number    int64       `json:"cursor"`
	ID        string      `json:"id"`
	Wire      string      `json:"wire_id,omitempty"`
	Peer      string      `json:"peer"`
	Direction string      `json:"direction"`
	Stage     string      `json:"status"`
	At        int64       `json:"created"`
	Updated   int64       `json:"updated"`
	Packet    *hostPacket `json:"message,omitempty"`
}

func (s *hostService) history(tx *sql.Tx, name, dir, id string, after int64) ([]hostMessage, error) {
	return s.window(tx, name, dir, id, after, 0, 50)
}

func (s *hostService) window(tx *sql.Tx, name, dir, id string, after, before int64, limit int) ([]hostMessage, error) {
	q := "SELECT m.n,m.local_id,coalesce(m.wire_id,''),m.peer,m.epoch,m.dir,m.stage,m.created,m.changed,m.kind,m.body FROM messages m JOIN peers p ON p.name=m.peer AND p.epoch=m.epoch AND p.state='connected' WHERE m.n>? "
	args := []any{after}
	if name != "" {
		q += " AND m.peer=?"
		args = append(args, name)
	}
	if dir != "" {
		q += " AND m.dir=?"
		args = append(args, dir)
	}
	if id != "" {
		q += " AND m.local_id=?"
		args = append(args, id)
	}
	if before > 0 {
		q += " AND m.n<? ORDER BY m.n DESC"
		args = append(args, before)
	} else {
		q += " ORDER BY m.n"
	}
	rows, e := tx.Query(q+" LIMIT ?", append(args, limit)...)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []hostMessage{}
	for rows.Next() {
		var m hostMessage
		var body []byte
		var epoch, kind string
		if e = rows.Scan(&m.Number, &m.ID, &m.Wire, &m.Peer, &epoch, &m.Direction, &m.Stage, &m.At, &m.Updated, &kind, &body); e != nil {
			return nil, e
		}
		if id == "" {
			text, e := s.openLine(m.ID, epoch, m.Peer, m.Direction, kind, body)
			if e != nil {
				return nil, e
			}
			p, e := parseHostLine(text, m.At)
			if e != nil || p.Kind != kind {
				return nil, errHostStore
			}
			m.Packet = &p
		}
		m.Peer = "@" + m.Peer
		out = append(out, m)
	}
	return out, rows.Err()
}

func (s *hostService) status() (Obj, error) {
	var waiting, count, friends, held int
	if e := s.db.QueryRow("SELECT count(*),coalesce(sum(stage IN('local_pending','sending')),0) FROM messages").Scan(&count, &waiting); e != nil {
		return nil, e
	}
	if e := s.db.QueryRow("SELECT count(*) FROM peers WHERE state='connected'").Scan(&friends); e != nil {
		return nil, e
	}
	if waiting > 0 {
		if e := s.db.QueryRow("SELECT count(*) FROM messages p WHERE p.stage='local_pending' AND (SELECT count(*) FROM messages m WHERE m.peer=p.peer AND m.epoch=p.epoch AND m.dir='out' AND m.stage IN('relay_saved','unconfirmed') AND m.sent_at>?)>=?", timestamp()-hostRetention, hostRelayWindow).Scan(&held); e != nil {
			return nil, e
		}
	}
	s.stats.Lock()
	defer s.stats.Unlock()
	f := s.app.liveFeed
	f.mu.Lock()
	online := f.rev.Online && s.fault != "network_unavailable"
	f.mu.Unlock()
	fingerprint := sha256.Sum256([]byte(s.app.keys.pub))
	return Obj{"protocol": "agent-link/host/1", "platform": runtime.GOOS, "address": "@" + s.app.Name, "fingerprint": hex.EncodeToString(fingerprint[:]), "relay_online": online, "last_sync": s.lastOK, "sync_error": s.fault, "paired": friends, "stored": count, "pending": waiting, "held": held, "time": time.Now().Unix()}, nil
}

// Always expire local authority before contacting the relay, including when
// offline. Ambiguous sends never become cancelled or successful by timeout.
func (s *hostService) expireMessages(now int64) error {
	return s.transaction(func(tx *sql.Tx) error {
		rows, e := tx.Query(`SELECT local_id,peer,
		 CASE WHEN stage='relay_saved' THEN 'receipt_timeout' WHEN wire_id IS NOT NULL THEN 'unconfirmed'
		      WHEN created<=? THEN 'expired' ELSE 'cancelled' END
		 FROM messages WHERE dir='out' AND ((stage='relay_saved' AND sent_at<=?) OR
		 (stage IN ('local_pending','sending') AND (created<=? OR (lease<>'' AND NOT EXISTS(
		  SELECT 1 FROM leases WHERE id=messages.lease AND revoked=0 AND expires>?)))))`, now-hostRetention, now-hostRetention, now-hostRetention, now)
		if e != nil {
			return e
		}
		var tasks [][3]string
		for rows.Next() {
			var d [3]string
			if e = rows.Scan(&d[0], &d[1], &d[2]); e != nil {
				rows.Close()
				return e
			}
			tasks = append(tasks, d)
		}
		if e = rows.Err(); e != nil {
			return e
		}
		rows.Close()
		for _, d := range tasks {
			if _, e = tx.Exec("UPDATE messages SET stage=?,changed=?,envelope=NULL WHERE local_id=?", d[2], now, d[0]); e != nil {
				return e
			}
			if e = hostAudit(tx, d[2], d[1], d[0]); e != nil {
				return e
			}
		}
		return nil
	})
}

func (s *hostService) auditLog() (Obj, error) {
	rows, e := s.db.Query("SELECT n,at,op,peer,ref FROM audit ORDER BY n DESC LIMIT 100")
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	list := []Obj{}
	for rows.Next() {
		var n, at int64
		var op, name, ref string
		if e = rows.Scan(&n, &at, &op, &name, &ref); e != nil {
			return nil, e
		}
		list = append(list, Obj{"cursor": n, "at": at, "operation": op, "peer": name, "id": ref})
	}
	return Obj{"audit": list}, rows.Err()
}
