// Command host-window opens the signed-in local user's Host inbox without
// creating a console. It runs only the adjacent, fixed-name Host executable.
package main

import (
	"golang.org/x/sys/windows"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
)

func main() {
	limited := false
	exe, e := os.Executable()
	if e == nil {
		mode := "open"
		if len(os.Args) == 2 && os.Args[1] == "--background" {
			mode = "start"
		} else if len(os.Args) != 1 {
			os.Exit(2)
		}
		cmd := exec.Command(filepath.Join(filepath.Dir(exe), "agentlink-host.exe"), mode)
		cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW}
		if cmd.Run() == nil {
			return
		}
		limited = cmd.ProcessState != nil && cmd.ProcessState.ExitCode() == 75
		if mode == "start" {
			os.Exit(1)
		}
	}
	title, _ := windows.UTF16PtrFromString("Agent Link Host")
	msg, _ := windows.UTF16PtrFromString("无法打开收件箱。请确认已解压整个文件夹，首次启动时可以联网，并且已安装 Microsoft Edge WebView2。若已更新版本，请先退出旧的后台服务。")
	if limited {
		msg, _ = windows.UTF16PtrFromString("主机地址登记已限流。请稍后用同一配置重试。同一网络出口 24 小时最多登记 8 台新设备。请保留现有身份文件。")
	}
	_, _ = windows.MessageBox(0, msg, title, windows.MB_OK|windows.MB_ICONERROR)
	os.Exit(1)
}
