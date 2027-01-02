package main

import (
	"bytes"
	"testing"
)

func TestScan31(t *testing.T) {
	for _, q := range []struct {
		count  int
		items  []entry21
		expect bool
	}{
		{-1, nil, false}, {10001, nil, false}, {1, nil, false}, {2, []entry21{{Name: "x"}}, false},
		{1, []entry21{{Name: "../file"}}, false}, {1, []entry21{{Name: "book", Size: -1}}, false},
		{1, []entry21{{Name: "valid.txt", Size: 8}}, true},
	} {
		var buf bytes.Buffer
		tell20(&buf, q.count)
		tell20(&buf, q.items)
		_, e := readScan31(&buf, func() bool { return true })
		if (e == nil) != q.expect {
			t.Fatal(q, e)
		}
	}
}
func TestScanRevoked31(t *testing.T) {
	var buf bytes.Buffer
	tell20(&buf, 1)
	tell20(&buf, []entry21{{Name: "ok.txt"}})
	checks := 0
	if rows, e := readScan31(&buf, func() bool { checks++; return checks == 1 }); e == nil || rows != nil {
		t.Fatal("returned data after revocation")
	}
}
