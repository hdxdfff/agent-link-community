package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Grant struct {
	PollAfter                     int64 `json:",omitempty"`
	Epoch, Engine                 string
	ID, Card, Kind, Model, Status string
	Until, Left                   int64
	Seen                          map[string]bool
	Stopped                       bool
}
type Request struct {
	CheckAfter            int64           `json:",omitempty"`
	Decision              *decisionIntent `json:",omitempty"`
	Stop                  *cancellation   `json:",omitempty"`
	Epoch                 string          `json:",omitempty"`
	ID, Card, Job, Status string
	Until                 int64
	Done                  bool
	Receipt               *Record
	Pending               *Signed
}
type State struct {
	InstantRoot   string                `json:",omitempty"`
	AnswerChecks  map[string]Signed     `json:",omitempty"`
	Withdrawal    *Signed               `json:",omitempty"`
	LocalReceipts *bookEnvelope         `json:",omitempty"`
	Drafts        map[string]Signed     `json:",omitempty"`
	Flights       map[string]flight     `json:",omitempty"`
	Acks          map[string]localAck   `json:",omitempty"`
	Views         map[string]readWindow `json:",omitempty"`
	Read          map[string]int64
	Prefs         Preferences
	Notified      int64
	Linked        string
	Name          string
	Host          Grant
	Out           Request
}
type App struct {
	links         contactState
	book          receiptBook
	bookBroken    bool
	bookSession   string
	nextStopCheck int64
	draftSessions map[string]draftSession
	port          int
	session       *providerSession
	liveFeed      *feed
	observed      map[string]viewedItem
	sync.Mutex
	State
	dir         string
	keys        *Keys
	result      string
	preview     string
	reviewNext  time.Time
	reviewDelay time.Duration
	stop        context.CancelFunc
}
type Input struct {
	DraftID                                   string
	Attempt                                   string
	Items                                     []string
	Alerts, ReadReceipts                      bool
	After                                     int64
	Name, Code, Epoch, Engine                 string
	Op, Card, Kind, Model, Text, Decision, ID string
	Minutes, Limit, Listed                    int
}

func (a *App) persist() error {
	path := filepath.Join(a.dir, "state.json")
	b, e := json.Marshal(a.State)
	if e != nil {
		return e
	}
	tmp := path + "." + random(6)
	if e = writePrivate(tmp, b); e != nil {
		return e
	}
	if e = os.Rename(tmp, path); e != nil {
		_ = os.Remove(tmp)
	}
	return e
}
func load(dir string) (*App, error) {
	k, e := identity(dir)
	if e != nil {
		return nil, e
	}
	a := &App{dir: dir, keys: k, liveFeed: newFeed()}
	b, e := os.ReadFile(filepath.Join(dir, "state.json"))
	if os.IsNotExist(e) {
		return a, nil
	}
	if e != nil {
		return nil, e
	}
	d := json.NewDecoder(bytes.NewReader(b))
	d.UseNumber()
	if e = d.Decode(&a.State); e != nil {
		return nil, e
	}
	a.restoreBook()
	a.loadLinks()
	if a.Host.Engine == "sdk" {
		a.clearSession()
		a.Host.Stopped = true
		a.Host.Status = "客户端已重启，程序接入已停用，请撤回后重新授权"
	}
	if e = a.restoreWithdrawal(); e != nil {
		return nil, e
	}
	if e = a.restoreAnswerChecks(); e != nil {
		return nil, e
	}
	if e = a.restoreStop(); e != nil {
		return nil, e
	}
	if e = a.restoreDecision(); e != nil {
		return nil, e
	}
	r := a.Out
	if r.Receipt != nil {
		pk, _, e := peer(r.Card)
		// Archived proofs predate the local grant metadata. Verify the signed
		// record itself; only a live decision can require a current grant.
		if e != nil || !r.Done || !verified(r.Receipt, r.ID, pk, k.pub, 5) || ref(r.Receipt.Call) != r.Job ||
			!allowedDecision(str(r.Receipt.Confirm.P, "decision")) {
			return nil, errProof
		}
		a.Out.Status = signedDecisionStatus(r.Receipt.Confirm)
		a.result, e = k.decrypt(r.Receipt.Answer)
		if e != nil {
			return nil, e
		}
	}
	if e = a.pruneJournal(timestamp()); e != nil {
		return nil, e
	}
	return a, nil
}

