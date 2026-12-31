package main

import (
	"context"
	"encoding/json"
	"golang.org/x/crypto/ssh"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const tree21 = "tree21@agentlink"
const trash21 = ".link-trash21"

type treeJob21 struct {
	Action, Dir, Name, Dest string
	Page                    int
}
type entry21 struct {
	Name     string `json:"name"`
	Folder   bool   `json:"folder"`
	Size     int64  `json:"size"`
	Modified int64  `json:"modified"`
}
type view21 struct {
	Items  []entry21 `json:"items"`
	More   bool      `json:"more"`
	Manage bool      `json:"manage"`
	Tree   bool      `json:"tree"`
}

func safePath21(dir string) bool {
	if dir == "" {
		return true
	}
	if len(dir) > 480 || strings.Count(dir, "/") >= 12 {
		return false
	}
	for _, part := range strings.Split(dir, "/") {
		if !name20(part) {
			return false
		}
	}
	return true
}
func checkedDir21(root *os.Root, dir string) error {
	if !safePath21(dir) {
		return errHostInput
	}
	if dir != "" {
		prefix := ""
		for _, part := range strings.Split(dir, "/") {
			prefix = filepath.Join(prefix, part)
			fi, e := root.Lstat(prefix)
			if e != nil || !fi.IsDir() || fi.Mode()&os.ModeSymlink != 0 {
				return errHostDenied
			}
		}
	}
	return nil
}
func (s *hostService) tree21(g accessGrant, q treeJob21, local bool) (view21, error) {
	var view view21
	if !s.allowed(g) || !g.has("share") || q.Page < 0 || q.Page > 200 {
		return view, errRemoteDenied
	}
	view.Tree = g.has("tree")
	view.Manage = local || g.has("manage")
	if q.Dir != "" && !view.Tree {
		return view, errRemoteDenied
	}
	if q.Action != "list" && !view.Manage {
		return view, errRemoteDenied
	}
	s.access.fileMu.Lock()
	defer s.access.fileMu.Unlock()
	root, e := s.root19(g)
	if e != nil {
		return view, e
	}
	defer root.Close()
	if checkedDir21(root, q.Dir) != nil {
		return view, errHostDenied
	}
	dir := filepath.Join(".", q.Dir)
	if q.Action == "list" || q.Action == "bin" {
		view.Items = []entry21{}
		if q.Action == "bin" {
			dir = filepath.Join(dir, trash21)
			st, e := root.Lstat(dir)
			if os.IsNotExist(e) {
				return view, nil
			}
			if e != nil || !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
				return view, errHostDenied
			}
		}
		f, e := root.Open(dir)
		if e != nil {
			return view, e
		}
		defer f.Close()
		skip := q.Page * 50
		for checked := 0; checked < 20000; checked += 128 {
			items, err := f.Readdirnames(128)
			if err != nil && err != io.EOF {
				return view, err
			}
			for _, n := range items {
				if !name20(n) {
					continue
				}
				st, e := root.Lstat(filepath.Join(dir, n))
				if e != nil || st.Mode()&os.ModeSymlink != 0 {
					continue
				}
				if st.IsDir() {
					if !view.Tree {
						continue
					}
				} else if !st.Mode().IsRegular() || st.Size() > max20 || st.Size() > maxTransfer && !g.has("large") {
					continue
				}
				if skip > 0 {
					skip--
					continue
				}
				if len(view.Items) >= 50 {
					view.More = true
					return view, nil
				}
				view.Items = append(view.Items, entry21{n, st.IsDir(), st.Size(), st.ModTime().Unix()})
			}
			if err == io.EOF {
				return view, nil
			}
		}
		return view, errHostQuota
	}
	if !name20(q.Name) {
		return view, errHostInput
	}
	old := filepath.Join(dir, q.Name)
	var target string
	switch q.Action {
	case "mkdir":
		if !view.Tree {
			return view, errRemoteDenied
		}
		target = old
	case "rename":
		if !name20(q.Dest) {
			return view, errHostInput
		}
		target = filepath.Join(dir, q.Dest)
	case "move":
		if !view.Tree || checkedDir21(root, q.Dest) != nil {
			return view, errHostInput
		}
		target = filepath.Join(q.Dest, q.Name)
	case "trash", "restore":
		bin := filepath.Join(dir, trash21)
		st, err := root.Lstat(bin)
		if os.IsNotExist(err) && q.Action == "trash" {
			if err = root.Mkdir(bin, 0700); err != nil {
				return view, err
			}
			st, err = root.Lstat(bin)
		}
		if err != nil || !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
			return view, errHostDenied
		}
		target = filepath.Join(bin, q.Name)
		if q.Action == "restore" {
			old, target = target, old
		}
	default:
		return view, errHostInput
	}
	if _, e = root.Lstat(target); !os.IsNotExist(e) {
		return view, errHostConflict
	}
	if q.Action != "mkdir" {
		st, e := root.Lstat(old)
		if e != nil || st.Mode()&os.ModeSymlink != 0 || !(st.IsDir() && view.Tree || st.Mode().IsRegular() && (st.Size() <= maxTransfer || g.has("large"))) {
			return view, errRemoteDenied
		}
	}
	s.gate.Lock()
	defer s.gate.Unlock()
	if !s.allowed(g) {
		return view, errRemoteDenied
	}
	side := "remote"
	if local {
		side = "local"
	}
	id := random(16)
	if s.accessEvent(side+"."+q.Action+".attempt", g.peer, id) != nil {
		return view, errHostStore
	}
	if q.Action == "mkdir" {
		e = root.Mkdir(target, 0700)
	} else {
		e = root.Rename(old, target)
	}
	if e != nil {
		_ = s.accessEvent(side+"."+q.Action+".failed", g.peer, id)
		return view, errTransfer
	}
	return view, s.accessEvent(side+"."+q.Action+".saved", g.peer, id)
}
func (s *hostService) serveTree21(g accessGrant, ch ssh.NewChannel, valid func() bool) error {
	var q treeJob21
	if !valid() || strictHostJSON(ch.ExtraData(), &q) != nil || !g.has("share") {
		ch.Reject(ssh.Prohibited, "denied")
		return errRemoteDenied
	}
	stream, req, e := ch.Accept()
	if e != nil {
		return e
	}
	defer stream.Close()
	go ssh.DiscardRequests(req)
	v, e := s.tree21(g, q, false)
	if e != nil || !valid() {
		return errRemoteDenied
	}
	if tell20(stream, v) != nil {
		return errTransfer
	}
	stream.CloseWrite()
	var end [1]byte
	stream.Read(end[:])
	return nil
}
func (s *hostService) treeCall21(ctx context.Context, c hostCall, r hostContact) (Obj, error) {
	q := treeJob21{c.Scope, c.Capability, c.Label, c.Resource, c.Count}
	var v view21
	var e error
	if c.Ref == "local" {
		g, _ := accessRow(s.db, r.Name)
		if g.binding != c.Binding {
			return nil, errHostDenied
		}
		v, e = s.tree21(g, q, true)
		if e != nil {
			return nil, e
		}
		return Obj{"items": v.Items, "tree": v.Tree, "more": v.More, "manage": v.Manage, "directory": s.share19(g)}, nil
	}
	if c.Ref != "remote" || !s.recentAccess() {
		return nil, errRemoteDenied
	}
	if _, busy := s.access.locks.LoadOrStore(r.Name, true); busy {
		return nil, errHostConflict
	}
	defer s.access.locks.Delete(r.Name)
	ctx, cancel := context.WithTimeout(ctx, 50*time.Second)
	defer cancel()
	pair, e := makeAccessPair(s, r, false)
	if e != nil {
		return nil, e
	}
	raw, _ := json.Marshal(q)
	if len(raw) > 1024 {
		return nil, errHostInput
	}
	ch, sock, path, e := s.open19(ctx, r, pair, tree21, raw)
	if e != nil {
		return nil, e
	}
	defer sock.Close()
	defer ch.Close()
	stop := context.AfterFunc(ctx, func() { sock.Close() })
	defer stop()
	if hear20(ch, &v) != nil || len(v.Items) > 50 {
		return nil, errRemoteDenied
	}
	if _, e = s.accessCheck(hostTarget{name: r.Name}, c.Binding); e != nil || !s.recentAccess() {
		return nil, errRemoteDenied
	}
	for _, x := range v.Items {
		if !name20(x.Name) || x.Size < 0 || x.Size > max20 {
			return nil, errTransfer
		}
	}
	return Obj{"items": v.Items, "tree": v.Tree, "more": v.More, "manage": v.Manage, "route": path}, nil
}
