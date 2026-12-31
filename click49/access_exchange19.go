package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"golang.org/x/crypto/ssh"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"
)

const channel19 = "exchange19@agentlink"

type note19 struct {
	grant, text string
	until       int64
}
type action19 struct{ Kind, Name string }

func (s *hostService) clear19(peer string) {
	s.access.clips.Delete(peer)
	s.access.terms.Range(func(_, v any) bool {
		l := v.(*lease19)
		if l.g.peer == peer {
			l.cancel()
		}
		return true
	})
}
func (s *hostService) share19(g accessGrant) string {
	if !g.has("share") || !digestLink(g.binding) || s.fileHome() == "" {
		return ""
	}
	return filepath.Join(s.fileHome(), "Shared", g.binding[:24])
}
func (s *hostService) info19(r hostContact, g accessGrant, v Obj) {
	a := s.route19(r)
	v["localip"] = a.local
	v["remoteip"] = a.remote
	if raw, ok := s.access.routes.Load(r.Name); ok {
		p := raw.(path19)
		if p.binding == r.binding() {
			v["route"] = p.route
			v["ms"] = p.ms
			v["at"] = p.at
		}
	}
	if !s.allowed(g) {
		return
	}
	if g.has("share") {
		v["share"] = s.share19(g)
	}
	if item, ok := s.access.clips.Load(r.Name); ok {
		clip := item.(*note19)
		if clip.grant == g.id && clip.until > timestamp() && g.has("clip") {
			v["clip"] = clip.text
			v["clipUntil"] = clip.until
		}
	}
}
func (s *hostService) root19(g accessGrant) (*os.Root, error) {
	path := s.share19(g)
	if path == "" {
		return nil, errRemoteDenied
	}
	for _, dir := range []string{s.fileHome(), filepath.Dir(path), path} {
		fi, e := os.Lstat(dir)
		if e != nil || !fi.IsDir() || fi.Mode()&os.ModeSymlink != 0 {
			return nil, errRemoteDenied
		}
	}
	return os.OpenRoot(path)
}
func permitted19(f os.FileInfo) bool {
	if f == nil || !f.Mode().IsRegular() {
		return false
	}
	return (accessFile{Name: f.Name(), Size: f.Size(), Hash: strings.Repeat("0", 64)}).valid()
}
func (s *hostService) catalog19(g accessGrant) ([]accessFile, error) {
	root, e := s.root19(g)
	if e != nil {
		return nil, e
	}
	defer root.Close()
	dir, e := root.Open(".")
	if e != nil {
		return nil, e
	}
	defer dir.Close()
	files := []accessFile{}
	entries, e := dir.ReadDir(256)
	if e != nil && e != io.EOF {
		return nil, e
	}
	for _, x := range entries {
		info, err := root.Lstat(x.Name())
		if err == nil && permitted19(info) {
			files = append(files, accessFile{Name: x.Name(), Size: info.Size()})
		}
	}
	return files, nil
}
func (s *hostService) read19(g accessGrant, name string) ([]byte, error) {
	f := accessFile{Name: name, Hash: strings.Repeat("0", 64)}
	if !f.valid() {
		return nil, errHostInput
	}
	root, e := s.root19(g)
	if e != nil {
		return nil, e
	}
	defer root.Close()
	prior, e := root.Lstat(name)
	if e != nil || !permitted19(prior) {
		return nil, errRemoteDenied
	}
	in, e := root.Open(name)
	if e != nil {
		return nil, e
	}
	defer in.Close()
	now, e := in.Stat()
	if e != nil || !os.SameFile(prior, now) || !permitted19(now) {
		return nil, errRemoteDenied
	}
	data, e := io.ReadAll(io.LimitReader(in, maxTransfer+1))
	if e != nil || int64(len(data)) != now.Size() {
		return nil, errTransfer
	}
	return data, nil
}
func clean19(b []byte) bool {
	return len(b) > 0 && len(b) <= 4096 && utf8.Valid(b) && !strings.ContainsRune(string(b), 0)
}
func (s *hostService) receive19(ctx context.Context, ch ssh.NewChannel, g accessGrant, valid func() bool) error {
	var q action19
	deny := func() error { ch.Reject(ssh.Prohibited, "not granted"); return errRemoteDenied }
	if strictHostJSON(ch.ExtraData(), &q) != nil || !valid() {
		return deny()
	}
	var data []byte
	switch q.Kind {
	case "status":
		data = []byte(g.scope)
	case "list":
		list, e := s.catalog19(g)
		if e != nil {
			return deny()
		}
		data, _ = json.Marshal(list)
	case "pull":
		b, e := s.read19(g, q.Name)
		if e != nil {
			return deny()
		}
		data = b
	case "clip":
		if !g.has("clip") {
			return deny()
		}
	default:
		return deny()
	}
	if !valid() || s.accessEvent("receive."+q.Kind, g.peer, g.id) != nil {
		return deny()
	}
	stream, req, e := ch.Accept()
	if e != nil {
		return e
	}
	defer stream.Close()
	done := make(chan struct{})
	go func() { ssh.DiscardRequests(req); close(done) }()
	if q.Kind == "clip" {
		data, e = io.ReadAll(io.LimitReader(stream, 4097))
		if e != nil || !clean19(data) || !valid() {
			return errRemoteDenied
		}
		v := &note19{g.id, string(data), min(g.until, timestamp()+300)}
		s.access.clips.Store(g.peer, v)
		time.AfterFunc(5*time.Minute, func() { s.access.clips.CompareAndDelete(g.peer, v) })
		data = []byte("OK")
	} else if q.Kind == "pull" {
		sum := sha256.Sum256(data)
		if _, e = stream.Write(sum[:]); e != nil {
			return e
		}
	}
	for len(data) > 0 {
		if !valid() {
			return errRemoteDenied
		}
		n, e := stream.Write(data[:min(len(data), 256*1024)])
		if e != nil {
			return e
		}
		data = data[n:]
	}
	stream.CloseWrite()
	select {
	case <-ctx.Done():
	case <-done:
	case <-time.After(4 * time.Second):
	}
	return nil
}
func (s *hostService) extra19(parent context.Context, c hostCall, r hostContact) (Obj, error) {
	return s.exchange19(parent, c, r, nil)
}
func (s *hostService) exchange19(parent context.Context, c hostCall, r hostContact, dial fixtureDial19) (Obj, error) {
	if c.Scope == "clear" {
		s.access.clips.Delete(r.Name)
		return Obj{"cleared": true}, nil
	}
	if !s.recentAccess() {
		return nil, errRemoteDenied
	}
	q := action19{Kind: c.Scope, Name: c.Label}
	var body []byte
	switch q.Kind {
	case "clip":
		body, _ = enc.DecodeString(c.Ref)
		if !clean19(body) || enc.EncodeToString(body) != c.Ref {
			return nil, errHostInput
		}
	case "list", "status":
	case "pull":
		if !(accessFile{c.Label, c.After, strings.Repeat("0", 64)}).valid() {
			return nil, errHostInput
		}
	default:
		return nil, errHostDenied
	}
	if _, busy := s.access.locks.LoadOrStore(r.Name, true); busy {
		return nil, errHostConflict
	}
	defer s.access.locks.Delete(r.Name)
	p, e := makeAccessPair(s, r, false)
	if e != nil {
		return nil, e
	}
	ctx, cancel := context.WithTimeout(parent, 100*time.Second)
	defer cancel()
	valid := func() bool {
		_, e := s.accessCheck(hostTarget{name: r.Name}, c.Binding)
		return e == nil && ctx.Err() == nil && s.recentAccess()
	}
	b, _ := json.Marshal(q)
	if s.accessEvent("request."+q.Kind, r.Name, random(12)) != nil {
		return nil, errHostStore
	}
	ch, sock, path, e := s.dial19(ctx, r, p, channel19, b, dial)
	if e != nil {
		return nil, e
	}
	defer sock.Close()
	defer ch.Close()
	stop := context.AfterFunc(ctx, func() { sock.Close() })
	defer stop()
	if !valid() {
		return nil, errRemoteDenied
	}
	result := Obj{"route": path}
	switch c.Scope {
	case "clip":
		if _, e = ch.Write(body); e != nil || ch.CloseWrite() != nil {
			return nil, errTransfer
		}
		ack, e := io.ReadAll(io.LimitReader(ch, 3))
		if e != nil || string(ack) != "OK" {
			return nil, errTransfer
		}
		result["received"] = true
	case "status":
		raw, err := io.ReadAll(io.LimitReader(ch, 64))
		if err != nil || !validScope19(string(raw)) || !valid() {
			return nil, errRemoteDenied
		}
		result["allowed"] = string(raw)
		result["checked"] = timestamp()
	case "list":
		var list []accessFile
		data, e := io.ReadAll(io.LimitReader(ch, 150001))
		if e != nil || len(data) > 150000 || strictHostJSON(data, &list) != nil || len(list) > 256 || !valid() {
			return nil, errTransfer
		}
		for _, f := range list {
			f.Hash = strings.Repeat("0", 64)
			if !f.valid() {
				return nil, errTransfer
			}
		}
		result["files"] = list
	case "pull":
		var sum [32]byte
		if _, e = io.ReadFull(ch, sum[:]); e != nil {
			return nil, errTransfer
		}
		f := accessFile{c.Label, c.After, hex.EncodeToString(sum[:])}
		if e = s.store19(ctx, r.Name, c.Binding, f, ch, valid); e != nil {
			return nil, e
		}
		result["saved"] = true
		result["sha256"] = f.Hash
	}
	return result, nil
}