var local = &http.Client{Transport: &http.Transport{Proxy: nil}, CheckRedirect: noRedirect}
var errModel = errors.New("请检查模型是否可用、对应服务配置和网络")

func ollama(ctx context.Context, path string, p Obj, out any) error {
	method := "GET"
	var body io.Reader
	if p != nil {
		method = "POST"
		b, _ := json.Marshal(p)
		body = bytes.NewReader(b)
	}
	req, e := http.NewRequestWithContext(ctx, method, "http://127.0.0.1:11434/api/"+path, body)
	if e != nil {
		return errModel
	}
	req.Header.Set("Content-Type", "application/json")
	res, e := local.Do(req)
	if e != nil {
		return errModel
	}
	defer res.Body.Close()
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(out) != nil {
		return errModel
	}
	return nil
}
func models() []string { return modelsContext(context.Background()) }
func modelsContext(parent context.Context) []string {
	ctx, cancel := context.WithTimeout(parent, 3*time.Second)
	defer cancel()
	var v struct {
		Models []struct {
			Name   string
			Remote string `json:"remote_model"`
		}
	}
	list := []string{}
	if ollama(ctx, "tags", nil, &v) == nil {
		for _, m := range v.Models {
			if m.Remote == "" && !strings.Contains(strings.ToLower(m.Name), "embed") && len(m.Name) > 0 && len(m.Name) < 120 && !strings.Contains(strings.ToLower(m.Name), "cloud") {
				list = append(list, m.Name)
			}
		}
	}
	return list
}

var kinds = map[string]string{"summary": "用一句话概述输入。", "translate": "将输入翻译成英文。", "bytes": "UTF-8"}

