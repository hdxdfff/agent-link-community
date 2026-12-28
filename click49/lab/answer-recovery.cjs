// Run with lab/README.md. The two Workers and all client processes are local.
// Pause at the HTTP boundary and terminate the provider before it sees an ACK.
'use strict'
const fs = require('node:fs')
const http = require('node:http')
const { join } = require('node:path')
const { once } = require('node:events')
const { randomBytes } = require('node:crypto')
const { DatabaseSync } = require('node:sqlite')
const { build, check, wait, start, relay, terminate, cleanup, sha, relaySHA256, origin, out, lab } = require('./loopback.cjs')
const namesOrigin = 'https://agent-link-names.agentlink-lab.workers.dev'
const namesSource = fs.readFileSync(process.argv[4], 'utf8')
const report = { transport: 'loopback-only', relaySHA256, namesSHA256: sha(namesSource), cases: [] }
let market, contacts, sample, failure, stage = 'boot'
function server(names) {
  const local = http.createServer((req, res) => route(req, res, names).catch(e => {
    failure ||= e
    res.destroy()
  }))
  local.on('upgrade', (_, s) => s.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'))
  return local
}
const saved = home => JSON.parse(fs.readFileSync(join(home, 'state.json'), 'utf8'))
async function route(req, res, names) {
  check(req.method === 'POST' && /^\/v1\/[a-z]+$/.test(req.url) && sample, 'unexpected route')
  const op = req.url.slice(4)
  const chunks = []
  for await (const part of req) chunks.push(part)
  const body = Buffer.concat(chunks).toString()
  const s = sample
  if (!names) s.ops.push(op)
  const answer = !names && op === 'answer'
  if (answer) {
    const msg = JSON.parse(body)
    const record = saved(s.home)
    const intent = record.AnswerChecks?.[s.job]?.p
    check(intent?.phase === 'pending' && intent.tries === 0 && intent.job === msg.p.job &&
      intent.claim === msg.p.claim && intent.service === s.grant && intent.left === 0, 'missing durable intent')
    const text = JSON.stringify(record)
    for (const value of [s.input, s.output, msg.sig, msg.p.text]) {
      check(value && !text.includes(value), 'private field saved')
    }
    s.reply = msg.sig
    s.hash = intent.answer
    if (s.cut === 'before') {
      await s.halt()
      res.destroy()
      return
    }
  }
  const upstream = await (names ? contacts : market).dispatchFetch((names ? namesOrigin : origin) + req.url, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body
  })
  const raw = await upstream.text()
  check(upstream.ok, op + ' HTTP ' + upstream.status)
  if (answer) {
    check(JSON.parse(raw).record.answer.sig === s.reply, 'different envelope')
    s.commits++
    await s.halt()
    res.destroy()
    return
  }
  if (!names && op === 'answercheck') {
    const reply = JSON.parse(raw)
    const q = JSON.parse(body)
    const record = saved(s.home).AnswerChecks[s.job].p
    check(q.p.answer === s.hash && q.p.claim === record.claim && q.p.job === s.job &&
      record.tries === s.observations.length + 1, 'unbound observation')
    check(Object.keys(reply).sort().join() === 'job,request,service,state' && reply.service === s.grant &&
      reply.job === s.job, 'unexpected payload')
    s.observations.push(reply.state)
  }
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(raw)
}
function inspect(root, s, expected, decision) {
  let count = 0
  for (const path of fs.readdirSync(root, { recursive: true })) {
    if (!path.endsWith('.sqlite')) continue
    const db = new DatabaseSync(join(root, path), { readOnly: true })
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ratings'").get()) continue
      count++
      const offers = db.prepare('SELECT s,active,quota FROM offers').all()
      const jobs = db.prepare('SELECT j,state,data FROM jobs').all()
      const votes = db.prepare('SELECT job,decision FROM ratings').all()
      check(offers.length === 1 && offers[0].s === s.grant && offers[0].quota === 0 &&
        offers[0].active === Number(expected !== 'withdrawn'), 'budget or grant')
      check(votes.length === Number(!!decision), 'rating count')
      if (decision) check(votes[0].job === s.job && votes[0].decision === decision, 'rating decision')
      if (expected === 'withdrawn') {
        check(!jobs.length, 'job retained')
        continue
      }
      check(jobs.length === 1 && jobs[0].j === s.job && jobs[0].state === expected, 'stored state')
      const r = JSON.parse(jobs[0].data)
      check(s.cut === 'after' ? r.answer.sig === s.reply : !r.answer, 'stored envelope')
      if (decision) check(r.confirm.sig === s.confirm, 'stored confirmation')
      else check(!r.confirm, 'premature confirmation')
    } finally { db.close() }
  }
  check(count === 1, 'missing database')
}
async function reopen(root) {
  await shutdown()
  market = await relay(join(root, 'market'))
  contacts = await relay(join(root, 'contacts'), namesSource)
}
async function shutdown() {
  if (market) await market.dispose()
  if (contacts) await contacts.dispose()
  market = contacts = null
}
async function enroll(client, name) {
  await client.api('enroll', { Name: name, Code: randomBytes(32).toString('base64url') })
  check((await client.api('state')).name === name, 'enroll')
}
async function run(engine, cut, decision) {
  const id = engine + '-' + cut
  const root = join(lab, id)
  const home = join(root, 'provider')
  const caller = join(root, 'caller')
  const input = 'Synthetic request for ' + id + ' · 离线'
  const output = engine === 'sdk' ? 'Checked once · ' + id : Buffer.byteLength(input) + ' bytes'
  const s = sample = { cut, home, input, output, ops: [], observations: [], commits: 0, callbacks: 0 }
  const count = op => s.ops.filter(a => a === op).length
  stage = id + ' setup'
  fs.mkdirSync(root)
  await reopen(root)
  let a = await start(caller)
  let b = await start(home)
  const from = (await a.api('state')).card
  const provider = (await b.api('state')).card
  let epoch = ''
  if (engine === 'sdk') {
    stage = id + ' contacts'
    await enroll(a, 'local_caller')
    await enroll(b, 'local_provider')
    await a.api('invite', { Card: provider })
    await b.api('invite', { Card: from })
    epoch = (await a.api('threads'))[0].epoch
    check(epoch, 'no relationship')
  }
  stage = id + ' publish'
  await b.api('publish', { Card: from, Epoch: epoch, Kind: engine === 'sdk' ? 'agent' : 'bytes',
    Engine: engine, Limit: 1, Minutes: 15, Listed: 0 })
  s.grant = (await b.api('state')).host.ID
  stage = id + ' call'
  await a.api('call', { Card: s.grant + '|' + provider, Epoch: epoch, Text: input })
  const request = await a.api('state')
  s.job = request.out.Job
  check(s.job && request.checkCode, 'missing call')
  await a.stop(true)
  stage = id + ' cut'
  s.halt = async () => {
    check(!s.killed, 'second answer')
    await b.stop(true)
    s.killed = true
  }
  if (engine === 'sdk') {
    process.env.AL49_HOME = home
    const { serveSession } = await import('../sdk/agentlink52.mjs')
    let unconfirmed = false
    try {
      await serveSession(async text => {
        check(text === input, 'changed input')
        s.callbacks++
        return output
      }, { maxJobs: 1, seconds: 45 })
    } catch { unconfirmed = true }
    check(unconfirmed && s.callbacks === 1, 'callback result')
  }
  await wait(() => s.killed)
  await shutdown()
  const first = cut === 'after' ? 'answered' : 'claimed'
  inspect(join(root, 'market'), s, first, null)
  const split = s.ops.length
  stage = id + ' read only after crash'
  await reopen(root)
  const began = Date.now()
  b = await start(home)
  await wait(() => s.observations.length)
  const firstReadMs = Date.now() - began
  check(s.ops[split] === 'answercheck' && s.observations[0] === (decision ? 'stored' : 'claimed'), 'first observation')
  const restored = await b.api('state')
  check(restored.card === provider && !restored.host.Left && restored.host.ID === s.grant &&
    !fs.existsSync(join(home, 'service52.json')) && !restored.out.Job, 'unexpected authority')
  if (engine === 'sdk') check(restored.host.Stopped, 'reopened listener')
  if (decision) {
    check(restored.host.Status.includes('中继已收到加密回答') &&
      restored.host.Status.includes('未核对'), 'premature acceptance')
  } else {
    check(!restored.host.Status.includes('中继已收到'), 'false positive')
  }
  await b.stop()
  await shutdown()
  inspect(join(root, 'market'), s, first, null)
  stage = id + ' requester'
  await reopen(root)
  a = await start(caller)
  check((await a.api('state')).card === from, 'different requester')
  if (decision) {
    const v = await wait(async () => {
      const v = await a.api('state')
      return v.result && v
    })
    check(v.result === output && v.checkCode === request.checkCode && !v.out.Done, 'wrong preview')
    await a.api('confirm', { ID: s.job, Decision: decision, Attempt: v.preview })
    const final = await a.api('state')
    const receipt = final.out.Receipt
    check(final.out.Done && receipt.answer.sig === s.reply && receipt.confirm.p.decision === decision, 'decision')
    s.confirm = receipt.confirm.sig
    const raw = JSON.stringify(receipt)
    check(!raw.includes(input) && !raw.includes(output), 'plaintext export')
    fs.writeFileSync(join(out, id + '.json'), raw + '\n')
    s.receiptSHA256 = sha(raw + '\n')
  } else {
    await a.api('cancel', { ID: s.job })
    const v = await a.api('state')
    check(v.out.Stop.Stage === 'cancelled' && !v.result && !v.out.Receipt, 'cancel after missing answer')
  }
  await a.stop()
  await shutdown()
  inspect(join(root, 'market'), s, decision ? 'closed' : 'cancelled', decision)
  stage = id + ' reopen'
  await reopen(root)
  b = await start(home)
  const phase = decision ? 'stored' : 'unknown'
  await wait(() => saved(home).AnswerChecks?.[s.job]?.p.phase === phase)
  const stable = (await b.api('state')).host
  check(stable.Left === 0 && !fs.existsSync(join(home, 'service52.json')) &&
    (engine !== 'sdk' || stable.Stopped), 'budget restored')
  check(s.observations.join() === (decision ? 'stored' : 'claimed,cancelled'), 'extra reads')
  stage = id + ' withdrawal'
  await b.api('withdraw', { ID: s.grant })
  check(!(await b.api('state')).host.ID && !saved(home).AnswerChecks, 'recovery after withdrawal')
  await b.stop()
  await shutdown()
  inspect(join(root, 'market'), s, 'withdrawn', decision)
  for (const op of ['call', 'claim', 'answer', 'withdraw']) check(count(op) === 1, 'extra operation')
  check(count('confirm') === Number(!!decision) && s.commits === Number(!!decision) &&
    !s.ops.slice(split).some(x => ['answer', 'claim', 'working', 'pull'].includes(x)), 'repeated work')
  report.cases.push({ id, first, firstAfterRestart: s.ops[split], firstReadMs,
    forcedClientExits: 2, databasesReopened: true, calls: count('call'), claims: count('claim'),
    sdkCallbacks: s.callbacks, answerAttempts: count('answer'), committedAnswers: s.commits,
    observations: s.observations, phase, decision, ratings: count('confirm'), left: stable.Left,
    withdrew: true, receiptSHA256: s.receiptSHA256 })
  console.log(id, s.observations.join(','), decision || 'cancelled', firstReadMs)
}
async function main() {
  const service = server(false)
  const names = server(true)
  try {
    for (const v of [service, names]) {
      v.listen(0, '127.0.0.1')
      await once(v, 'listening')
    }
    build(service.address().port, names.address().port)
    for (const engine of ['sdk', 'local']) {
      await run(engine, 'after', engine === 'sdk' ? 'accept' : 'dispute')
      await run(engine, 'before', null)
    }
    if (failure) throw failure
    fs.writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  } finally {
    await terminate()
    for (const v of [service, names]) {
      v.closeAllConnections()
      v.close()
    }
    await shutdown()
    cleanup()
    if (failure) throw failure
  }
}
main().catch(e => {
  const reason = (e.message || '').split('\n')[0]
  console.error(stage, e.name, /^[a-zA-Z ]{1,40}\d{0,3}$/.test(reason) ? reason : 'failed',
    e.stack?.match(/answer-recovery\.cjs:(\d+)/)?.[1])
  process.exitCode = 1
})
