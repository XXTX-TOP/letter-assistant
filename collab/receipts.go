package main

// Keep pointers immutable. Omission denotes an older peer, while an explicit
// zero denotes a capable editor that has not yet confirmed its view.
func appliedVersion(rev uint64) *uint64 { return &rev }

func (s *session) localApplied() uint64 {
	if s.noNetwork || !s.editorReady || s.confirmed == nil || len(s.views) != 1 ||
		!same(s.views[0].draft, s.confirmed) || !same(s.working, s.confirmed) ||
		s.inFlight != nil || len(s.conflicts) != 0 {
		return 0
	}
	if s.me.Host {
		if len(s.confirmed.attach.order) != len(s.assets) {
			return 0
		}
	} else if p := s.activeHost(); p == nil || p.requested != "" {
		return 0
	}
	return s.rev
}

func (s *session) localPresence() person {
	a := s.me
	a.Applied = appliedVersion(s.localApplied())
	if s.noNetwork || !s.me.Host && s.activeHost() == nil {
		a.Field = ""
	}
	return a
}

// Do not wait for the host's next presence broadcast to clear a stale local
// receipt. Preserve the real focus separately for replay once ready.
func (s *session) statusPeople() (person, []person) {
	self := s.localPresence()
	if s.noNetwork || len(s.people) == 0 || !s.me.Host && s.activeHost() == nil {
		return self, []person{self}
	}
	people := append([]person(nil), s.people...)
	for i, a := range people {
		if a.ID == self.ID {
			people[i] = self
		}
	}
	return self, people
}

// Called once per actor tick. Collapse bursts, skip duplicates, and withdraw
// a previously announced receipt if the editor now has divergent local text.
func (s *session) updateReceipt() {
	if s.me.Host {
		if len(s.people) > 1 && (s.people[0].Applied == nil || *s.people[0].Applied != s.localApplied()) {
			s.dirtyPresence = true
		}
		return
	}
	p := s.activeHost()
	if p == nil || !p.receipts {
		return
	}
	rev := s.localApplied()
	if rev == p.applied {
		return
	}
	if p.send(packet{Type: "applied", Base: s.rev, Rev: rev, Hash: s.confirmed.hash}) == nil {
		p.applied = rev
	}
}

// Only the authenticated link supplies the actor. A delayed receipt can
// cross a newer change on the opposite stream. Never advance it by inference.
func (s *session) acceptReceipt(p *link, m packet) error {
	if !p.receipts || m.Actor != nil || m.People != nil || m.Base == 0 ||
		m.Base > s.rev || m.Rev != 0 && m.Rev != m.Base || !validHex(m.Hash, 64) {
		return errProtocol
	}
	if m.Base < s.rev {
		return nil
	}
	if m.Hash != s.confirmed.hash {
		return errProtocol
	}
	if p.applied != m.Rev {
		p.applied = m.Rev
		s.dirtyPresence = true
	}
	return nil
}
