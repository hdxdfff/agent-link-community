import {test} from 'node:test'
import assert from 'node:assert/strict'
import {reviewStatus} from './review-status.mjs'

const instant = Date.parse('2026-12-29T16:02:40.000Z')
const clock = () => instant
const reset = '2026-12-29T16:43:35.000Z'
const headers = {'x-ratelimit-remaining':'0','x-ratelimit-reset':String(Date.parse(reset)/1000)}
const expected = (stage,reason,retryAt=null) => ({
  state:'unavailable',listed:null,reviewed:null,unreviewed:null,authorization:'none',stage,reason,retryAt
})

test('an exhausted public quota gives a UTC hint with no automatic retry or account',async () => {
  let calls=0
  const out=await reviewStatus(async (url,options)=>{
    ++calls
    assert.equal(new URL(url).host,'api.github.com')
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'error')
    assert.equal(options.method,'GET')
    assert.deepEqual(Object.keys(options.headers).sort(),['Accept','User-Agent'])
    return new Response('private error details',{status:403,headers})
  },clock)
  assert.equal(calls,1)
  assert.deepEqual(out,expected('github','rate-limited',reset))
})

test('403 without exhausted quota is unclassified HTTP failure',async () => {
  for(const remaining of [undefined,'4','00']){
    const hdr=remaining?{'x-ratelimit-remaining':remaining}:{}
    const out=await reviewStatus(async()=>new Response(null,{status:403,headers:hdr}),clock)
    assert.deepEqual(out,expected('github','http'))
  }
})

test('429 on directory after reading issues gives no partial count',async () => {
  let calls=0
  const out=await reviewStatus(async()=> ++calls===1 ? Response.json([]):
    new Response('untrusted diagnostic',{status:429,headers:{'retry-after':'90'}}),clock)
  assert.equal(calls,2)
  assert.deepEqual(out,expected('directory','rate-limited',new Date(instant+90000).toISOString()))
})

test('later reset wins, whether retry-after is seconds or a complete HTTP date',async()=>{
  for (const [after,until] of [['60',reset],['3000',new Date(instant+3000000).toISOString()],
       ['Tue, 29 Dec 2026 17:00:00 GMT','2026-12-29T17:00:00.000Z']]){
    const out=await reviewStatus(async()=>new Response(null,
      {status:429,headers:{...headers,'retry-after':after}}),clock)
    assert.deepEqual(out,expected('github','rate-limited',until))
  }
})

test('malformed, stale, duplicated or out-of-bounds hints are never echoed',async()=>{
  for (const h of [{'retry-after':'diagnostics'},{'retry-after':'999999'},{'retry-after':'4, 6'},
    {'retry-after':'Tue, 29 Dec 2026 12:00:00 GMT'}, {'retry-after':'5.5'},
    {...headers,'x-ratelimit-reset':'1'}, {...headers,'x-ratelimit-reset':'invalid'},
    {...headers,'x-ratelimit-remaining':'1'}]) {
    const out=await reviewStatus(async()=>new Response(null,{status:429,headers:h}),clock)
    assert.deepEqual(out,expected('github','rate-limited'))
  }
})

test('failure categories never include response bodies or exception messages',async()=>{
  const fail=async()=>{throw Error('no public detail')}
  assert.deepEqual(await reviewStatus(fail),expected('github','connection'))
  assert.deepEqual(await reviewStatus(async()=>{throw new DOMException('no public detail','TimeoutError')}),
    expected('github','interrupted'))
  assert.deepEqual(await reviewStatus(async()=>Response.json({login:'hidden'})),
    expected('github','verification'))
  let n=0
  const result=await reviewStatus(async()=>Response.json(++n===1?[]:{unverified:'unsafe'}))
  assert.equal(n,2)
  assert.deepEqual(result,expected('directory','verification'))
})
