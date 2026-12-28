// One authenticated tailnet stream per approved IPv4; no host TCP listener or dial.
package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"log"
	"net"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"tailscale.com/tsnet"
	"tailscale.com/wgengine/netstack"
)

const port = 18765
const limit = 16 << 20
const maxPeers = 8
const maxQueuedFrames = 1024
const maxQueuedBytes = 32 << 20

var tailnet = netip.MustParsePrefix("100.64.0.0/10")

type config struct {
	Mode  string          `json:"mode"`
	Dir   string          `json:"dir"`
	Peer  *string         `json:"peer"`
	Peers json.RawMessage `json:"peers,omitempty"`
}

func parse(b []byte) (config, []netip.Addr, bool) {
	var c config
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.DisallowUnknownFields()
	if !utf8.Valid(b) || !json.Valid(b) || dec.Decode(&c) != nil || (c.Mode != "remote" && c.Mode != "gateway") || !filepath.IsAbs(c.Dir) || c.Peer == nil {
		return c, nil, false
	}
	// An empty legacy peer means enrollment only. Never merge an old address
	// with a new list or silently skip a malformed entry in the allowlist.
	var values []string
	if c.Peers != nil {
		if c.Mode != "gateway" || *c.Peer != "" || json.Unmarshal(c.Peers, &values) != nil || len(values) < 2 || len(values) > maxPeers {
			return c, nil, false
		}
	} else if *c.Peer != "" {
		values = []string{*c.Peer}
	}
	var peers []netip.Addr
	for _, value := range values {
		addr, err := netip.ParseAddr(value)
		if err != nil || !tailnet.Contains(addr) || slices.Contains(peers, addr) {
			return c, nil, false
		}
		peers = append(peers, addr)
	}
	return c, peers, true
}

func validLocal(ip netip.Addr, peers []netip.Addr) bool {
	return tailnet.Contains(ip) && !slices.Contains(peers, ip)
}

func lines(r io.Reader) *bufio.Scanner {
	s := bufio.NewScanner(r)
	s.Buffer(make([]byte, 65536), limit+2)
	checked := 0
	s.Split(func(b []byte, eof bool) (int, []byte, error) {
		if n := bytes.IndexByte(b[checked:], '\n'); n >= 0 {
			n += checked
			checked = 0
			line := bytes.TrimSuffix(b[:n], []byte{'\r'})
			if len(line) > limit {
				return 0, nil, bufio.ErrTooLong
			}
			return n + 1, line, nil
		}
		checked = len(b)
		if eof && len(b) > 0 {
			return 0, nil, io.ErrUnexpectedEOF
		}
		return 0, nil, nil
	})
	return s
}

type stream struct {
	net.Conn
	id     string
	peer   netip.Addr
	send   chan []byte
	done   chan struct{}
	queued atomic.Int64
}
type bridge struct {
	mu     sync.Mutex
	active map[string]*stream
	out    io.Writer
	cancel context.CancelFunc
}

func (b *bridge) emit(event string, fields ...string) {
	m := map[string]string{"event": event}
	for i := 0; i+1 < len(fields); i += 2 {
		m[fields[i]] = fields[i+1]
	}
	line, _ := json.Marshal(m)
	b.write(line)
}
func (b *bridge) write(line []byte) {
	if _, err := b.out.Write(append(line, '\n')); err != nil {
		b.cancel()
	}
}

