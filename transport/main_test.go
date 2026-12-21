package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/netip"
	"strings"
	"testing"
	"time"
)

func TestConfig(t *testing.T) {
	for _, tc := range []struct {
		mode, dir, peer string
		ok              bool
	}{
		{"gateway", `C:\local`, "", true}, {"remote", `C:\x`, "100.64.0.1", true},
		{"foo", `C:\x`, "", false}, {"gateway", "relative", "", false},
		{"remote", `C:\x`, "100.128.0.1", false}, {"remote", `C:\x`, "100.64.0.1:42", false},
		{"gateway", `C:\x`, "localhost", false}, {"gateway", `C:\x`, "127.0.0.1", false},
	} {
		b, _ := json.Marshal(config{tc.mode, tc.dir, &tc.peer})
		if _, _, ok := parse(b); ok != tc.ok {
			t.Error(tc)
		}
	}
}
func TestFrameBoundaries(t *testing.T) {
	for _, tc := range []struct {
		n      int
		suffix string
		ok     bool
	}{{limit, "\n", true}, {limit, "\r\n", true}, {limit + 1, "\n", false}, {100, "", false}} {
		s := lines(io.MultiReader(strings.NewReader(strings.Repeat("x", tc.n)), strings.NewReader(tc.suffix)))
		if s.Scan() != tc.ok || (s.Err() == nil) != tc.ok {
			t.Error(tc, s.Err())
		}
	}
}
func TestLogin(t *testing.T) {
	var output bytes.Buffer
	b := bridge{out: &output}
	for _, u := range []string{"http://login.tailscale.com/a", "https://login.tailscale.com@test.com/a", "https://login.tailscale.com.evil/a", "https://controlplane.tailscale.com/a"} {
		b.login("go to: %s", u)
	}
	b.login("debug: %s", "https://login.tailscale.com/a")
	if output.Len() != 0 {
		t.Fatal("unexpected log")
	}
	b.login("go to: %s", "https://login.tailscale.com/a")
	if !strings.Contains(output.String(), `"event":"login"`) {
		t.Fatal("missing login")
	}
}

type testConn struct{ net.Conn }

func (testConn) RemoteAddr() net.Addr {
	return net.TCPAddrFromAddrPort(netip.MustParseAddrPort("100.66.1.1:18765"))
}
func pair(t *testing.T) (net.Conn, net.Conn) {
	a, b := net.Pipe()
	t.Cleanup(func() { a.Close(); b.Close() })
	b.SetDeadline(time.Now().Add(4 * time.Second))
	return testConn{a}, b
}
func waitDone(t *testing.T, ch <-chan struct{}) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(4 * time.Second):
		t.Fatal("timeout")
	}
}
func TestStream(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	var output bytes.Buffer
	b := bridge{out: &output, cancel: cancel}
	peer := netip.MustParseAddr("100.66.1.1")
	bad, _ := pair(t)
	if b.claim(ctx, bad, peer.Next()) != nil {
		t.Fatal("wrong peer accepted")
	}
	a, r := pair(t)
	ch := b.claim(ctx, a, peer)
	if ch == nil {
		t.Fatal("rejected")
	}
	duplicate, _ := pair(t)
	if b.claim(ctx, duplicate, peer) != nil {
		t.Fatal("replaced channel")
	}
	if _, err := io.WriteString(r, "\n{\"event\":\"ready\",\"n\":9007199254740993}\n[]\n"); err != nil {
		t.Fatal(err)
	}
	waitDone(t, ch.done)
	expected := fmt.Sprintf("{\"channel\":%q,\"event\":\"connected\"}\n{\"channel\":%q,\"data\":{\"event\":\"ready\",\"n\":9007199254740993}}\n{\"event\":\"disconnected\"}\n", ch.id, ch.id)
	if output.String() != expected {
		t.Fatal(output.String())
	}
	a, r = pair(t)
	next := b.claim(ctx, a, peer)
	if next == nil || next.id == ch.id {
		t.Fatal("channel reused")
	}
	in, w := io.Pipe()
	defer w.Close()
	defer in.Close()
	go b.input(ctx, lines(in))
	fmt.Fprintf(w, "{\"channel\":%q,\"data\":{\"old\":1}}\n{\"channel\":%q,\"data\":{\"ok\":true}}\n", ch.id, next.id)
	s := lines(r)
	if !s.Scan() || s.Text() != `{"ok":true}` {
		t.Fatal("invalid wire frame", s.Text())
	}
	w.Close()
	waitDone(t, ctx.Done())
	waitDone(t, next.done)
	if strings.Contains(output.String(), "error") {
		t.Fatal("clean EOF treated as error")
	}
}
