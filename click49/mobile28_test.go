package main

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestMobilePartner28(t *testing.T) {
	base := filepath.Join(os.Getenv("RUNNER_TEMP"), "link27")
	if runtime.GOOS != "linux" || os.Getenv("GITHUB_ACTIONS") != "true" || os.Getenv("RUNNER_ENVIRONMENT") != "github-hosted" || os.Getenv("GITHUB_REPOSITORY") != "hdxdfff/agent-link-community" || os.Getenv("AGENT_LINK_HOST_HOME") != filepath.Join(base, "isolated-peer") || os.Getenv("PHONE28") == "" {
		t.Skip("disposable emulator only")
	}
	target, e := parseHostTarget(os.Getenv("PHONE28"))
	if e != nil {
		t.Fatal("identity")
	}
	e = ownHostProfile(func(a *App) error {
		s, e := openHostService(a)
		if e != nil {
			return e
		}
		defer s.db.Close()
		if e = s.runSync(context.Background()); e != nil {
			return e
		}
		c, e := activeContact(s.db, target)
		if e != nil || c.Address != os.Getenv("PHONE28") {
			t.Fatal("wrong contact")
		}
		t.Run("kiosk", func(t *testing.T) {
			ctx := runAccess(t, s)
			if _, e := apiTest(ctx, s, c, hostCall{Op: "access-grant", Scope: "desktop", Minutes: 4}); e != nil {
				t.Fatal(e)
			}
			g, _ := accessRow(s.db, c.Name)
			defer func() {
				if _, e := apiTest(ctx, s, c, hostCall{Op: "access-revoke", ID: g.id}); e != nil {
					t.Error(e)
				}
			}()
			waitAvailable(t, s, c.Name)
			if os.WriteFile(filepath.Join(base, "ready"), []byte("desktop"), 0600) != nil {
				t.Fatal("marker")
			}
			for i := 0; i < 175; i++ {
				if _, e = os.Stat(filepath.Join(base, "isolated-rdp", "confirmed")); e == nil {
					time.Sleep(time.Second * 2)
					return
				}
				if i%30 == 29 {
					_ = s.runSync(ctx)
				}
				time.Sleep(time.Second)
			}
			t.Fatal("missing input confirmation")
		})
		return nil
	})
	if e != nil {
		t.Fatal(e)
	}
}
