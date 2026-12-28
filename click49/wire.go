package main

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/ed25519"
	"crypto/hpke"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"
)

const origin = "https://agent-link-open.agentlink-lab.workers.dev"
const market = origin + "/v1/"

var kem = hpke.DHKEM(ecdh.X25519())
var enc = base64.RawURLEncoding.Strict()
var errGone = errors.New("中继找不到有效任务")
var errRelayOffline = errors.New("中继连接失败，请检查网络")
var errOfflinePull = errors.New("领取前中继暂不可用")
var errProof = errors.New("身份、授权或签名不匹配")
var remote = &http.Client{Timeout: 18 * time.Second, CheckRedirect: noRedirect}

func noRedirect(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }

type Obj map[string]any
type Signed struct {
	P   Obj    `json:"p"`
	Sig string `json:"sig"`
}
type Record struct {
	Offer   Signed `json:"offer"`
	Call    Signed `json:"call"`
	Claim   Signed `json:"claim"`
	Answer  Signed `json:"answer"`
	Confirm Signed `json:"confirm"`
}
type Response struct {
	Request              string
	Stop, Claim, Noticed *Signed
	Service, Job, State  string
	Offer                Signed
	Record               *Record
	Withdrawn, Cancelled bool
}
type Keys struct {
	ed   ed25519.PrivateKey
	box  hpke.PrivateKey
	pub  string
	card string
}

