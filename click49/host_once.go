package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"time"
)

var (
	errHostPickPeer  = errors.New("choose a single contact for this sync")
	errHostInitFirst = errors.New("run once init first")
)

// A user on a computer without a resident service can operate its durable
// inbox for one command at a time. This path never creates a listener,
// starts a background process or reads a session credential. It is explicit,
// not a fallback on IPC authentication failure.
func runHostOnce(dir string, args []string, in io.Reader, out io.Writer) error {
	if len(args) == 0 {
		return errHostSyntax
	}
	var c hostCall
	var target hostTarget
	var e error
	action := args[0]
	switch action {
	case "init":
		if len(args) != 1 {
			return errHostSyntax
		}
	case "sync":
		if len(args) > 2 {
			return errHostSyntax
		}
		if len(args) == 2 {
			target, e = parseHostTarget(args[1])
			if e != nil {
				return e
			}
		}
	case "stop", "start", "serve", "open", "test", "once":
		return errHostSyntax
	default:
		c, e = parseHostCall(args, in)
		if e != nil {
			return e
		}
		// Select sync and initialization by CLI verb only. An RPC payload
		// cannot switch into an owner action, even if the DB is uninitialized.
		if action == "rpc" {
			switch c.Op {
			case "list", "post", "inbox", "delivery":
			default:
				return errHostDenied
			}
		}
	}
	if action != "init" {
		// A typo in a profile path must not sign up a new identity or turn a
		// read into enrollment. An older one-shot profile must opt in explicitly.
		for _, file := range []string{"host-v1", "host-v1.sqlite"} {
			st, err := os.Lstat(filepath.Join(dir, file))
			if os.IsNotExist(err) {
				return errHostInitFirst
			}
			if err != nil || !st.Mode().IsRegular() {
				return errHostStore
			}
		}
	}
	return ownHostProfile(func(a *App) error {
		if action != "init" && a.Name == "" {
			return errHostInitFirst
		}
		s, e := openHostService(a)
		if e != nil {
			return e
		}
		defer s.db.Close()
		ctx, cancel := context.WithTimeout(context.Background(), 110*time.Second)
		defer cancel()
		var response Obj
		switch action {
		case "init":
			response, e = s.status()
		case "sync":
			if e = s.syncContacts(ctx, true, target); e != nil {
				return e
			}
			s.lastOK = timestamp()
			response, e = s.status()
			if e == nil {
				response["sync_completed"] = true
				if target.name != "" {
					response["peer"] = args[1]
				}
			}
		default:
			response, e = s.dispatch(ctx, c)
		}
		if e != nil {
			return e
		}
		if action != "rpc" {
			response["mode"] = "once"
			if c.Op == "post" {
				response["requires_sync"] = response["status"] == "local_pending" || response["status"] == "sending"
			}
		}
		return json.NewEncoder(out).Encode(response)
	})
}
