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
const entries30 = 10000
const pages30 = (entries30 + 49) / 50
const batch31 = batch30 * 3
const delta31 = "manifest31@agentlink"
const delta30 = "manifest30@agentlink"
const batch30 = batch28 * 16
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
	if ch.ChannelType() == delta30 || ch.ChannelType() == delta31 {
		limit := batch30
		if ch.ChannelType() == delta31 {
			limit = batch31
		}
		var count int
		if hear20(stream, &count) != nil || count <= batch28 || count > limit {
			return errHostInput
		}
		for len(jobs) < count {
			var page []job20
			if !valid() || hear20(stream, &page) != nil || len(page) != min(batch28, count-len(jobs)) {
				return errHostInput
			}
			jobs = append(jobs, page...)
		}
	} else if hear20(stream, &jobs) != nil || len(jobs) < 2 || len(jobs) > batch28 {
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
	for start := 0; start < len(result); start += batch30 {
		if !valid() || tell20(stream, result[start:min(start+batch30, len(result))]) != nil {
			return errTransfer
		}
	}
	return nil
}

// An unavailable extension or malformed response skips nothing. The ordinary
// transfer will independently require all original permissions and digests.
func (s *hostService) compare28(parent context.Context, r hostContact, w watch23, group []hostCall, push bool) []bool {
	if len(group) < 2 || len(group) > batch31 || w.binding != r.binding() {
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
	kind := delta28
	if len(jobs) > batch28 {
		kind = delta30
		if len(jobs) > batch30 {
			kind = delta31
		}
	}
	ch, sock, _, e := s.open19(ctx, r, p, kind, []byte(mode))
	if e != nil {
		return nil
	}
	defer sock.Close()
	defer ch.Close()
	stop := context.AfterFunc(ctx, func() { sock.Close() })
	defer stop()
	var hashes []string
	if kind != delta28 && (!valid() || tell20(ch, len(jobs)) != nil) {
		return nil
	}
	for start := 0; start < len(jobs); start += batch28 {
		if !valid() || tell20(ch, jobs[start:min(start+batch28, len(jobs))]) != nil {
			return nil
		}
	}
	for len(hashes) < len(jobs) {
		var part []string
		if !valid() || hear20(ch, &part) != nil || len(part) != min(batch30, len(jobs)-len(hashes)) || !valid() {
			return nil
		}
		hashes = append(hashes, part...)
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
	size := batch31
	flush := func() {
		for len(group) > 0 {
			part := group[:min(size, len(group))]
			same := s.compare28(ctx, r, w, part, push)
			if same == nil && len(part) > batch28 && ctx.Err() == nil {
				// Older peers still understand the original bounded manifest.
				if len(part) > batch30 {
					size = batch30
				} else {
					size = batch28
				}
				continue
			}
			group = group[len(part):]
			for i, c := range part {
				if same == nil || !same[i] {
					pending = append(pending, c)
				}
			}
		}
	}
	for _, c := range jobs {
		if c.Ref != "sync22" || c.After > small28 {
			flush()
			pending = append(pending, c)
			continue
		}
		group = append(group, c)
		if len(group) == size {
			flush()
		}
	}
	flush()
	return pending
}
