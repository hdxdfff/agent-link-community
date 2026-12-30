package main

// The desktop already owns a signing key. Give it a human-copyable name
// without creating an Internet account when a window is merely opened.
// Activation happens at first share or first outbound friend request.
import (
	"bytes"
	"crypto/ed25519"
	"crypto/hpke"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
)

var errQuick = errors.New("请检查本机地址备份，已保留原身份。不要删除配置或重复注册")
var errQuickSave = errors.New("请检查本机剩余空间，再用同一地址重试")

func (k *Keys) quickName() string {
	h := sha256.Sum256([]byte("agent-link/address/1\x00" + k.pub))
	return "al_" + strings.ToLower(base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(h[:8]))
}

func (a *App) quickSeed(create bool) ([]byte, error) {
	path := filepath.Join(a.dir, "address-recovery.bin")
	info := []byte("agent-link/instant-recovery/1\x00" + directory + "\x00" + a.keys.pub)
	st, e := os.Lstat(path)
	if os.IsNotExist(e) && create {
		seed := make([]byte, ed25519.SeedSize)
		rand.Read(seed)
		defer clear(seed)
		ciphertext, err := hpke.Seal(a.keys.box.PublicKey(), hpke.HKDFSHA256(), hpke.AES256GCM(), info, seed)
		if err != nil {
			return nil, errQuick
		}
		stamp := signed50(a.keys.ed, Obj{"kind": "quickBackup50", "data": enc.EncodeToString(ciphertext)})
		raw, err := json.Marshal(stamp)
		// Persist before sending anything. If the relay commits and its answer
		// is lost, all later attempts must bind the exact same two keys.
		if err != nil || writePrivate(path, raw) != nil {
			return nil, errQuickSave
		}
		st, e = os.Lstat(path)
	}
	if e != nil || !st.Mode().IsRegular() || st.Size() < 1 || st.Size() > 2048 {
		return nil, errQuick
	}
	raw, e := os.ReadFile(path)
	if e != nil {
		return nil, errQuick
	}
	var stamp Signed
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	if dec.Decode(&stamp) != nil || dec.Decode(&struct{}{}) != io.EOF || !valid50(stamp, "quickBackup", a.keys.pub) {
		return nil, errQuick
	}
	ciphertext, e := enc.DecodeString(str(stamp.P, "data"))
	if e != nil {
		return nil, errQuick
	}
	seed, e := hpke.Open(a.keys.box, hpke.HKDFSHA256(), hpke.AES256GCM(), info, ciphertext)
	if e != nil || len(seed) != ed25519.SeedSize {
		return nil, errQuick
	}
	return seed, nil
}

func (a *App) useAddress(x Input) (any, error) {
	if a.Linked != "" || x.Name != a.keys.quickName() || x.Code != "" || x.Card != "" || x.Text != "" ||
		(a.Name != "" && a.Name != x.Name) {
		return nil, errAccount
	}
	if x.Op == "instant" && a.Name != "" {
		return Obj{"name": a.Name}, nil
	}
	if x.Op != "instant" && (x.Op != "addressBackup" || a.Name == "" || a.InstantRoot == "") {
		return nil, errAccount
	}
	seed, e := a.quickSeed(x.Op == "instant")
	if e != nil {
		return nil, e
	}
	defer clear(seed)
	master := ed25519.NewKeyFromSeed(seed)
	defer clear(master)
	root := enc.EncodeToString(master.Public().(ed25519.PublicKey))
	if x.Op == "addressBackup" {
		if a.InstantRoot != root {
			return nil, errQuick
		}
		return Obj{"code": enc.EncodeToString(seed)}, nil
	}
	page, e := a.keys.names("enroll", Obj{"name": x.Name, "card": a.keys.card, "root": root, "prior": ""}, master, nil)
	if e != nil {
		return nil, e
	}
	p := page.Entry.Msg.P
	if p["root"] != root || p["key"] != a.keys.pub || p["card"] != a.keys.card || p["prior"] != "" {
		return nil, errProof
	}
	before := a.InstantRoot
	a.Name = x.Name
	a.InstantRoot = root
	if a.save() != nil {
		a.Name = ""
		a.InstantRoot = before
		return nil, errQuickSave
	}
	return Obj{"name": a.Name}, nil
}
