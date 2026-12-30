package main

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// Only explicitly addressed messages can consume an allowance. The marker is
// a routing hint. Authority comes from the signed local grant, current
// membership, matching device roster, sender signature and encrypted envelope.
func (g contactGrant) question(k *Keys, line Line, roster string) (string, string) {
	p := line.Msg.P
	sender, _, e := peer(g.Card)
	if e != nil || line.Seq <= g.Cursor || p["key"] != sender || p["sender"] != sender ||
		p["target"] != g.Owner || p["roster"] != roster || num(p["at"]) < g.Created || num(p["at"]) >= g.Until {
		return "", ""
	}
	text, e := k.readLine(line, g.Owner, sender, g.Epoch)
	if e != nil {
		return "", ""
	}
	id := ref(line.Msg)
	if g.Kind == "host" {
		challenge, ok := strings.CutPrefix(text, probePrefix)
		if !ok || !attemptPattern.MatchString(challenge) || slices.Contains(g.Used, id) {
			return "", ""
		}
		return id, challenge
	}
	if !strings.HasPrefix(text, linkHeader) {
		return "", ""
	}
	prompt := strings.TrimSpace(strings.TrimPrefix(text, linkHeader))
	if prompt == "" || slices.Contains(g.Used, id) {
		return "", ""
	}
	return id, prompt
}

func (a *App) enabledLink(id string, now int64) (contactGrant, bool) {
	g, found := a.links.items[id]
	if !found || a.links.failed || a.Linked != "" || a.Name != g.Account || a.keys.pub != g.Owner || !g.current(now) {
		return g, false
	}
	disk, e := a.readLink(id)
	if e != nil || !sameContact(g, disk) {
		a.links.failed = true
		return g, false
	}
	return g, true
}
func sameContact(x, y contactGrant) bool {
	return x.ID == y.ID && x.Owner == y.Owner && x.Account == y.Account && x.Name == y.Name && x.Card == y.Card &&
		x.Epoch == y.Epoch && x.Roster == y.Roster && x.Kind == y.Kind && x.Model == y.Model && x.Created == y.Created &&
		x.Until == y.Until && x.Cursor == y.Cursor && x.Budget == y.Budget && x.Last == y.Last &&
		x.Status == y.Status && slices.Equal(x.Used, y.Used)
}

func (a *App) activeWork(g contactGrant, refID string) bool {
	a.Lock()
	defer a.Unlock()
	live, ok := a.enabledLink(g.ID, timestamp())
	return ok && a.links.busy == g.ID && sameContact(g, live) && len(g.Used) > 0 && g.Used[len(g.Used)-1] == refID
}

func (a *App) refreshWork(ctx context.Context, g contactGrant, refID string) (contactKeys, error) {
	if !a.activeWork(g, refID) || ctx.Err() != nil {
		return nil, errLink
	}
	_, targets, err := a.keys.contactPage(ctx, g, maxSequence)
	if err != nil {
		return nil, err
	}
	if ctx.Err() != nil || !a.activeWork(g, refID) {
		return nil, errLink
	}
	return targets, nil
}

func contactAnswer(ctx context.Context, g contactGrant, text string) (string, error) {
	switch g.Kind {
	case "receipt":
		return "已收到你的消息。", nil
	case "bytes":
		return fmt.Sprintf("已收到，共 %d 字节。", len(text)), nil
	case "summary", "translate":
		if !choiceLink(g.Kind, g.Model) {
			return "", errLink
		}
		return run(ctx, Grant{Kind: g.Kind, Model: g.Model, Engine: "local"}, text)
	}
	return "", errLink
}

// A real model can take seconds. Check membership while it runs, and cancel
// immediately on a local stop. No fallback provider, model or text disclosure.
func (a *App) answerLink(ctx context.Context, g contactGrant, refID, text string) (string, error) {
	if g.Model == "" {
		return contactAnswer(ctx, g, text)
	}
	child, cancel := context.WithCancel(ctx)
	defer cancel()
	type answer struct {
		s string
		e error
	}
	result := make(chan answer, 1)
	go func() { s, e := contactAnswer(child, g, text); result <- answer{s, e} }()
	timer := time.NewTicker(4 * time.Second)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return "", errLink
		case out := <-result:
			return out.s, out.e
		case <-timer.C:
			if _, e := a.refreshWork(child, g, refID); e != nil {
				return "", errLink
			}
		}
	}
}

func (a *App) updateLinkStatus(id, summary string) {
	a.Lock()
	defer a.Unlock()
	if g, ok := a.enabledLink(id, timestamp()); ok && g.Status != summary {
		g.Status = summary
		_ = a.saveLink(g)
	}
}

