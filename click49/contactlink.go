package main

// A local, revocable policy for one specific friend and one device roster.
// The policy is separate from market grants, OAuth and chat history. Neither
// an incoming message nor an agent can authorize or renew a connection.

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

const maxLinks = 8
const linkHeader = "@AI "
const linkVersion = "contactPermission"

var errLink = errors.New("请重新核对好友、设备、时限和通信权限")
var errLinkStore = errors.New("请检查本机长期连接记录，自动通信已暂停")

type contactGrant struct {
	ID, Owner, Account, Name, Card, Epoch, Roster string
	Kind, Model                                   string
	Created, Until, Cursor, Last                  int64
	Budget                                        int
	Used                                          []string
	Status                                        string
}

type contactState struct {
	items  map[string]contactGrant
	failed bool
	busy   string
	cancel context.CancelFunc
}

func choiceLink(kind, model string) bool {
	switch kind {
	case "host", "receipt", "bytes":
		return model == ""
	case "summary", "translate":
		return len(model) > 0 && len(model) <= 128 && strings.TrimSpace(model) == model &&
			!strings.ContainsAny(model, "\x00\r\n") && utf8.ValidString(model)
	}
	return false
}

func allowedLinkWindow(minutes, limit int) bool {
	return slices.Contains([]int{1440, 10080, 43200, 129600}, minutes) &&
		slices.Contains([]int{5, 20, 100}, limit)
}

func (g contactGrant) valid(owner, name string) bool {
	pk, _, e := peer(g.Card)
	if e != nil || pk == owner || owner != g.Owner || name != g.Account || !namePattern.MatchString(name) ||
		!namePattern.MatchString(g.Name) || g.Name == name || !epochPattern.MatchString(g.Epoch) ||
		!attemptPattern.MatchString(g.ID) || !digestLink(g.Roster) || g.Created < 1 ||
		g.Until <= g.Created || (g.Until-g.Created)%60 != 0 ||
		!allowedLinkWindow(int((g.Until-g.Created)/60), g.Budget) || !choiceLink(g.Kind, g.Model) ||
		g.Cursor < 0 || g.Cursor > maxSequence || len(g.Used) > g.Budget || g.Last < g.Created || g.Last > g.Until {
		return false
	}
	seen := map[string]bool{}
	for _, id := range g.Used {
		if !digestLink(id) || seen[id] {
			return false
		}
		seen[id] = true
	}
	return true
}

func digestLink(v string) bool {
	return len(v) == 64 && attemptPattern.MatchString(v[:32]) && attemptPattern.MatchString(v[32:])
}

func (g contactGrant) current(now int64) bool {
	return g.Created <= now && g.Last <= now && now < g.Until
}

func (g contactGrant) view(now int64) Obj {
	return Obj{"id": g.ID, "name": g.Name, "card": g.Card, "epoch": g.Epoch,
		"kind": g.Kind, "model": g.Model, "until": g.Until, "remaining": g.Budget - len(g.Used),
		"active": g.current(now) && len(g.Used) < g.Budget, "status": g.Status}
}

func (a *App) linkFile(id string) string {
	return filepath.Join(a.dir, "contact-"+id+".json")
}

// A second signed checkpoint pins the latest record independently of the
// chat journal. An isolated restore of either file cannot refund a charge
// or undo a stop. It does not protect against rollback of the entire device.
func (a *App) linkHead(id string) string {
	return filepath.Join(a.dir, "contact-"+id+".head")
}

func linkCheckpoint(s Signed) []byte {
	return []byte("agent-link/contact-checkpoint/1\x00" + directory + "\x00" + ref(s))
}

func (a *App) readLink(id string) (contactGrant, error) {
	var g contactGrant
	if !attemptPattern.MatchString(id) {
		return g, errLinkStore
	}
	path := a.linkFile(id)
	st, err := os.Lstat(path)
	if err != nil || !st.Mode().IsRegular() || st.Size() > 24*1024 || st.Size() == 0 {
		return g, errLinkStore
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return g, errLinkStore
	}
	dec := json.NewDecoder(bytes.NewReader(data))
	dec.UseNumber()
	var signed Signed
	if dec.Decode(&signed) != nil || dec.Decode(&struct{}{}) != io.EOF ||
		!valid50(signed, linkVersion, a.keys.pub) {
		return g, errLinkStore
	}
	headPath := a.linkHead(id)
	h, err := os.Lstat(headPath)
	if err != nil || !h.Mode().IsRegular() || h.Size() != ed25519.SignatureSize {
		return g, errLinkStore
	}
	head, err := os.ReadFile(headPath)
	if err != nil || !ed25519.Verify(a.keys.ed.Public().(ed25519.PublicKey), linkCheckpoint(signed), head) {
		return g, errLinkStore
	}
	if json.Unmarshal([]byte(str(signed.P, "record")), &g) != nil || g.ID != id ||
		!g.valid(a.keys.pub, a.Name) || a.Linked != "" {
		return g, errLinkStore
	}
	return g, nil
}

func (a *App) loadLinks() {
	a.links.items = make(map[string]contactGrant)
	files, e := os.ReadDir(a.dir)
	if e != nil {
		a.links.failed = true
		return
	}
	for _, f := range files {
		if !strings.HasPrefix(f.Name(), "contact-") || !strings.HasSuffix(f.Name(), ".json") {
			continue
		}
		id := strings.TrimSuffix(strings.TrimPrefix(f.Name(), "contact-"), ".json")
		g, err := a.readLink(id)
		if err != nil || len(a.links.items) >= maxLinks {
			a.links.failed = true
			continue
		}
		for _, other := range a.links.items {
			if other.Card == g.Card || other.Epoch == g.Epoch {
				a.links.failed = true
			}
		}
		a.links.items[id] = g
	}
}

