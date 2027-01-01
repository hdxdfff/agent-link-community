package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/crypto/ssh"
)

// Each channel carries at most 32 MiB. The receiving host owns the checkpoint.
// Names never choose a local base directory. All ranges share one final digest.
const block20 = int64(32 << 20)
const max20 = int64(2 << 30)
const files20 = "transfer20@agentlink"

type job20 struct {
	Sync       bool `json:",omitempty"`
	Empty      bool `json:",omitempty"`
	Kind, Name string
	Dir        string `json:",omitempty"`
	Size       int64
	Hash       string
}
type item20 struct {
	Name     string `json:"name"`
	Size     int64  `json:"size"`
	Modified int64  `json:"modified"`
}

func name20(name string) bool { return (accessFile{Name: name, Hash: strings.Repeat("0", 64)}).valid() }
func (s *hostService) list20(g accessGrant) ([]item20, error) {
	if !s.allowed(g) || !g.has("share") {
		return nil, errRemoteDenied
	}
	root, e := s.root19(g)
	if e != nil {
		return nil, e
	}
	defer root.Close()
	d, e := root.Open(".")
	if e != nil {
		return nil, e
	}
	defer d.Close()
	names, e := d.Readdirnames(256)
	if e != nil && e != io.EOF {
		return nil, e
	}
	items := []item20{}
	for _, name := range names {
		f, e := root.Lstat(name)
		if e == nil && name20(name) && f.Mode().IsRegular() && f.Size() <= max20 && (f.Size() <= maxTransfer || g.has("large")) {
			items = append(items, item20{name, f.Size(), f.ModTime().Unix()})
			if len(items) == 100 {
				break
			}
		}
	}
	return items, nil
}
func digest20(f *os.File, size int64) (string, error) {
	sum := sha256.New()
	n, e := io.Copy(sum, io.NewSectionReader(f, 0, size+1))
	if e != nil || n != size {
		return "", errTransfer
	}
	return hex.EncodeToString(sum.Sum(nil)), nil
}
func (s *hostService) source20(g accessGrant, q job20) (*os.File, string, error) {
	if !s.allowed(g) || !g.has("share") || !name20(q.Name) || q.Size < 0 || q.Size > max20 || q.Size > maxTransfer && !g.has("large") {
		return nil, "", errRemoteDenied
	}
	root, e := s.root19(g)
	if e != nil {
		return nil, "", e
	}
	defer root.Close()
	if q.Dir != "" && !g.has("tree") || checkedDir21(root, q.Dir) != nil {
		return nil, "", errRemoteDenied
	}
	if q.Sync && (!q.validFolder22() || !g.has("tree") || !g.has("large")) {
		return nil, "", errRemoteDenied
	}
	if q.Empty {
		return nil, fmt.Sprintf("%x", sha256.Sum256(nil)), nil
	}
	source := filepath.Join(q.Dir, q.Name)
	st, e := root.Lstat(source)
	if e != nil || !st.Mode().IsRegular() || st.Size() != q.Size {
		return nil, "", errTransfer
	}
	f, e := root.Open(source)
	if e != nil {
		return nil, "", errTransfer
	}
	current, e := f.Stat()
	if e != nil || !os.SameFile(st, current) {
		f.Close()
		return nil, "", errTransfer
	}
	key := g.id
	h := q.Hash
	prev, ok := s.access.hashes.Load(key)
	if q.Sync && q.Hash == "" || !ok || prev.(fileMemo20).name != q.Name || !os.SameFile(prev.(fileMemo20).stat, current) || !prev.(fileMemo20).stat.ModTime().Equal(current.ModTime()) || prev.(fileMemo20).stat.Size() != q.Size {
		h, e = digest20(f, q.Size)
		if e != nil {
			f.Close()
			return nil, "", e
		}
		s.access.hashes.Store(key, fileMemo20{q.Name, current, h})
	} else {
		h = prev.(fileMemo20).hash
	}
	if q.Hash != "" && q.Hash != h {
		f.Close()
		return nil, "", errTransfer
	}
	return f, h, nil
}

type fileMemo20 struct {
	name string
	stat os.FileInfo
	hash string
}
type answer20 struct {
	Skipped     bool `json:"skipped,omitempty"`
	Changed     bool `json:"changed,omitempty"`
	transferred int64
	Offset      int64  `json:"offset"`
	Hash        string `json:"sha256"`
	Folder      string `json:"folder,omitempty"`
}