func (a *App) workContact(parent context.Context, id string) bool {
	a.Lock()
	g, ok := a.enabledLink(id, timestamp())
	if !ok || len(g.Used) >= g.Budget || a.links.busy != "" || parent.Err() != nil {
		a.Unlock()
		return false
	}
	deadline := time.Now().Add(75 * time.Second)
	if end := time.Unix(g.Until, 0); end.Before(deadline) {
		deadline = end
	}
	ctx, cancel := context.WithDeadline(parent, deadline)
	a.links.busy = id
	a.links.cancel = cancel
	a.Unlock()
	defer func() {
		cancel()
		a.Lock()
		a.links.busy = ""
		a.links.cancel = nil
		a.Unlock()
	}()
	page, _, err := a.keys.contactPage(ctx, g, g.Cursor)
	if err != nil {
		if errors.Is(err, errLink) || errors.Is(err, errAccount) || errors.Is(err, errDeviceMissing) {
			a.updateLinkStatus(id, "关系或设备未通过核对，未处理")
		}
		return false
	}
	next := g
	var refID, text string
	for _, line := range page.Lines {
		refID, text = g.question(a.keys, line, page.Roster)
		next.Cursor = line.Seq
		if refID != "" {
			break
		}
	}
	if next.Cursor == g.Cursor {
		return false
	}
	a.Lock()
	live, ok := a.enabledLink(id, timestamp())
	if !ok || !sameContact(live, g) || ctx.Err() != nil {
		a.Unlock()
		return false
	}
	// Charge and persist BEFORE entering the handler. Losing an ACK or
	// restarting the app must not run the handler for the same request twice.
	next.Last = timestamp()
	if refID != "" {
		next.Used = append(slices.Clone(g.Used), refID)
		next.Status = "已计入一次，尚未确认发出"
	}
	err = a.saveLink(next)
	a.Unlock()
	if err != nil || refID == "" {
		return false
	}
	g = next
	if _, err = a.refreshWork(ctx, g, refID); err != nil {
		a.updateLinkStatus(id, "执行前未能确认授权，已跳过")
		return true
	}
	if g.Kind == "host" {
		// This narrow grant can attest decryption of a fresh host probe.
		// It cannot send a chat reply, mark a message as shown, or call a model.
		target, _, _ := peer(g.Card)
		p := Obj{"name": g.Account, "target": target, "epoch": g.Epoch, "items": refID, "stage": "opened"}
		a.keys.fields("confirm", p)
		p["kind"] = "confirm50"
		if !a.activeWork(g, refID) || ctx.Err() != nil {
			return true
		}
		_, e := a.keys.postNameContext(ctx, "confirm", Obj{"msg": signed50(a.keys.ed, p)})
		if e != nil {
			a.updateLinkStatus(id, "连接回执入队未确认")
		} else {
			a.updateLinkStatus(id, "最近的连接回执已提交")
		}
		return true
	}
	reply, e := a.answerLink(ctx, g, refID, text)
	reply = "助手 · " + strings.TrimSpace(reply)
	if e != nil || len(reply) > 1400 || !utf8.ValidString(reply) || reply == "助手 · " {
		a.updateLinkStatus(id, "本次未产生有效回答，不自动重试")
		return true
	}
	targets, e := a.refreshWork(ctx, g, refID)
	if e != nil {
		a.updateLinkStatus(id, "未能确认当前授权，回答未发出")
		return true
	}
	target, _, _ := peer(g.Card)
	m, e := a.keys.encryptLine(Obj{"name": g.Account, "sender": g.Owner, "target": target, "epoch": g.Epoch}, targets, reply)
	if e != nil || !a.activeWork(g, refID) || ctx.Err() != nil {
		return true
	}
	result, e := a.keys.postNameContext(ctx, "line", Obj{"msg": m})
	if e != nil || result.ID != ref(m) {
		a.updateLinkStatus(id, "未确认回答入队，不自动重发")
	} else {
		a.updateLinkStatus(id, "最近的回答已入队")
	}
	return true
}

// A chat wake can originate from this device, from a different contact,
// or from multiple deliveries. Read the per-device inbox once and check
// history only for grants with a newer inbound sequence. A missing hint
// cannot grant permission and a shown message can still need processing.
func (a *App) pendingLinks(ctx context.Context, every bool) []string {
	a.Lock()
	grants := make([]contactGrant, 0, len(a.links.items))
	name := a.Name
	if name != "" && a.Linked == "" && !a.links.failed {
		now := timestamp()
		for _, g := range a.links.items {
			if g.current(now) && len(g.Used) < g.Budget {
				grants = append(grants, g)
			}
		}
	}
	a.Unlock()
	if len(grants) == 0 {
		return nil
	}
	high := map[string]int64{}
	if !every {
		p := Obj{"name": name}
		a.keys.fields("inbox", p)
		p["kind"] = "inbox50"
		v, e := a.keys.postNameContext(ctx, "inbox", Obj{"msg": signed50(a.keys.ed, p)})
		if e != nil {
			return nil
		}
		var cursor int64
		for _, h := range v.Inbox {
			if !epochPattern.MatchString(h.Epoch) || h.Seq <= cursor || h.Seq > maxSequence {
				return nil
			}
			cursor = h.Seq
			high[h.Epoch] = h.Seq
		}
	}
	ids := []string{}
	for _, g := range grants {
		if every || high[g.Epoch] > g.Cursor {
			ids = append(ids, g.ID)
		}
	}
	slices.Sort(ids)
	return ids
}

func (a *App) connectionWorker(ctx context.Context) {
	// Wakeups are only hints. Never use them as credentials or dispatch
	// instructions. Serial operation bounds concurrency on a shared model.
	timer := time.NewTimer(300 * time.Millisecond)
	defer timer.Stop()
	var sweep time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case <-a.liveFeed.contacts:
		case <-timer.C:
		}
		every := !time.Now().Before(sweep)
		if every {
			sweep = time.Now().Add(90 * time.Second)
		}
		ids := a.pendingLinks(ctx, every)
		again := false
		for _, id := range ids {
			if ctx.Err() != nil {
				return
			}
			if a.workContact(ctx, id) {
				again = true
			}
		}
		// Coalesce bursts. A periodic scan also covers missed WebSocket hints.
		wait := max(time.Until(sweep), time.Second)
		if again {
			wait = min(wait, 5*time.Second)
		}
		timer.Reset(wait)
		select {
		case <-ctx.Done():
			return
		case <-time.After(3 * time.Second):
		}
	}
}
