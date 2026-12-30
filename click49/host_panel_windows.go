package main

import (
	web "github.com/jchv/go-webview2"
	"golang.org/x/sys/windows"
	"path/filepath"
	"runtime"
	"sync/atomic"
)

// WebView2 counts physical window pixels but CSS uses device-independent
// units. Size the outer window for the display before constructing the view.
func hostWindowSize() (uint, uint) {
	user := windows.NewLazySystemDLL("user32.dll")
	if aware := user.NewProc("SetProcessDpiAwarenessContext"); aware.Find() == nil {
		_, _, _ = aware.Call(^uintptr(3)) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2
	}
	scale := uintptr(96)
	if read := user.NewProc("GetDpiForSystem"); read.Find() == nil {
		if dpi, _, _ := read.Call(); dpi >= 96 && dpi <= 768 {
			scale = dpi
		}
	}
	metric := user.NewProc("GetSystemMetrics")
	width, _, _ := metric.Call(0)
	height, _, _ := metric.Call(1)
	if width == 0 || height == 0 {
		return 1000, 700
	}
	return uint(min(1216*scale/96, width*92/100)), uint(min(920*scale/96, height*88/100))
}

func showHostWindow(dir, url string, _ <-chan struct{}, _ *atomic.Int64) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	width, height := hostWindowSize()
	w := web.NewWithOptions(web.WebViewOptions{DataPath: filepath.Join(dir, "HostWindow"), AutoFocus: true, WindowOptions: web.WindowOptions{Title: "Agent Link Host", Width: width, Height: height, Center: true}})
	if w == nil {
		return errHostLocal
	}
	defer w.Destroy()
	w.Navigate(url)
	w.Run()
	return nil
}
