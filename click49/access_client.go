package main

import (
	"context"
	"encoding/json"
	"golang.org/x/crypto/ssh"
	"io"
	"net"
	"sync"
	"sync/atomic"
	"time"
)

type accessClient struct {
	ctx                     context.Context
	cancel                  context.CancelFunc
	touched                 atomic.Int64
	peer, binding, id, kind string
	file                    accessFile
	ticket                  string
	extended                bool
	until                   int64
	stream                  ssh.Channel
	conn                    net.Conn
	output                  chan []byte
	ioMu                    sync.Mutex
	offset                  int64
}

func (s *hostService) accessClientCall(ctx context.Context, c hostCall, r hostContact) (Obj, error) {
	if c.Op == "access-open" {
		return s.openAccessClient(ctx, c, r)
	}
	s.access.mu.Lock()
	x := s.access.clients[c.ID]
	s.access.mu.Unlock()
	if x == nil || x.binding != c.Binding || x.peer != r.Name || x.ctx.Err() != nil {
		return nil, errRemoteOffline
	}
	if c.Op == "access-park20" {
		if len(c.Label) > 120 || (c.Label != "" && !name20(c.Label)) {
			return nil, errHostInput
		}
		x.ioMu.Lock()
		defer x.ioMu.Unlock()
		if !x.extended || x.kind != "terminal19" || x.stream == nil {
			return nil, errRemoteDenied
		}
		x.conn.SetDeadline(time.Now().Add(5 * time.Second))
		ok, err := x.stream.SendRequest("park20", true, nil)
		x.cancel()
		if err != nil || !ok {
			return nil, errRemoteDenied
		}
		if err := s.parkNamed22(x, c.Label); err != nil {
			return nil, err
		}
		return Obj{"parked": true, "id": ref21(x.ticket), "until": x.until}, nil
	}
	if c.Op == "access-close" {
		if x.kind == "terminal19" {
			x.ioMu.Lock()
			if x.stream != nil {
				x.conn.SetDeadline(time.Now().Add(2 * time.Second))
				x.stream.SendRequest("finish19", true, nil)
			}
			x.ioMu.Unlock()
		}
		x.cancel()
		return Obj{"closed": true}, nil
	}
	if !s.recentAccess() || !x.ioMu.TryLock() {
		return nil, errRemoteDenied
	}
	defer x.ioMu.Unlock()
	if x.stream == nil || x.ctx.Err() != nil || x.offset != c.After {
		return nil, errHostConflict
	}
	x.touched.Store(timestamp())
	defer func() { x.touched.Store(timestamp()) }()
	data, e := enc.DecodeString(c.Ref)
	if e != nil || len(data) > 4608 {
		return nil, errHostInput
	}
	if x.kind == "files" {
		return x.fileIO(c, data)
	}
	if c.Count != 0 || c.Minutes != 0 {
		if e := resizeStream(x.stream, c.Count, c.Minutes); e != nil {
			x.cancel()
			return nil, errRemoteOffline
		}
	}
	if len(data) != 0 {
		if _, e = x.stream.Write(data); e != nil {
			x.cancel()
			return nil, errRemoteOffline
		}
	}
	x.offset++
	var b []byte
	select {
	case d, ok := <-x.output:
		if !ok {
			x.cancel()
			return Obj{"closed": true}, nil
		}
		b = d
	case <-time.After(35 * time.Millisecond):
	case <-x.ctx.Done():
		return nil, errRemoteOffline
	}
	return Obj{"data": enc.EncodeToString(b), "offset": x.offset}, nil
}
func (x *accessClient) fileIO(c hostCall, data []byte) (Obj, error) {
	x.conn.SetDeadline(time.Now().Add(75 * time.Second))
	if c.Scope == "finish" {
		defer x.cancel()
		if x.offset != x.file.Size || len(data) != 0 || x.stream.CloseWrite() != nil {
			return nil, errTransfer
		}
		ack := make([]byte, 64)
		if _, e := io.ReadFull(x.stream, ack); e != nil || string(ack) != x.file.Hash {
			return nil, errTransfer
		}
		return Obj{"saved": true, "sha256": string(ack), "bytes": x.offset}, nil
	}
	if len(data) == 0 || x.offset+int64(len(data)) > x.file.Size {
		return nil, errHostInput
	}
	if n, e := x.stream.Write(data); e != nil || n != len(data) {
		x.cancel()
		return nil, errTransfer
	}
	x.offset += int64(len(data))
	return Obj{"offset": x.offset}, nil
}

