// Offline records only. This report never supplies a current head count or contact permission.
import {must, now} from '../federation/wire.mjs'
import {verifyObservation} from './freshness.mjs'

const categories = ['issues', 'schedule', 'workflow_dispatch', 'legacy']
const immutable = ['snapshot','accepted','source','previous','scheduled','revision','run','partial']
const stable = p => JSON.stringify(immutable.map(k => p[k]))
const payload = p => JSON.stringify(Object.keys(p).sort().map(k => [k,p[k]]))

export function directoryHistory(records, {at = now(), key} = {}) {
  must(Number.isSafeInteger(at) && at > 0 && Array.isArray(records) && records.length > 0 && records.length <= 512)
  const unique = new Map()
  for (const record of records) {
    const p = record.p
    // Verify the issuer and signed issue time even for a duplicate. Never refresh a stale count.
    const result = verifyObservation(record, {key, at:p.at})
    must(p.at <= at + 20)
    if (unique.has(p.at)) must(payload(unique.get(p.at).p) === payload(p))
    else unique.set(p.at, {p,result})
  }
  const ordered = [...unique.values()].sort((a,b) => a.p.at - b.p.at)
  const sources = Object.fromEntries(categories.map(k => [k,0]))
  const states = {}
  let snapshots = 0, repeated = 0, linked = 0, missing = 0, absent = 0, linkedGapSeconds = 0
  const gaps = [], unlinked = []
  let prior, lastVisible
  for (const {p,result} of ordered) {
    const status = result.status
    states[status] = (states[status] ?? 0) + 1
    if (!p.snapshot) {
      absent++
      continue
    }
    if (prior && p.snapshot === prior.snapshot) {
      must(stable(p) === stable(prior))
      if (lastVisible && result.listed !== null) {
        // A fixed snapshot can lose a listing/review as the corresponding deadline passes.
        must(p.listed <= lastVisible.listed && p.verified <= lastVisible.verified)
        if (p.at < lastVisible.validUntil) {
          must(p.listed === lastVisible.listed && p.verified === lastVisible.verified &&
               p.validUntil === lastVisible.validUntil)
        }
      }
      repeated++
    } else {
      must(categories.includes(p.source))
      sources[p.source]++
      snapshots++
      if (prior) {
        must(p.snapshot > prior.snapshot && p.previous >= prior.snapshot &&
             p.accepted >= prior.accepted && p.scheduled >= prior.scheduled)
      }
      if (p.previous && p.previous === prior?.snapshot) {
        if (p.source !== 'schedule') must(p.scheduled === prior.scheduled)
        linked++
        const gap = result.previousWindowGapSeconds
        must(Number.isSafeInteger(gap) && gap >= 0)
        if (gap) gaps.push({previous:p.previous, accepted:p.accepted, seconds:gap})
        linkedGapSeconds += gap
      } else if (p.previous) {
        missing++
        unlinked.push({snapshot:p.snapshot, missingPredecessor:p.previous})
      }
      lastVisible = null
    }
    if (result.listed !== null) lastVisible = p
    prior = p
  }
  return {
    input:'signed-directory-history', historicalOnly:true, firstObservedAt:ordered[0].p.at,
    lastObservedAt:ordered.at(-1).p.at, files:records.length, duplicateFiles:records.length-unique.size,
    observations:unique.size, observationsWithoutSnapshot:absent, distinctSnapshots:snapshots,
    repeatObservations:repeated, sources, statesAtObservation:states,
    linkedTransitions:linked, missingPredecessors:missing, unlinked,
    linkedRefreshGapSeconds:linkedGapSeconds, gaps, continuousAvailabilityVerified:false,
    currentListed:null, currentReviewed:null, authorization:'none'
  }
}
