package main

import (
	"maps"
	"slices"
)

// Only the relay's current 100 messages per relationship can contribute
// to unread counts. Sequences are global and sparse, not a per-chat offset.
type readWindow struct {
	Prior int64 `json:",omitempty"` // watermark from pre-5.2.3 state only
	Seqs  []int64
}

const maxSequence int64 = 1<<53 - 1

func (a *App) locallyShown(epoch string, seq int64) bool {
	w, ok := a.Views[epoch]
	if !ok {
		return seq <= a.Read[epoch]
	}
	if seq <= w.Prior {
		return true
	}
	_, found := slices.BinarySearch(w.Seqs, seq)
	return found
}

// Keep Read for old clients. Never infer that earlier messages have been
// displayed from its new value. New clients use the exact set in Views.
func (a *App) markShown(epoch string, seqs []int64) error {
	oldReads, oldViews := a.Read, a.Views
	w, ok := oldViews[epoch]
	if !ok {
		w.Prior = oldReads[epoch]
	}
	next := slices.Clone(w.Seqs)
	for _, seq := range seqs {
		if seq > w.Prior {
			next = append(next, seq)
		}
	}
	slices.Sort(next)
	next = slices.Compact(next)
	if len(next) > 100 {
		next = next[len(next)-100:]
	}
	if slices.Equal(next, w.Seqs) {
		return nil
	}
	w.Seqs = next
	a.Read = maps.Clone(oldReads)
	if a.Read == nil {
		a.Read = map[string]int64{}
	}
	a.Views = maps.Clone(oldViews)
	if a.Views == nil {
		a.Views = map[string]readWindow{}
	}
	a.Read[epoch] = next[len(next)-1]
	a.Views[epoch] = w
	if len(a.Read) > 128 {
		var oldest string
		for k, n := range a.Read {
			if oldest == "" || n < a.Read[oldest] {
				oldest = k
			}
		}
		delete(a.Read, oldest)
		delete(a.Views, oldest)
	}
	if err := a.save(); err != nil {
		a.Read, a.Views = oldReads, oldViews
		return err
	}
	if a.liveFeed != nil {
		a.liveFeed.update("seen")
	}
	return nil
}
