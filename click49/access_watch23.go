package main

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"sync"
	"time"
)

// A local, pull-only subscription. No remote configuration, arbitrary
// destination, background shell, deletion or overwrite.
type watchKey23 struct{}
type watch23 struct {
	peer, binding, id, dir, state, pushGrant string
	due, until, last                         int64
	received, conflicts                      int
}

func (s *hostService) watchValid23(ctx context.Context) bool {
	id, ok := ctx.Value(watchKey23{}).(string)
	if !ok {
		return true
	}
	var found int
	return s.db.QueryRow("SELECT 1 FROM watch23 WHERE id=? AND state='running' AND until>?", id, timestamp()).Scan(&found) == nil && found == 1
}

// A colon is not a valid path character. An older binary fails closed
// on a bidirectional subscription instead of treating it as an ordinary path.
func decode27(plain string) (dir, grant string, err error) {
	if strings.HasPrefix(plain, ":both27:") {
		var ok bool
		grant, plain, ok = strings.Cut(strings.TrimPrefix(plain, ":both27:"), ":")
		if !ok || !attemptPattern.MatchString(grant) {
			return "", "", errHostStore
		}
	}
	if plain == "" || !safePath21(plain) {
		return "", "", errHostStore
	}
	return plain, grant, nil
}
func (s *hostService) outbound27(r hostContact, id string) (accessGrant, error) {
	g, e := accessRow(s.db, r.Name)
	if e != nil || g.binding != r.binding() || id != "" && id != g.id || !g.has("tree") || !g.has("large") || !g.has("share") || !s.allowed(g) {
		return accessGrant{}, errRemoteDenied
	}
	return g, nil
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
	if e == nil {
		w.dir, w.pushGrant, e = decode27(w.dir)
	}
	return
}
func (s *hostService) watchCall23(r hostContact, c hostCall) (Obj, error) {
	if c.Scope == "status" {
		w, e := s.watchGet23(r)
		if errors.Is(e, sql.ErrNoRows) {
			return Obj{"active": false}, nil
		}
		if errors.Is(e, errHostStore) && w.id != "" {
			// Permit removal of unreadable subscriptions without revealing a path.
			return Obj{"active": true, "id": w.id, "state": "invalid", "until": w.until}, nil
		}
		if e != nil {
			return nil, e
		}
		return Obj{"active": true, "id": w.id, "directory": w.dir, "both": w.pushGrant != "", "until": w.until, "last": w.last, "due": w.due, "state": w.state, "received": w.received, "conflicts": w.conflicts, "folder": root22(w.binding)}, nil
	}
	if c.Scope != "start" && c.Scope != "stop" && c.Scope != "pause" && c.Scope != "resume" && c.Scope != "now" {
		return nil, errHostInput
	}
	if c.Scope == "start" && (c.Capability == "" || !safePath21(c.Capability) || !s.recentAccess() || c.Minutes < 1 || c.Minutes > 525600) {
		return nil, errHostDenied
	}
	plain := c.Capability
	if c.Scope == "start" && c.Ref != "" {
		if c.Ref != "both27" {
			return nil, errHostInput
		}
		g, e := s.outbound27(r, "")
		if e != nil {
			return nil, e
		}
		if _, e = s.tree21(g, treeJob21{Action: "list", Dir: c.Capability}, true); e != nil {
			return nil, e
		}
		plain = ":both27:" + g.id + ":" + c.Capability
	}
	s.gate.Lock()
	defer s.gate.Unlock()
	e := s.transaction(func(tx *sql.Tx) error {
		live, e := activeContact(tx, hostTarget{name: r.Name})
		if e != nil || live.binding() != c.Binding || live.RemovalPending {
			return errHostPin
		}
		if c.Scope == "pause" || c.Scope == "resume" || c.Scope == "now" {
			return s.changeWatch24(tx, r, c)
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
		box := s.sealLine(id, c.Binding, r.Name, "in", "watch23", plain)
		if _, e := tx.Exec("INSERT INTO watch23(peer,binding,id,box,until,due,state) VALUES(?,?,?,?,?,0,'pending')", r.Name, c.Binding, id, box, timestamp()+int64(c.Minutes)*60); e != nil {
			return errHostConflict
		}
		if c.Ref == "both27" {
			return hostAudit(tx, "watch.duplex", r.Name, id)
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
	if w.pushGrant != "" {
		if _, e := s.outbound27(r, w.pushGrant); e != nil {
			return 0, 0, e
		}
	}
	saved, conflicts, err = s.exchangeDir27(ctx, r, w, ok, false)
	if err != nil || w.pushGrant == "" {
		return
	}
	sent, _, err := s.exchangeDir27(ctx, r, w, ok, true)
	if sent > 0 {
		if e := s.accessEvent("watch.sent", r.Name, w.id); e != nil && err == nil {
			err = e
		}
	}
	return saved, conflicts, err
}
func (s *hostService) exchangeDir27(ctx context.Context, r hostContact, w watch23, ok func() bool, push bool) (saved, conflicts int, err error) {
	ref, mode := "remote", "get"
	if push {
		ref, mode = "local", "put"
		ctx = context.WithValue(ctx, sendGrant27{}, w.pushGrant)
	}
	dirs := []string{w.dir}
	var jobs []hostCall
	var bytes int64
	seen := map[string]bool{}
	legacy := false
	for i := 0; i < len(dirs); i++ {
		dir := dirs[i]
		empty := true
		for page := 0; page < pages30; page++ {
			if !ok() {
				return saved, conflicts, errRemoteDenied
			}
			var v Obj
			var e error
			if !legacy {
				rows, err := s.list31(ctx, r, w, dir, push, ok)
				if err == errLegacy31 && !push {
					legacy = true
				} else if err != nil {
					return saved, conflicts, err
				} else {
					v = Obj{"tree": true, "more": false, "items": rows}
				}
			}
			if legacy {
				v, e = s.treeCall21(ctx, hostCall{Binding: w.binding, Ref: ref, Scope: "list", Capability: dir, Count: page}, r)
			}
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
				if seen[path] || len(seen) >= entries30 || bytes > 4<<30 {
					return saved, conflicts, errHostQuota
				}
				seen[path] = true
				if f.Folder {
					if !safePath21(path) {
						return saved, conflicts, errHostInput
					}
					dirs = append(dirs, path)
				} else {
					jobs = append(jobs, hostCall{Binding: w.binding, Scope: mode, Ref: "sync22", Capability: dir, Label: f.Name, After: f.Size})
				}
			}
			if v["more"] != true {
				break
			}
			if page == pages30-1 {
				return saved, conflicts, errHostQuota
			}
		}
		if empty {
			jobs = append(jobs, hostCall{Binding: w.binding, Scope: mode, Ref: "empty22", Capability: dir, Label: "Empty folder"})
		}
	}
	jobs = s.changed28(ctx, r, w, jobs, push)
	if !ok() {
		return saved, conflicts, errRemoteDenied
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

// Pause invalidates the running generation. A resumed subscription must
// never make a previously cancelled context valid again.
func (s *hostService) changeWatch24(tx *sql.Tx, r hostContact, c hostCall) error {
	var state string
	var box []byte
	var due int64
	now := timestamp()
	if err := tx.QueryRow("SELECT state,box,due FROM watch23 WHERE peer=? AND binding=? AND id=? AND until>?", r.Name, c.Binding, c.ID, now).Scan(&state, &box, &due); err != nil {
		return errHostConflict
	}
	id := c.ID
	switch c.Scope {
	case "pause":
		if state == "paused" {
			return errHostConflict
		}
		state = "paused"
		// Older clients that check only due/until must also skip paused rows.
		due = 1 << 62
	case "resume":
		if state != "paused" {
			return errHostConflict
		}
		path, e := s.openLine(c.ID, c.Binding, r.Name, "in", "watch23", box)
		if _, _, check := decode27(path); e != nil || check != nil {
			return errHostStore
		}
		id = random(16)
		box = s.sealLine(id, c.Binding, r.Name, "in", "watch23", path)
		state = "pending"
		due = now
	case "now":
		if state == "running" || state == "pending" || state == "paused" || due <= now {
			return errHostConflict
		}
		if state == "limit" {
			return errHostQuota
		}
		state = "pending"
		due = now
	default:
		return errHostInput
	}
	if _, e := tx.Exec("UPDATE watch23 SET id=?,box=?,state=?,due=? WHERE id=?", id, box, state, due, c.ID); e != nil {
		return e
	}
	return hostAudit(tx, "watch."+c.Scope, r.Name, id)
}

func (s *hostService) recoverWatches24() error {
	return s.transaction(func(tx *sql.Tx) error {
		now := timestamp()
		if _, err := tx.Exec("INSERT INTO audit(at,op,peer,ref) SELECT ?,'watch.recover',peer,id FROM watch23 WHERE state='running' AND until>?", now, now); err != nil {
			return err
		}
		_, err := tx.Exec("UPDATE watch23 SET state='pending',due=? WHERE state='running' AND until>?", now, now)
		return err
	})
}

// One statement, one owner. Never block a second peer behind a damaged
// row or an unavailable peer. Recover interrupted claims only at startup.
func (s *hostService) claimWatch24(ctx context.Context) (w watch23, err error) {
	now := timestamp()
	err = s.db.QueryRowContext(ctx, `UPDATE watch23 SET state='running' WHERE id=(
 SELECT id FROM watch23 WHERE until>? AND due<=? AND state NOT IN ('running','paused')
 ORDER BY due,peer LIMIT 1) RETURNING peer,binding,id,until`, now, now).Scan(&w.peer, &w.binding, &w.id, &w.until)
	return
}
func watchResult24(problem error) (string, int64) {
	switch {
	case problem == nil:
		return "ok", 300
	case errors.Is(problem, errHostQuota):
		return "limit", 3600
	case errors.Is(problem, errHostConflict):
		return "busy", 30
	case errors.Is(problem, errRemoteOffline):
		return "offline", 120
	case errors.Is(problem, errRemoteDenied), errors.Is(problem, errHostPin), errors.Is(problem, errHostDenied):
		return "denied", 300
	case errors.Is(problem, errHostStore):
		return "invalid", 3600
	default:
		return "retry", 120
	}
}
func (s *hostService) finishWatch24(w watch23, problem error) error {
	state, delay := watchResult24(problem)
	return s.transaction(func(tx *sql.Tx) error {
		now := timestamp()
		res, e := tx.Exec("UPDATE watch23 SET state=?,last=CASE WHEN ?='ok' THEN ? ELSE last END,due=? WHERE id=? AND state='running' AND until>?", state, state, now, now+delay, w.id, now)
		if e != nil {
			return e
		}
		if n, _ := res.RowsAffected(); n == 1 {
			return hostAudit(tx, "watch."+state, w.peer, w.id)
		}
		return nil
	})
}
func (s *hostService) watchTick23(ctx context.Context) error {
	if !s.recentAccess() {
		return errRemoteOffline
	}
	job, e := s.claimWatch24(ctx)
	if e != nil {
		return e
	}
	r, problem := s.accessCheck(hostTarget{name: job.peer}, job.binding)
	if problem == nil {
		w, err := s.watchGet23(r)
		if err != nil || w.id != job.id || w.state != "running" {
			problem = errHostStore
		} else {
			_, _, problem = s.pull23(ctx, r, w)
		}
	}
	if err := s.finishWatch24(job, problem); err != nil {
		return err
	}
	return problem
}

// A network change can bring offline subscriptions back earlier. Only
// wake transient failures. Never alter a pause, denial or running claim.
func (s *hostService) networkRecovered26(ctx context.Context) error {
	now := timestamp()
	_, err := s.db.ExecContext(ctx, "UPDATE watch23 SET due=? WHERE state IN ('offline','retry') AND until>? AND due>? AND due<=?", now, now, now, now+120)
	return err
}
func (s *hostService) watches23(ctx context.Context) {
	var previous [32]byte
	var wasOffline bool
	var lastWake time.Time
	var wg sync.WaitGroup
	for worker := range 2 {
		wg.Go(func() {
			tick := time.NewTicker(5 * time.Second)
			defer tick.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-tick.C:
					if worker == 0 {
						current := networkStamp22()
						online := s.recentAccess()
						if online && (wasOffline || previous != ([32]byte{}) && current != previous) && time.Since(lastWake) >= 30*time.Second {
							if s.networkRecovered26(ctx) == nil {
								lastWake = time.Now()
							}
						}
						previous = current
						wasOffline = !online
					}
					_ = s.watchTick23(ctx)
				}
			}
		})
	}
	wg.Wait()
}
