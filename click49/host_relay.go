package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"time"
)

// The feed carries invalidations only. Every pull verifies the signed account,
// contact, device roster, line, time and relationship. This version pins two
// primary hosts and never silently enlarges the set of decryption keys.
func (s *hostService) syncPeer(c hostContact) error {
	k := s.app.keys
	target, _, e := peer(c.Card)
	if e != nil {
		return e
	}
	p := Obj{"name": s.app.Name, "target": target, "epoch": c.Epoch, "after": int64(0)}
	// The tag is a transport hint, never a credential. Forget it on any
	// failed sync. Reattach only after verified local commit and all ACKs.
	tag := s.takePage29(c)
	k.fields("sync", p)
	p["kind"] = "sync50"
	v, e := k.postName("sync", Obj{"msg": signed50(k.ed, p), "syncTag": tag})
	if e != nil {
		return e
	}
	roster, e := s.app.roster(v, c.Card)
	if e != nil || v.Remote.Msg.P["name"] != c.Name || len(roster) != 2 || len(v.Devices) != 0 {
		return errHostPin
	}
	if !validPage29(v, tag) {
		return errProof
	}
	ids, e := s.ingest(c, target, v)
	if e != nil {
		return e
	}
	// Database commit comes first. Repeating a lost ACK only resubmits the
	// original IDs. A watch event or a relay response never counts as a receipt.
	for len(ids) > 0 {
		n := min(20, len(ids))
		if _, e = k.names("confirm", Obj{"name": s.app.Name, "target": target, "epoch": c.Epoch, "items": strings.Join(ids[:n], ","), "stage": "opened"}, nil, nil); e != nil {
			return e
		}
		if e = s.transaction(func(tx *sql.Tx) error {
			for _, id := range ids[:n] {
				if _, e := tx.Exec("UPDATE messages SET ack=1 WHERE local_id=? AND epoch=? AND dir='in'", id, c.Epoch); e != nil {
					return e
				}
			}
			return nil
		}); e != nil {
			return e
		}
		ids = ids[n:]
	}
	if v.Unchanged {
		s.unchanged29++
	}
	s.keepPage29(c, v.SyncTag)
	for range 6 {
		done, e := s.flushOne(c, target, roster)
		if e != nil || done {
			return e
		}
	}
	s.trigger()
	return nil
}

func advanceHost(tx *sql.Tx, c hostContact, id, stage string) error {
	ranks := map[string]int{"sending": 1, "unconfirmed": 1, "relay_saved": 2, "receipt_timeout": 2, "device_received": 3, "program_processed": 4, "operation_completed": 5}
	if ranks[stage] < 2 || !digestLink(id) {
		return errHostInput
	}
	var current string
	e := tx.QueryRow("SELECT stage FROM messages WHERE wire_id=? AND peer=? AND epoch=? AND dir='out'", id, c.Name, c.Epoch).Scan(&current)
	if errors.Is(e, sql.ErrNoRows) {
		return nil
	}
	if e != nil {
		return e
	}
	if ranks[current] == 0 || ranks[current] >= ranks[stage] {
		return nil
	}
	if _, e = tx.Exec("UPDATE messages SET stage=?,changed=?,envelope=NULL WHERE wire_id=? AND peer=? AND epoch=? AND dir='out'", stage, timestamp(), id, c.Name, c.Epoch); e != nil {
		return e
	}
	return hostAudit(tx, stage, c.Name, id)
}

