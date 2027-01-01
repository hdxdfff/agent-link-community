package main

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

const accessSchema = `
CREATE TABLE IF NOT EXISTS watch23(peer TEXT PRIMARY KEY REFERENCES peers(name) ON DELETE CASCADE,binding TEXT NOT NULL,id TEXT UNIQUE NOT NULL,box BLOB NOT NULL,until INTEGER NOT NULL,due INTEGER NOT NULL,state TEXT NOT NULL,last INTEGER NOT NULL DEFAULT 0,received INTEGER NOT NULL DEFAULT 0,conflicts INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS parked21(id TEXT PRIMARY KEY,peer TEXT NOT NULL REFERENCES peers(name) ON DELETE CASCADE,binding TEXT NOT NULL,expires INTEGER NOT NULL,box BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS finished20(id TEXT PRIMARY KEY,folder TEXT,at INTEGER);
CREATE TABLE IF NOT EXISTS partial20(id TEXT PRIMARY KEY,binding TEXT,bytes INTEGER,at INTEGER);
CREATE TABLE IF NOT EXISTS routes19(peer TEXT PRIMARY KEY REFERENCES peers(name) ON DELETE CASCADE,binding TEXT NOT NULL,localip TEXT NOT NULL,remoteip TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS remote_grants(
 peer TEXT PRIMARY KEY REFERENCES peers(name) ON DELETE CASCADE,
 binding TEXT NOT NULL,id TEXT UNIQUE NOT NULL,scope TEXT NOT NULL,until INTEGER NOT NULL,
 pin TEXT NOT NULL,account TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS received_files(
 id TEXT PRIMARY KEY, peer TEXT NOT NULL, binding TEXT NOT NULL,
 at INTEGER NOT NULL, bytes INTEGER NOT NULL, meta BLOB NOT NULL);
`

type accessGrant struct {
	peer    string
	binding string
	id      string
	scope   string
	until   int64
	pin     string
	account string
}

func (g accessGrant) has(k string) bool { return strings.Contains("+"+g.scope+"+", "+"+k+"+") }
func (g accessGrant) terminal() bool    { return g.has("terminal") || g.scope == "both" }
func (g accessGrant) files() bool       { return g.has("files") || g.scope == "both" }
func (g accessGrant) active() bool      { return validScope19(g.scope) && g.until > timestamp() }

type accessServer struct {
	grant         accessGrant
	cancel        context.CancelFunc
	ready, active atomic.Bool
}
type accessState struct {
	desktops      sync.Map
	budgets27     sync.Map
	meters        sync.Map
	fileMu        sync.Mutex
	tabMu         sync.Mutex
	hashes, parts sync.Map
	space         sync.Mutex
	near          discovery20
	mu            sync.Mutex
	servers       map[string]*accessServer
	clients       map[string]*accessClient
	// Test fixtures can supply an isolated, fixed-account SSH and download location.
	local  *accessLocal
	routes sync.Map
	clips  sync.Map
	terms  sync.Map
	locks  sync.Map
}

