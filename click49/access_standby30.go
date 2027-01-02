package main

import (
	"context"
	"errors"
	"net"
	"time"
)

const backup30 = "wss://agent-link-access-backup.agentlink-lab.workers.dev/v1/link"

var transportDown30 = errors.New("relay dial unavailable")

// A fixed alternate, only before an authenticated channel exists. In particular
// neither peer denials nor SSH failures cause a second operation.
type dial30 func(context.Context, string, func(bool)) (net.Conn, error)

func client30(ctx context.Context, url string, dial dial30) (net.Conn, error) {
	c, e := dial(ctx, url, nil)
	if e == transportDown30 && url == accessEndpoint && ctx.Err() == nil {
		c, e = dial(ctx, backup30, nil)
	}
	if e == transportDown30 {
		e = errRemoteOffline
	}
	return c, e
}

type held30 struct {
	net.Conn
	release context.CancelFunc
}

func (c *held30) Close() error { defer c.release(); return c.Conn.Close() }

// Independent listeners keep a reachable room during a single relay outage.
// One actor owns readiness and selects at most one socket per grant. Join the
// losing listener before returning, including a simultaneous second start.
func wait30(ctx context.Context, ready func(bool), dial dial30) (net.Conn, error) {
	type event struct {
		side     int
		up, done bool
		c        net.Conn
	}
	events := make(chan event)
	var stop [2]context.CancelFunc
	var live [2]bool
	for i, url := range []string{accessEndpoint, backup30} {
		sub, cancel := context.WithCancel(ctx)
		stop[i] = cancel
		go func() {
			delay := time.Second
			var c net.Conn
			for sub.Err() == nil {
				var err error
				c, err = dial(sub, url, func(v bool) {
					events <- event{side: i, up: v}
					if v {
						delay = time.Second
					}
				})
				if err == nil || err != errRemoteOffline && err != transportDown30 {
					break
				}
				select {
				case <-sub.Done():
				case <-time.After(delay):
				}
				delay = min(delay*2, 30*time.Second)
			}
			events <- event{side: i, done: true, c: c}
		}()
	}
	var winner net.Conn
	for pending := 2; pending > 0; {
		e := <-events
		live[e.side] = e.up
		ready(winner == nil && (live[0] || live[1]))
		if !e.done {
			continue
		}
		pending--
		if e.c != nil && winner == nil && ctx.Err() == nil {
			winner = &held30{e.c, stop[e.side]}
			stop[1-e.side]()
			ready(false)
		} else {
			stop[e.side]()
			if e.c != nil {
				e.c.Close()
			}
		}
	}
	if winner == nil {
		return nil, errRemoteOffline
	}
	return winner, nil
}
