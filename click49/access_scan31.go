package main

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"time"

	"golang.org/x/crypto/ssh"
)

const scan31 = "scan31@agentlink"

var errLegacy31 = errors.New("legacy folder listing")

// Open one checked directory for the entire walk. Keep the per-message
// limit unchanged and release the file mutex before waiting for the network.
func (s *hostService) snapshot31(g accessGrant, dir string, valid func() bool) ([]entry21, error) {
	if !safePath21(dir) || !permits28(g, "get") || !s.allowed(g) || !valid() {
		return nil, errRemoteDenied
	}
	s.access.fileMu.Lock()
	defer s.access.fileMu.Unlock()
	root, e := s.root19(g)
	if e != nil {
		return nil, e
	}
	defer root.Close()
	if checkedDir21(root, dir) != nil {
		return nil, errHostDenied
	}
	f, e := root.Open(filepath.Join(".", dir))
	if e != nil {
		return nil, e
	}
	defer f.Close()
	var rows []entry21
	for checked := 0; checked < 20000; {
		if !valid() || !s.allowed(g) {
			return nil, errRemoteDenied
		}
		names, err := f.Readdirnames(128)
		if err != nil && err != io.EOF {
			return nil, err
		}
		checked += len(names)
		for _, name := range names {
			if !name20(name) {
				continue
			}
			st, e := root.Lstat(filepath.Join(dir, name))
			if e != nil {
				return nil, e
			}
			if st.Mode()&os.ModeSymlink != 0 || !st.IsDir() && (!st.Mode().IsRegular() || st.Size() > max20) {
				continue
			}
			if len(rows) >= entries30 {
				return nil, errHostQuota
			}
			rows = append(rows, entry21{name, st.IsDir(), st.Size(), st.ModTime().Unix()})
		}
		if err == io.EOF {
			return rows, nil
		}
	}
	return nil, errHostQuota
}

func (s *hostService) serveScan31(g accessGrant, ch ssh.NewChannel, valid func() bool) error {
	dir := string(ch.ExtraData())
	if !safePath21(dir) || !permits28(g, "get") || !valid() {
		ch.Reject(ssh.Prohibited, "denied")
		return errRemoteDenied
	}
	stream, requests, e := ch.Accept()
	if e != nil {
		return e
	}
	defer stream.Close()
	go ssh.DiscardRequests(requests)
	rows, e := s.snapshot31(g, dir, valid)
	if e != nil {
		return e
	}
	if !valid() || tell20(stream, len(rows)) != nil {
		return errTransfer
	}
	for i := 0; i < len(rows); i += 50 {
		if !valid() || tell20(stream, rows[i:min(len(rows), i+50)]) != nil {
			return errTransfer
		}
	}
	stream.CloseWrite()
	var ack [1]byte
	_, _ = stream.Read(ack[:])
	return nil
}

func readScan31(in io.Reader, valid func() bool) ([]entry21, error) {
	var n int
	if hear20(in, &n) != nil || n < 0 || n > entries30 {
		return nil, errHostQuota
	}
	rows := make([]entry21, 0, n)
	for len(rows) < n {
		var block []entry21
		if !valid() || hear20(in, &block) != nil || len(block) != min(n-len(rows), 50) {
			return nil, errTransfer
		}
		for _, item := range block {
			if !name20(item.Name) || item.Size < 0 || item.Size > max20 {
				return nil, errTransfer
			}
		}
		rows = append(rows, block...)
	}
	if !valid() {
		return nil, errRemoteDenied
	}
	return rows, nil
}
func (s *hostService) list31(parent context.Context, r hostContact, w watch23, dir string, push bool, valid func() bool) ([]entry21, error) {
	if !valid() || r.binding() != w.binding || !safePath21(dir) {
		return nil, errRemoteDenied
	}
	if _, e := s.accessCheck(hostTarget{name: r.Name}, w.binding); e != nil {
		return nil, e
	}
	if push {
		g, e := s.outbound27(r, w.pushGrant)
		if e != nil || w.pushGrant == "" {
			return nil, errRemoteDenied
		}
		return s.snapshot31(g, dir, valid)
	}
	if _, busy := s.access.locks.LoadOrStore(r.Name, true); busy {
		return nil, errHostConflict
	}
	defer s.access.locks.Delete(r.Name)
	ctx, cancel := context.WithTimeout(parent, 65*time.Second)
	defer cancel()
	pair, e := makeAccessPair(s, r, false)
	if e != nil {
		return nil, e
	}
	ch, sock, _, e := s.open19(ctx, r, pair, scan31, []byte(dir))
	if e != nil {
		return nil, e
	}
	defer sock.Close()
	defer ch.Close()
	stop := context.AfterFunc(ctx, func() { sock.Close() })
	defer stop()
	rows, e := readScan31(ch, func() bool { return ctx.Err() == nil && valid() })
	if e != nil {
		return nil, e
	}
	if _, e = s.accessCheck(hostTarget{name: r.Name}, w.binding); e != nil {
		return nil, e
	}
	return rows, nil
}