func tell20(ch io.Writer, v any) error {
	b, e := json.Marshal(v)
	if e != nil {
		return e
	}
	return write20(ch, string(b))
}
func hear20(ch io.Reader, v any) error {
	raw, e := read20(ch)
	if e != nil {
		return e
	}
	return strictHostJSON([]byte(raw), v)
}
func sendRange20(f *os.File, ch io.ReadWriter, q job20, valid func() bool) (answer20, error) {
	var result answer20
	if write20(ch, q.Hash) != nil {
		return result, errTransfer
	}
	var offset int64
	if hear20(ch, &offset) != nil || offset < 0 || offset > q.Size || offset != q.Size && offset%block20 != 0 || !valid() {
		return result, errTransfer
	}
	length := min(block20, q.Size-offset)
	if length > 0 {
		if _, e := io.CopyN(ch, io.NewSectionReader(f, offset, length), length); e != nil {
			return result, errTransfer
		}
	}
	if hear20(ch, &result) != nil || result.Hash != q.Hash || result.Offset != offset+length || !valid() {
		return answer20{}, errTransfer
	}
	result.transferred = length
	return result, nil
}
func (s *hostService) receiveRange20(peer, binding string, ch io.ReadWriter, q job20, valid func() bool) (answer20, error) {
	return s.receiveTracked24(peer, binding, ch, q, valid, "")
}
func (s *hostService) receiveTracked24(peer, binding string, ch io.ReadWriter, q job20, valid func() bool, watch string) (answer20, error) {
	var result answer20
	hash, e := read20(ch)
	if e != nil || !digestLink(hash) || q.Hash != "" && q.Hash != hash || q.Size < 0 || q.Size > max20 || !name20(q.Name) || !valid() {
		return result, errTransfer
	}
	result.Hash = hash
	if !q.validFolder22() {
		return result, errRemoteDenied
	}
	identity := binding + "/" + hash + "/" + q.Name
	if q.Sync {
		identity = fmt.Sprintf("%s/%t/%s", identity, q.Empty, q.Dir)
		for _, changed := range []bool{false, true} {
			folder := destination22(binding, q, hash, changed)
			if s.completed20(folder, q, hash) && valid() {
				result.Folder = folder
				result.Skipped = true
				result.Changed = changed
				result.Offset = q.Size
				if tell20(ch, q.Size) != nil {
					return result, errTransfer
				}
				return result, tell20(ch, result)
			}
		}
	}
	key := fmt.Sprintf("%x", sha256.Sum256([]byte(identity)))
	if _, busy := s.access.parts.LoadOrStore(key, true); busy {
		return result, errHostConflict
	}
	defer s.access.parts.Delete(key)
	// A retried final exchange may only acknowledge the existing delivery.
	var dir string
	if !q.Sync && s.db.QueryRow("SELECT folder FROM finished20 WHERE id=? AND at>?", key, timestamp()-86400).Scan(&dir) == nil && s.completed20(dir, q, hash) && valid() {
		result.Offset = q.Size
		result.Folder = dir
		if tell20(ch, q.Size) != nil {
			return result, errTransfer
		}
		return result, tell20(ch, result)
	}
	home := s.fileHome()
	if home == "" || os.MkdirAll(home, 0700) != nil {
		return result, errTransfer
	}
	root, e := os.OpenRoot(home)
	if e != nil {
		return result, e
	}
	defer root.Close()
	stage := ".link-" + key + ".partial"
	s.access.space.Lock()
	var used, count int64
	e = s.db.QueryRow("SELECT coalesce(sum(bytes),0),count(*) FROM received_files WHERE at>?", timestamp()-86400).Scan(&used, &count)
	if e == nil {
		e = s.db.QueryRow("SELECT ?+coalesce(sum(bytes),0),?+count(*) FROM partial20 WHERE id<>?", used, count, key).Scan(&used, &count)
	}
	if e == nil && count < 200 && used+q.Size <= 4<<30 {
		_, e = s.db.Exec("INSERT OR REPLACE INTO partial20 VALUES(?,?,?,?)", key, binding, q.Size, timestamp())
	} else {
		e = errHostQuota
	}
	s.access.space.Unlock()
	if e != nil {
		return result, e
	}
	if st, err := root.Lstat(stage); err == nil && !st.Mode().IsRegular() {
		return result, errTransfer
	}
	f, e := root.OpenFile(stage, os.O_RDWR|os.O_CREATE, 0600)
	if e != nil {
		return result, errTransfer
	}
	defer f.Close()
	st, e := f.Stat()
	if e != nil || !st.Mode().IsRegular() || st.Size() > q.Size {
		return result, errTransfer
	}
	offset := st.Size()
	if offset != q.Size {
		offset -= offset % block20
	}
	if _, e = f.Seek(offset, io.SeekStart); e != nil || tell20(ch, offset) != nil {
		return result, errTransfer
	}
	length := min(block20, q.Size-offset)
	if _, e = io.CopyN(f, ch, length); e != nil || f.Sync() != nil || !valid() {
		f.Truncate(offset)
		return result, errTransfer
	}
	result.transferred = length
	result.Offset = offset + length
	if result.Offset == q.Size {
		got, e := digest20(f, q.Size)
		if e != nil || got != hash {
			f.Truncate(0)
			return result, errTransfer
		}
		if f.Close() != nil {
			return result, errTransfer
		}
		s.gate.Lock()
		defer s.gate.Unlock()
		if !valid() {
			return result, errRemoteDenied
		}
		id := random(12)
		dir = id
		if q.Sync {
			dir, e = reserve22(root, binding, q, hash)
			if e != nil {
				return result, e
			}
			result.Changed = dir != destination22(binding, q, hash, false)
		} else if root.Mkdir(dir, 0700) != nil {
			return result, errTransfer
		}
		target := filepath.Join(dir, q.Name)
		meta, _ := json.Marshal(struct {
			accessFile
			Path string `json:"path,omitempty"`
		}{accessFile{q.Name, q.Size, hash}, dir})
		body := s.sealLine(id, binding, peer, "in", "accessfile", string(meta))
		linked := false
		e = s.transaction(func(tx *sql.Tx) error {
			if watch != "" {
				res, err := tx.Exec("UPDATE watch23 SET received=received+1,conflicts=conflicts+? WHERE id=? AND peer=? AND binding=? AND state='running' AND until>?", result.Changed, watch, peer, binding, timestamp())
				if err != nil {
					return err
				}
				if n, _ := res.RowsAffected(); n != 1 {
					return errRemoteDenied
				}
			}
			if _, err := tx.Exec("INSERT INTO received_files VALUES(?,?,?,?,?,?)", id, peer, binding, timestamp(), q.Size, body); err != nil {
				return err
			}
			if !q.Sync {
				if _, err := tx.Exec("INSERT OR REPLACE INTO finished20 VALUES(?,?,?)", key, dir, timestamp()); err != nil {
					return err
				}
			}
			if _, err := tx.Exec("DELETE FROM partial20 WHERE id=?", key); err != nil {
				return err
			}
			if err := hostAudit(tx, "access.range.saved", peer, id); err != nil {
				return err
			}
			if q.Empty {
				return nil
			}
			if err := root.Link(stage, target); err != nil {
				return err
			}
			linked = true
			return nil
		})
		if e != nil {
			if linked {
				root.Remove(target)
			}
			if !q.Sync {
				root.Remove(dir)
			}
			return result, e
		}
		root.Remove(stage)
		result.Folder = dir
	}
	return result, tell20(ch, result)
}
func (s *hostService) clean20() {
	rows, e := s.db.Query("SELECT id FROM partial20 WHERE at<?", timestamp()-86400)
	if e != nil {
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil && digestLink(id) {
			ids = append(ids, id)
		}
	}
	rows.Close()
	for _, id := range ids {
		if _, busy := s.access.parts.LoadOrStore(id, true); busy {
			continue
		}
		if root, err := os.OpenRoot(s.fileHome()); err == nil {
			e = root.Remove(".link-" + id + ".partial")
			root.Close()
			if e == nil || os.IsNotExist(e) {
				s.db.Exec("DELETE FROM partial20 WHERE id=?", id)
			}
		}
		s.access.parts.Delete(id)
	}
	s.db.Exec("DELETE FROM finished20 WHERE at<?", timestamp()-86400)
}
func (s *hostService) serveFiles20(ctx context.Context, g accessGrant, ch ssh.NewChannel, valid func() bool) error {
	var q job20
	deny := func() error { ch.Reject(ssh.Prohibited, "denied"); return errRemoteDenied }
	if strictHostJSON(ch.ExtraData(), &q) != nil || !q.validFolder22() || !valid() {
		return deny()
	}
	var in *os.File
	var err error
	switch q.Kind {
	case "browse":
		if !g.has("share") {
			return deny()
		}
	case "get":
		in, q.Hash, err = s.source20(g, q)
		if err != nil {
			return deny()
		}
		if in != nil {
			defer in.Close()
		}
	case "put":
		if q.Sync && !g.has("folders") || !g.files() || !g.has("large") || !name20(q.Name) || !digestLink(q.Hash) || q.Size < 0 || q.Size > max20 {
			return deny()
		}
	default:
		return deny()
	}
	stream, req, e := ch.Accept()
	if e != nil {
		return e
	}
	defer stream.Close()
	done := make(chan struct{})
	go func() { ssh.DiscardRequests(req); close(done) }()
	switch q.Kind {
	case "browse":
		list, e := s.list20(g)
		if e != nil {
			return e
		}
		if tell20(stream, list) != nil {
			return errTransfer
		}
	case "get":
		_, err = sendRange20(in, stream, q, valid)
	case "put":
		_, err = s.receiveRange20(g.peer, g.binding, stream, q, valid)
	}
	stream.CloseWrite()
	if err == nil {
		select {
		case <-done:
		case <-ctx.Done():
		case <-time.After(4 * time.Second):
		}
	}
	return err
}

