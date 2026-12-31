package main

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"io"
	"os"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/crypto/ssh"
)

const maxTransfer = 16 << 20

type accessFile struct {
	Name string `json:"name"`
	Size int64  `json:"size"`
	Hash string `json:"sha256"`
}

var windowsDevice = regexp.MustCompile("(?i)^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])($|[. ])")

func (f accessFile) valid() bool {
	n := f.Name
	return len(n) > 0 && len(n) <= 144 && utf8.ValidString(n) && strings.TrimSpace(n) == n && !strings.EqualFold(n, "desktop.ini") && !strings.EqualFold(n, "autorun.inf") && !strings.HasPrefix(n, ".") && !strings.HasSuffix(n, ".") &&
		!strings.ContainsAny(n, "/\\:*?\"<>|") && !windowsDevice.MatchString(n) && strings.IndexFunc(n, func(r rune) bool { return !unicode.IsPrint(r) }) < 0 &&
		f.Size >= 0 && f.Size <= maxTransfer && digestLink(f.Hash)
}
func (s *hostService) recentFiles(c hostContact) []Obj {
	result := []Obj{}
	rows, e := s.db.Query("SELECT id,meta,at FROM received_files WHERE peer=? AND binding=? ORDER BY rowid DESC LIMIT 10", c.Name, c.binding())
	if e != nil {
		return result
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var b []byte
		var at int64
		if rows.Scan(&id, &b, &at) != nil {
			break
		}
		text, e := s.openLine(id, c.binding(), c.Name, "in", "accessfile", b)
		if e != nil {
			continue
		}
		var f struct {
			accessFile
			Path string `json:"path"`
		}
		if json.Unmarshal([]byte(text), &f) == nil && name20(f.Name) && digestLink(f.Hash) && f.Size >= 0 && f.Size <= max20 {
			if f.Path != "" {
				id = f.Path
			}
			result = append(result, Obj{"file": f.accessFile, "at": at, "folder": id})
		}
	}
	return result
}
func (s *hostService) spaceForFile(n int64) bool {
	var size, count int64
	return s.db.QueryRow("SELECT count(*),coalesce(sum(bytes),0) FROM received_files WHERE at>? AND bytes<=?", timestamp()-86400, maxTransfer).Scan(&count, &size) == nil && count < 100 && size+n <= 128<<20
}

// A drop is write-only. There is no operation for listing or fetching a path
// on the other machine. A new random directory keeps equal names separate.
func (s *hostService) acceptFile(ctx context.Context, ch ssh.NewChannel, g accessGrant, valid func() bool) error {
	var f accessFile
	if strictHostJSON(ch.ExtraData(), &f) != nil || !f.valid() || !s.spaceForFile(f.Size) || !valid() {
		_ = ch.Reject(ssh.Prohibited, "file")
		return errTransfer
	}
	stream, requests, e := ch.Accept()
	if e != nil {
		return e
	}
	defer stream.Close()
	done := make(chan struct{})
	go func() { ssh.DiscardRequests(requests); close(done) }()
	if e = s.store19(ctx, g.peer, g.binding, f, stream, valid); e != nil {
		return e
	}
	_, e = io.WriteString(stream, f.Hash)
	if e == nil {
		select {
		case <-ctx.Done():
		case <-done:
		case <-time.After(6 * time.Second):
		}
	}
	return e
}

func (s *hostService) store19(ctx context.Context, peer, binding string, f accessFile, stream io.Reader, valid func() bool) error {
	if !f.valid() || !valid() || !s.spaceForFile(f.Size) {
		return errTransfer
	}
	dir := s.fileHome()
	if dir == "" || os.MkdirAll(dir, 0700) != nil {
		return errTransfer
	}
	root, e := os.OpenRoot(dir)
	if e != nil {
		return errTransfer
	}
	defer root.Close()
	id := random(12)
	if root.Mkdir(id, 0700) != nil {
		return errTransfer
	}
	folder, e := root.OpenRoot(id)
	if e != nil {
		return errTransfer
	}
	saved := false
	defer func() {
		if !saved {
			_ = folder.Remove(".part")
		}
		folder.Close()
		if !saved {
			_ = root.Remove(id)
		}
	}()
	out, e := folder.OpenFile(".part", os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return errTransfer
	}
	defer out.Close()
	hash := sha256.New()
	n, e := io.Copy(io.MultiWriter(out, hash), io.LimitReader(stream, f.Size+1))
	if e != nil || n != f.Size || hex.EncodeToString(hash.Sum(nil)) != f.Hash || out.Sync() != nil || out.Close() != nil {
		return errTransfer
	}
	s.gate.Lock()
	if ctx.Err() != nil || !valid() || !s.spaceForFile(n) {
		s.gate.Unlock()
		return errRemoteDenied
	}
	raw, _ := json.Marshal(f)
	meta := s.sealLine(id, binding, peer, "in", "accessfile", string(raw))
	// Link without replacement, so even an existing file planted in the
	// destination is never overwritten. Remove the staging name before ACK.
	e = s.transaction(func(tx *sql.Tx) error {
		if _, e := tx.Exec("INSERT INTO received_files VALUES(?,?,?,?,?,?)", id, peer, binding, time.Now().Unix(), n, meta); e != nil {
			return e
		}
		if e := hostAudit(tx, "access.file.saved", peer, id); e != nil {
			return e
		}
		if e := folder.Link(".part", f.Name); e != nil {
			return e
		}
		saved = true
		return folder.Remove(".part")
	})
	s.gate.Unlock()
	if e != nil {
		return errTransfer
	}
	return nil
}
