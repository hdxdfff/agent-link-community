package terminal

import (
	"golang.org/x/sys/unix"
	"os/exec"
	"syscall"
)

const getMode = unix.TCGETS
const setMode = unix.TCSETS

func prepare(cmd *exec.Cmd) { cmd.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGKILL} }