func accessRow(q hostQuery, name string) (g accessGrant, e error) {
	e = q.QueryRow("SELECT peer,binding,id,scope,until,pin,account FROM remote_grants WHERE peer=?", name).Scan(&g.peer, &g.binding, &g.id, &g.scope, &g.until, &g.pin, &g.account)
	if errors.Is(e, sql.ErrNoRows) {
		e = nil
	}
	return
}
func (s *hostService) recentAccess() bool {
	s.stats.Lock()
	defer s.stats.Unlock()
	now := timestamp()
	return s.lastOK > 0 && s.lastOK <= now+5 && now-s.lastOK <= 300
}
func (s *hostService) accessCheck(t hostTarget, b string) (hostContact, error) {
	c, e := activeContact(s.db, t)
	if e != nil || !digestLink(b) || c.binding() != b || c.RemovalPending {
		return hostContact{}, errHostPin
	}
	return c, nil
}
func (s *hostService) allowed(g accessGrant) bool {
	if !g.active() || !s.recentAccess() {
		return false
	}
	if _, e := s.accessCheck(hostTarget{name: g.peer}, g.binding); e != nil {
		return false
	}
	cur, e := accessRow(s.db, g.peer)
	return e == nil && cur == g
}
func (s *hostService) accessEvent(op, name, id string) error {
	return s.transaction(func(tx *sql.Tx) error { return hostAudit(tx, "access."+op, name, id) })
}
func (s *hostService) authorizeAccess(c hostCall, t hostTarget, peer hostContact) (Obj, error) {
	grant := accessGrant{peer: peer.Name, binding: c.Binding, id: random(16), scope: c.Scope, until: timestamp() + int64(c.Minutes)*60}
	remove := c.Op == "access-revoke"
	if !remove {
		if !s.recentAccess() || !validScope19(c.Scope) || c.Minutes < 1 || c.Minutes > 365*1440 {
			return nil, errHostDenied
		}
		if grant.has("share") {
			if s.fileHome() == "" || os.MkdirAll(s.share19(grant), 0700) != nil {
				return nil, errTransfer
			}
			root, e := s.root19(grant)
			if e != nil {
				return nil, e
			}
			root.Close()
		}
		if grant.terminal() {
			local, e := s.accessLocal()
			if e != nil || c.Resource == "" || c.Resource != local.pin || c.Label != local.account {
				return nil, errRemoteLogin
			}
			grant.pin, grant.account = local.pin, local.account
		}
	}
	s.gate.Lock()
	defer s.gate.Unlock()
	e := s.transaction(func(tx *sql.Tx) error {
		r, e := activeContact(tx, t)
		if e != nil || r.binding() != c.Binding || r.RemovalPending {
			return errHostPin
		}
		old, e := accessRow(tx, t.name)
		if e != nil || old.id != c.ID {
			return errHostConflict
		}
		if _, e = tx.Exec("DELETE FROM remote_grants WHERE peer=?", t.name); e != nil {
			return e
		}
		if remove {
			return hostAudit(tx, "access.revoke", t.name, c.ID)
		}
		var count int
		if tx.QueryRow("SELECT count(*) FROM remote_grants WHERE until>?", timestamp()).Scan(&count) != nil || count >= 8 {
			return errHostQuota
		}
		if _, e = tx.Exec("INSERT INTO remote_grants VALUES(?,?,?,?,?,?,?)", grant.peer, grant.binding, grant.id, grant.scope, grant.until, grant.pin, grant.account); e != nil {
			return e
		}
		return hostAudit(tx, "access.allow."+grant.scope, t.name, grant.id)
	})
	if e != nil {
		return nil, e
	}
	s.access.mu.Lock()
	if a := s.access.servers[t.name]; a != nil {
		a.cancel()
	}
	s.access.mu.Unlock()
	s.clear19(t.name)
	s.trigger()
	return Obj{"saved": true}, nil
}
func (s *hostService) accessCall(ctx context.Context, c hostCall, t hostTarget) (Obj, error) {
	if c.Program != "" || t.name == "" {
		return nil, errHostDenied
	}
	r, e := s.accessCheck(t, c.Binding)
	if e != nil {
		return nil, e
	}
	switch c.Op {
	case "access-watch23":
		return s.watchCall23(r, c)
	case "access-quality21":
		return s.quality21(ctx, c, r)
	case "access-parked21":
		return s.parked21(r, c)
	case "access-tree21":
		return s.treeCall21(ctx, c, r)
	case "access-desktop20":
		return s.desktop20(ctx, c, r)
	case "access-files20":
		return s.fileCall20(ctx, c, r)
	case "access-route":
		return s.configure19(c, r)
	case "access-extra":
		return s.extra19(ctx, c, r)
	case "access-grant", "access-revoke":
		return s.authorizeAccess(c, t, r)
	case "access-info":
		g, e := accessRow(s.db, t.name)
		if e != nil {
			return nil, e
		}
		v := Obj{"id": g.id, "scope": g.scope, "until": g.until, "enabled": g.active() && g.binding == r.binding(), "fresh": s.recentAccess(), "inbox": s.fileHome(), "syncFolder": root22(c.Binding)}
		s.access.mu.Lock()
		if a := s.access.servers[t.name]; a != nil && a.grant == g {
			v["ready"] = a.ready.Load()
			v["active"] = a.active.Load()
		}
		s.access.mu.Unlock()
		if local, e := s.accessLocal(); e == nil {
			_, line, e := s.localSigner(r.binding())
			if e == nil {
				v["account"] = local.account
				v["pin"] = local.pin
				v["public_line"] = line
			}
		}
		v["files"] = s.recentFiles(r)
		s.info19(r, g, v)
		return v, nil
	case "access-park20", "access-open", "access-io", "access-close":
		return s.accessClientCall(ctx, c, r)
	}
	return nil, errHostDenied
}
func (s *hostService) waitAccess(ctx context.Context, g accessGrant, a *accessServer) {
	delay := time.Second
	for ctx.Err() == nil && s.allowed(g) {
		c, e := s.accessCheck(hostTarget{name: g.peer}, g.binding)
		if e != nil {
			return
		}
		p, e := makeAccessPair(s, c, true)
		if e != nil {
			return
		}
		ready := func(v bool) {
			a.ready.Store(v)
			if v {
				delay = time.Second
			}
		}
		sock, e := p.connect(ctx, accessEndpoint, ready)
		if e == nil {
			if ctx.Err() != nil || !s.allowed(g) {
				sock.Close()
				return
			}
			sess, cancel := context.WithTimeout(ctx, directDesktop23)
			a.active.Store(true)
			e = s.serveAccess(sess, p, g, sock, func() bool { return sess.Err() == nil && s.allowed(g) })
			a.active.Store(false)
			cancel()
			outcome := "end"
			if e != nil {
				outcome = "interrupted"
			}
			_ = s.accessEvent(outcome, g.peer, g.id)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(delay):
		}
		if e != nil {
			delay = min(30*time.Second, delay*2)
		}
	}
}
func (s *hostService) manageAccess(ctx context.Context) {
	var wg sync.WaitGroup
	defer wg.Wait()
	defer func() { s.access.terms.Range(func(_, v any) bool { v.(*lease19).cancel(); return true }) }()
	tick := time.NewTicker(350 * time.Millisecond)
	defer tick.Stop()
	var next, collect time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		s.access.mu.Lock()
		for _, a := range s.access.servers {
			if !s.allowed(a.grant) {
				a.cancel()
			}
		}
		for id, x := range s.access.clients {
			_, e := s.accessCheck(hostTarget{name: x.peer}, x.binding)
			if e != nil || !s.recentAccess() || timestamp()-x.touched.Load() > 90 || x.ctx.Err() != nil {
				x.cancel()
				delete(s.access.clients, id)
			}
		}
		s.access.mu.Unlock()
		if time.Now().After(collect) {
			s.clean20()
			s.db.Exec("DELETE FROM parked21 WHERE expires<=?", timestamp())
			collect = time.Now().Add(time.Hour)
		}
		if time.Now().Before(next) || !s.recentAccess() {
			continue
		}
		next = time.Now().Add(time.Second)
		rows, e := s.db.Query("SELECT peer FROM remote_grants WHERE until>? LIMIT 8", timestamp())
		if e != nil {
			continue
		}
		var peers []string
		for rows.Next() {
			var n string
			if rows.Scan(&n) == nil {
				peers = append(peers, n)
			}
		}
		rows.Close()
		for _, name := range peers {
			g, e := accessRow(s.db, name)
			if e != nil || !s.allowed(g) {
				continue
			}
			s.access.mu.Lock()
			if s.access.servers == nil {
				s.access.servers = map[string]*accessServer{}
			}
			if s.access.servers[name] == nil {
				child, cancel := context.WithCancel(ctx)
				a := &accessServer{grant: g, cancel: cancel}
				s.access.servers[name] = a
				wg.Go(func() {
					defer cancel()
					lanDone := make(chan struct{})
					go func() { defer close(lanDone); s.listen19(child, g) }()
					s.waitAccess(child, g, a)
					cancel()
					<-lanDone
					s.access.mu.Lock()
					delete(s.access.servers, name)
					s.access.mu.Unlock()
				})
			}
			s.access.mu.Unlock()
		}
	}
}