func (s *hostService) ingest(c hostContact, target string, v Page) ([]string, error) {
	if len(v.Lines) > 100 || len(v.Proofs) > 100 {
		return nil, errProof
	}
	k := s.app.keys
	actual, _, err := peer(c.Card)
	if err != nil || actual != target || actual == k.pub {
		return nil, errHostPin
	}
	roster := contactKeys{k.pub: nil, target: nil}
	keys := roster.keys()
	fingerprint := roster.fingerprint()
	receipts := map[string]bool{}
	ids := []string{}
	e := s.transaction(func(tx *sql.Tx) error {
		r, e := contact(tx, c.Name)
		if e != nil || r.Card != c.Card || r.Epoch != c.Epoch || r.State != "connected" {
			return errHostPin
		}
		for _, proof := range v.Proofs {
			if directProof(proof, k.pub, target, c.Epoch, proof.ID) {
				if e := advanceHost(tx, c, proof.ID, "device_received"); e != nil {
					return e
				}
			} else if directProof(proof, target, k.pub, c.Epoch, proof.ID) {
				receipts[proof.ID] = true
			}
		}
		var total int
		if e = tx.QueryRow("SELECT count(*) FROM messages").Scan(&total); e != nil {
			return e
		}
		var seq int64
		seen := map[string]bool{}
		for _, l := range v.Lines {
			if l.Seq <= seq || l.Seq > maxSequence {
				return errProof
			}
			seq = l.Seq
			id := ref(l.Msg)
			if seen[id] || l.Cert != nil || l.Msg.P["sender"] != l.Msg.P["key"] {
				continue
			}
			expected := c.Name
			if l.Msg.P["sender"] == k.pub {
				expected = s.app.Name
			}
			if l.Msg.P["name"] != expected || l.Msg.P["roster"] != fingerprint {
				continue
			}
			var boxes [][]string
			if json.Unmarshal([]byte(str(l.Msg.P, "boxes")), &boxes) != nil || len(boxes) != 2 ||
				len(boxes[0]) != 2 || len(boxes[1]) != 2 || boxes[0][0] != keys[0] || boxes[1][0] != keys[1] {
				continue
			}
			seen[id] = true
			var ack int
			found := tx.QueryRow("SELECT ack FROM messages WHERE local_id=? AND epoch=? AND peer=? AND dir='in'", id, c.Epoch, c.Name).Scan(&ack)
			if found == nil && ack == 1 {
				continue
			}
			if found != nil && !errors.Is(found, sql.ErrNoRows) {
				return found
			}
			text, e := k.readLine(l, k.pub, target, c.Epoch)
			if e != nil || text == "" {
				continue
			}
			if l.Msg.P["sender"] == k.pub {
				if e = advanceHost(tx, c, id, "relay_saved"); e != nil {
					return e
				}
				continue
			}
			if l.Msg.P["key"] != target {
				continue
			}
			if found != nil {
				at := num(l.Msg.P["at"])
				p, e := parseHostLine(text, at)
				if e != nil {
					continue
				}
				if p.Parent != "" {
					if e = s.checkParent(tx, c, p, "out"); e != nil {
						if errors.Is(e, errHostInput) || errors.Is(e, errHostDenied) {
							continue
						}
						return e
					}
				}
				if total >= 10000 {
					return errHostQuota
				}
				b := s.sealLine(id, c.Epoch, c.Name, "in", p.Kind, text)
				_, e = tx.Exec("INSERT INTO messages(local_id,wire_id,peer,epoch,dir,kind,body,stage,created,changed,parent) VALUES(?,?,?,?,'in',?,?,'device_received',?,?,?)", id, id, c.Name, c.Epoch, p.Kind, b, at, timestamp(), p.Parent)
				if e != nil {
					return e
				}
				total++
				if e = hostAudit(tx, "receive."+p.Kind, c.Name, id); e != nil {
					return e
				}
				switch p.Kind {
				case "receipt":
					e = advanceHost(tx, c, p.Parent, p.Stage)
				case "cap.result":
					e = advanceHost(tx, c, p.Parent, "operation_completed")
				case "cap.decision":
					e = advanceHost(tx, c, p.Parent, "program_processed")
				}
				if e != nil {
					return e
				}
			}
			if receipts[id] {
				if _, e = tx.Exec("UPDATE messages SET ack=1 WHERE local_id=? AND epoch=? AND dir='in'", id, c.Epoch); e != nil {
					return e
				}
			} else {
				ids = append(ids, id)
			}
		}
		return nil
	})
	return ids, e
}

