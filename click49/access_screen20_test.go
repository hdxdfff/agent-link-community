package main

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"io"
	"os"
	"testing"
	"time"
)

func checkScreen20() bool {
	return os.Getenv("GITHUB_ACTIONS") == "true" && os.Getenv("AL_XRDP20") == "1"
}
func negotiateTestDesktop20(t *testing.T, ctx context.Context, s *hostService, c hostContact, certificate string) {
	crt, e := enc.DecodeString(certificate)
	root := x509.NewCertPool()
	if e != nil || !root.AppendCertsFromPEM(crt) {
		t.Fatal("ephemeral RDP certificate")
	}
	pair, e := makeAccessPair(s, c, false)
	if e != nil {
		t.Fatal(e)
	}
	ch, sock, path, e := s.open19(ctx, c, pair, desk20, nil)
	if e != nil {
		t.Fatal(e)
	}
	defer sock.Close()
	defer ch.Close()
	l := &signal20{sock, ch}
	l.SetDeadline(time.Now().Add(20 * time.Second))
	p := []byte{3, 0, 0, 19, 14, 224, 0, 0, 0, 0, 0, 1, 0, 8, 0, 1, 0, 0, 0}
	if _, e = l.Write(p); e != nil {
		t.Fatal(e)
	}
	if _, e = io.ReadFull(l, p); e != nil || p[5] != 208 || p[11] != 2 || p[15] != 1 {
		t.Fatal("RDP negotiation", e)
	}
	client := tls.Client(l, &tls.Config{ServerName: "127.0.0.1", RootCAs: root, MinVersion: tls.VersionTLS12})
	if e = client.Handshake(); e != nil {
		t.Fatal(e)
	}
	t.Log("LINK20 Windows to isolated Ubuntu xrdp: X.224 and certificate verified", tls.VersionName(client.ConnectionState().Version), path)
	time.Sleep(time.Second)
	client.Close()
}
