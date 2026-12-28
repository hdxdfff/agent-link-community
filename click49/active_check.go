package main

import (
	"context"
	"time"
)

// A background observation is useful while a handler is idle. A handler
// choosing whether to begin another step needs a new decision. Keep the app
// lock for the same grant/slot and make the final read against the claim,
// after any directory latency. A positive reply is not a future lease.
func (a *App) localCheckpoint(j *localJob) error {
	w := a.watchJob(j.job, j.claim)
	ctx, cancel := context.WithDeadline(context.Background(), time.Unix(min(j.until, w.until), 0))
	defer cancel()
	if err := w.contact(ctx); err != nil {
		if err != errAccount && err != errFriend {
			err = errWorkUnclear
		}
		return a.endJob(w, nil, err)
	}
	if ctx.Err() != nil || timestamp() >= j.until {
		return a.endJob(w, nil, errWorkUnclear)
	}
	if stop, err := w.permission(ctx, false); err != nil {
		return a.endJob(w, stop, err)
	}
	at := timestamp()
	if ctx.Err() != nil || at >= j.until || at >= w.until || j.checked > at+1 {
		return a.endJob(w, nil, errWorkUnclear)
	}
	j.checked = at
	return nil
}
