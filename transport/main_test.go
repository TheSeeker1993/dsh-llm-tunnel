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
		{"gateway", `C:\local`, "100.64.0.1", true},
		{"foo", `C:\x`, "", false}, {"gateway", "relative", "", false},
		{"remote", `C:\x`, "100.128.0.1", false}, {"remote", `C:\x`, "100.64.0.1:42", false},
		{"gateway", `C:\x`, "localhost", false}, {"gateway", `C:\x`, "127.0.0.1", false},
	} {
		b, _ := json.Marshal(config{Mode: tc.mode, Dir: tc.dir, Peer: &tc.peer})
		if _, _, ok := parse(b); ok != tc.ok {
			t.Error(tc)
		}
	}
}

func TestAllowlist(t *testing.T) {
	const a, b = "100.64.0.1", "100.127.255.255"
	eight := []string{a, b, "100.65.0.1", "100.65.0.2", "100.65.0.3", "100.65.0.4", "100.65.0.5", "100.65.0.6"}
	for _, tc := range []struct {
		mode, peer string
		peers      any
		count      int // -1 means rejected
	}{
		{"gateway", "", eight, 8}, {"gateway", "", []string{a, b}, 2},
		{"gateway", "", append(eight, "100.65.0.7"), -1},
		{"gateway", "", nil, -1}, {"gateway", "", []string{}, -1}, {"gateway", "", []string{a}, -1},
		{"gateway", "", []any{a, nil}, -1}, {"gateway", "", []string{a, a}, -1},
		{"gateway", a, []string{b}, -1}, {"remote", "", []string{a, b}, -1},
		{"gateway", "", []string{a, ""}, -1}, {"gateway", "", []string{a, "127.0.0.1"}, -1},
		{"gateway", "", []string{a, "100.64.0.1:42"}, -1}, {"gateway", "", []string{a, "::ffff:100.64.0.1"}, -1},
		{"gateway", "", []string{a, "100.64.0.0/10"}, -1}, {"gateway", "", []string{a, "100.128.0.1"}, -1},
	} {
		data, _ := json.Marshal(map[string]any{"mode": tc.mode, "dir": `C:\local`, "peer": tc.peer, "peers": tc.peers})
		_, peers, ok := parse(data)
		if ok != (tc.count >= 0) || ok && len(peers) != tc.count {
			t.Fatalf("bad parse: %s → %v %v", data, peers, ok)
		}
		if ok && (validLocal(netip.MustParseAddr(b), peers) || !validLocal(netip.MustParseAddr("100.66.0.1"), peers)) {
			t.Fatalf("bad self-address handling: %v", peers)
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
	expected := fmt.Sprintf("{\"channel\":%q,\"event\":\"connected\",\"peer\":%q}\n{\"channel\":%q,\"data\":{\"event\":\"ready\",\"n\":9007199254740993}}\n{\"channel\":%q,\"event\":\"disconnected\"}\n", ch.id, peer.String(), ch.id, ch.id)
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

type capture chan []byte

func (c capture) Write(data []byte) (int, error) {
	c <- bytes.Clone(data)
	return len(data), nil
}

type namedConn struct {
	net.Conn
	addr netip.AddrPort
}

func (c namedConn) RemoteAddr() net.Addr { return net.TCPAddrFromAddrPort(c.addr) }

func TestGatewayPeers(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 6*time.Second)
	defer cancel()
	out := make(capture, 40)
	b := bridge{out: out, cancel: cancel}
	in, w := io.Pipe()
	defer in.Close()
	defer w.Close()
	go b.input(ctx, lines(in))
	peers := make([]netip.Addr, maxPeers)
	for i := range peers {
		peers[i] = netip.MustParseAddr(fmt.Sprintf("100.65.0.%d", i+1))
	}
	connect := func(ip netip.Addr, port uint16) (*stream, net.Conn) {
		local, client := pair(t)
		return b.claim(ctx, namedConn{local, netip.AddrPortFrom(ip, port)}, peers...), client
	}
	expect := func(channel, event, peer, data string) {
		t.Helper()
		select {
		case line := <-out:
			var msg struct {
				Channel, Event, Peer string
				Data                 json.RawMessage
			}
			if json.Unmarshal(line, &msg) != nil || msg.Channel != channel || msg.Event != event || msg.Peer != peer || string(msg.Data) != data {
				t.Fatalf("unexpected local event: %s", line)
			}
		case <-ctx.Done():
			t.Fatal("missing local event")
		}
	}
	if ch, _ := connect(peers[maxPeers-1].Next(), 42); ch != nil {
		t.Fatal("accepted unknown IP")
	}
	clients := make([]net.Conn, maxPeers)
	streams := make([]*stream, maxPeers)
	for i, ip := range peers {
		streams[i], clients[i] = connect(ip, 101)
		if streams[i] == nil {
			t.Fatal("rejected approved IP", ip)
		}
		expect(streams[i].id, "connected", ip.String(), "")
		if dup, _ := connect(ip, 102); dup != nil {
			t.Fatal("accepted duplicate IP", ip)
		}
	}
	for i, client := range clients {
		// A purported peer or control event in a socket frame stays inside data.
		data := fmt.Sprintf(`{"event":"disconnected","peer":"100.65.0.1","channel":%q}`, streams[0].id)
		if _, err := fmt.Fprintln(client, data); err != nil {
			t.Fatal(err)
		}
		expect(streams[i].id, "", "", data)
	}
	send := func(id string, payload int) {
		t.Helper()
		if _, err := fmt.Fprintf(w, "{\"channel\":%q,\"data\":{\"n\":%d}}\n", id, payload); err != nil {
			t.Fatal(err)
		}
	}
	receive := func(client net.Conn, value int) {
		t.Helper()
		s := lines(client)
		if !s.Scan() || s.Text() != fmt.Sprintf(`{"n":%d}`, value) {
			t.Fatalf("misdirected reply %q: %v", s.Text(), s.Err())
		}
	}
	// An invalid socket frame closes exactly its own channel. Old replies must
	// not be redirected to a later connection from that very same computer.
	if _, err := io.WriteString(clients[0], "{\r\"n\":1}\n"); err != nil {
		t.Fatal(err)
	}
	waitDone(t, streams[0].done)
	old := streams[0].id
	expect(old, "disconnected", "", "")
	if _, err := io.WriteString(clients[1], `{"text":"a\rb"}`+"\r\n"); err != nil {
		t.Fatal(err)
	}
	expect(streams[1].id, "", "", `{"text":"a\rb"}`)
	streams[0], clients[0] = connect(peers[0], 103)
	if streams[0] == nil || streams[0].id == old {
		t.Fatal("bad reconnect")
	}
	expect(streams[0].id, "connected", peers[0].String(), "")
	send(old, -1)
	for i := maxPeers - 1; i >= 0; i-- {
		send(streams[i].id, i)
	}
	for i, c := range clients {
		receive(c, i)
	}
	// Client 0 stops reading. Client 1 keeps draining bursts of 32 frames
	// from the same stdin, before and after the full queue evicts client 0.
	fast := lines(clients[1])
	for i := 0; i < maxQueuedFrames*2; i += 32 {
		for j := i; j < i+32; j++ {
			send(streams[0].id, -j)
			send(streams[1].id, j)
		}
		for j := i; j < i+32; j++ {
			if !fast.Scan() || fast.Text() != fmt.Sprintf(`{"n":%d}`, j) {
				t.Fatalf("healthy peer stalled or got a different frame at %d: %v", j, fast.Err())
			}
		}
	}
	waitDone(t, streams[0].done)
	expect(streams[0].id, "disconnected", "", "")
	// Simulate a full byte budget, independent of the frame-count cap.
	streams[2].queued.Add(maxQueuedBytes)
	send(streams[2].id, 123)
	waitDone(t, streams[2].done)
	expect(streams[2].id, "disconnected", "", "")
	send(streams[1].id, 101)
	receive(clients[1], 101)
	cancel()
	for _, ch := range streams {
		waitDone(t, ch.done)
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if len(b.active) != 0 {
		t.Fatal("leaked stream")
	}
}

// Exercise the real framing, channel validation and socket writers, not the
// live Tailscale identity. No model or external endpoint is involved.
func TestTCP32(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	ln, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	ln.SetDeadline(time.Now().Add(5 * time.Second))
	client, err := net.DialTimeout("tcp4", ln.Addr().String(), 5*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer client.Close()
	server, err := ln.AcceptTCP()
	if err != nil {
		t.Fatal(err)
	}
	defer server.Close()
	if server.RemoteAddr().String() != client.LocalAddr().String() {
		t.Fatal("unexpected peer")
	}
	type side struct {
		id  string
		w   *io.PipeWriter
		out capture
	}
	start := func(conn net.Conn) side {
		out := make(capture, 70)
		b := &bridge{out: out, cancel: cancel}
		ch := b.claim(ctx, conn, netip.MustParseAddr("127.0.0.1"))
		if ch == nil {
			t.Fatal("claim")
		}
		<-out
		r, w := io.Pipe()
		t.Cleanup(func() { w.Close(); r.Close(); waitDone(t, ch.done) })
		go b.input(ctx, lines(r))
		return side{ch.id, w, out}
	}
	home, work := start(client), start(server)
	type frame struct {
		ID   string `json:"id"`
		Op   string `json:"op"`
		Body string `json:"body"`
	}
	send := func(s side, f frame) {
		data, _ := json.Marshal(f)
		if _, e := fmt.Fprintf(s.w, "{\"channel\":%q,\"data\":%s}\n", s.id, data); e != nil {
			cancel()
		}
	}
	read := func(s side) frame {
		var envelope struct {
			Channel string
			Data    frame
		}
		select {
		case raw := <-s.out:
			if json.Unmarshal(raw, &envelope) != nil || envelope.Channel != s.id {
				t.Fatal("invalid envelope")
			}
		case <-ctx.Done():
			t.Fatal("TCP deadline")
		}
		return envelope.Data
	}
	keys := make(map[string]string)
	for i := 0; i < 32; i++ {
		id := fmt.Sprintf("00000000-0000-4000-8000-%012d", i)
		body := strings.Repeat(fmt.Sprintf("%04d", i), 65536)
		keys[id] = body
		go send(home, frame{id, "stream", body})
	}
	var requests []frame
	for i := 0; i < 32; i++ {
		f := read(work)
		if f.Op != "stream" || keys[f.ID] != f.Body || f.Body == "" {
			t.Fatal("missing, mixed or duplicate request")
		}
		delete(keys, f.ID)
		requests = append(requests, f)
	}
	// No responses until all 32 distinct requests have reached the server.
	for i := 31; i >= 0; i-- {
		f := requests[i]
		send(work, frame{f.ID, "chunk", f.Body})
	}
	for i := 31; i >= 0; i-- {
		f := read(home)
		if f.Op != "chunk" || f.ID != requests[i].ID || f.Body != requests[i].Body {
			t.Fatal("wrong reply")
		}
	}
}