// Commit the checkpoint before the new record. If either commit fails,
// fail closed. Never write raw messages into these files.
func (a *App) saveLink(g contactGrant) error {
	if a.links.failed || a.Linked != "" || !g.valid(a.keys.pub, a.Name) {
		return errLinkStore
	}
	if a.links.items == nil {
		a.links.items = map[string]contactGrant{}
	}
	body, _ := json.Marshal(g)
	stamp := signed50(a.keys.ed, Obj{"kind": linkVersion + "50", "record": string(body)})
	raw, _ := json.Marshal(stamp)
	path := a.linkFile(g.ID)
	tmp := path + "." + random(6)
	if e := writePrivate(tmp, raw); e != nil {
		a.links.failed = true
		return errLinkStore
	}
	head := a.linkHead(g.ID)
	tmpHead := head + "." + random(6)
	if e := writePrivate(tmpHead, ed25519.Sign(a.keys.ed, linkCheckpoint(stamp))); e != nil {
		_ = os.Remove(tmp)
		a.links.failed = true
		return errLinkStore
	}
	if e := os.Rename(tmpHead, head); e != nil {
		_ = os.Remove(tmpHead)
		_ = os.Remove(tmp)
		a.links.failed = true
		return errLinkStore
	}
	if e := os.Rename(tmp, path); e != nil {
		_ = os.Remove(tmp)
		a.links.failed = true
		return errLinkStore
	}
	a.links.items[g.ID] = g
	return nil
}

func (a *App) removeLink(id string) error {
	if _, ok := a.links.items[id]; !ok || !attemptPattern.MatchString(id) {
		return errLink
	}
	if a.links.busy == id && a.links.cancel != nil {
		a.links.cancel()
	}
	checkpointErr := os.Remove(a.linkHead(id))
	recordErr := os.Remove(a.linkFile(id))
	if (checkpointErr != nil && !os.IsNotExist(checkpointErr)) || (recordErr != nil && !os.IsNotExist(recordErr)) {
		a.links.failed = true
		return errLinkStore
	}
	delete(a.links.items, id)
	return nil
}

// Signed, live authorization check. The relay also checks the epoch at
// enqueue, so a detached or re-added contact cannot inherit a queued reply.
func (k *Keys) contactPage(ctx context.Context, g contactGrant, after int64) (Page, contactKeys, error) {
	pk, _, e := peer(g.Card)
	if e != nil || pk == k.pub || !epochPattern.MatchString(g.Epoch) {
		return Page{}, nil, errLink
	}
	p := Obj{"name": g.Account, "target": pk, "epoch": g.Epoch, "after": after}
	k.fields("history", p)
	p["kind"] = "history50"
	v, e := k.postNameContext(ctx, "history", Obj{"msg": signed50(k.ed, p)})
	if e != nil {
		return Page{}, nil, e
	}
	validator := App{keys: k, State: State{Name: g.Account}}
	targets, e := validator.roster(v, g.Card)
	if e != nil || v.Remote.Msg.P["name"] != g.Name || (g.Roster != "" && g.Roster != bindingFor(v)) {
		return Page{}, nil, errLink
	}
	if len(v.Lines) > 100 {
		return Page{}, nil, errProof
	}
	for _, l := range v.Lines {
		if l.Seq <= after || l.Seq > maxSequence {
			return Page{}, nil, errProof
		}
		after = l.Seq
	}
	return v, targets, nil
}

// Only the desktop's protected local owner channel can change a grant.
// Neither of these operations is available through the SDK gateway.
func (a *App) linkControl(x Input) (any, error) {
	if a.Linked != "" || a.Name == "" {
		return nil, errLink
	}
	now := timestamp()
	switch x.Op {
	case "contactLinks":
		rows := []Obj{}
		for _, g := range a.links.items {
			rows = append(rows, g.view(now))
		}
		return Obj{"paused": a.links.failed, "contacts": rows}, nil
	case "stopContact":
		return true, a.removeLink(x.ID)
	case "allowContact":
		if a.links.failed {
			return nil, errLinkStore
		}
		if len(a.links.items) >= maxLinks || !allowedLinkWindow(x.Minutes, x.Limit) || !choiceLink(x.Kind, x.Model) ||
			!namePattern.MatchString(x.Name) || !epochPattern.MatchString(x.Epoch) {
			return nil, errLink
		}
		for _, g := range a.links.items {
			if x.Card == g.Card || x.Epoch == g.Epoch {
				return nil, errLink
			}
		}
		if x.Model != "" && !slices.Contains(models(), x.Model) {
			return nil, errModel
		}
		g := contactGrant{ID: random(16), Owner: a.keys.pub, Account: a.Name, Card: x.Card, Name: x.Name,
			Epoch: x.Epoch, Budget: x.Limit, Kind: x.Kind, Model: x.Model, Status: "等待发给助手的新消息"}
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		defer cancel()
		v, _, err := a.keys.contactPage(ctx, g, 0)
		if err != nil {
			return nil, err
		}
		g.Created = timestamp()
		g.Last = g.Created
		g.Until = g.Created + int64(x.Minutes)*60
		g.Roster = bindingFor(v)
		for _, l := range v.Lines {
			g.Cursor = l.Seq
		}
		if e := a.saveLink(g); e != nil {
			return nil, e
		}
		return g.view(g.Created), nil
	}
	return nil, errLink
}
