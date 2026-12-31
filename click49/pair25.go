package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"time"
)

const pairURL25 = "https://link-workspace.agentlink-lab.workers.dev/host-invite25"

var digits25 = regexp.MustCompile(`^[0-9]{10}$`)

// Only resolve a public address. Calling this operation never pairs or grants.
func (s *hostService) invite25(ctx context.Context, c hostCall) (Obj, error) {
	data := Obj{}
	switch c.Scope {
	case "issue":
		data["address"] = "@" + s.app.Name
	case "lookup":
		if !digits25.MatchString(c.ID) {
			return nil, errHostInput
		}
		data["code"] = c.ID
	default:
		return nil, errHostInput
	}
	raw, _ := json.Marshal(data)
	req, e := http.NewRequestWithContext(ctx, http.MethodPost, pairURL25, bytes.NewReader(raw))
	if e != nil {
		return nil, errHostInput
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "Link-Workspace/2.5")
	client := http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, e := client.Do(req)
	if e != nil {
		return nil, errRemoteOffline
	}
	defer response.Body.Close()
	if response.StatusCode == 429 {
		return nil, errHostQuota
	}
	if response.StatusCode != 200 {
		return nil, errRemoteOffline
	}
	body, e := io.ReadAll(io.LimitReader(response.Body, 384))
	var reply struct {
		Address string `json:"address"`
		Code    string `json:"code"`
	}
	if e != nil || len(body) >= 384 || strictHostJSON(body, &reply) != nil {
		return nil, errHostInput
	}
	if c.Scope == "issue" && digits25.MatchString(reply.Code) && reply.Address == "" {
		return Obj{"code": reply.Code}, nil
	}
	if c.Scope == "lookup" && reply.Code == "" {
		t, e := parseHostTarget(reply.Address)
		if e == nil && t.pub == "" && t.name != s.app.Name {
			return Obj{"address": reply.Address}, nil
		}
	}
	return nil, errHostAddress
}
