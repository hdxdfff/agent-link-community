package main

import (
	web "github.com/jchv/go-webview2"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

func desktop(dir string) bool {
	if len(os.Args) != 2 || os.Args[1] != "--window" {
		return false
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	buf, e := os.ReadFile(filepath.Join(dir, "running"))
	if e != nil || !strings.HasPrefix(string(buf), "http://127.0.0.1:") {
		return true
	}
	w := web.NewWithOptions(web.WebViewOptions{DataPath: filepath.Join(dir, "WebView"), AutoFocus: true, WindowOptions: web.WindowOptions{Title: "Agent Link · Independent Network", Width: 1200, Height: 850, Center: true}})
	if w == nil {
		return true
	}
	defer w.Destroy()
	w.Navigate(string(buf))
	w.Run()
	return true
}
func newWindow() {
	exe, e := os.Executable()
	if e == nil {
		exec.Command(exe, "--window").Start()
	}
}