type hostDispatch struct {
	id, wire, lease string
	msg             Signed
}

func discardHost(tx *sql.Tx, c hostContact, d hostDispatch, stage string) error {
	if d.wire != "" {
		stage = "unconfirmed"
	}
	if _, e := tx.Exec("UPDATE messages SET stage=?,changed=? WHERE local_id=?", stage, timestamp(), d.id); e != nil {
		return e
	}
	return hostAudit(tx, stage, c.Name, d.id)
}

// Before the first POST persist the exact signed ciphertext. A lost reply,
// process kill or restart can never turn a retry into a second message.
func (s *hostService) prepare(tx *sql.Tx, c hostContact, target string, roster contactKeys) (hostDispatch, error) {
	var d hostDispatch
	current, e := contact(tx, c.Name)
	if e != nil || current.Card != c.Card || current.Epoch != c.Epoch || current.State != "connected" {
		return d, errHostPin
	}
	var b, wire []byte
	var created, sent int64
	var kind string
	e = tx.QueryRow("SELECT local_id,coalesce(wire_id,''),coalesce(lease,''),kind,created,body,envelope,coalesce(sent_at,0) FROM messages WHERE peer=? AND epoch=? AND dir='out' AND stage IN('local_pending','sending') ORDER BY n LIMIT 1", c.Name, c.Epoch).Scan(&d.id, &d.wire, &d.lease, &kind, &created, &b, &wire, &sent)
	if errors.Is(e, sql.ErrNoRows) {
		return d, nil
	}
	if e != nil {
		return d, e
	}
	if !validLease(tx, d.lease, c) {
		return d, discardHost(tx, c, d, "cancelled")
	}
	now := timestamp()
	if created > now+30 || created <= now-hostRetention {
		return d, discardHost(tx, c, d, "expired")
	}
	text, e := s.openLine(d.id, c.Epoch, c.Name, "out", kind, b)
	if e != nil {
		return d, e
	}
	p, e := parseHostLine(text, created)
	if e != nil || p.Kind != kind {
		return d, errHostStore
	}
	if p.Until != 0 && p.Until <= now {
		return d, discardHost(tx, c, d, "expired")
	}
	if p.Parent != "" {
		// A delayed response cannot revive an expired request or a cancelled decision.
		var parentBody []byte
		var parentKind string
		var parentAt int64
		if e = tx.QueryRow("SELECT body,kind,created FROM messages WHERE wire_id=? AND dir='in' AND epoch=? AND peer=?", p.Parent, c.Epoch, c.Name).Scan(&parentBody, &parentKind, &parentAt); e != nil {
			return d, discardHost(tx, c, d, "cancelled")
		}
		raw, e := s.openLine(p.Parent, c.Epoch, c.Name, "in", parentKind, parentBody)
		if e != nil {
			return d, e
		}
		parent, e := parseHostLine(raw, parentAt)
		if e != nil || parent.Until != 0 && parent.Until <= now {
			return d, discardHost(tx, c, d, "expired")
		}
		if p.Kind == "cap.result" {
			var delivered int
			if e = tx.QueryRow("SELECT count(*) FROM messages WHERE epoch=? AND peer=? AND dir='out' AND parent=? AND kind='cap.decision' AND stage IN('relay_saved','device_received')", c.Epoch, c.Name, p.Parent).Scan(&delivered); e != nil {
				return d, e
			}
			if delivered != 1 {
				return d, discardHost(tx, c, d, "cancelled")
			}
		}
	}
	k := s.app.keys
	if d.wire != "" {
		if sent+repeatWindow <= now || sent > now+15 {
			return d, discardHost(tx, c, d, "unconfirmed")
		}
		var m Signed
		dec := json.NewDecoder(bytes.NewReader(wire))
		dec.UseNumber()
		if dec.Decode(&m) != nil || ref(m) != d.wire || m.P["sender"] != k.pub || m.P["key"] != k.pub || m.P["roster"] != roster.fingerprint() || m.P["name"] != s.app.Name || num(m.P["at"]) != sent {
			return d, errHostStore
		}
		plain, e := k.readLine(Line{Msg: m}, k.pub, target, c.Epoch)
		if e != nil || text != plain {
			return d, errHostStore
		}
		d.msg = m
		return d, nil
	}
	// A thread retains 100 envelopes, shared by the two directions. Reserve
	// capacity for replies. Leave excess messages safely on disk until signed
	// receipts create room. A retry never consumes another relay slot.
	var outstanding int
	if e = tx.QueryRow("SELECT count(*) FROM messages WHERE peer=? AND epoch=? AND dir='out' AND stage IN ('relay_saved','unconfirmed') AND sent_at>?", c.Name, c.Epoch, now-hostRetention).Scan(&outstanding); e != nil {
		return d, e
	}
	if outstanding >= hostRelayWindow {
		return hostDispatch{}, nil
	}
	m, e := k.encryptLine(Obj{"name": s.app.Name, "sender": k.pub, "target": target, "epoch": c.Epoch}, roster, text)
	if e != nil {
		return d, e
	}
	d.msg = m
	d.wire = ref(m)
	encoded, e := json.Marshal(m)
	if e != nil {
		return d, e
	}
	_, e = tx.Exec("UPDATE messages SET wire_id=?,envelope=?,sent_at=?,changed=?,stage='sending' WHERE local_id=?", d.wire, encoded, num(m.P["at"]), now, d.id)
	return d, e
}

