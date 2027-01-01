package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestProfileGate28(t *testing.T) {
	root := t.TempDir()
	for _, part := range []string{"host-v1", "identity.bin", "state.json", "host-v1.sqlite"} {
		if ok, e := profileReady28(root); e != nil || ok {
			t.Fatal(part)
		}
		if e := os.WriteFile(filepath.Join(root, part), []byte("fixture"), 0600); e != nil {
			t.Fatal(e)
		}
	}
	if ok, e := profileReady28(root); !ok || e != nil {
		t.Fatal(e)
	}
	state := filepath.Join(root, "state.json")
	if os.Truncate(state, 0) != nil {
		t.Fatal("fixture")
	}
	if ok, e := profileReady28(root); e == nil || ok {
		t.Fatal("empty")
	}
	if os.Remove(state) != nil || os.Mkdir(state, 0700) != nil {
		t.Fatal("fixture")
	}
	if ok, e := profileReady28(root); e == nil || ok {
		t.Fatal("directory")
	}
}
