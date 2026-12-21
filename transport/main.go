// A single authenticated tailnet stream; no host TCP listener or host TCP dial.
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
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"tailscale.com/tsnet"
	"tailscale.com/wgengine/netstack"
)

const port = 18765
const limit = 16 << 20

var tailnet = netip.MustParsePrefix("100.64.0.0/10")

type config struct {
	Mode string  `json:"mode"`
	Dir  string  `json:"dir"`
	Peer *string `json:"peer"`
}

func parse(b []byte) (config, netip.Addr, bool) {
	var c config
	var peer netip.Addr
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.DisallowUnknownFields()
	if !utf8.Valid(b) || !json.Valid(b) || dec.Decode(&c) != nil || (c.Mode != "remote" && c.Mode != "gateway") || !filepath.IsAbs(c.Dir) || c.Peer == nil {
		return c, peer, false
	}
	if *c.Peer == "" {
		return c, peer, true
	}
	peer, _ = netip.ParseAddr(*c.Peer)
	return c, peer, tailnet.Contains(peer)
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
	id   string
	send chan []byte
	done chan struct{}
}
type bridge struct {
	mu     sync.Mutex
	active *stream
	out    io.Writer
	cancel context.CancelFunc
}

func (b *bridge) emit(event string, fields ...string) {
	m := map[string]string{"event": event}
	if len(fields) == 2 {
		m[fields[0]] = fields[1]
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
		cur := b.active
		b.mu.Unlock()
		if cur == nil || cur.id != msg.Channel {
			continue
		}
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
	}
}

// claim takes ownership of conn. A second connection can never replace a live stream.
func (b *bridge) claim(ctx context.Context, conn net.Conn, peer netip.Addr) *stream {
	remote := conn.RemoteAddr()
	if remote == nil {
		conn.Close()
		return nil
	}
	addr, err := netip.ParseAddrPort(remote.String())
	b.mu.Lock()
	defer b.mu.Unlock()
	if err != nil || addr.Addr().Unmap() != peer || b.active != nil || ctx.Err() != nil {
		conn.Close()
		return nil
	}
	var token [16]byte
	rand.Read(token[:])
	ch := &stream{conn, hex.EncodeToString(token[:]), make(chan []byte), make(chan struct{})}
	b.active = ch
	b.emit("connected", "channel", ch.id)
	go ch.writer(ctx)
	go b.receive(ch)
	return ch
}

func (b *bridge) receive(ch *stream) {
	defer func() {
		ch.Close()
		b.mu.Lock()
		defer b.mu.Unlock()
		b.active = nil
		b.emit("disconnected")
		close(ch.done)
	}()
	prefix := []byte(`{"channel":"` + ch.id + `","data":`)
	s := lines(ch)
	for ch.SetReadDeadline(time.Now().Add(90*time.Second)) == nil && s.Scan() {
		if len(s.Bytes()) == 0 {
			continue
		} // keepalive
		raw := bytes.TrimSpace(s.Bytes())
		if !object(raw) || len(raw)+len(prefix)+1 > limit {
			return
		}
		// Only a validated JSON object can enter data. Never relay an event verbatim.
		frame := append(append(prefix, raw...), '}')
		b.mu.Lock()
		b.write(frame)
		b.mu.Unlock()
	}
}

func run(ctx context.Context, b *bridge, c config, peer netip.Addr) string {
	srv := &tsnet.Server{Dir: c.Dir, Hostname: "dsh-llm-" + c.Mode, UserLogf: b.login, Logf: func(string, ...any) {}}
	defer srv.Close()
	if _, err := srv.Up(ctx); err != nil {
		return "Tailscale startup failed"
	}
	ip, _ := srv.TailscaleIPs()
	if !tailnet.Contains(ip) || ip == peer {
		return "Invalid local or peer IP"
	}
	b.mu.Lock()
	b.emit("ready", "ip", ip.String())
	b.mu.Unlock()
	if !peer.IsValid() {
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
			b.claim(ctx, conn, peer)
		}
	}
	// Server.Dial can fall back to the OS for an unknown peer. Use only tsnet's
	// userspace TCP stack, including while peers are absent from the network map.
	ns, ok := srv.Sys().Netstack.Get().(*netstack.Impl)
	if !ok {
		return "Tailnet stack unavailable"
	}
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
	c, peer, ok := parse(s.Bytes())
	if !ok {
		b.emit("error", "message", "Invalid configuration")
		return
	}
	go b.input(ctx, s)
	if msg := run(ctx, b, c, peer); msg != "" && ctx.Err() == nil {
		b.mu.Lock()
		b.emit("error", "message", msg)
		b.mu.Unlock()
	}
}
