package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"
)

func linkOptions(l *receiptsLab) Input {
	return Input{Op: "allowContact", Card: l.b.keys.card, Name: l.b.Name, Kind: "bytes", Epoch: l.epoch, Minutes: 43200, Limit: 5}
}
func grantFriend(t *testing.T, l *receiptsLab) string {
	t.Helper()
	v, e := l.a.action(linkOptions(l))
	if e != nil {
		t.Fatal(e)
	}
	return v.(Obj)["id"].(string)
}
func pushFriend(t *testing.T, l *receiptsLab, text string) Line {
	t.Helper()
	members := chatKeys(t, l.a.keys, l.b.keys)
	m, err := l.b.keys.encryptLine(Obj{"name": l.b.Name, "sender": l.b.keys.pub, "target": l.a.keys.pub, "epoch": l.epoch}, members, text)
	if err != nil {
		t.Fatal(err)
	}
	line := Line{Seq: int64(len(l.history) + 1), Msg: m}
	l.history = append(l.history, line)
	return line
}

func TestLongLinkConsentSurvivesRestartOnlyForNewDirectedMessages(t *testing.T) {
	l := setupReceipt(t)
	l.lose = 0
	ctx := context.Background()
	pushFriend(t, l, "@AI before approval")
	id := grantFriend(t, l)
	if _, err := l.a.action(linkOptions(l)); err == nil {
		t.Fatal("unexpected implicit renewal")
	}
	l.reload()
	pushFriend(t, l, "ordinary message")
	pushFriend(t, l, "助手 · @AI never recurse")
	if l.a.workContact(ctx, id) || len(l.tried) != 0 {
		t.Fatal("ordinary or old message ran")
	}
	original := pushFriend(t, l, "@AI A中")
	if !l.a.workContact(ctx, id) || len(l.tried) != 1 {
		t.Fatal("expected one answer")
	}
	got, err := l.b.keys.readLine(Line{Msg: l.tried[0]}, l.b.keys.pub, l.a.keys.pub, l.epoch)
	if err != nil || got != "助手 · 已收到，共 4 字节。" {
		t.Fatal("answer mismatch")
	}
	original.Seq = int64(len(l.history) + 1)
	l.history = append(l.history, original)
	l.reload()
	if l.a.workContact(ctx, id) || len(l.tried) != 1 {
		t.Fatal("duplicate delivery ran")
	}
	pushFriend(t, l, "@AI second round")
	l.reload()
	if !l.a.workContact(ctx, id) || len(l.tried) != 2 {
		t.Fatal("offline message not answered")
	}
	g := l.a.links.items[id]
	if len(g.Used) != 2 {
		t.Fatal("charge missing")
	}
	raw, e := os.ReadFile(l.a.linkFile(id))
	if e != nil || strings.Contains(string(raw), "second round") {
		t.Fatal("request persisted")
	}
	if _, e = l.a.action(Input{Op: "stopContact", ID: id}); e != nil {
		t.Fatal(e)
	}
	pushFriend(t, l, "@AI after withdrawal")
	l.reload()
	if l.a.workContact(ctx, id) || len(l.tried) != 2 || len(l.a.links.items) != 0 {
		t.Fatal("stale permission revived")
	}
}

func TestLongLinkConsentBoundaries(t *testing.T) {
	l := setupReceipt(t)
	for _, field := range []string{"name", "card", "kind", "time", "budget", "epoch", "model"} {
		x := linkOptions(l)
		switch field {
		case "name":
			x.Name = "other"
		case "card":
			x.Card = actor(t).keys.card
		case "kind":
			x.Kind = "run"
		case "time":
			x.Minutes = 525600
		case "budget":
			x.Limit = 500
		case "epoch":
			x.Epoch = ""
		case "model":
			x.Model = "external"
		}
		if _, e := l.a.action(x); e == nil {
			t.Fatal(field)
		}
	}
	l.a.Linked = l.b.keys.pub
	if _, e := l.a.action(linkOptions(l)); e == nil {
		t.Fatal("secondary managed grants")
	}
	l.a.Linked = ""
	id := grantFriend(t, l)
	g := l.a.links.items[id]
	if g.current(g.Created-1) || g.current(g.Until) || !g.current(g.Until-1) {
		t.Fatal("expiry boundary")
	}
	if g.Until-g.Created != 30*24*3600 {
		t.Fatal("duration")
	}
	pushFriend(t, l, "@AI try")
	l.right = localAccount(t, l.b)
	if l.a.workContact(context.Background(), id) || len(l.tried) != 0 {
		t.Fatal("registration replacement inherited access")
	}
}

func TestLongLinkBudgetAndUncertainDelivery(t *testing.T) {
	l := setupReceipt(t)
	id := grantFriend(t, l)
	l.lose = 8
	for i := 0; i < 7; i++ {
		pushFriend(t, l, "@AI hello")
		l.reload()
		l.a.workContact(context.Background(), id)
	}
	if len(l.tried) != 5 || len(l.a.links.items[id].Used) != 5 {
		t.Fatal("quota replenished or retried on restart")
	}
	g := l.a.links.items[id]
	if !strings.Contains(g.Status, "未确认") || g.view(timestamp())["active"] != false {
		t.Fatal("ambiguous reply reported complete")
	}
}

