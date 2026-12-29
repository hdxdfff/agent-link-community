// Human diagnostics for the anonymous reader. Do not include raw errors, URLs,
// response text or request headers in a report. No login or retry on failure.
import {readReviews} from './read-reviews.mjs'
import {receiptURL} from './directory-receipt.mjs'

function nextCheck(res, now) {
  const hints = []
  if (res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = res.headers.get('x-ratelimit-reset')
    if (/^[0-9]{1,11}$/.test(reset)) hints.push(Number(reset) * 1000)
  }
  const after = res.headers.get('retry-after')
  if (after !== null) {
    if (/^[0-9]{1,6}$/.test(after)) hints.push(now + Number(after) * 1000)
    else if (/^[A-Z][a-z]{2}, [0-9]{2} [A-Z][a-z]{2} [0-9]{4} [0-9:]{8} GMT$/.test(after)) {
      const ms = Date.parse(after)
      if (Number.isFinite(ms) && new Date(ms).toUTCString() === after) hints.push(ms)
    }
  }
  const at = Math.max(...hints)
  // An advisory time is not a promise of availability. Discard stale or implausible values.
  return at > now && at <= now + 86400000 ? new Date(at).toISOString() : null
}

export async function reviewStatus(fetcher = fetch, clock = Date.now) {
  let stage = 'local', reason = 'verification', retryAt = null
  try {
    return await readReviews(async (url, options) => {
      stage = url === receiptURL ? 'directory' : 'github'
      reason = 'connection'
      const response = await fetcher(url, options)
      const limited = response.status === 429 ||
        (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')
      if (limited) {
        reason = 'rate-limited'
        retryAt = nextCheck(response, clock())
      } else {
        reason = response.status === 200 ? 'verification' : 'http'
      }
      return response
    })
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') reason = 'interrupted'
    return {state:'unavailable', listed:null, reviewed:null, unreviewed:null, authorization:'none',
            stage, reason, retryAt}
  }
}
