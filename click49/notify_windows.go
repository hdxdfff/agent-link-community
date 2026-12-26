package main

import (
	"runtime"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// The release targets only 64-bit Windows. Keep the SDK's native field alignment.
type notifyData struct {
	Size                uint32
	Wnd                 uintptr
	ID, Flags, Callback uint32
	Icon                uintptr
	Tip                 [128]uint16
	State, StateMask    uint32
	Info                [256]uint16
	Timeout             uint32
	Title               [64]uint16
	InfoFlags           uint32
	GUID                [16]byte
	Balloon             uintptr
}

func notifyLocal() bool {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	ui := windows.NewLazySystemDLL("user32.dll")
	shell := windows.NewLazySystemDLL("shell32.dll").NewProc("Shell_NotifyIconW")
	class, _ := windows.UTF16PtrFromString("STATIC")
	w, _, _ := ui.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(class)), 0, 0, 0, 0, 0, 0, ^uintptr(2), 0, 0, 0)
	if w == 0 {
		return false
	}
	defer ui.NewProc("DestroyWindow").Call(w)
	icon, _, _ := ui.NewProc("LoadIconW").Call(0, 32512)
	n := &notifyData{Wnd: w, ID: 1, Icon: icon, Flags: 2 | 4}
	n.Size = uint32(unsafe.Sizeof(*n))
	label, _ := windows.UTF16FromString("Agent Link")
	copy(n.Tip[:], label)
	result, _, _ := shell.Call(0, uintptr(unsafe.Pointer(n)))
	if result == 0 {
		return false
	}
	defer func() { shell.Call(2, uintptr(unsafe.Pointer(n))) }()
	n.Flags = 16
	copy(n.Title[:], label)
	text, _ := windows.UTF16FromString("有新的加密消息，请在客户端查看。")
	copy(n.Info[:], text)
	n.InfoFlags = 1 | 128 // Respect quiet time.
	result, _, _ = shell.Call(1, uintptr(unsafe.Pointer(n)))
	if result == 0 {
		return false
	}
	time.Sleep(6500 * time.Millisecond)
	return true
}
