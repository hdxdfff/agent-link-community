package terminal

import (
	"golang.org/x/sys/unix"
	"os/exec"
)

const getMode = unix.TIOCGETA
const setMode = unix.TIOCSETA

func prepare(cmd *exec.Cmd) {}