func (s *hostService) openAccessClient(parent context.Context, c hostCall, r hostContact) (Obj, error) {
	if !s.recentAccess() {
		return nil, errRemoteDenied
	}
	extended := c.Scope == "tabs20" || c.Scope == "retab20"
	limit := maxAccessTime
	if c.Scope == "tabs20" || c.Scope == "retab20" {
		limit = 8 * time.Hour
	}
	kind := termChannel
	var extra []byte
	f := accessFile{Name: c.Label, Size: c.After, Hash: c.Resource}
	if c.Scope == "files" {
		if !f.valid() {
			return nil, errHostInput
		}
		extra, _ = json.Marshal(f)
		kind = fileChannel
	} else if c.Scope == "terminal19" || c.Scope == "tabs20" || c.Scope == "retab20" || c.Scope == "resume19" {
		kind = term19
		if c.Scope == "tabs20" {
			extra = []byte("T" + random(32))
		} else if c.Scope == "resume19" || c.Scope == "retab20" {
			if !digestLink(c.Ref) {
				return nil, errHostInput
			}
			extra = []byte("R" + c.Ref)
		} else {
			extra = []byte("N" + random(32))
		}
		c.Scope = "terminal19"
	} else if c.Scope != "terminal" {
		return nil, errHostInput
	}
	p, e := makeAccessPair(s, r, false)
	if e != nil {
		return nil, e
	}
	s.access.mu.Lock()
	if s.access.clients == nil {
		s.access.clients = map[string]*accessClient{}
	}
	for _, x := range s.access.clients {
		if x.peer == r.Name && x.ctx.Err() == nil {
			s.access.mu.Unlock()
			return nil, errHostConflict
		}
	}
	if len(s.access.clients) >= 8 {
		s.access.mu.Unlock()
		return nil, errHostQuota
	}
	ctx, cancel := context.WithTimeout(parent, limit)
	x := &accessClient{peer: r.Name, binding: r.binding(), id: random(24), kind: c.Scope, file: f, ctx: ctx, cancel: cancel, output: make(chan []byte, 8)}
	if extended {
		x.extended = true
		x.ticket = string(extra[1:])
		x.until = timestamp() + int64(limit.Seconds())
		var old int64
		if s.db.QueryRow("SELECT expires FROM parked21 WHERE peer=? AND binding=? AND id=?", r.Name, c.Binding, ref21(x.ticket)).Scan(&old) == nil {
			x.until = min(old, x.until)
		}
	}
	x.touched.Store(timestamp())
	s.access.clients[x.id] = x
	s.access.mu.Unlock()
	started := false
	defer func() {
		if !started {
			cancel()
		}
	}()
	if s.accessEvent("request."+c.Scope, r.Name, x.id) != nil {
		return nil, errHostStore
	}
	stream, sock, route, e := s.open19(ctx, r, p, kind, extra)
	if e != nil {
		return nil, e
	}
	context.AfterFunc(ctx, func() { sock.Close() })
	if _, e = s.accessCheck(hostTarget{name: r.Name}, c.Binding); e != nil || ctx.Err() != nil || !s.recentAccess() {
		return nil, errRemoteDenied
	}
	x.ioMu.Lock()
	x.stream = stream
	x.conn = sock
	x.ioMu.Unlock()
	if kind == term19 {
		go func() {
			tick := time.NewTicker(8 * time.Second)
			defer tick.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case <-tick.C:
					timeout := time.AfterFunc(8*time.Second, func() { sock.Close() })
					ok, err := stream.SendRequest("ping19", true, nil)
					timeout.Stop()
					if err != nil || !ok {
						sock.Close()
						return
					}
				}
			}
		}()
	}
	if kind == termChannel || kind == term19 {
		go func() {
			defer close(x.output)
			for {
				b := make([]byte, 16384)
				n, e := stream.Read(b)
				if n > 0 {
					select {
					case x.output <- b[:n]:
					case <-ctx.Done():
						return
					}
				}
				if e != nil {
					return
				}
			}
		}()
	}
	if extended {
		s.db.Exec("DELETE FROM parked21 WHERE peer=? AND binding=? AND id=?", r.Name, c.Binding, ref21(x.ticket))
	}
	started = true
	v := Obj{"id": x.id, "scope": x.kind, "route": route, "limit": int(limit.Seconds())}
	if kind == term19 {
		v["ticket"] = string(extra[1:])
	}
	return v, nil
}
