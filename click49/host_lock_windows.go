package main

import (
	"golang.org/x/sys/windows"
	"path/filepath"
)

func lockHost(dir string) (func(), error) {
	p, e := windows.UTF16PtrFromString(filepath.Join(dir, "host.lock"))
	if e != nil {
		return nil, e
	}
	h, e := windows.CreateFile(p, windows.GENERIC_READ|windows.GENERIC_WRITE, 0, nil, windows.OPEN_ALWAYS, windows.FILE_ATTRIBUTE_NORMAL|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if e != nil {
		return nil, e
	}
	return func() { windows.CloseHandle(h) }, nil
}
