package main

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"
)

// A local provider can receive only claimed service requests. It never receives
// the browser bootstrap secret, an identity key, or a general RPC capability.
type providerSession struct {
	grant, token string
	listener     *localListener
	nextPoll     int64
	resumeAt     time.Time
	stage        string
	current      *localJob
	lastID       string
	lastSum      [32]byte
}
type localJob struct {
	checked          int64
	offered          bool
	job, claim, text string
	until            int64
	pending          *Signed
	sum              [32]byte
}
type registration struct {
	Grant string `json:"grant"`
	Port  int    `json:"port"`
	Token string `json:"token"`
	Until int64  `json:"until"`
}
type serviceInput struct {
	Op                   string `json:"op"`
	Job                  string `json:"job"`
	Text                 string `json:"text"`
	Grant, Listener      string
	Seconds, Limit, Slot int
}

func (a *App) clearSession() {
	id := a.Host.ID
	if a.session != nil {
		id = a.session.grant
	}
	a.session = nil
	if id == "" {
		return
	}
	// Only remove our own descriptor, never replace a pre-existing unrelated file.
	path := filepath.Join(a.dir, "service52.json")
	info, e := os.Lstat(path)
	if e != nil || !info.Mode().IsRegular() || info.Size() > 1024 {
		return
	}
	data, e := os.ReadFile(path)
	var r registration
	if e == nil && json.Unmarshal(data, &r) == nil && r.Grant == id && len(r.Token) == 64 {
		os.Remove(path)
	}
}
func (a *App) openSession() error {
	h := a.Host
	if h.Engine != "sdk" || h.Kind != "agent" || h.ID == "" || h.Epoch == "" || h.Until <= timestamp() || h.Stopped || a.Linked != "" || a.port == 0 {
		return errProof
	}
	r := registration{Grant: h.ID, Token: random(32), Port: a.port, Until: h.Until}
	b, e := json.Marshal(r)
	if e != nil {
		return e
	}
	if e = writePrivate(filepath.Join(a.dir, "service52.json"), b); e != nil {
		return e
	}
	a.session = &providerSession{grant: h.ID, token: r.Token}
	return nil
}
func (a *App) gateway(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" || r.URL.RawQuery != "" || r.Header.Get("Origin") != "" || r.Header.Get("Sec-Fetch-Site") != "" || r.Referer() != "" || r.Header.Get("Content-Type") != "application/json" {
		w.WriteHeader(403)
		return
	}
	x, ok := serviceCommand(r.Body)
	if !ok {
		w.WriteHeader(400)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	a.Lock()
	defer a.Unlock()
	s, h := a.session, &a.Host
	if s == nil || h.ID != s.grant || a.Linked != "" || h.Epoch == "" || h.Engine != "sdk" || h.Kind != "agent" || h.Stopped || timestamp() >= h.Until ||
		subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+s.token)) != 1 {
		w.WriteHeader(403)
		return
	}
	status, data := a.dispatch(x)
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(data)
}
func (a *App) dispatch(x serviceInput) (int, Obj) {
	s, h := a.session, &a.Host
	if x.Op == "status" {
		return 200, s.observation(time.Now())
	}
	if x.Op == "checks" {
		// Local feature negotiation. Never treat this as an execution decision.
		return 200, Obj{"active": "pair-then-claim/1"}
	}
	at := timestamp()
	a.pruneListener(at)
	if x.Op == "listen" {
		return s.openListener(h, x, at)
	}
	if !s.ownsReader(x.Listener) {
		return 409, nil
	}
	l := s.listener
	if x.Op == "finish" && l != nil {
		a.retireListener("本机程序已停止，未提交回答")
		return 200, Obj{"closed": true}
	}
	if x.Op == "start" {
		return a.startListenerJob(x)
	}
	if x.Op == "next" && x.Job == "" && x.Text == "" {
		if l != nil {
			if j := s.current; j != nil && j.offered && x.Slot == l.offered {
				return s.handoff(j)
			}
			if x.Slot != l.offered+1 {
				return 409, nil
			}
			if l.offered >= l.limit {
				return 410, nil
			}
		}
		if s.current != nil {
			if s.current.until > timestamp() {
				return 409, nil
			}
			s.current = nil
		}
		if h.Left < 1 {
			return 410, nil
		}
		if s.paused(time.Now()) > 0 {
			// Existing SDKs poll locally every five seconds. Let the owner of
			// this exact slot stay present without making an upstream request.
			s.idle()
			return 429, nil
		}
		if timestamp() < s.nextPoll {
			return 429, nil
		}
		s.nextPoll = timestamp() + 4
		// Claim under the same lock as revoke. A second poll cannot claim the job.
		if e := a.serve(); e != nil {
			if delay, ok := e.(pollPause); ok && l != nil && timestamp() < l.until {
				s.resumeAt = delay.until
				s.stage = "waiting"
				s.idle()
				return 429, nil
			}
			if l != nil && e == errOfflinePull && timestamp() < l.until {
				s.stage = "offline"
				s.idle()
				return 200, Obj{"waiting": true, "offline": true}
			}
			s.stage = "review"
			s.closeListener()
			if e == errJobStopped {
				return 410, nil
			}
			if h.Stopped {
				a.clearSession()
				return 403, nil
			}
			return 503, nil
		}
		if l != nil && timestamp() >= l.until {
			a.retireListener("本机程序处理时限已到")
			return 410, nil
		}
		if s.current == nil {
			s.stage = "waiting"
			s.idle()
			return 200, Obj{"waiting": true}
		}
		j := s.current
		if l != nil {
			l.offered++
			j.offered = true
			j.until = min(j.until, l.until)
			return s.handoff(j)
		}
		text := j.text
		j.text = ""
		return 200, Obj{"job": j.job, "text": text, "until": j.until}
	}
	if s.current != nil && s.current.offered {
		return 409, nil
	}
	if x.Op == "active" && len(x.Job) == 64 && x.Text == "" {
		j := s.current
		if j == nil || j.job != x.Job || j.pending != nil || timestamp() >= j.until || !h.Seen[x.Job] {
			return 409, nil
		}
		if j.checked < timestamp()-20 || j.checked > timestamp()+1 {
			return 409, nil
		}
		if a.localCheckpoint(j) != nil {
			return 410, nil
		}
		return 200, Obj{"active": true, "until": j.until}
	}
	if x.Op != "answer" || len(x.Job) != 64 || len(x.Text) > 1400 || strings.TrimSpace(x.Text) == "" || !utf8.ValidString(x.Text) {
		return 400, nil
	}
	digest := sha256.Sum256([]byte(x.Text))
	if s.lastID == x.Job && s.lastSum == digest {
		return 200, Obj{"answered": true}
	}
	j := s.current
	if j == nil || j.job != x.Job || timestamp() >= j.until || !h.Seen[x.Job] {
		return 409, nil
	}
	if j.pending != nil && digest != j.sum {
		return 409, nil
	}
	if e := a.guard(h); e != nil {
		if e == errFriend || e == errAccount {
			h.Stopped = true
			h.Status = "关系或设备已变更，停止服务"
			a.clearSession()
			a.save()
			return 403, nil
		}
		return 503, nil
	}
	if timestamp() >= j.until {
		return 410, nil
	}
	pk, to, e := peer(h.Card)
	if e != nil {
		return 403, nil
	}
	w := a.watchJob(j.job, j.claim)
	// If the first local commit failed, the envelope has not gone on the
	// wire. A later submission still needs a current claim check.
	if _, staged := a.AnswerChecks[j.job]; !staged {
		if e := a.checkJob(w, false); e != nil || timestamp() >= j.until {
			return 410, nil
		}
	}
	if j.pending == nil {
		msg, e := a.keys.seal("answer", Obj{"job": j.job, "claim": j.claim}, to, x.Text)
		if e != nil {
			return 400, nil
		}
		j.pending = &msg
		j.sum = digest
	}
	// A lost response may be retried with exactly the original encrypted envelope.
	if e := a.prepareAnswer(*j.pending); e != nil {
		return 503, nil
	}
	if timestamp() >= j.until || timestamp() >= h.Until {
		return 410, nil
	}
	v, e := post("answer", *j.pending)
	if e != nil {
		if stop, check := w.permission(context.Background(), false); check == errJobStopped {
			_ = a.endJob(w, stop, check)
			return 410, nil
		}
		return 503, nil
	}
	if !verified(v.Record, h.ID, a.keys.pub, pk, 4) || ref(v.Record.Answer) != ref(*j.pending) {
		return 502, nil
	}
	s.lastID = x.Job
	s.lastSum = digest
	s.current = nil
	s.stage = "submitted"
	s.idle()
	h.Status = "程序已提交加密回答"
	_ = a.putAnswerCheck(j.job, nil)
	return 200, Obj{"answered": true}
}
