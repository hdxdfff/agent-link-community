package main

import (
	"os"
	"path/filepath"
)

// A service can resume a previously opened profile, never bootstrap one.
// Distinguish a volume still mounting from invalid or redirected state.
func profileReady28(dir string) (bool, error) {
	for _, part := range []string{".", "host-v1", "identity.bin", "state.json", "host-v1.sqlite"} {
		st, err := os.Lstat(filepath.Join(dir, part))
		if os.IsNotExist(err) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		if part == "." {
			if !st.IsDir() {
				return false, errHostStore
			}
			continue
		}
		if !st.Mode().IsRegular() || st.Size() == 0 {
			return false, errHostStore
		}
	}
	return true, nil
}