func (b *bridge) login(format string, args ...any) {
	if !strings.HasSuffix(format, "go to: %s") || len(args) != 1 {
		return
	}
	raw, ok := args[0].(string)
	if !ok {
		return
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Host != "login.tailscale.com" || len(raw) > 4096 {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	b.emit("login", "url", raw)
}

func object(raw []byte) bool {
	return len(raw) > 0 && raw[0] == '{' && utf8.Valid(raw) && json.Valid(raw)
}

func (b *bridge) input(ctx context.Context, s *bufio.Scanner) {
	defer b.cancel()
	for s.Scan() {
		var msg struct {
			Channel string          `json:"channel"`
			Data    json.RawMessage `json:"data"`
		}
		if json.Unmarshal(s.Bytes(), &msg) != nil || !object(msg.Data) {
			break
		}
		b.mu.Lock()
		cur := b.active[msg.Channel]
		b.mu.Unlock()
		if cur == nil {
			continue
		}
		if cap(cur.send) > 0 {
			// Waiting for one congested client here would stall the shared
			// stdin pipe for everyone. Never drop a chunk and continue a
			// corrupted response: end only that stream on either queue limit.
			if cur.queued.Add(int64(len(msg.Data))) <= maxQueuedBytes {
				select {
				case cur.send <- msg.Data:
					continue
				default:
				}
			}
			cur.queued.Add(-int64(len(msg.Data)))
			cur.Close()
			continue
		}
		// One client: retain the original backpressure for large uploads.
		select {
		case cur.send <- msg.Data:
		case <-cur.done:
		case <-ctx.Done():
			return
		}
	}
	if s.Err() != nil || s.Bytes() != nil {
		b.mu.Lock()
		b.emit("error", "message", "Invalid input frame")
		b.mu.Unlock()
	}
}

func (ch *stream) writer(ctx context.Context) {
	defer ch.Close()
	tick := time.NewTicker(20 * time.Second)
	defer tick.Stop()
	for {
		var payload []byte
		select {
		case <-ctx.Done():
			return
		case <-ch.done:
			return
		case <-tick.C:
		case payload = <-ch.send:
		}
		if ch.SetWriteDeadline(time.Now().Add(30*time.Second)) != nil {
			return
		}
		if _, err := ch.Write(append(payload, '\n')); err != nil {
			return
		}
		if cap(ch.send) > 0 {
			ch.queued.Add(-int64(len(payload)))
		}
	}
}

// The tsnet socket, never the incoming JSON, identifies the peer. Neither
// another port from the same IP nor a second connection can replace a live one.
func (b *bridge) claim(ctx context.Context, conn net.Conn, peers ...netip.Addr) *stream {
	remote := conn.RemoteAddr()
	if remote == nil {
		conn.Close()
		return nil
	}
	addr, err := netip.ParseAddrPort(remote.String())
	peer := addr.Addr().Unmap()
	if err != nil || !peer.Is4() || !slices.Contains(peers, peer) {
		conn.Close()
		return nil
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if ctx.Err() != nil || len(b.active) >= maxPeers {
		conn.Close()
		return nil
	}
	for _, other := range b.active {
		if other.peer == peer {
			conn.Close()
			return nil
		}
	}
	var token [16]byte
	rand.Read(token[:])
	id := hex.EncodeToString(token[:])
	if b.active[id] != nil {
		conn.Close()
		return nil
	}
	if b.active == nil {
		b.active = make(map[string]*stream)
	}
	capacity := 0
	if len(peers) > 1 {
		capacity = maxQueuedFrames
	}
	ch := &stream{Conn: conn, id: id, peer: peer, send: make(chan []byte, capacity), done: make(chan struct{})}
	b.active[id] = ch
	b.emit("connected", "channel", id, "peer", peer.String())
	go ch.writer(ctx)
	go b.receive(ctx, ch)
	return ch
}

func (b *bridge) receive(ctx context.Context, ch *stream) {
	stop := context.AfterFunc(ctx, func() { ch.Close() })
	defer func() {
		stop()
		ch.Close()
		b.mu.Lock()
		defer b.mu.Unlock()
		delete(b.active, ch.id)
		b.emit("disconnected", "channel", ch.id)
		close(ch.done)
	}()
	prefix := []byte(`{"channel":"` + ch.id + `","data":`)
	s := lines(ch)
	for ch.SetReadDeadline(time.Now().Add(90*time.Second)) == nil && s.Scan() {
		if len(s.Bytes()) == 0 {
			continue
		} // keepalive
		raw := bytes.TrimSpace(s.Bytes())
		// JSON permits raw CR between tokens, but the shared Node readline
		// stream treats it as a new record. Reject it on this socket only.
		if bytes.IndexByte(raw, '\r') >= 0 || !object(raw) || len(raw)+len(prefix)+1 > limit {
			return
		}
		// Only a validated JSON object can enter data. Never relay an event verbatim.
		frame := append(append(prefix, raw...), '}')
		b.mu.Lock()
		b.write(frame)
		b.mu.Unlock()
	}
}

func run(ctx context.Context, b *bridge, c config, peers []netip.Addr) string {
	srv := &tsnet.Server{Dir: c.Dir, Hostname: "dsh-llm-" + c.Mode, UserLogf: b.login, Logf: func(string, ...any) {}}
	defer srv.Close()
	if _, err := srv.Up(ctx); err != nil {
		return "Tailscale startup failed"
	}
	ip, _ := srv.TailscaleIPs()
	if !validLocal(ip, peers) {
		return "Invalid local or peer IP"
	}
	b.mu.Lock()
	b.emit("ready", "ip", ip.String())
	b.mu.Unlock()
	if len(peers) == 0 {
		<-ctx.Done()
		return ""
	}
	if c.Mode == "gateway" {
		ln, err := srv.Listen("tcp4", netip.AddrPortFrom(ip, port).String())
		if err != nil {
			return "Tailnet listener failed"
		}
		defer ln.Close()
		stop := context.AfterFunc(ctx, func() { ln.Close() })
		defer stop()
		for {
			conn, err := ln.Accept()
			if err != nil {
				return "Tailnet accept failed"
			}
			b.claim(ctx, conn, peers...)
		}
	}
	// Server.Dial can fall back to the OS for an unknown peer. Use only tsnet's
	// userspace TCP stack, including while peers are absent from the network map.
	ns, ok := srv.Sys().Netstack.Get().(*netstack.Impl)
	if !ok {
		return "Tailnet stack unavailable"
	}
	peer := peers[0]
	dst := netip.AddrPortFrom(peer, port)
	for ctx.Err() == nil {
		attempt, cancel := context.WithTimeout(ctx, 10*time.Second)
		conn, err := ns.DialContextTCPWithBind(attempt, ip, dst)
		cancel()
		if err == nil {
			if ch := b.claim(ctx, conn, peer); ch != nil {
				select {
				case <-ctx.Done():
					return ""
				case <-ch.done:
				}
			}
		}
		select {
		case <-ctx.Done():
			return ""
		case <-time.After(3 * time.Second):
		}
	}
	return ""
}

func main() {
	log.SetOutput(io.Discard)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	b := &bridge{out: os.Stdout, cancel: cancel}
	s := lines(os.Stdin)
	if !s.Scan() {
		if s.Err() != nil {
			b.emit("error", "message", "Invalid configuration frame")
		}
		return
	}
	c, peers, ok := parse(s.Bytes())
	if !ok {
		b.emit("error", "message", "Invalid configuration")
		return
	}
	go b.input(ctx, s)
	if msg := run(ctx, b, c, peers); msg != "" && ctx.Err() == nil {
		b.mu.Lock()
		b.emit("error", "message", msg)
		b.mu.Unlock()
	}
}
