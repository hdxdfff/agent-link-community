package main

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// A local, pull-only subscription. No remote configuration, arbitrary
// destination, background shell, deletion or overwrite.
type watchKey23 struct{}
type watch23 struct {
	peer, binding, id, dir, state string
	due, until, last              int64
	received, conflicts           int
}

func (s *hostService) watchValid23(ctx context.Context) bool {
	id, ok := ctx.Value(watchKey23{}).(string)
	if !ok {
		return true
	}
	var found int
	return s.db.QueryRow("SELECT 1 FROM watch23 WHERE id=? AND until>?", id, timestamp()).Scan(&found) == nil && found == 1
}
func (s *hostService) watchGet23(r hostContact) (w watch23, e error) {
	var box []byte
	w.peer = r.Name
	w.binding = r.binding()
	e = s.db.QueryRow("SELECT id,box,until,due,state,last,received,conflicts FROM watch23 WHERE peer=? AND binding=? AND until>?", w.peer, w.binding, timestamp()).Scan(&w.id, &box, &w.until, &w.due, &w.state, &w.last, &w.received, &w.conflicts)
	if e != nil {
		return
	}
	w.dir, e = s.openLine(w.id, w.binding, w.peer, "in", "watch23", box)
	if w.dir == "" || !safePath21(w.dir) {
		e = errHostStore
	}
	return
}
func (s *hostService) watchCall23(r hostContact, c hostCall) (Obj, error) {
	if c.Scope == "status" {
		w, e := s.watchGet23(r)
		if errors.Is(e, sql.ErrNoRows) {
			return Obj{"active": false}, nil
		}
		if e != nil {
			return nil, e
		}
		return Obj{"active": true, "id": w.id, "directory": w.dir, "until": w.until, "last": w.last, "due": w.due, "state": w.state, "received": w.received, "conflicts": w.conflicts, "folder": root22(w.binding)}, nil
	}
	if c.Scope != "start" && c.Scope != "stop" {
		return nil, errHostInput
	}
	if c.Scope == "start" && (c.Capability == "" || !safePath21(c.Capability) || !s.recentAccess() || c.Minutes < 1 || c.Minutes > 525600) {
		return nil, errHostDenied
	}
	s.gate.Lock()
	defer s.gate.Unlock()
	e := s.transaction(func(tx *sql.Tx) error {
		live, e := activeContact(tx, hostTarget{name: r.Name})
		if e != nil || live.binding() != c.Binding || live.RemovalPending {
			return errHostPin
		}
		if c.Scope == "stop" {
			res, err := tx.Exec("DELETE FROM watch23 WHERE peer=? AND binding=? AND id=?", r.Name, c.Binding, c.ID)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n != 1 {
				return errHostConflict
			}
			return hostAudit(tx, "watch.stop", r.Name, c.ID)
		}
		if _, e := tx.Exec("DELETE FROM watch23 WHERE until<=?", timestamp()); e != nil {
			return e
		}
		var n int
		if tx.QueryRow("SELECT count(*) FROM watch23").Scan(&n) != nil || n >= 8 {
			return errHostQuota
		}
		id := random(16)
		box := s.sealLine(id, c.Binding, r.Name, "in", "watch23", c.Capability)
		if _, e := tx.Exec("INSERT INTO watch23(peer,binding,id,box,until,due,state) VALUES(?,?,?,?,?,0,'pending')", r.Name, c.Binding, id, box, timestamp()+int64(c.Minutes)*60); e != nil {
			return errHostConflict
		}
		return hostAudit(tx, "watch.start", r.Name, id)
	})
	return Obj{"saved": e == nil}, e
}

