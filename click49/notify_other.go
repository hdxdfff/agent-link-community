//go:build !windows

package main

import (
	"context"
	"os/exec"
	"runtime"
	"time"
)

// Fixed strings only. Never place sender names, plaintext or keys in OS logs.
func notifyLocal() bool {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	if runtime.GOOS == "darwin" {
		return exec.CommandContext(ctx, "/usr/bin/osascript", "-e", `display notification "有新的加密消息，请在客户端查看。" with title "Agent Link"`).Run() == nil
	}
	return exec.CommandContext(ctx, "/usr/bin/notify-send", "--app-name=Agent Link", "Agent Link", "有新的加密消息，请在客户端查看。").Run() == nil
}
