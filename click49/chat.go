package main

import (
	"crypto/hpke"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"sort"
	"strings"
	"unicode/utf8"
)

type Line struct {
	Seq  int64
	Msg  Signed
	Cert *Signed
}
type contactKeys map[string]hpke.PublicKey

func (c contactKeys) keys() []string {
	ids := make([]string, 0, len(c))
	for k := range c {
		ids = append(ids, k)
	}
	sort.Strings(ids)
	return ids
}
func (c contactKeys) fingerprint() string {
	b, _ := json.Marshal(c.keys())
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}
func certKey(cert Signed, owner string, at int64) (string, hpke.PublicKey, error) {
	d := cert.P
	k, box, e := peer(str(d, "card"))
	if e != nil || !valid50(cert, "attach", owner) || num(d["until"]) <= at || num(d["at"]) > at+30 || num(d["until"]) > num(d["at"])+2592000 {
		return "", nil, errProof
	}
	return k, box, nil
}
func (a *App) verifyAccount(v Page, name string) error {
	d := v.Entry.Msg.P
	if !v.Entry.ok() || d["name"] != name {
		return errAccount
	}
	pk := str(d, "key")
	if a.Linked == "" && pk == a.keys.pub && d["card"] == a.keys.card {
		return nil
	}
	if a.Linked != "" && pk != a.Linked {
		return errAccount
	}
	for _, cert := range v.Devices {
		if cert.P["key"] == pk {
			guest, _, e := certKey(cert, pk, timestamp())
			if e == nil && guest == a.keys.pub && cert.P["card"] == a.keys.card {
				return nil
			}
		}
	}
	return errAccount
}
func (a *App) roster(v Page, card string) (contactKeys, error) {
	if a.verifyAccount(v, a.Name) != nil || !v.Remote.ok() || v.Remote.Msg.P["card"] != card {
		return nil, errProof
	}
	c := contactKeys{}
	for _, entry := range []Entry{v.Entry, v.Remote} {
		k, b, e := peer(str(entry.Msg.P, "card"))
		if e != nil {
			return nil, e
		}
		c[k] = b
	}
	if len(c) != 2 {
		return nil, errProof
	}
	for _, cert := range v.Devices {
		who := str(cert.P, "key")
		if who != v.Entry.Msg.P["key"] && who != v.Remote.Msg.P["key"] {
			return nil, errProof
		}
		k, b, e := certKey(cert, who, timestamp())
		if e != nil || c[k] != nil {
			return nil, errProof
		}
		c[k] = b
	}
	if len(c) > 4 || c.fingerprint() != v.Roster {
		return nil, errProof
	}
	return c, nil
}
func info51(p Obj, to string) []byte {
	b, _ := json.Marshal([]any{"agent-link/chat/5.1", directory, p["sender"], p["target"], p["key"], p["epoch"], p["nonce"], p["at"], p["roster"], to})
	return b
}
func (k *Keys) encryptLine(p Obj, c contactKeys, text string) (Signed, error) {
	if !utf8.ValidString(text) || len(text) > 1400 || strings.TrimSpace(text) == "" {
		return Signed{}, errors.New("请发送 1 至 1400 字节的文字")
	}
	p["roster"] = c.fingerprint()
	k.fields("line", p)
	p["kind"] = "line50"
	boxes := [][2]string{}
	for _, id := range c.keys() {
		ct, e := hpke.Seal(c[id], hpke.HKDFSHA256(), hpke.AES256GCM(), info51(p, id), []byte(text))
		if e != nil {
			return Signed{}, errProof
		}
		boxes = append(boxes, [2]string{id, enc.EncodeToString(ct)})
	}
	b, _ := json.Marshal(boxes)
	p["boxes"] = string(b)
	return signed50(k.ed, p), nil
}
func (k *Keys) readLine(l Line, owner, target, epoch string) (string, error) {
	m := l.Msg
	p := m.P
	from, to, device := str(p, "sender"), str(p, "target"), str(p, "key")
	at := num(p["at"])
	if at < timestamp()-604920 || at > timestamp()+30 || p["epoch"] != epoch || !(from == owner && to == target || from == target && to == owner) || !valid50(m, "line", device) {
		return "", errProof
	}
	if device != from {
		if l.Cert == nil {
			return "", errProof
		}
		pk, _, e := certKey(*l.Cert, from, at)
		if e != nil || pk != device {
			return "", errProof
		}
	}
	var boxes [][2]string
	if json.Unmarshal([]byte(str(p, "boxes")), &boxes) != nil || len(boxes) < 2 || len(boxes) > 4 {
		return "", errProof
	}
	for _, b := range boxes {
		if b[0] != k.pub {
			continue
		}
		ct, e := enc.DecodeString(b[1])
		if e != nil {
			return "", errProof
		}
		plain, e := hpke.Open(k.box, hpke.HKDFSHA256(), hpke.AES256GCM(), info51(p, k.pub), ct)
		if e != nil || len(plain) == 0 || len(plain) > 1400 || !utf8.Valid(plain) {
			return "", errProof
		}
		return string(plain), nil
	}
	// Older ciphertext for a different set of devices.
	return "", nil
}
func (a *App) chat(x Input) (any, error) {
	k := a.keys
	name := a.Name
	if x.Op == "join" || x.Op == "connect" {
		if a.Name != "" || a.Host.Until > timestamp() || a.Out.Decision != nil {
			return nil, errAccount
		}
		// A linked device is forbidden to open an owner's private archive.
		// Never make a local archive inaccessible as a side effect of linking.
		if a.LocalReceipts != nil {
			return nil, errors.New("此设备有本机回执设置或记录。请另选新设备，或先导出并关闭、清空本机回执")
		}
		name = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(x.Name), "@"))
		if !namePattern.MatchString(name) {
			return nil, errAccount
		}
		if x.Op == "join" {
			code := random(6)
			_, e := k.names("join", Obj{"name": name, "code": code, "card": k.card}, nil, nil)
			return Obj{"code": code, "key": k.pub}, e
		}
		page, e := k.names("devices", Obj{"name": name}, nil, nil)
		if e != nil || a.verifyAccount(page, name) != nil || page.Entry.Msg.P["key"] == k.pub {
			return nil, errAccount
		}
		a.Name = name
		a.Withdrawal = nil // an owner's old grant has already expired
		a.Linked = str(page.Entry.Msg.P, "key")
		return true, a.save()
	}
	if name == "" {
		return nil, errAccount
	}
	params := Obj{"name": name}
	switch x.Op {
	case "threads", "devices":
		v, e := k.names(x.Op, params, nil, nil)
		if e != nil {
			return nil, e
		}
		if e = a.verifyAccount(v, name); e != nil {
			return nil, e
		}
		if x.Op == "threads" {
			out := []Obj{}
			for _, f := range v.People {
				if !f.Entry.ok() {
					return nil, errProof
				}
				row := Obj{"name": f.Entry.Msg.P["name"], "card": f.Entry.Msg.P["card"], "epoch": f.Epoch}
				a.markDraft(row, f.Epoch, str(f.Entry.Msg.P, "key"))
				out = append(out, row)
			}
			return out, nil
		}
		result := Obj{"key": k.pub, "linked": a.Linked != ""}
		if len(v.Devices) > 0 {
			guest, _, e := certKey(v.Devices[0], str(v.Entry.Msg.P, "key"), timestamp())
			if e != nil {
				return nil, e
			}
			result["guest"] = guest
			result["until"] = v.Devices[0].P["until"]
		}
		return result, nil
	case "preview", "attach", "unpair":
		if a.Linked != "" {
			return nil, errAccount
		}
		if x.Op == "unpair" {
			params["target"] = x.ID
		} else {
			params["code"] = strings.ToLower(strings.TrimSpace(x.Code))
		}
		if x.Op == "attach" {
			params["card"] = x.Card
			params["until"] = timestamp() + 2592000
		}
		v, e := k.names(x.Op, params, nil, nil)
		if e != nil {
			return nil, e
		}
		if x.Op == "preview" {
			pk, _, e := peer(v.Card)
			if e != nil {
				return nil, e
			}
			return Obj{"key": pk, "card": v.Card}, nil
		}
		return true, nil
	case "openDraft", "history", "line", "sync", "retryLine":
		b, _, e := peer(x.Card)
		if e != nil || !epochPattern.MatchString(x.Epoch) || x.After < 0 {
			return nil, errFriend
		}
		params["target"] = b
		params["epoch"] = x.Epoch
		params["after"] = x.After
		op := "history"
		if x.Op == "line" || x.Op == "openDraft" {
			// Ask only for the current authenticated roster, not all prior ciphertext.
			params["after"] = int64(9007199254740991)
		}
		_, checking := a.Flights[x.Epoch]
		previous, accepted := a.Acks[x.Attempt]
		accepted = accepted && previous.Epoch == x.Epoch && previous.Target == b && previous.At > timestamp()-localWindow
		if x.Op == "retryLine" {
			if !checking || x.Text != "" {
				return nil, errChanged
			}
			params["after"] = int64(0)
		}
		if x.Op == "sync" {
			op = "sync"
			if checking || accepted {
				params["after"] = int64(0)
			}
		}
		v, e := k.names(op, params, nil, nil)
		if e != nil {
			if errors.Is(e, errAccount) || errors.Is(e, errDeviceMissing) || errors.Is(e, errFriend) {
				delete(a.draftSessions, x.Epoch)
			}
			return nil, e
		}
		c, e := a.roster(v, x.Card)
		if e != nil {
			delete(a.draftSessions, x.Epoch)
			return nil, e
		}
		if cached, ok := a.draftSessions[x.Epoch]; ok && cached.Binding != bindingFor(v) {
			delete(a.draftSessions, x.Epoch)
		}
		if x.Op == "openDraft" {
			return a.openDraft(x, v, b)
		}
		owner := str(v.Entry.Msg.P, "key")
		if x.Op == "line" {
			f, err := a.remember(x, v, c, owner, b)
			if err != nil {
				return nil, err
			}
			return a.transmit(x.Epoch, f, true)
		}
		scan := num(params["after"])
		for _, line := range v.Lines {
			if line.Seq <= scan || line.Seq > maxSequence {
				return nil, errProof
			}
			scan = line.Seq
		}
		var unresolved Obj
		var recovered string
		if x.Op == "sync" || x.Op == "retryLine" {
			if e := a.pruneJournal(timestamp()); e != nil {
				return nil, e
			}
			unresolved, recovered, e = a.reconcile(x, v, owner, b)
			if e != nil {
				return nil, e
			}
			if x.Op == "retryLine" {
				if recovered != "" {
					return recovered, nil
				}
				if unresolved == nil || unresolved["retry"] != true || x.Text != "" {
					return nil, errChanged
				}
				return a.transmit(x.Epoch, a.Flights[x.Epoch], false)
			}
		}
		stages := map[string]string{}
		confirmed := map[string]string{}
		for _, r := range v.Proofs {
			if s := proofStage(r, owner, b, x.Epoch); s != "" {
				if r.Msg.P["target"] == owner {
					stages[r.ID] = s
				} else {
					confirmed[r.ID] = s
				}
			}
		}
		rows := []Obj{}
		cursor := x.After
		for _, l := range v.Lines {
			if l.Seq <= cursor {
				continue
			}
			plain, er := k.readLine(l, owner, b, x.Epoch)
			cursor = l.Seq
			if er != nil {
				rows = append(rows, Obj{"invalid": true, "seq": cursor})
				continue
			}
			if plain != "" {
				id := ref(l.Msg)
				mine := l.Msg.P["sender"] == owner
				row := Obj{"id": id, "text": plain, "mine": mine, "at": num(l.Msg.P["at"]), "seq": cursor}
				if !mine {
					a.observe(id, x, l)
					if x.Op == "sync" && confirmed[id] != "shown" && !a.locallyShown(x.Epoch, cursor) {
						row["unread"] = true
					}
				}
				rows = append(rows, row)
			}
		}
		out := Obj{"rows": rows, "stages": stages, "confirmed": confirmed, "after": cursor}
		if x.Op == "sync" {
			a.noteScope(x, v, b)
			if hint := a.draftHint(x); hint != nil {
				out["draft"] = hint
			}
			if unresolved != nil {
				out["pending"] = unresolved
			}
			if recovered != "" {
				out["recovered"] = recovered
			}
			if ack, ok := a.Acks[x.Attempt]; ok && ack.Epoch == x.Epoch && ack.Target == b {
				out["recorded"] = true
				for _, line := range v.Lines {
					if ref(line.Msg) != ack.ID || line.Msg.P["key"] != a.keys.pub || line.Msg.P["sender"] != owner {
						continue
					}
					text, e := k.readLine(line, owner, b, x.Epoch)
					if e != nil || text == "" {
						return nil, errProof
					}
					out["queued"] = ack.ID
					break
				}
			}
		}
		return out, nil
	}
	return nil, errProof
}

var errChatNetwork = errors.New("请检查网络，账号服务连接失败")
