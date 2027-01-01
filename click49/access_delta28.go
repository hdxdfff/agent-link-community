package main

import (
	"context"
	"golang.org/x/crypto/ssh"
	"time"
)

// One bounded, authenticated comparison per small-file batch. No file bytes,
// writes, arbitrary paths, timestamps or persistent hash cache in this protocol.
const delta28 = "manifest28@agentlink"
const batch28 = 24
const small28 = 256 << 10

func (s *hostService) present28(binding string, q job20) bool {
	for _, changed := range []bool{false, true} {
		if s.completed20(destination22(binding, q, q.Hash, changed), q, q.Hash) {
			return true
		}
	}
	return false
}

func (s *hostService) hash28(g accessGrant, q job20) (string, error) {
	f, h, e := s.source20(g, q)
	if f != nil {
		f.Close()
	}
	return h, e
}

func permits28(g accessGrant, mode string) bool {
	return g.has("large") && (mode == "get" && g.has("tree") && g.has("share") || mode == "put" && g.files() && g.has("folders"))
}

func (s *hostService) serveDelta28(g accessGrant, ch ssh.NewChannel, valid func() bool) error {
	mode := string(ch.ExtraData())
	if !permits28(g, mode) || !valid() {
		_ = ch.Reject(ssh.Prohibited, "denied")
		return errRemoteDenied
	}
	stream, req, e := ch.Accept()
	if e != nil {
		return e
	}
	defer stream.Close()
	go ssh.DiscardRequests(req)
	var jobs []job20
	if hear20(stream, &jobs) != nil || len(jobs) < 2 || len(jobs) > batch28 {
		return errHostInput
	}
	result := make([]string, len(jobs))
	for i, q := range jobs {
		if !valid() || !q.Sync || q.Empty || q.Kind != mode || !q.validFolder22() || q.Size < 0 || q.Size > small28 {
			return errRemoteDenied
		}
		if mode == "get" {
			if q.Hash != "" {
				return errHostInput
			}
			result[i], e = s.hash28(g, q)
			if e != nil {
				return e
			}
		} else {
			if !digestLink(q.Hash) {
				return errHostInput
			}
			if s.present28(g.binding, q) {
				result[i] = q.Hash
			}
		}
	}
	if !valid() {
		return errRemoteDenied
	}
	return tell20(stream, result)
}

// An unavailable extension or malformed response skips nothing. The ordinary
// transfer will independently require all original permissions and digests.
func (s *hostService) compare28(parent context.Context, r hostContact, w watch23, group []hostCall, push bool) []bool {
	if len(group) < 2 || len(group) > batch28 || w.binding != r.binding() {
		return nil
	}
	ctx, cancel := context.WithTimeout(parent, 45*time.Second)
	defer cancel()
	var g accessGrant
	mode := "get"
	if push {
		mode = "put"
		var e error
		g, e = s.outbound27(r, w.pushGrant)
		if e != nil || w.pushGrant == "" {
			return nil
		}
	}
	valid := func() bool {
		_, e := s.accessCheck(hostTarget{name: r.Name}, w.binding)
		return e == nil && ctx.Err() == nil && s.watchValid23(ctx) && s.recentAccess() && (!push || s.allowed(g))
	}
	if !valid() {
		return nil
	}
	if _, busy := s.access.locks.LoadOrStore(r.Name, true); busy {
		return nil
	}
	defer s.access.locks.Delete(r.Name)
	jobs := make([]job20, len(group))
	for i, c := range group {
		q := job20{Sync: true, Kind: mode, Dir: c.Capability, Name: c.Label, Size: c.After}
		if c.Binding != w.binding || c.Scope != mode || c.Ref != "sync22" || !q.validFolder22() || q.Size < 0 || q.Size > small28 {
			return nil
		}
		if push {
			var e error
			q.Hash, e = s.hash28(g, q)
			if e != nil {
				return nil
			}
		}
		jobs[i] = q
	}
	p, e := makeAccessPair(s, r, false)
	if e != nil || !valid() {
		return nil
	}
	ch, sock, _, e := s.open19(ctx, r, p, delta28, []byte(mode))
	if e != nil {
		return nil
	}
	defer sock.Close()
	defer ch.Close()
	stop := context.AfterFunc(ctx, func() { sock.Close() })
	defer stop()
	var hashes []string
	if !valid() || tell20(ch, jobs) != nil || hear20(ch, &hashes) != nil || len(hashes) != len(jobs) || !valid() {
		return nil
	}
	same := make([]bool, len(group))
	for i, h := range hashes {
		q := jobs[i]
		if push {
			if h != "" && h != q.Hash {
				return nil
			}
			same[i] = h != ""
		} else {
			if !digestLink(h) {
				return nil
			}
			q.Hash = h
			same[i] = s.present28(w.binding, q)
		}
	}
	if !valid() {
		return nil
	}
	return same
}
func (s *hostService) changed28(ctx context.Context, r hostContact, w watch23, jobs []hostCall, push bool) []hostCall {
	var pending, group []hostCall
	flush := func() {
		same := s.compare28(ctx, r, w, group, push)
		for i, c := range group {
			if same == nil || !same[i] {
				pending = append(pending, c)
			}
		}
		group = group[:0]
	}
	for _, c := range jobs {
		if c.Ref != "sync22" || c.After > small28 {
			flush()
			pending = append(pending, c)
			continue
		}
		group = append(group, c)
		if len(group) == batch28 {
			flush()
		}
	}
	flush()
	return pending
}
