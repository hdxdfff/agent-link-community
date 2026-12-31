package main

import (
	"os"
	"os/exec"
	"testing"
)

func TestGraphics22(t *testing.T) {
	if os.Getenv("GITHUB_ACTIONS") != "true" || os.Getenv("LAB") != "graphics" {
		t.SkipNow()
	}
	a, b, c, d := accessFixture(t)
	aa := runAccess(t, a)
	bb := runAccess(t, b)
	if _, e := apiTest(aa, a, c, hostCall{Op: "access-grant", Scope: "desktop", Minutes: 2}); e != nil {
		t.Fatal(e)
	}
	waitAvailable(t, a, c.Name)
	v, e := apiTest(bb, b, d, hostCall{Op: "access-desktop20", Scope: "open"})
	if e != nil {
		t.Fatal(e)
	}
	cmd := exec.Command("xvfb-run", "-a", "-s", "-screen 0 1024x768x24 -nolisten tcp", "bash", "lab22/view.sh", str(v, "endpoint"))
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	if e = cmd.Run(); e != nil {
		t.Fatal(e)
	}
	t.Log("LINK22 isolated RDP pixels, pointer and keyboard confirmed via", v["route"])
}