func random(n int) string { v := make([]byte, n); rand.Read(v); return hex.EncodeToString(v) }
func timestamp() int64    { return time.Now().Unix() }
func writePrivate(path string, b []byte) error {
	f, e := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return e
	}
	_, e = f.Write(b)
	if e == nil {
		e = f.Sync()
	}
	if er := f.Close(); e == nil {
		e = er
	}
	// Only a file this call created exclusively can reach this point.
	if e != nil {
		_ = os.Remove(path)
	}
	return e
}
func identity(dir string) (*Keys, error) {
	path := filepath.Join(dir, "identity.bin")
	if _, e := os.Lstat(path); os.IsNotExist(e) {
		_, sk, e := ed25519.GenerateKey(rand.Reader)
		if e != nil {
			return nil, e
		}
		k, e := kem.GenerateKey()
		if e != nil {
			return nil, e
		}
		b, e := k.Bytes()
		if e != nil {
			return nil, e
		}
		if e = writePrivate(path, append(sk.Seed(), b...)); e != nil {
			return nil, e
		}
	}
	st, e := os.Lstat(path)
	if e != nil || !st.Mode().IsRegular() || st.Size() != 64 {
		return nil, errProof
	}
	b, e := os.ReadFile(path)
	if e != nil || len(b) != 64 {
		return nil, errProof
	}
	sk := ed25519.NewKeyFromSeed(b[:32])
	pk := enc.EncodeToString(sk.Public().(ed25519.PublicKey))
	k, e := kem.NewPrivateKey(b[32:])
	if e != nil {
		return nil, e
	}
	msg := "al49." + pk + "." + enc.EncodeToString(k.PublicKey().Bytes())
	return &Keys{sk, k, pk, msg + "." + enc.EncodeToString(ed25519.Sign(sk, []byte(msg)))}, nil
}
func unpack(s string, n int) ([]byte, error) {
	b, e := enc.DecodeString(s)
	if e != nil || len(b) != n || enc.EncodeToString(b) != s {
		return nil, errProof
	}
	return b, nil
}
func peer(card string) (string, hpke.PublicKey, error) {
	f := strings.Split(card, ".")
	if len(f) != 4 || f[0] != "al49" {
		return "", nil, errProof
	}
	pk, e := unpack(f[1], 32)
	if e != nil {
		return "", nil, e
	}
	sig, e := unpack(f[3], 64)
	if e != nil || !ed25519.Verify(pk, []byte(strings.Join(f[:3], ".")), sig) {
		return "", nil, errProof
	}
	pub, e := unpack(f[2], 32)
	if e != nil {
		return "", nil, e
	}
	k, e := kem.NewPublicKey(pub)
	return f[1], k, e
}
func context49(p Obj) []byte {
	b, _ := json.Marshal([]any{"agent-link/49", origin, p["kind"], p["key"], p["nonce"], p["service"], p["job"], p["claim"]})
	return b
}
func (k *Keys) decrypt(m Signed) (string, error) {
	t, _ := m.P["text"].(string)
	if !strings.HasPrefix(t, "AL49:") || len(t) > 2048 {
		return "", errProof
	}
	b, e := enc.DecodeString(t[5:])
	if e != nil {
		return "", errProof
	}
	msg, e := hpke.Open(k.box, hpke.HKDFSHA256(), hpke.AES256GCM(), context49(m.P), b)
	if e != nil || !utf8.Valid(msg) || len(msg) == 0 || len(msg) > 1400 {
		return "", errProof
	}
	return string(msg), nil
}
func canonical(p Obj) []byte {
	var b bytes.Buffer
	b.WriteString("AgentLink/Federation/3.7\n")
	x := json.NewEncoder(&b)
	x.SetEscapeHTML(false)
	x.Encode(p)
	return bytes.TrimSuffix(b.Bytes(), []byte{10})
}
func ref(m Signed) string { h := sha256.Sum256(canonical(m.P)); return hex.EncodeToString(h[:]) }
func (k *Keys) fields(op string, p Obj) {
	p["at"] = timestamp()
	p["nonce"] = random(16)
	p["kind"] = op + "48"
	p["aud"] = origin
	p["key"] = k.pub
}
func (k *Keys) sign(op string, p Obj) Signed {
	k.fields(op, p)
	return Signed{p, enc.EncodeToString(ed25519.Sign(k.ed, canonical(p)))}
}
func (k *Keys) seal(op string, p Obj, to hpke.PublicKey, text string) (Signed, error) {
	if len(text) == 0 || len(text) > 1400 || !utf8.ValidString(text) {
		return Signed{}, errors.New("请提供 1 至 1400 字节的文本")
	}
	k.fields(op, p)
	b, e := hpke.Seal(to, hpke.HKDFSHA256(), hpke.AES256GCM(), context49(p), []byte(text))
	if e != nil {
		return Signed{}, e
	}
	p["text"] = "AL49:" + enc.EncodeToString(b)
	return Signed{p, enc.EncodeToString(ed25519.Sign(k.ed, canonical(p)))}, nil
}
func num(x any) int64 {
	switch v := x.(type) {
	case int64:
		return v
	case int:
		return int64(v)
	case json.Number:
		n, _ := v.Int64()
		return n
	}
	return 0
}
func valid(m Signed, op, key string) bool {
	p := m.P
	public, e := unpack(key, 32)
	if e != nil {
		return false
	}
	sig, e := unpack(m.Sig, 64)
	if e != nil {
		return false
	}
	return p["aud"] == origin && p["kind"] == op+"48" && p["key"] == key && num(p["at"]) > 0 && ed25519.Verify(public, canonical(p), sig)
}
func post(op string, m Signed) (r Response, e error) {
	return postContext(context.Background(), op, m)
}
func postContext(ctx context.Context, op string, m Signed) (r Response, e error) {
	b, _ := json.Marshal(m)
	req, e := http.NewRequestWithContext(ctx, http.MethodPost, market+op, bytes.NewReader(b))
	if e != nil {
		return r, e
	}
	req.Header.Set("Content-Type", "application/json")
	res, e := remote.Do(req)
	if e != nil {
		return r, errRelayOffline
	}
	defer res.Body.Close()
	if res.StatusCode == 404 || res.StatusCode == 410 {
		return r, errGone
	}
	if (op == "pull" || op == "read" || op == "call" || op == "answercheck") && res.StatusCode == http.StatusTooManyRequests {
		return r, refusedRead(errRelayRate, res.Header, time.Now())
	}
	if op == "working" && res.StatusCode == http.StatusTooManyRequests {
		return r, errRelayRate
	}
	if res.StatusCode != 200 {
		return r, fmt.Errorf("中继返回 %d，请检查授权、剩余次数和网络", res.StatusCode)
	}
	if op == "answercheck" {
		return readAnswerStatus(res.Body)
	}
	d := json.NewDecoder(io.LimitReader(res.Body, 32768))
	d.UseNumber()
	e = d.Decode(&r)
	return
}
func (k *Keys) send(op string, p Obj) (Response, error) { return post(op, k.sign(op, p)) }
func verified(r *Record, sid, provider, caller string, stage int) bool {
	if r == nil || !valid(r.Offer, "publish", provider) || ref(r.Offer) != sid || r.Offer.P["peer"] != caller {
		return false
	}
	if !valid(r.Call, "call", caller) || r.Call.P["service"] != sid {
		return false
	}
	prev, until := num(r.Offer.P["at"]), num(r.Offer.P["until"])
	if until <= prev || until > prev+86400 {
		return false
	}
	for _, m := range []Signed{r.Call, r.Claim, r.Answer, r.Confirm}[:stage-1] {
		at := num(m.P["at"])
		if at < prev-30 || at >= until || at > timestamp()+30 {
			return false
		}
		prev = at
	}
	job := ref(r.Call)
	if stage >= 3 && (!valid(r.Claim, "claim", provider) || r.Claim.P["job"] != job) {
		return false
	}
	if stage >= 4 && (!valid(r.Answer, "answer", provider) || r.Answer.P["job"] != job || r.Answer.P["claim"] != ref(r.Claim)) {
		return false
	}
	if stage >= 5 && (!valid(r.Confirm, "confirm", caller) || r.Confirm.P["job"] != job || r.Confirm.P["answer"] != ref(r.Answer)) {
		return false
	}
	return true
}
