package main

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

type responder func(*http.Request) (*http.Response, error)

func (r responder) RoundTrip(q *http.Request) (*http.Response, error) { return r(q) }
func TestCloudAdapters(t *testing.T) {
	for id, p := range providers {
		t.Run(id, func(t *testing.T) {
			t.Setenv(p.Model, "demo-model")
			t.Setenv(p.Key, "test-only-value")
			c := &http.Client{CheckRedirect: noRedirect, Transport: responder(func(r *http.Request) (*http.Response, error) {
				b, _ := io.ReadAll(r.Body)
				payload := string(b)
				if r.URL.String() != p.Endpoint || strings.Contains(payload, "test-only-value") || !strings.Contains(payload, "demo-model") || !strings.Contains(payload, "input") {
					t.Fatal("routing")
				}
				reply := `{"choices":[{"message":{"content":"ok"}}]}`
				if id == "claude" {
					if r.Header.Get("x-api-key") != "test-only-value" || r.Header.Get("anthropic-version") == "" {
						t.Fatal("claude")
					}
					reply = `{"content":[{"type":"text","text":"ok"}]}`
				} else if r.Header.Get("Authorization") != "Bearer test-only-value" {
					t.Fatal("auth")
				}
				return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(reply))}, nil
			})}
			g := Grant{Kind: "summary", Engine: id, Model: "demo-model", Epoch: "accepted"}
			if s, e := generate(context.Background(), c, g, "input"); e != nil || s != "ok" {
				t.Fatal(e)
			}
			g.Epoch = ""
			if _, e := generate(context.Background(), c, g, "input"); e == nil {
				t.Fatal("not authorized")
			}
		})
	}
}
