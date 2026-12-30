package main

import (
	"crypto/sha256"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"testing"
	"time"
)

// One disposable mailbox, two pinned clients. No access-service listener,
// credentials, shell, file transfer, model calls or caller-controlled replies.
func TestThreeNodeCloud(t *testing.T) {
	if os.Getenv("LINK_NODE_FIXTURE") != "three" {
		t.Skip("manual interoperability check")
	}
	var dest [2]hostTarget
	for i, k := range []string{"LINK_FIRST", "LINK_SECOND"} {
		d, e := parseHostTarget(os.Getenv(k))
		if e != nil || d.pub == "" || d.name != (&Keys{pub: d.pub}).quickName() {
			t.Fatal("invalid test address")
		}
		dest[i] = d
	}
	if dest[0].name == dest[1].name {
		t.Fatal("two distinct addresses required")
	}
	a, e := load(t.TempDir())
	if e != nil {
		t.Fatal(e)
	}
	s, e := openHostService(a)
	if e != nil {
		t.Fatal(e)
	}
	defer s.db.Close()
	if a.Name == dest[0].name || a.Name == dest[1].name {
		t.Fatal("not independent")
	}
	if e = os.WriteFile(filepath.Join(os.Getenv("RUNNER_TEMP"), "node-public.txt"), []byte("@"+a.Name+"#"+a.keys.pub), 0600); e != nil {
		t.Fatal(e)
	}
	var sent, done [2]bool
	var nonce [2]string
	valid := regexp.MustCompile("^[0-9a-f]{32}$")
	grant := ""
	for end := time.Now().Add(8 * time.Minute); time.Now().Before(end); time.Sleep(4 * time.Second) {
		if e = s.syncContacts(t.Context(), true, hostTarget{}); e != nil {
			continue
		}
		for i, d := range dest {
			if done[i] {
				continue
			}
			r, err := contact(s.db, d.name)
			if errors.Is(err, sql.ErrNoRows) {
				continue
			}
			if err != nil || !d.matches(r.Name, r.Card) {
				t.Fatal("contact mismatch")
			}
			if r.State == "incoming" {
				if _, err = s.manage("accept", d, r.binding()); err != nil {
					t.Fatal(err)
				}
				continue
			}
			if r.State != "connected" {
				continue
			}
			if err = s.transaction(func(tx *sql.Tx) error {
				rows, ex := s.history(tx, d.name, "in", "", 0)
				if ex != nil {
					return ex
				}
				for _, m := range rows {
					if m.Packet == nil || m.Packet.Kind != "text" {
						continue
					}
					text := m.Packet.Text
					if len(text) == 35 && text[:3] == "P1 " && valid.MatchString(text[3:]) {
						nonce[i] = text[3:]
					}
					if sent[i] && text == "OK "+nonce[i] {
						done[i] = true
					}
				}
				return nil
			}); err != nil {
				t.Fatal(err)
			}
			if sent[i] || nonce[i] == "" {
				continue
			}
			// The second client only gets the owner's fixed acknowledgement.
			// Require a denial even when the first peer's lease exists.
			if i == 1 && !sent[0] {
				continue
			}
			if i == 0 {
				g, err := s.approveLocal(hostCall{Scope: "probe.write", Minutes: 8, Count: 2}, d)
				if err != nil {
					t.Fatal(err)
				}
				grant = str(g, "grant")
			}
			c := textCall("ACK " + nonce[i])
			c.Program = "probe"
			_, err = s.postLocal(c, d)
			if i == 1 {
				if !errors.Is(err, errHostDenied) {
					t.Fatal("grant crossed peer boundary")
				}
				t.Log("probe denied for second peer while first lease active")
				c.Program = ""
				_, err = s.postLocal(c, d)
			}
			if err != nil {
				t.Fatal(err)
			}
			sent[i] = true
			t.Logf("ack queued peer %d challenge SHA256 %x", i+1, sha256.Sum256([]byte(nonce[i])))
		}
		if done[0] && done[1] {
			if nonce[0] == nonce[1] {
				t.Fatal("same challenge")
			}
			if _, e = s.revokeLocal(grant); e != nil {
				t.Fatal(e)
			}
			c := textCall("not sent")
			c.Program = "probe"
			if _, e = s.postLocal(c, dest[0]); !errors.Is(e, errHostDenied) {
				t.Fatal("revocation failed")
			}
			t.Log("two distinct signed return confirmations and revocation verified")
			return
		}
	}
	t.Fatal("incomplete exchange", sent, done)
}
