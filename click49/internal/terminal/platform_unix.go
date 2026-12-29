//go:build linux || darwin

package terminal

import (
	"golang.org/x/sys/unix"
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
)

func samePath(a, b string) bool { return a == b }
func owner(st os.FileInfo) bool {
	stat, ok := st.Sys().(*syscall.Stat_t)
	return ok && int(stat.Uid) == os.Geteuid()
}
func privateFolder(path string) bool {
	st, e := os.Lstat(path)
	return e == nil && st.IsDir() && owner(st) && st.Mode().Perm()&0077 == 0
}
func privateIdentity(_ string, st os.FileInfo) bool { return owner(st) && st.Mode().Perm()&0077 == 0 }
func safeHosts(_ string, st os.FileInfo) bool {
	return owner(st) && st.Mode().Perm()&0022 == 0
}
func systemPaths() []string         { return []string{"/usr/bin", "/bin"} }
func systemTool(name string) string { return filepath.Join("/usr/bin", name) }
func interrupts() []os.Signal       { return []os.Signal{os.Interrupt, syscall.SIGHUP, syscall.SIGTERM} }
func lockFile(f *os.File) error     { return unix.Flock(int(f.Fd()), unix.LOCK_EX|unix.LOCK_NB) }
func localConsole() (func(), bool) {
	var initial *unix.Termios
	for _, f := range []*os.File{os.Stdin, os.Stdout, os.Stderr} {
		mode, e := unix.IoctlGetTermios(int(f.Fd()), getMode)
		if e != nil {
			return nil, false
		}
		if f == os.Stdin {
			initial = mode
		}
	}
	return func() { _ = unix.IoctlSetTermios(int(os.Stdin.Fd()), setMode, initial) }, true
}
func begin(cmd *exec.Cmd) (func(), error) {
	prepare(cmd)
	return func() {}, cmd.Start()
}