type sendGrant27 struct{}

func (s *hostService) fileCall20(parent context.Context, c hostCall, r hostContact) (Obj, error) {
	g, _ := accessRow(s.db, r.Name)
	if c.Scope == "local" {
		if g.binding != c.Binding {
			return nil, errHostDenied
		}
		list, e := s.list20(g)
		if e != nil {
			return nil, e
		}
		return Obj{"items": list, "directory": s.share19(g)}, nil
	}
	if !s.recentAccess() {
		return nil, errRemoteDenied
	}
	q := job20{Kind: c.Scope, Name: c.Label, Size: c.After, Hash: c.Resource, Dir: c.Capability, Sync: c.Ref == "sync22" || c.Ref == "empty22", Empty: c.Ref == "empty22"}
	if !q.validFolder22() {
		return nil, errHostInput
	}
	var src *os.File
	var e error
	switch q.Kind {
	case "browse":
	case "put":
		if _, watch := parent.Value(watchKey23{}).(string); watch {
			id, _ := parent.Value(sendGrant27{}).(string)
			if id == "" || id != g.id || !s.watchValid23(parent) {
				return nil, errRemoteDenied
			}
		}
		if g.binding != c.Binding {
			return nil, errHostDenied
		}
		src, q.Hash, e = s.source20(g, q)
		if e != nil {
			return nil, e
		}
		if src != nil {
			defer src.Close()
		}
	case "get":
		if !safePath21(q.Dir) || !name20(q.Name) || q.Size < 0 || q.Size > max20 {
			return nil, errHostInput
		}
	default:
		return nil, errHostInput
	}
	valid := func() bool {
		_, e := s.accessCheck(hostTarget{name: r.Name}, c.Binding)
		return e == nil && parent.Err() == nil && s.watchValid23(parent) && s.recentAccess() && (q.Kind != "put" || s.allowed(g))
	}
	if _, busy := s.access.locks.LoadOrStore(r.Name, true); busy {
		return nil, errHostConflict
	}
	defer s.access.locks.Delete(r.Name)
	ctx, cancel := context.WithTimeout(parent, 108*time.Second)
	defer cancel()
	p, e := makeAccessPair(s, r, false)
	if e != nil {
		return nil, e
	}
	raw, _ := json.Marshal(q)
	ch, sock, path, e := s.open19(ctx, r, p, files20, raw)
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
	if q.Kind == "browse" {
		var list []item20
		if hear20(ch, &list) != nil || len(list) > 256 {
			return nil, errTransfer
		}
		for _, v := range list {
			if !name20(v.Name) || v.Size < 0 || v.Size > max20 {
				return nil, errTransfer
			}
		}
		return Obj{"items": list, "route": path}, nil
	}
	start := time.Now()
	var result answer20
	if q.Kind == "put" {
		result, e = sendRange20(src, ch, q, valid)
	} else {
		watch, _ := parent.Value(watchKey23{}).(string)
		result, e = s.receiveTracked24(r.Name, c.Binding, ch, q, valid, watch)
	}
	if e != nil {
		return nil, e
	}
	count := result.transferred
	if count > 0 {
		s.meter21(r).transfer(count, q.Kind == "put", time.Since(start))
	}
	return Obj{"skipped": result.Skipped, "changed": result.Changed, "offset": result.Offset, "sha256": result.Hash, "route": path, "done": result.Offset == q.Size, "folder": result.Folder}, nil
}

func (s *hostService) completed20(dir string, q job20, h string) bool {
	root, e := os.OpenRoot(s.fileHome())
	if e != nil {
		return false
	}
	defer root.Close()
	if q.Sync {
		if folder22(root, dir, false) != nil {
			return false
		}
		if q.Empty {
			return true
		}
	}
	n := filepath.Join(dir, q.Name)
	st, e := root.Lstat(n)
	if e != nil || !st.Mode().IsRegular() || st.Size() != q.Size {
		return false
	}
	f, e := root.Open(n)
	if e != nil {
		return false
	}
	defer f.Close()
	v, e := digest20(f, q.Size)
	return e == nil && v == h
}
