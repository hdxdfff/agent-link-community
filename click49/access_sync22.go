package main

import (
	"crypto/sha256"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// Folder transfers write only to the receiver's dedicated inbox. Directory
// authority on the sending device is checked even for an empty directory.
func (q job20) validFolder22() bool {
	if !q.Sync {
		return !q.Empty
	}
	return (q.Kind == "get" || q.Kind == "put") && q.Dir != "" && safePath21(q.Dir) && name20(q.Name) && (!q.Empty || q.Size == 0 && q.Name == "Empty folder")
}
func root22(binding string) string {
	return fmt.Sprintf("Link-%x", sha256.Sum256([]byte("inbox22/"+binding)))[:21]
}
func destination22(binding string, q job20, hash string, changed bool) string {
	base := root22(binding)
	if changed {
		base = filepath.Join(base, ".versions", hash)
	}
	return filepath.Join(base, q.Dir)
}
func folder22(root *os.Root, path string, create bool) error {
	current := "."
	for _, n := range strings.Split(path, string(os.PathSeparator)) {
		current = filepath.Join(current, n)
		st, e := root.Lstat(current)
		if os.IsNotExist(e) && create {
			if e = root.Mkdir(current, 0700); e != nil {
				return e
			}
			st, e = root.Lstat(current)
		}
		if e != nil || !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
			return errTransfer
		}
	}
	return nil
}
func reserve22(root *os.Root, binding string, q job20, h string) (string, error) {
	base := destination22(binding, q, h, false)
	if e := folder22(root, base, true); e != nil {
		return "", e
	}
	if !q.Empty {
		if _, err := root.Lstat(filepath.Join(base, q.Name)); !os.IsNotExist(err) {
			base = destination22(binding, q, h, true)
			if err := folder22(root, base, true); err != nil {
				return "", err
			}
		}
	}
	return base, nil
}
