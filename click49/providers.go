package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"regexp"
	"strings"
)

type provider struct{ Endpoint, Key, Model string }

var providers = map[string]provider{
	"openai":   {"https://api.openai.com/v1/chat/completions", "OPENAI_API_KEY", "AL50_OPENAI_MODEL"},
	"gemini":   {"https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", "GEMINI_API_KEY", "AL50_GEMINI_MODEL"},
	"deepseek": {"https://api.deepseek.com/chat/completions", "DEEPSEEK_API_KEY", "AL50_DEEPSEEK_MODEL"},
	"claude":   {"https://api.anthropic.com/v1/messages", "ANTHROPIC_API_KEY", "AL50_CLAUDE_MODEL"},
}
var modelID = regexp.MustCompile("^[A-Za-z0-9._:-]{1,100}$")

func configured(id string) string {
	p, ok := providers[id]
	if !ok {
		return ""
	}
	model := os.Getenv(p.Model)
	if !modelID.MatchString(model) || os.Getenv(p.Key) == "" {
		return ""
	}
	return model
}
func choices() map[string]string {
	out := map[string]string{}
	for id := range providers {
		if m := configured(id); m != "" {
			out[id] = m
		}
	}
	return out
}
func generate(ctx context.Context, c *http.Client, h Grant, text string) (string, error) {
	p, ok := providers[h.Engine]
	if !ok || h.Epoch == "" || h.Model == "" || configured(h.Engine) != h.Model || len(text) > 1400 || h.Kind == "bytes" || kinds[h.Kind] == "" {
		return "", errModel
	}
	system := kinds[h.Kind] + "只输出结果。"
	body := Obj{"model": h.Model, "messages": []Obj{{"role": "system", "content": system}, {"role": "user", "content": text}}, "max_tokens": 192}
	if h.Engine == "openai" {
		delete(body, "max_tokens")
		body["max_completion_tokens"] = 192
	}
	if h.Engine == "claude" {
		body["system"] = system
		body["messages"] = []Obj{{"role": "user", "content": text}}
	}
	payload, _ := json.Marshal(body)
	req, e := http.NewRequestWithContext(ctx, "POST", p.Endpoint, bytes.NewReader(payload))
	if e != nil {
		return "", errModel
	}
	req.Header.Set("Content-Type", "application/json")
	if h.Engine == "claude" {
		req.Header.Set("anthropic-version", "2023-06-01")
		req.Header.Set("x-api-key", os.Getenv(p.Key))
	} else {
		req.Header.Set("Authorization", "Bearer "+os.Getenv(p.Key))
	}
	res, e := c.Do(req)
	if e != nil {
		return "", errModel
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return "", errModel
	}
	var answer struct {
		Content []struct{ Type, Text string }
		Choices []struct{ Message struct{ Content string } }
	}
	if json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&answer) != nil {
		return "", errModel
	}
	var v string
	if h.Engine == "claude" {
		for _, part := range answer.Content {
			if part.Type == "text" {
				v += part.Text
			}
		}
	} else if len(answer.Choices) > 0 {
		v = answer.Choices[0].Message.Content
	}
	if strings.TrimSpace(v) == "" || len(v) > 1400 {
		return "", errModel
	}
	return v, nil
}
