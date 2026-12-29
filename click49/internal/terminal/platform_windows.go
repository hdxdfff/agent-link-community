package terminal

import (
	"golang.org/x/sys/windows"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"unsafe"
)

func samePath(a, b string) bool { return strings.EqualFold(a, b) }
func account(path string) (*windows.SID, bool) {
	p, e := windows.UTF16PtrFromString(path)
	if e != nil {
		return nil, false
	}
	attrs, e := windows.GetFileAttributes(p)
	if e != nil || attrs&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return nil, false
	}
	token, e := windows.GetCurrentProcessToken().GetTokenUser()
	if e != nil {
		return nil, false
	}
	sd, e := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION)
	if e != nil {
		return nil, false
	}
	owner, _, e := sd.Owner()
	return token.User.Sid, e == nil && owner != nil && owner.Equals(token.User.Sid)
}
func privateFolder(path string) bool {
	sid, ok := account(path)
	if !ok {
		return false
	}
	// Scope only this application's terminal records, never user SSH profiles.
	sd, e := windows.SecurityDescriptorFromString("D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;" + sid.String() + ")")
	if e != nil {
		return false
	}
	dacl, _, e := sd.DACL()
	if e != nil || dacl == nil {
		return false
	}
	return windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, dacl, nil) == nil
}
func privateIdentity(path string, st os.FileInfo) bool { return safeHosts(path, st) }
func safeHosts(path string, _ os.FileInfo) bool {
	_, ok := account(path)
	return ok
}
func systemPaths() []string {
	base, e := windows.GetSystemDirectory()
	if e != nil || !filepath.IsAbs(base) {
		return nil
	}
	return []string{base, filepath.Join(base, "OpenSSH")}
}
func systemTool(name string) string {
	dirs := systemPaths()
	if len(dirs) != 2 {
		return ""
	}
	return filepath.Join(dirs[1], name+".exe")
}
func interrupts() []os.Signal { return []os.Signal{os.Interrupt} }
func lockFile(f *os.File) error {
	return windows.LockFileEx(windows.Handle(f.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK|windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &windows.Overlapped{})
}
func localConsole() (func(), bool) {
	saved := map[windows.Handle]uint32{}
	for _, f := range []*os.File{os.Stdin, os.Stdout, os.Stderr} {
		h := windows.Handle(f.Fd())
		var mode uint32
		if windows.GetConsoleMode(h, &mode) != nil {
			return nil, false
		}
		saved[h] = mode
	}
	return func() {
		for h, m := range saved {
			_ = windows.SetConsoleMode(h, m)
		}
	}, true
}

func begin(cmd *exec.Cmd) (func(), error) {
	job, e := windows.CreateJobObject(nil, nil)
	if e != nil {
		return nil, e
	}
	closeJob := func() { _ = windows.CloseHandle(job) }
	var limits windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
	limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	_, e = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation, uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits)))
	if e != nil {
		closeJob()
		return nil, e
	}
	if e = cmd.Start(); e != nil {
		closeJob()
		return nil, e
	}
	child, e := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(cmd.Process.Pid))
	if e == nil {
		e = windows.AssignProcessToJobObject(job, child)
		windows.CloseHandle(child)
	}
	if e != nil {
		closeJob()
		_ = cmd.Process.Kill()
		_ = cmd.Wait()
		return nil, e
	}
	return closeJob, nil
}