func run(ctx context.Context, h Grant, text string) (string, error) {
	if h.Kind == "bytes" {
		return strconv.Itoa(len(text)) + " bytes", nil
	}
	if h.Engine != "" && h.Engine != "local" {
		return generate(ctx, local, h, text)
	}
	if !slices.Contains(modelsContext(ctx), h.Model) {
		return "", errModel
	}
	var v struct {
		Response string
		Done     bool
	}
	err := ollama(ctx, "generate", Obj{"model": h.Model, "prompt": text, "system": kinds[h.Kind] + "只输出结果。", "think": false, "stream": false, "options": Obj{"num_ctx": 1024, "num_predict": 128, "temperature": 0}}, &v)
	if err != nil || !v.Done || len(v.Response) > 1400 || v.Response == "" {
		return "", errModel
	}
	return v.Response, nil
}
func (a *App) action(x Input) (any, error) {
	if x.Op == "providers" {
		return choices(), nil
	}
	if x.Op == "models" {
		return models(), nil
	}
	a.Lock()
	defer a.Unlock()
	k, h, r := a.keys, &a.Host, &a.Out
	if a.Linked != "" && !slices.Contains([]string{"state", "threads", "devices", "history", "sync", "line", "retryLine", "dismissLine", "saveDraft", "forgetDraft", "openDraft", "inbox", "prefs", "opened", "shown"}, x.Op) {
		return nil, errAccount
	}
	switch x.Op {
	case "probeHost", "receiptHost":
		return a.checkHost(x)
	case "instant", "addressBackup":
		return a.useAddress(x)
	case "contactLinks", "stopContact", "allowContact":
		return a.linkControl(x)
	case "saveDraft", "forgetDraft":
		return a.localDraft(x)
	case "dismissLine":
		return a.dismiss(x)
	case "prefs":
		return a.setPrefs(x)
	case "opened", "shown":
		return a.acknowledge(x)
	case "inbox":
		counts, _, e := a.pending()
		return counts, e
	case "openDraft", "sync", "devices", "threads", "join", "preview", "connect", "attach", "unpair", "history", "line", "retryLine":
		return a.chat(x)
	case "enroll", "recover", "find":
		return a.account(x)
	case "list", "invite", "drop":
		return a.social(x)
	case "invitationWindow":
		return a.invitationWindow()
	case "receipts", "receiptSettings", "receiptSave", "receiptRemove", "receiptExport", "receiptCheck", "receiptAnswer":
		return a.savedAction(x)
	case "state":
		out := *r
		out.Decision = nil
		q := ""
		if a.Name == "" && a.Linked == "" {
			q = k.quickName()
		}
		return jsonState(Obj{"receipts": a.receiptStatus(), "checkCode": a.requestPin(), "prefs": a.Prefs, "linked": a.Linked != "", "name": a.Name, "instant": q, "canBackup": a.InstantRoot != "" && a.Name == k.quickName() && a.Linked == "", "card": k.card, "host": h, "out": out, "result": a.result, "confirming": r.Decision != nil, "preview": a.preview})
	case "publish":
		pk, _, e := peer(x.Card)
		if x.Engine == "" {
			x.Engine = "local"
		}
		if x.Engine == "sdk" {
			if x.Epoch == "" || x.Kind != "agent" || x.Model != "" || x.Listed != 0 || x.Minutes > 60 || x.Limit > 3 || a.port == 0 {
				return nil, errProof
			}
		} else if x.Kind == "agent" || x.Engine != "local" && (x.Epoch == "" || x.Kind == "bytes" || configured(x.Engine) == "" || configured(x.Engine) != x.Model) {
			return nil, errModel
		}
		label := "sealed49-" + x.Kind
		if x.Epoch != "" {
			if _, e := a.relation(x.Card, x.Epoch, "pair", nil); e != nil {
				return nil, e
			}
			label = "sealed50-" + x.Engine + "-" + x.Kind
		}
		if e != nil || pk == k.pub || h.Until > timestamp() || (kinds[x.Kind] == "" && x.Engine != "sdk") || x.Limit < 1 || x.Limit > 10 || (x.Epoch == "" && (x.Limit > 3 || x.Minutes > 60)) || (x.Minutes != 15 && x.Minutes != 60 && x.Minutes != 1440) || x.Listed < 0 || x.Listed > 1 {
			return nil, errProof
		}
		if x.Engine == "local" && x.Kind != "bytes" && !slices.Contains(models(), x.Model) {
			return nil, errModel
		}
		until := timestamp() + 60*int64(x.Minutes)
		m := k.sign("publish", Obj{"label": label, "peer": pk, "listed": x.Listed, "limit": x.Limit, "until": until})
		v, e := post("publish", m)
		if e != nil {
			return nil, e
		}
		if v.Service != ref(m) {
			return nil, errProof
		}
		if a.session != nil {
			a.clearSession()
		}
		a.Withdrawal = nil // the previous grant has expired
		a.AnswerChecks = nil
		*h = Grant{Epoch: x.Epoch, Engine: x.Engine, ID: v.Service, Card: x.Card, Kind: x.Kind, Model: x.Model, Until: until, Left: int64(x.Limit), Status: "等待请求", Seen: map[string]bool{}}
		if x.Epoch != "" {
			if e := a.save(); e != nil {
				a.abortPublish("未能保存授权，已停止服务")
				return nil, e
			}
			if x.Engine == "sdk" {
				if e := a.openSession(); e != nil {
					a.abortPublish("未能启用本机服务文件，请检查配置目录")
					return nil, e
				}
				h.Status = "等待本机程序领取请求"
			}
			if _, e := a.relation(h.Card, h.Epoch, "share", &m); e != nil {
				a.abortPublish("服务未能共享，已停止服务")
				return nil, e
			}
		}
	case "withdraw":
		if e := a.beginWithdrawal(x.ID); e != nil {
			return nil, e
		}
		return true, nil
	case "call":
		sid, card, ok := strings.Cut(x.Card, "|")
		pk, to, e := peer(card)
		if !ok || e != nil || pk == k.pub || len(sid) != 64 || (!r.Done && r.Until > timestamp()) {
			return nil, errProof
		}
		v, e := k.send("lookup", Obj{"service": sid})
		if e != nil {
			return nil, e
		}
		p := v.Offer.P
		until := num(p["until"])
		label, _ := p["label"].(string)
		allowed := strings.HasPrefix(label, "sealed49-") && kinds[strings.TrimPrefix(label, "sealed49-")] != "" && x.Epoch == ""
		if strings.HasPrefix(label, "sealed50-") {
			page, e := a.relation(card, x.Epoch, "pair", nil)
			if e != nil || page.Service == nil || ref(*page.Service) != sid {
				return nil, errFriend
			}
			allowed = true
		}
		if !valid(v.Offer, "publish", pk) || ref(v.Offer) != sid || p["peer"] != k.pub || until <= timestamp() || until > timestamp()+86430 || !allowed {
			return nil, errProof
		}
		m, e := k.seal("call", Obj{"service": sid}, to, x.Text)
		if e != nil {
			return nil, e
		}
		*r = Request{Epoch: x.Epoch, ID: sid, Card: card, Job: ref(m), Status: "等待中继确认", Until: until, Pending: &m}
		a.result, a.preview = "", ""
		if e = a.save(); e != nil {
			return nil, e
		}
		v, e = post("call", m)
		if e != nil {
			if a.deferCallCheck(e, true) {
				if r.Status == errCallPaused.Error() {
					return nil, errCallPaused
				}
				return nil, errors.New(r.Status)
			}
			return nil, e
		}
		if v.Job != r.Job {
			return nil, errProof
		}
		r.Pending = nil
		r.Status = "已入队"
	case "cancel":
		if x.ID != r.Job || r.Job == "" || r.Done || r.Decision != nil {
			return nil, errProof
		}
		if e := a.beginStop(); e != nil {
			return nil, e
		}
	case "confirm":
		if r.Decision != nil {
			return nil, errReviewPending
		}
		if r.Job == "" || x.ID != r.Job || r.Done || r.Stop != nil || a.result == "" || a.preview == "" || (x.Attempt != "" && x.Attempt != a.preview) || !allowedDecision(x.Decision) {
			return nil, errProof
		}
		if e := a.read(x.Decision); e != nil {
			return nil, a.closeUnavailablePreview(e)
		}
		return true, nil
	default:
		return nil, errProof
	}
	return true, a.save()
}
func jsonState(v any) (any, error) { b, e := json.Marshal(v); return json.RawMessage(b), e }
func (a *App) read(decision string) error {
	k, r := a.keys, &a.Out
	if r.Decision != nil {
		return errReviewPending
	}
	if decision != "" {
		if e := a.reviewAccess(); e != nil {
			return e
		}
	}
	pk, _, e := peer(r.Card)
	if e != nil {
		return e
	}
	v, e := k.send("read", Obj{"job": r.Job})
	if e != nil {
		return e
	}
	if !verified(v.Record, r.ID, pk, k.pub, 2) || ref(v.Record.Call) != r.Job {
		return errProof
	}
	if decision != "" && v.State != "answered" && v.State != "closed" {
		return errProof
	}
	r.Pending = nil
	if v.State == "cancelled" {
		if v.Stop != nil {
			return a.acceptStop(v)
		}
		if r.Stop != nil {
			return errProof
		}
		r.Pending = nil
		r.Status = "已取消"
		r.Done = true
		return nil
	}
	if v.State == "queued" || v.State == "claimed" {
		r.Status = "排队中"
		if v.State == "claimed" && verified(v.Record, r.ID, pk, k.pub, 3) {
			r.Status = "提供方已签收"
		}
		return nil
	}
	if (v.State != "answered" && v.State != "closed") || !verified(v.Record, r.ID, pk, k.pub, 4) || !r.matchesOffer(v.Record.Offer) {
		return errProof
	}
	answer := ref(v.Record.Answer)
	if v.State == "closed" {
		if decision != "" && (a.preview != answer || v.Record.Confirm.P["decision"] != decision) {
			return errProof
		}
		return a.takeDecision(v.Record)
	}
	if v.Record.Confirm.P != nil || v.Record.Confirm.Sig != "" {
		return errProof
	}
	// A verified response may have been queued before the contact was removed.
	// Existing signed receipts use the offline verification path above.
	if decision == "" && r.Epoch != "" {
		if e := a.reviewAccess(); e != nil {
			return e
		}
	}
	text, e := k.decrypt(v.Record.Answer)
	if e != nil {
		return e
	}
	if decision != "" {
		if text != a.result || a.preview != answer {
			return errProof
		}
		return a.decide(decision, answer)
	}
	a.result, a.preview = text, answer
	r.Status = "请验收"
	return nil
}
func (a *App) serve() error {
	k, h := a.keys, &a.Host
	pk, to, e := peer(h.Card)
	if e != nil {
		return e
	}
	v, e := k.send("pull", Obj{"service": h.ID})
	if e != nil || v.Record == nil {
		return beforeClaim(e)
	}
	if !verified(v.Record, h.ID, k.pub, pk, 2) || h.Stopped || h.Left <= 0 || timestamp() >= h.Until {
		return errProof
	}
	job := ref(v.Record.Call)
	if h.Seen == nil || h.Seen[job] {
		return errProof
	}
	text, e := k.decrypt(v.Record.Call)
	if e != nil {
		return e
	}
	if e := a.guard(h); e != nil {
		if e == errAccount || e == errFriend {
			h.Stopped = true
			h.Status = "关系或设备已变更，停止服务"
			a.save()
		}
		return beforeClaim(e)
	}
	if s := a.session; s != nil && s.listener != nil && timestamp() >= s.listener.until {
		return errProof
	}
	claim := k.sign("claim", Obj{"job": job})
	v, e = post("claim", claim)
	if e != nil {
		return e
	}
	if !verified(v.Record, h.ID, k.pub, pk, 3) || ref(v.Record.Claim) != ref(claim) || ref(v.Record.Call) != job || timestamp() >= h.Until {
		return errProof
	}
	if e := a.guard(h); e != nil {
		if e == errAccount || e == errFriend {
			h.Stopped = true
			h.Status = "关系或设备已变更，停止服务"
			a.save()
		}
		return e
	}
	h.Left--
	h.Seen[job] = true
	h.Status = "已签收，正在本机处理"
	if e = a.save(); e != nil {
		return e
	}
	w := a.watchJob(job, ref(claim))
	if h.Engine == "sdk" {
		if e = a.checkJob(w, false); e != nil {
			return e
		}
		if a.session == nil || a.session.grant != h.ID || timestamp() >= h.Until {
			return errProof
		}
		a.session.current = &localJob{checked: timestamp(), job: job, claim: ref(claim), text: text, until: min(timestamp()+150, h.Until)}
		h.Status = "本机程序已领取"
		return nil
	}
	snap := *h
	ctx, cancel := context.WithDeadline(context.Background(), time.Unix(min(timestamp()+150, h.Until), 0))
	a.stop = cancel
	a.Unlock()
	out, stopped, e := w.supervise(ctx, 4*time.Second, func(runtime context.Context) (string, error) { return run(runtime, snap, text) })
	a.Lock()
	cancel()
	a.stop = nil
	if h.Stopped || snap.ID != h.ID || timestamp() >= h.Until {
		return nil
	}
	if e != nil {
		if e == errJobStopped || e == errWorkUnclear || e == errWorkLimited || e == errFriend || e == errAccount {
			return a.endJob(w, stopped, e)
		}
		return e
	}
	if e := a.guard(h); e != nil {
		if e == errAccount || e == errFriend {
			h.Stopped = true
			h.Status = "关系或设备已变更，停止服务"
			a.save()
		}
		return e
	}
	if e = a.checkJob(w, false); e != nil {
		return e
	}
	m, e := k.seal("answer", Obj{"job": job, "claim": ref(claim)}, to, out)
	if e != nil {
		return e
	}
	if e = a.prepareAnswer(m); e != nil {
		return e
	}
	if timestamp() >= h.Until {
		return errProof
	}
	v, e = post("answer", m)
	if e != nil {
		if stop, check := w.permission(context.Background(), false); check == errJobStopped {
			return a.endJob(w, stop, check)
		}
		return e
	}
	if !verified(v.Record, h.ID, k.pub, pk, 4) || ref(v.Record.Answer) != ref(m) {
		return errProof
	}
	h.Status = "加密回答已提交"
	_ = a.putAnswerCheck(job, nil)
	return nil
}

