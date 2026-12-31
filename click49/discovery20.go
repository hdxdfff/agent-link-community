package main

import (
	"context"
	"crypto/ed25519"
	"github.com/grandcat/zeroconf"
	"net"
	"strconv"
	"strings"
	"sync"
	"time"
)

const service20 = "_link-ws20._tcp"

type discovery20 struct {
	mu     sync.Mutex
	cancel context.CancelFunc
	until  int64
	peers  map[string]int64
}

func announcement20(k *Keys, t int64) []string {
	stamp := strconv.FormatInt(t, 10)
	return []string{k.card, stamp, enc.EncodeToString(ed25519.Sign(k.ed, []byte(service20+"|"+k.card+"|"+stamp)))}
}
func announced20(txt []string, now int64) string {
	if len(txt) != 3 || len(txt[0]) > 240 || len(txt[1]) > 12 {
		return ""
	}
	pk, _, err := peer(txt[0])
	if err != nil {
		return ""
	}
	stamp, e := strconv.ParseInt(txt[1], 10, 64)
	if e != nil || stamp > now+15 || stamp < now-120 {
		return ""
	}
	key, e := unpack(pk, 32)
	if e != nil {
		return ""
	}
	sig, e := unpack(txt[2], 64)
	if e != nil || !ed25519.Verify(key, []byte(service20+"|"+txt[0]+"|"+txt[1]), sig) {
		return ""
	}
	return "@" + (&Keys{pub: pk}).quickName() + "#" + pk
}
func (s *hostService) discover20(ctx context.Context, c hostCall) (Obj, error) {
	d := &s.access.near
	d.mu.Lock()
	defer d.mu.Unlock()
	now := timestamp()
	if c.Scope == "stop" || d.until <= now {
		if d.cancel != nil {
			d.cancel()
			d.cancel = nil
		}
		d.until = 0
		d.peers = nil
	}
	if c.Scope == "start" && d.cancel == nil {
		addrs, err := net.Interfaces()
		if err != nil {
			return nil, err
		}
		var ifaces []net.Interface
		var ips []string
		for _, it := range addrs {
			if it.Flags&net.FlagUp == 0 || it.Flags&net.FlagMulticast == 0 || it.Flags&net.FlagLoopback != 0 {
				continue
			}
			list, _ := it.Addrs()
			for _, a := range list {
				ip, _, e := net.ParseCIDR(a.String())
				if e == nil && ip.To4() != nil && ip.IsPrivate() {
					ifaces = append(ifaces, it)
					ips = append(ips, ip.String())
					break
				}
			}
		}
		if len(ifaces) == 0 {
			return nil, errRemoteOffline
		}
		key := random(10)
		srv, err := zeroconf.RegisterProxy("link-"+key, service20, "local.", 1, "link-"+key+".local.", ips, announcement20(s.app.keys, now), ifaces)
		if err != nil {
			return nil, errRemoteOffline
		}
		resolver, err := zeroconf.NewResolver(zeroconf.SelectIfaces(ifaces), zeroconf.SelectIPTraffic(zeroconf.IPv4))
		if err != nil {
			srv.Shutdown()
			return nil, errRemoteOffline
		}
		life, cancel := context.WithTimeout(ctx, 2*time.Minute)
		entries := make(chan *zeroconf.ServiceEntry, 32)
		if resolver.Browse(life, service20, "local.", entries) != nil {
			cancel()
			srv.Shutdown()
			return nil, errRemoteOffline
		}
		d.peers = map[string]int64{}
		d.until = now + 120
		d.cancel = cancel
		go func() {
			defer srv.Shutdown()
			defer cancel()
			for {
				select {
				case <-life.Done():
					return
				case item, ok := <-entries:
					if !ok {
						return
					}
					if item == nil || len(item.Text) != 3 {
						continue
					}
					addr := announced20(item.Text, timestamp())
					if addr == "" || strings.HasSuffix(addr, "#"+s.app.keys.pub) {
						continue
					}
					d.mu.Lock()
					if life.Err() == nil && len(d.peers) < 32 {
						d.peers[addr] = timestamp()
					}
					d.mu.Unlock()
				}
			}
		}()
	}
	peers := []string{}
	for p := range d.peers {
		peers = append(peers, p)
	}
	return Obj{"until": d.until, "peers": peers}, nil
}
