package main

import (
	"os"
	"testing"
)

func testResident(t *testing.T) *hostService {
	t.Helper()
	dir := t.TempDir()
	if e := os.Chmod(dir, 0700); e != nil {
		t.Fatal(e)
	}
	a, e := load(dir)
	if e != nil {
		t.Fatal(e)
	}
	a.Name = a.keys.quickName()
	s, e := newHostService(a)
	if e != nil {
		t.Fatal("open host database", e)
	}
	t.Cleanup(func() { s.db.Close() })
	return s
}
func TestResidentPrivateStore(t *testing.T) {
	s := testResident(t)
	if _, e := s.status(); e != nil {
		t.Fatal(e)
	}
}