func (s *hostService) flushOne(c hostContact, target string, roster contactKeys) (bool, error) {
	// Revocation and submission have a single local order. Already accepted
	// ciphertext cannot be recalled. Future attempts see the revoked lease.
	s.gate.Lock()
	defer s.gate.Unlock()
	var d hostDispatch
	e := s.transaction(func(tx *sql.Tx) error { var e error; d, e = s.prepare(tx, c, target, roster); return e })
	if e != nil || d.id == "" {
		return true, e
	}
	if d.msg.Sig == "" {
		return false, nil
	}
	if !validLease(s.db, d.lease, c) {
		return true, s.transaction(func(tx *sql.Tx) error { return discardHost(tx, c, d, "cancelled") })
	}
	a, e := s.app.keys.postName("line", Obj{"msg": d.msg})
	if e != nil {
		return true, e
	}
	if a.ID != d.wire {
		return true, errProof
	}
	return false, s.transaction(func(tx *sql.Tx) error { return advanceHost(tx, c, d.wire, "relay_saved") })
}

const hostRelayWindow = 40

// The directory supplies invalidations, not a trustworthy message cursor.
// Reserve turns for less active contacts even under sustained outbound load.
func (s *hostService) schedule(peers []hostContact) ([]hostContact, error) {
	friends := make([]hostContact, 0, len(peers))
	for _, r := range peers {
		if r.State == "connected" {
			friends = append(friends, r)
		}
	}
	n := len(friends)
	s.stats.Lock()
	s.sweep = n
	s.stats.Unlock()
	if n == 0 {
		return nil, nil
	}
	j := slices.IndexFunc(friends, func(r hostContact) bool { return r.Name > s.nextPeer })
	if j > 0 {
		friends = append(friends[j:n:n], friends[:j]...)
	}
	if n <= 1 {
		return friends, nil
	}
	prio := make([]hostContact, 0, 6)
	chosen := map[string]bool{}
	for _, r := range friends {
		var ready int
		if e := s.db.QueryRow("SELECT EXISTS(SELECT 1 FROM messages WHERE peer=? AND epoch=? AND dir='out' AND stage IN('local_pending','sending'))", r.Name, r.Epoch).Scan(&ready); e != nil {
			return nil, e
		}
		if ready == 1 {
			prio = append(prio, r)
			chosen[r.Name] = true
		}
		if len(prio) == 2 {
			break
		}
	}
	for _, r := range friends {
		if !chosen[r.Name] {
			prio = append(prio, r)
		}
		if len(prio) == min(n, 6) {
			break
		}
	}
	return prio, nil
}