func TestLongLinkRemovalAndReplacement(t *testing.T) {
	l := setupReceipt(t)
	id := grantFriend(t, l)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	l.a.links.busy = id
	l.a.links.cancel = cancel
	if _, e := l.a.action(Input{Op: "drop", Card: l.b.keys.card}); e != nil {
		t.Fatal(e)
	}
	if ctx.Err() == nil {
		t.Fatal("in-flight work was not stopped")
	}
	l.epoch = random(32) + "." + random(32)
	pushFriend(t, l, "@AI after new relationship")
	l.reload()
	if l.a.workContact(context.Background(), id) || len(l.a.links.items) != 0 {
		t.Fatal("re-add resurrected grant")
	}
}

func TestLongLinkMalformedOrStaleRecordFailsClosed(t *testing.T) {
	for _, mode := range []string{"modified", "rollback", "restart-rollback", "revoked-record", "missing", "mismatched-owner"} {
		t.Run(mode, func(t *testing.T) {
			l := setupReceipt(t)
			id := grantFriend(t, l)
			path := l.a.linkFile(id)
			b, e := os.ReadFile(path)
			if e != nil {
				t.Fatal(e)
			}
			switch mode {
			case "modified":
				b[len(b)/2] ^= 1
				e = os.WriteFile(path, b, 0600)
				l.reload()
			case "rollback", "restart-rollback":
				pushFriend(t, l, "ordinary")
				l.a.workContact(context.Background(), id)
				e = os.WriteFile(path, b, 0600)
				if mode == "restart-rollback" {
					l.reload()
				}
			case "revoked-record":
				if e = l.a.removeLink(id); e != nil {
					t.Fatal("failed to withdraw")
				}
				e = os.WriteFile(path, b, 0600)
				l.reload()
			case "missing":
				e = os.Remove(path)
			case "mismatched-owner":
				l.a.Name = "different"
			}
			if e != nil {
				t.Fatal(e)
			}
			pushFriend(t, l, "@AI after")
			if l.a.workContact(context.Background(), id) || len(l.tried) != 0 {
				t.Fatal("invalid grant accepted")
			}
		})
	}
}

func TestLongLinkSkipsUnverifiedInputAndExpiresBeforeDispatch(t *testing.T) {
	l := setupReceipt(t)
	id := grantFriend(t, l)
	first := pushFriend(t, l, "@AI sample")
	first.Msg.P["target"] = l.b.keys.pub
	if l.a.workContact(context.Background(), id) || len(l.tried) != 0 {
		t.Fatal("bad envelope")
	}
	g := l.a.links.items[id]
	g.Created = time.Now().Unix() - 30*86400
	g.Until = g.Created + 30*86400
	g.Last = g.Created
	if e := l.a.saveLink(g); e != nil {
		t.Fatal(e)
	}
	pushFriend(t, l, "@AI expired")
	l.reload()
	if l.a.workContact(context.Background(), id) || len(l.tried) != 0 {
		t.Fatal("expired grant ran")
	}
}

func TestLongLinkHintsOnlyFilterNewInboundWork(t *testing.T) {
	l := setupReceipt(t)
	id := grantFriend(t, l)
	other := random(32) + "." + random(32)
	current := remote
	defer func() { remote = current }()
	var hints []Hint
	remote = &http.Client{Transport: responder(func(req *http.Request) (*http.Response, error) {
		defer req.Body.Close()
		var item struct{ Msg Signed }
		d := json.NewDecoder(req.Body)
		d.UseNumber()
		if req.URL.String() != directory+"/v1/inbox" || d.Decode(&item) != nil || !valid50(item.Msg, "inbox", l.a.keys.pub) {
			t.Fatal("unexpected wake operation")
		}
		buf, _ := json.Marshal(Page{Inbox: hints})
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(buf))}, nil
	})}
	ctx := context.Background()
	for _, test := range []struct {
		rows   []Hint
		listed bool
	}{
		{nil, false}, {[]Hint{{Epoch: other, Seq: 1}}, false},
		{[]Hint{{Epoch: l.epoch, Seq: 1, Shown: true}}, true},
		{[]Hint{{Epoch: l.epoch, Seq: 2}, {Epoch: other, Seq: 1}}, false},
		{[]Hint{{Epoch: l.epoch, Seq: maxSequence + 1}}, false},
	} {
		hints = test.rows
		if rows := l.a.pendingLinks(ctx, false); (len(rows) == 1 && rows[0] == id) != test.listed {
			t.Fatal("wrong dispatch candidate")
		}
	}
	if len(l.a.pendingLinks(ctx, true)) != 1 || len(l.a.links.items[id].Used) > 0 {
		t.Fatal("hint consumed allowance or suppressed periodic check")
	}
}

func TestLongLinkRestoringPreviousQuotaAfterUse(t *testing.T) {
	l := setupReceipt(t)
	l.lose = 0
	id := grantFriend(t, l)
	path := l.a.linkFile(id)
	raw, e := os.ReadFile(path)
	if e != nil {
		t.Fatal("fixture")
	}
	pushFriend(t, l, "@AI only once")
	if !l.a.workContact(context.Background(), id) || len(l.tried) != 1 {
		t.Fatal("first use")
	}
	if os.WriteFile(path, raw, 0600) != nil {
		t.Fatal("restore")
	}
	l.reload()
	if !l.a.links.failed || l.a.workContact(context.Background(), id) || len(l.tried) != 1 {
		t.Fatal("budget or execution rolled back")
	}
}
