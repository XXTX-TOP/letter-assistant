package main

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/XXTX-TOP/letter-assistant/collab/internal/direct"
)

// An invitation is a private exchange with one participant. Every new
// participant or long-disconnected peer gets fresh ICE/DTLS parameters.
// The editor, revision graph and authenticated protocol stay the same.
type exchange struct {
	cancel     context.CancelFunc
	answer     chan direct.Ticket
	step, code string
}
type progress struct {
	owner      *exchange
	step, code string
	peer       *link
	err        error
}

func (s *session) startNetwork() error {
	if !s.internet {
		return s.connectNetwork(primaryNetworks(s.overlay))
	}
	// A guest waiting for an invitation does not even contact STUN.
	if s.me.Host {
		return s.newOffer()
	}
	return nil
}

func (s *session) newOffer() error {
	if !s.internet || !s.me.Host {
		return errors.New("请向发起人索取新的直连邀请。")
	}
	if len(s.links) >= maxPeople-1 {
		return errors.New("这个文稿已达在线人数上限。")
	}
	for _, p := range s.links {
		if !p.active.Load() {
			return errors.New("请先完成上一次邀请的双方确认。")
		}
	}
	if x := s.exchange; x != nil {
		if x.step != "offer" {
			return errors.New("正在建立直连，请稍候。")
		}
		x.cancel()
	}
	s.launchExchange("", direct.Ticket{})
	return nil
}

func (s *session) internetCode(code string) error {
	code = strings.TrimSpace(code)
	if strings.HasPrefix(code, "LA2-") {
		return errors.New("这是局域网或已有 Tailscale 的邀请。请核对双方的连接方式。")
	}
	if s.me.Host {
		x := s.exchange
		if x == nil || x.step != "offer" {
			return errors.New("请先生成本次直连邀请。")
		}
		reply, err := direct.Parse(code, x.code, time.Now())
		if err != nil {
			return err
		}
		if reply.Room() != s.room || reply.Pin() == tag(s.room, s.device.id) {
			return direct.ErrMismatch
		}
		x.step, x.code = "checking", ""
		x.answer <- reply
		s.notified = true
		return nil
	}
	resume := s.mode == "guest" && s.confirmed != nil && s.lookingFor != ""
	if s.exchange != nil || len(s.links) != 0 || (!resume && s.mode != "browse") {
		return errors.New("已有连接在处理，请先完成核对或退出协作。")
	}
	offer, err := direct.Parse(code, "", time.Now())
	if err != nil {
		return err
	}
	if offer.Pin() == tag(offer.Room(), s.device.id) {
		return errors.New("请在另一台电脑上加入。")
	}
	key := offer.Room() + "." + offer.Pin()
	if resume && key != s.lookingFor {
		return errors.New("邀请与当前文稿不匹配，已保留本机修改。")
	}
	s.room, s.lookingFor, s.mode, s.dialing = offer.Room(), key, "guest", true
	s.launchExchange(code, offer)
	return nil
}

func (s *session) launchExchange(code string, peer direct.Ticket) {
	ctx, cancel := context.WithCancel(s.ctx)
	x := &exchange{cancel: cancel, answer: make(chan direct.Ticket, 1), step: "gathering"}
	s.exchange = x
	s.notified = true
	// Capture immutable values. The session actor alone owns the document,
	// editor state, approval list and events sent back to the UI.
	go x.run(ctx, s.internetEvents, s.room, s.me, s.device, code, peer)
}

func (x *exchange) run(ctx context.Context, out chan<- progress, room string, me person, dev *identity, offer string, peer direct.Ticket) {
	send := func(m progress) bool {
		m.owner = x
		select {
		case out <- m:
			return true
		case <-ctx.Done():
			return false
		}
	}
	setup, done := context.WithTimeout(ctx, 8*time.Second)
	e, err := direct.Open(setup)
	done()
	if err != nil {
		send(progress{err: direct.ErrAddress})
		return
	}
	transferred := false
	defer func() {
		if !transferred {
			e.Close()
		}
	}()
	code, err := e.Code(room, tag(room, dev.id), offer, time.Now())
	if err != nil {
		send(progress{err: err})
		return
	}
	if me.Host {
		if !send(progress{step: "offer", code: code}) {
			return
		}
		timer := time.NewTimer(direct.Lifetime)
		defer timer.Stop()
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			send(progress{err: direct.ErrExpired})
			return
		case peer = <-x.answer:
		}
	} else if !send(progress{step: "reply", code: code}) {
		return
	}
	// Bound the exchange, but do not attach the invitation expiration to a
	// live document. Connection lifetime ends with this link or the editor.
	dial, cancelDial := context.WithCancel(ctx)
	alarm := time.AfterFunc(min(time.Until(peer.Deadline()), direct.ConnectLimit), cancelDial)
	raw, err := e.Connect(dial, peer)
	var p *link
	if err == nil {
		p, err = establish(dial, raw, dev, room, peer.Pin(), me.Name, me.Host)
	}
	if !alarm.Stop() || err != nil || dial.Err() != nil {
		cancelDial()
		if !errors.Is(err, errDraftProtocol) && !errors.Is(err, errPeerChanged) && !errors.Is(err, errPeerCertificate) {
			err = direct.ErrConnect
		}
		send(progress{err: err})
		return
	}
	p.release = func() { cancelDial(); x.cancel() }
	if send(progress{peer: p}) {
		transferred = true
	} else {
		p.close()
	}
}

func (s *session) internetProgress(m progress) {
	if s.exchange == nil || m.owner != s.exchange {
		if m.peer != nil {
			m.peer.close()
		}
		return
	}
	if m.step != "" {
		s.exchange.step, s.exchange.code = m.step, m.code
		s.status()
		return
	}
	x := s.exchange
	s.exchange = nil
	if m.peer != nil {
		s.admit(connected{peer: m.peer, room: s.room})
		if s.links[m.peer.id] != m.peer {
			s.warn(errors.New("对方无法加入，请核对本房间的参与者和邀请。"))
			s.status()
		}
		return
	}
	x.cancel()
	if !s.me.Host {
		s.dialing = false
		if s.confirmed == nil {
			s.mode, s.room, s.lookingFor = "browse", "", ""
		}
	}
	s.warn(m.err)
	s.status()
}