const hostPullLimit = 48

func (s *hostService) admitPull(now int64) bool {
	for len(s.pulls) > 0 && s.pulls[0] < now-60 {
		s.pulls = s.pulls[1:]
	}
	if len(s.pulls) >= hostPullLimit {
		return false
	}
	s.pulls = append(s.pulls, now)
	return true
}

func (s *hostService) syncAll(ctx context.Context) error {
	return s.syncContacts(ctx, false, hostTarget{})
}

func (s *hostService) syncContacts(ctx context.Context, once bool, target hostTarget) error {
	s.netMu.Lock()
	defer s.netMu.Unlock()
	if e := s.expireMessages(timestamp()); e != nil {
		return e
	}
	if e := s.refreshPeers(); e != nil {
		return e
	}
	peers, e := s.contacts()
	if e != nil {
		return e
	}
	switch {
	case target.name != "":
		pinned, e := activeContact(s.db, target)
		if e != nil {
			return e
		}
		peers = []hostContact{pinned}
	case once:
		// A foreground invocation has no in-memory polling cursor. Avoid
		// repeatedly serving only the first six contacts on the next call.
		peers = slices.DeleteFunc(peers, func(c hostContact) bool { return c.State != "connected" })
		if len(peers) > hostPullLimit {
			return errHostPickPeer
		}
	default:
		peers, e = s.schedule(peers)
		if e != nil {
			return e
		}
	}
	var first error
	for _, c := range peers {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if !s.admitPull(timestamp()) {
			return errNameRate
		}
		s.nextPeer = c.Name
		if e = s.syncPeer(c); e != nil {
			if first == nil {
				first = e
			}
			if errors.Is(e, errNameRate) || errors.Is(e, errChatNetwork) {
				break
			}
		}
	}
	return first
}
func (s *hostService) runSync(ctx context.Context) error {
	e := s.syncAll(ctx)
	s.stats.Lock()
	defer s.stats.Unlock()
	s.fault = ""
	if e == nil {
		s.lastOK = timestamp()
	} else {
		s.fault = hostReason(e)
	}
	return e
}
func (s *hostService) pump(ctx context.Context) {
	feed := s.app.liveFeed
	delay := time.Duration(0)
	failures := 0
	for {
		feed.mu.Lock()
		changed := feed.changed
		feed.mu.Unlock()
		select {
		case <-ctx.Done():
			return
		case <-time.After(delay):
		case <-changed:
		case <-s.wake:
		}
		// Coalesce receipt bursts and preserve a low fallback poll rate if WSS
		// is unavailable. Do not spin on a peer error or create reply loops.
		select {
		case <-time.After(350 * time.Millisecond):
		case <-ctx.Done():
			return
		}
		select {
		case <-s.wake:
		default:
		}
		feed.mu.Lock()
		rev := feed.rev.Version
		ready := feed.ready29
		feed.mu.Unlock()
		e := s.runSync(ctx)
		if ctx.Err() != nil {
			return
		}
		feed.mu.Lock()
		again := feed.rev.Version != rev
		online := feed.rev.Online
		feed.mu.Unlock()
		if e != nil {
			failures = min(failures+1, 6)
			delay = time.Second << failures
			if errors.Is(e, errNameRate) {
				delay = max(delay, 60*time.Second)
			}
			if !s.retrySync29(ctx, e, delay, ready) {
				return
			}
			delay = 0
		} else {
			failures = 0
			delay = 35 * time.Second
			if online {
				delay = 4 * time.Minute
				var remoteCount int
				if s.db.QueryRow("SELECT count(*) FROM remote_grants WHERE until>?", timestamp()).Scan(&remoteCount) == nil && remoteCount > 0 {
					delay = 40 * time.Second
				}
			}
			s.stats.Lock()
			if s.sweep > 6 {
				delay = 12 * time.Second
			}
			s.stats.Unlock()
			if again {
				s.trigger()
			}
		}
	}
}
