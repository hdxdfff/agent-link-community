package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"
)

const directory = "https://agent-link-names.agentlink-lab.workers.dev"

var namePattern = regexp.MustCompile("^[a-z][a-z0-9_]{3,23}$")
var errDeviceMissing = errors.New("请核对用户名，未找到当前设备")
var errNameRate = errors.New("请求频繁，请稍后再试")
var errFriend = errors.New("请双方重新核对名片并确认好友关系")
var errAccount = errors.New("请检查用户名、设备及恢复码。设备变更后需重新授权")

type Entry struct{ Msg, Recovery Signed }
type Person struct {
	Entry          Entry
	Sent, Incoming bool
	Epoch          string
	Service        *Signed
}
type Page struct {
	SyncTag          string
	Unchanged        bool
	Inbox            []Hint
	Proofs           []Proof
	Card, ID, Roster string
	Remote           Entry
	Devices          []Signed
	Lines            []Line
	Person
	People           []Person
	InvitationWindow json.RawMessage
}

func signed50(key ed25519.PrivateKey, p Obj) Signed {
	p["aud"] = directory
	p["key"] = enc.EncodeToString(key.Public().(ed25519.PublicKey))
	return Signed{p, enc.EncodeToString(ed25519.Sign(key, canonical(p)))}
}
func valid50(s Signed, kind, key string) bool {
	pk, e := unpack(key, 32)
	if e != nil {
		return false
	}
	sig, e := unpack(s.Sig, 64)
	return e == nil && s.P["aud"] == directory && s.P["kind"] == kind+"50" && s.P["key"] == key && ed25519.Verify(pk, canonical(s.P), sig)
}
func str(p Obj, k string) string { v, _ := p[k].(string); return v }
func (e Entry) ok() bool {
	p := e.Msg.P
	key, _, err := peer(str(p, "card"))
	return err == nil && namePattern.MatchString(str(p, "name")) && valid50(e.Msg, "enroll", key) && valid50(e.Recovery, "bind", str(p, "root")) && e.Recovery.P["digest"] == ref(e.Msg)
}
func (k *Keys) names(op string, p Obj, recovery ed25519.PrivateKey, service *Signed) (page Page, e error) {
	k.fields(op, p)
	p["kind"] = op + "50"
	m := signed50(k.ed, p)
	body := Obj{"msg": m}
	if recovery != nil {
		body["recovery"] = signed50(recovery, Obj{"kind": "bind50", "digest": ref(m)})
	}
	if service != nil {
		body["service"] = service
	}
	page, e = k.postName(op, body)
	if e != nil {
		return page, e
	}
	if op == "list" {
		for _, v := range page.People {
			if !v.Entry.ok() {
				return page, errProof
			}
		}
	} else if op == "find" || op == "enroll" {
		if !page.Entry.ok() || page.Entry.Msg.P["name"] != p["name"] {
			return page, errAccount
		}
	} else if op == "pair" || op == "share" || op == "hide" || op == "invite" {
		if !page.Entry.ok() || page.Entry.Msg.P["key"] != p["target"] {
			return page, errFriend
		}
	}
	return page, nil
}
func (k *Keys) postName(op string, body Obj) (page Page, e error) {
	return k.postNameContext(context.Background(), op, body)
}
func (k *Keys) postNameContext(ctx context.Context, op string, body Obj) (page Page, e error) {
	b, _ := json.Marshal(body)
	req, e := http.NewRequestWithContext(ctx, http.MethodPost, directory+"/v1/"+op, bytes.NewReader(b))
	if e != nil {
		return page, e
	}
	req.Header.Set("Content-Type", "application/json")
	r, e := remote.Do(req)
	if e != nil {
		return page, errChatNetwork
	}
	defer r.Body.Close()
	if r.StatusCode == 503 && (op == "sync" || op == "list") {
		return page, directoryWait29(r.Header, time.Now())
	}
	if r.StatusCode >= 500 || r.StatusCode == http.StatusRequestTimeout {
		return page, errChatNetwork
	}
	if r.StatusCode == http.StatusNotFound {
		return page, errDeviceMissing
	}
	if r.StatusCode == 429 {
		if op == "pair" {
			return page, refusedRead(errNameRate, r.Header, time.Now())
		}
		return page, nameRateError(op, r.Header, time.Now())
	}
	if r.StatusCode != 200 {
		return page, errAccount
	}
	d := json.NewDecoder(io.LimitReader(r.Body, 2000000))
	d.UseNumber()
	if e = d.Decode(&page); e != nil {
		return page, e
	}
	return page, nil
}
func (a *App) account(x Input) (any, error) {
	k := a.keys
	name := strings.ToLower(strings.TrimPrefix(strings.TrimSpace(x.Name), "@"))
	if !namePattern.MatchString(name) {
		return nil, errors.New("请用 4 至 24 位小写字母、数字或下划线，字母开头")
	}
	if x.Op == "find" {
		v, e := k.names("find", Obj{"name": name}, nil, nil)
		if e != nil {
			return nil, e
		}
		return v.Entry.Msg.P, nil
	}
	seed, e := unpack(strings.TrimSpace(x.Code), 32)
	if e != nil {
		return nil, errAccount
	}
	master := ed25519.NewKeyFromSeed(seed)
	root := enc.EncodeToString(master.Public().(ed25519.PublicKey))
	prior := ""
	if x.Op == "recover" {
		prev, e := k.names("find", Obj{"name": name}, nil, nil)
		if e != nil {
			return nil, e
		}
		if prev.Entry.Msg.P["root"] != root {
			return nil, errAccount
		}
		prior = str(prev.Entry.Msg.P, "key")
	}
	if a.Name != "" && a.Name != name {
		return nil, errAccount
	}
	page, e := k.names("enroll", Obj{"name": name, "root": root, "card": k.card, "prior": prior}, master, nil)
	if e != nil {
		return nil, e
	}
	if page.Entry.Msg.P["key"] != k.pub || page.Entry.Msg.P["root"] != root {
		return nil, errProof
	}
	a.Name = name
	return true, a.save()
}
func (a *App) social(x Input) (any, error) {
	if a.Name == "" {
		return nil, errAccount
	}
	p := Obj{"name": a.Name}
	if x.Op != "list" {
		pk, _, e := peer(x.Card)
		if e != nil || pk == a.keys.pub {
			return nil, errProof
		}
		p["target"] = pk
	}
	v, e := a.keys.names(x.Op, p, nil, nil)
	if e != nil {
		return nil, e
	}
	if x.Op == "drop" && a.Host.Epoch != "" && a.Host.Card == x.Card {
		a.AnswerChecks = nil
		a.Host.Stopped = true
		a.Host.Status = "好友关系已解除，停止服务"
		if a.stop != nil {
			a.stop()
		}
		if a.session != nil {
			a.clearSession()
		}
	}
	// A completed remote removal must cancel service in memory even if the
	// combined state/journal write fails.
	if x.Op == "drop" {
		for id, grant := range a.links.items {
			if grant.Card == x.Card {
				if err := a.removeLink(id); err != nil {
					return nil, err
				}
			}
		}
		if a.Out.Card == x.Card && a.preview != "" {
			a.retirePreview(errFriend)
		}
		// forgetChat stores the changed request and the journal together.
		if err := a.forgetChat(str(p, "target")); err != nil {
			return nil, err
		}
	}
	if x.Op != "list" {
		return true, nil
	}
	a.checkPreviewHint(v.People)
	rows := []Obj{}
	for _, f := range v.People {
		data := f.Entry.Msg.P
		row := Obj{"name": data["name"], "card": data["card"], "sent": f.Sent, "incoming": f.Incoming, "epoch": f.Epoch}
		a.markDraft(row, f.Epoch, str(data, "key"))
		if m := f.Service; m != nil && f.Epoch != "" && valid(*m, "publish", str(data, "key")) && m.P["peer"] == a.keys.pub && num(m.P["until"]) > timestamp() {
			row["invite"] = ref(*m) + "|" + str(data, "card")
			row["label"] = m.P["label"]
			row["until"] = m.P["until"]
		}
		rows = append(rows, row)
	}
	return rows, nil
}
func (a *App) relation(card, epoch string, op string, m *Signed) (Page, error) {
	v, _, e := a.inspectRelation(card, epoch, op, m)
	return v, e
}

// A missing or invalid proof blocks an operation but is not evidence of
// relationship loss. Only a verified, different pairing sets changed.
func (a *App) inspectRelation(card, epoch string, op string, m *Signed) (page Page, changed bool, err error) {
	var zero Page
	pk, _, e := peer(card)
	if e != nil || epoch == "" || a.Name == "" {
		return zero, false, errFriend
	}
	p := Obj{"name": a.Name, "target": pk}
	if m != nil {
		p["offer"] = ref(*m)
	}
	v, e := a.keys.names(op, p, nil, m)
	if e != nil {
		return zero, false, e
	}
	if v.Entry.Msg.P["card"] != card || v.Epoch != epoch {
		return zero, true, errFriend
	}
	return v, false, nil
}
func (a *App) guard(h *Grant) error {
	if h.Epoch == "" {
		return nil
	}
	_, e := a.relation(h.Card, h.Epoch, "pair", nil)
	return e
}