// Roll back failed setup. Keep a stopped grant for manual withdrawal if
// the relay did not positively confirm it, never an active local processor.
func (a *App) abortPublish(reason string) {
	if a.session != nil {
		a.clearSession()
	}
	h := &a.Host
	h.Stopped = true
	h.Status = reason
	a.save()
	v, e := a.keys.send("withdraw", Obj{"service": h.ID})
	if e == nil && v.Withdrawn {
		*h = Grant{}
		a.save()
	}
}
func (a *App) tick() {
	a.Lock()
	defer a.Unlock()
	_ = a.pruneJournal(timestamp())
	if a.Out.Decision != nil {
		a.reconcileDecision()
	}
	if a.Out.Stop != nil {
		a.refreshStop()
	}
	if a.Withdrawal != nil {
		_ = a.retryWithdrawal(false)
	}
	h, r := &a.Host, &a.Out
	old := h.Status
	if a.session != nil && (h.Stopped || h.Until <= timestamp()) {
		a.clearSession()
	}
	if a.session != nil {
		a.checkDelegated()
	}
	a.reconcileAnswer()
	if h.Engine != "sdk" && !h.Stopped && h.Until > timestamp() && h.Left > 0 && timestamp() >= h.PollAfter {
		if h.PollAfter != 0 {
			h.PollAfter = 0
			h.Status = "等待请求"
		}
		if e := a.serve(); e != nil {
			if h.Stopped {
				h.Status = "关系或设备已变更，停止服务"
			} else if pause, ok := e.(pollPause); ok {
				h.PollAfter = min(h.Until, pause.until.Unix()+1)
				h.Status = "服务检查暂时限流，稍后继续收件"
				_ = a.save()
			} else if e == errModel || e == errJobStopped || e == errWorkUnclear || e == errWorkLimited {
				h.Status = e.Error()
			} else {
				h.Status = "本轮未完成，请检查授权和网络"
			}
		}
	}
	if h.Status != old {
		a.save()
	}
	if r.Stop != nil || r.Decision != nil {
		return
	}
	if a.preview != "" && r.Until <= timestamp() && a.retirePreview(nil) {
		_ = a.save()
		return
	}
	if r.Until > timestamp() && !r.Done && a.result == "" {
		if timestamp() < r.CheckAfter {
			return
		}
		r.CheckAfter = 0
		prev := r.Status
		if r.Pending != nil && num(r.Pending.P["at"]) > timestamp()-105 {
			if r.Epoch != "" {
				if _, e := a.relation(r.Card, r.Epoch, "pair", nil); e != nil {
					if e == errFriend || e == errAccount {
						if a.beginStop() == nil {
							_ = a.save()
						}
					}
					return
				}
			}
			m := *r.Pending
			if valid(m, "call", a.keys.pub) && ref(m) == r.Job && m.P["service"] == r.ID {
				if v, e := post("call", m); e == nil && v.Job == r.Job {
					r.Pending = nil
					r.Status = "已入队"
				} else if a.deferCallCheck(e, true) {
					return
				}
			}
		}
		if e := a.read(""); e != nil {
			if a.deferCallCheck(e, false) {
				return
			}
			if (e == errFriend || e == errDeviceMissing) && a.retirePreview(e) {
				_ = a.save()
				return
			}
			r.Status = "核对未完成，将重试至到期，可取消"
			if errors.Is(e, errGone) {
				r.Pending = nil
				r.Done = true
				r.Status = "任务已撤回或未入队"
			}
		}
		if r.Status != prev || r.Done {
			a.save()
		}
	}
}