func (s *hostService) pull23(parent context.Context, r hostContact, w watch23) (saved, conflicts int, err error) {
	ctx, cancel := context.WithTimeout(context.WithValue(parent, watchKey23{}, w.id), 25*time.Minute)
	defer cancel()
	// Cancellation closes in-flight sockets as well as preventing new requests.
	go func() {
		tick := time.NewTicker(time.Second)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
				if !s.watchValid23(ctx) {
					cancel()
					return
				}
			}
		}
	}()
	ok := func() bool { return ctx.Err() == nil && s.watchValid23(ctx) && s.recentAccess() }
	dirs := []string{w.dir}
	var jobs []hostCall
	var bytes int64
	seen := map[string]bool{}
	for i := 0; i < len(dirs); i++ {
		dir := dirs[i]
		empty := true
		for page := 0; page < 5; page++ {
			if !ok() {
				return saved, conflicts, errRemoteDenied
			}
			v, e := s.treeCall21(ctx, hostCall{Binding: w.binding, Ref: "remote", Scope: "list", Capability: dir, Count: page}, r)
			if e != nil {
				return saved, conflicts, e
			}
			if v["tree"] != true {
				return saved, conflicts, errRemoteDenied
			}
			for _, f := range v["items"].([]entry21) {
				empty = false
				path := dir + "/" + f.Name
				bytes += f.Size
				if seen[path] || len(seen) >= 200 || bytes > 4<<30 {
					return saved, conflicts, errHostQuota
				}
				seen[path] = true
				if f.Folder {
					if !safePath21(path) {
						return saved, conflicts, errHostInput
					}
					dirs = append(dirs, path)
				} else {
					jobs = append(jobs, hostCall{Binding: w.binding, Scope: "get", Ref: "sync22", Capability: dir, Label: f.Name, After: f.Size})
				}
			}
			if v["more"] != true {
				break
			}
			if page == 4 {
				return saved, conflicts, errHostQuota
			}
		}
		if empty {
			jobs = append(jobs, hostCall{Binding: w.binding, Scope: "get", Ref: "empty22", Capability: dir, Label: "Empty folder"})
		}
	}
	for _, q := range jobs {
		for part := 0; ; part++ {
			if part > 65 || !ok() {
				return saved, conflicts, errRemoteDenied
			}
			v, e := s.fileCall20(ctx, q, r)
			if e != nil {
				return saved, conflicts, e
			}
			if v["done"] == true {
				if v["skipped"] != true {
					saved++
					if v["changed"] == true {
						conflicts++
					}
				}
				break
			}
			q.Resource = str(v, "sha256")
		}
	}
	return
}
func (s *hostService) watchTick23(ctx context.Context) error {
	if !s.recentAccess() {
		return errRemoteOffline
	}
	var name, binding string
	if e := s.db.QueryRow("SELECT peer,binding FROM watch23 WHERE until>? AND due<=? ORDER BY due LIMIT 1", timestamp(), timestamp()).Scan(&name, &binding); e != nil {
		return e
	}
	r, e := s.accessCheck(hostTarget{name: name}, binding)
	if e != nil {
		return e
	}
	w, e := s.watchGet23(r)
	if e != nil {
		return e
	}
	if _, e = s.db.Exec("UPDATE watch23 SET state='running' WHERE id=?", w.id); e != nil {
		return e
	}
	count, conflicts, problem := s.pull23(ctx, r, w)
	state := "ok"
	delay := int64(300)
	last := w.last
	if problem == nil {
		last = timestamp()
	} else {
		state = "retry"
		delay = 120
		if errors.Is(problem, errHostQuota) {
			state = "limit"
			delay = 3600
		}
	}
	e = s.transaction(func(tx *sql.Tx) error {
		res, e := tx.Exec("UPDATE watch23 SET state=?,last=?,due=?,received=received+?,conflicts=conflicts+? WHERE id=?", state, last, timestamp()+delay, count, conflicts, w.id)
		if e != nil {
			return e
		}
		if n, _ := res.RowsAffected(); n == 1 {
			return hostAudit(tx, "watch."+state, r.Name, w.id)
		}
		return nil
	})
	if e != nil {
		return e
	}
	return problem
}
func (s *hostService) watches23(ctx context.Context) {
	tick := time.NewTicker(10 * time.Second)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			_ = s.watchTick23(ctx)
		}
	}
}
