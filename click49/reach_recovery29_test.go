package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"github.com/coder/websocket"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestReach29DroppedConfirmationAndRevocation(t *testing.T) {
	f := hostPairFixture(t, testResident(t))
	tag := random(32)
	line := f.makeLine(t, 1, "synthetic pending confirmation")
	other := &App{keys: f.remote}
	other.Name = f.c.Name
	page := Page{SyncTag: tag, Lines: []Line{line}, Remote: localAccount(t, other), Roster: f.roster.fingerprint()}
	page.Entry = localAccount(t, f.s.app)
	old := remote
	defer func() { remote = old }()
	ack, pulls := 0, 0
	remote = &http.Client{Transport: responder(func(r *http.Request) (*http.Response, error) {
		defer r.Body.Close()
		var q struct {
			Msg     Signed
			SyncTag string
		}
		d := json.NewDecoder(r.Body)
		d.UseNumber()
		op := strings.TrimPrefix(r.URL.Path, "/v1/")
		if d.Decode(&q) != nil || !valid50(q.Msg, op, f.s.app.keys.pub) {
			t.Fatal("request signature")
		}
		var result Page
		switch op {
		case "sync":
			pulls++
			result = page
			if pulls <= 2 || pulls == 5 {
				if q.SyncTag != "" {
					t.Fatal("premature or stale hint")
				}
			} else {
				if q.SyncTag != tag {
					t.Fatal("no conditional request")
				}
				result.Lines = nil
				result.Unchanged = true
				if pulls == 4 {
					result.Remote = Entry{}
				}
			}
		case "confirm":
			ack++
			if q.Msg.P["items"] != ref(line.Msg) {
				t.Fatal("wrong confirmation")
			}
			if ack == 1 {
				return nil, io.ErrUnexpectedEOF
			}
		default:
			t.Fatal("unexpected operation")
		}
		p, _ := json.Marshal(result)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(p))}, nil
	})}
	for _, expected := range []error{errChatNetwork, nil, nil, errHostPin, nil} {
		if err := f.s.syncPeer(f.c); !errors.Is(err, expected) {
			t.Fatalf("got %v want %v", err, expected)
		}
	}
	var count int
	if e := f.s.db.QueryRow("SELECT count(*) FROM messages WHERE dir='in' AND ack=1").Scan(&count); e != nil || count != 1 || ack != 2 || f.s.unchanged29 != 1 {
		t.Fatalf("rows=%d attempts=%d hits=%d", count, ack, f.s.unchanged29)
	}
}
func TestReach29SocketHandover(t *testing.T) {
	f := newFeed()
	k := actor(t).keys
	path := make(chan struct{}, 1)
	ctx, cancel := context.WithTimeout(t.Context(), 4*time.Second)
	defer cancel()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, e := websocket.Accept(w, r, nil)
		if e != nil {
			t.Error(e)
			return
		}
		defer c.CloseNow()
		if e = c.Write(ctx, websocket.MessageText, []byte("ready")); e != nil {
			t.Error(e)
			return
		}
		c.Read(ctx)
	}))
	defer srv.Close()
	run := func(ctx context.Context) error {
		return watchStream(ctx, "ws"+strings.TrimPrefix(srv.URL, "http"), k.liveHeader("tulip"), f.update)
	}
	for range 2 {
		ready := f.ready29
		done := make(chan error, 1)
		go func() { done <- watchPath29(ctx, path, run) }()
		if !(&hostService{}).retrySync29(ctx, errChatNetwork, time.Minute, ready) {
			t.Fatal("did not wake on authenticated stream")
		}
		path <- struct{}{}
		if e := <-done; e != errPath29 {
			t.Fatal(e)
		}
		f.update("offline")
	}
}
