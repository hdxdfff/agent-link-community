package main

import (
	"context"
	"encoding/hex"
	"regexp"
	"slices"
	"strings"
	"time"
)

type Hint struct {
	Epoch string
	Seq   int64
	Shown bool
}
type Proof struct {
	ID   string
	Msg  Signed
	Cert *Signed
}
type viewedItem struct {
	epoch, card string
	seq, until  int64
}
type Preferences struct{ Alerts, ReadReceipts bool }

var epochPattern = regexp.MustCompile("^[0-9a-f]{64}[.][0-9a-f]{64}$")

func proofStage(r Proof, owner, peerKey, epoch string) string {
	p := r.Msg.P
	target := str(p, "target")
	signer := str(p, "key")
	issuer := peerKey
	if target == peerKey {
		issuer = owner
	} else if target != owner {
		return ""
	}
	stage := str(p, "stage")
	at := num(p["at"])
	if at < timestamp()-604920 || at > timestamp()+30 || len(r.ID) != 64 || p["epoch"] != epoch || (stage != "opened" && stage != "shown") || !valid50(r.Msg, "confirm", signer) {
		return ""
	}
	if _, e := hex.DecodeString(r.ID); e != nil {
		return ""
	}
	ids := strings.Split(str(p, "items"), ",")
	if len(ids) > 20 || !slices.Contains(ids, r.ID) {
		return ""
	}
	if signer != issuer {
		if r.Cert == nil {
			return ""
		}
		pk, _, e := certKey(*r.Cert, issuer, at)
		if e != nil || pk != signer {
			return ""
		}
	}
	return stage
}
func (a *App) observe(id string, x Input, l Line) {
	if a.observed == nil {
		a.observed = make(map[string]viewedItem)
	}
	if len(a.observed) >= 500 {
		var oldest string
		var seq int64
		for k, v := range a.observed {
			if oldest == "" || v.seq < seq {
				oldest = k
				seq = v.seq
			}
		}
		delete(a.observed, oldest)
	}
	a.observed[id] = viewedItem{x.Epoch, x.Card, l.Seq, num(l.Msg.P["at"]) + 604800}
}

// Only the local client can advance its cursor. A read receipt is separately
// opt-in and restricted to IDs this device actually verified and decrypted.
func (a *App) acknowledge(x Input) (any, error) {
	key, _, e := peer(x.Card)
	if e != nil || len(x.Items) < 1 || len(x.Items) > 20 || !epochPattern.MatchString(x.Epoch) || a.Name == "" {
		return nil, errProof
	}
	stage := "opened"
	seqs := make([]int64, 0, len(x.Items))
	for _, id := range x.Items {
		v, ok := a.observed[id]
		if !ok || v.epoch != x.Epoch || v.card != x.Card || v.until <= timestamp() || v.seq <= 0 || v.seq > maxSequence {
			return nil, errProof
		}
		seqs = append(seqs, v.seq)
	}
	if x.Op == "shown" {
		if err := a.markShown(x.Epoch, seqs); err != nil {
			return nil, err
		}
		if !a.Prefs.ReadReceipts {
			return true, nil
		}
		stage = "shown"
	}
	_, e = a.keys.names("confirm", Obj{"name": a.Name, "target": key, "epoch": x.Epoch, "items": strings.Join(x.Items, ","), "stage": stage}, nil, nil)
	return e == nil, e
}
func (a *App) pending() (map[string]int, int64, error) {
	if a.Name == "" {
		return nil, 0, errAccount
	}
	v, e := a.keys.names("inbox", Obj{"name": a.Name}, nil, nil)
	if e != nil {
		return nil, 0, e
	}
	counts := map[string]int{}
	var cursor, high int64
	for _, h := range v.Inbox {
		if !epochPattern.MatchString(h.Epoch) || h.Seq <= cursor || h.Seq > maxSequence {
			return nil, 0, errProof
		}
		cursor = h.Seq
		// A hint affects this inbox view only. Peer-facing status still
		// requires a signed proof and no local progress is written here.
		if h.Shown || a.locallyShown(h.Epoch, h.Seq) {
			continue
		}
		high = h.Seq
		counts[h.Epoch]++
	}
	return counts, high, nil
}
func (a *App) setPrefs(x Input) (any, error) {
	if a.Name == "" {
		return nil, errAccount
	}
	before, old := a.Prefs, a.Notified
	if x.Alerts && !a.Prefs.Alerts {
		_, hi, e := a.pending()
		if e != nil {
			return nil, e
		}
		a.Notified = max(hi, old)
	}
	a.Prefs = Preferences{x.Alerts, x.ReadReceipts}
	if e := a.save(); e != nil {
		a.Prefs = before
		a.Notified = old
		return nil, e
	}
	return true, nil
}
func (a *App) notifyNew() bool {
	a.Lock()
	defer a.Unlock()
	if a.Name == "" || !a.Prefs.Alerts {
		return false
	}
	counts, high, e := a.pending()
	if e != nil || len(counts) == 0 || high <= a.Notified {
		return false
	}
	old := a.Notified
	a.Notified = high
	if a.save() != nil {
		a.Notified = old
		return false
	}
	return true
}
func (a *App) reminders(ctx context.Context) {
	fallback := time.NewTicker(2 * time.Minute)
	defer fallback.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-a.liveFeed.alerts:
		case <-fallback.C:
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(1800 * time.Millisecond):
		}
		if a.notifyNew() {
			notifyLocal()
		}
	}
}
