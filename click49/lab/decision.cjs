// Requester decision recovery with the desktop client and real relay code.
'use strict'
const fs = require('node:fs')
const { join } = require('node:path')
const http = require('node:http')
const { once } = require('node:events')
const { DatabaseSync } = require('node:sqlite')
const { chromium } = require('playwright')
const { build, check, wait, start, relay, terminate, cleanup, sha, relaySHA256, origin, out, lab } = require('./loopback.cjs')
const report = { transport: 'loopback-only', relaySHA256, cases: [] }
let stage = 'setup'
function inspect(root, job, choice, sig) {
  const found = []
  for (const file of fs.readdirSync(root, { recursive: true })) {
    if (!file.endsWith('.sqlite')) continue
    const db = new DatabaseSync(join(root, file), { readOnly: true })
    try {
      if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='ratings'").get()) continue
      const votes = db.prepare('SELECT job,decision FROM ratings').all()
      const jobs = db.prepare('SELECT j,state,data FROM jobs').all()
      check(jobs.length === 1 && jobs[0].j === job && jobs[0].state === 'closed', 'job count')
      check(JSON.parse(jobs[0].data).confirm.sig === sig, 'stored vote')
      check(votes.length === 1 && votes[0].job === job && votes[0].decision === choice, 'rating')
      found.push(votes.length)
    } finally { db.close() }
  }
  check(found.length === 1, 'relay storage')
  return found[0]
}
const button = (page, name) => page.locator('#mine').getByRole('button', { name, exact: true })
let svc, sample
async function proxy(req, res) {
  const op = req.url.slice(4)
  check(req.url.startsWith('/v1/') && /^[a-z]+$/.test(op) && sample, 'unexpected route')
  const buffers = []
  for await (const part of req) buffers.push(part)
  const raw = Buffer.concat(buffers)
  const s = sample
  const accepted = op === 'confirm'
  const first = accepted && s.votes.length === 0
  s.ops.push(op)
  if (accepted) {
    const disk = fs.readFileSync(join(s.caller, 'state.json'), 'utf8')
    const local = JSON.parse(disk).Out
    const sent = JSON.parse(raw)
    check(local.Decision.Vote.sig === sent.sig && !local.Done && !local.Receipt, 'write before send')
    check(!disk.includes(s.input) && !disk.includes(s.answer), 'plaintext')
    check(sent.p.decision === s.choice, 'wrong button')
    s.votes.push(sha(raw))
    if (first) s.sig = sent.sig
    if (first && s.cut === 'before') { res.destroy(); return }
  }
  const response = await svc.dispatchFetch(origin + req.url, { method: req.method,
    headers: { 'content-type': 'application/json' }, body: raw.length ? raw.toString() : undefined })
  const body = await response.text()
  check(response.ok, op + ' HTTP ' + response.status)
  if (accepted) {
    check(JSON.parse(body).record.confirm.sig === s.sig, 'committed different vote')
    s.commits++
    if (first) { res.destroy(); return }
  }
  res.writeHead(response.status, { 'content-type': 'application/json' })
  res.end(body)
}
async function run(browser, cut, choice, width) {
  const id = cut + '-' + choice
  const root = join(lab, id)
  fs.mkdirSync(root)
  const caller = join(root, 'requester')
  const input = 'Local-only ' + id + ' · 测试'
  const answer = Buffer.byteLength(input) + ' bytes'
  const s = sample = { caller, cut, choice, input, answer, ops: [], votes: [], commits: 0 }
  stage = id + ' start'
  svc = await relay(root)
  let a = await start(caller)
  const b = await start(join(root, 'provider'))
  const from = (await a.api('state')).card
  const provider = (await b.api('state')).card
  stage = id + ' publish'
  await b.api('publish', { Card: from, Kind: 'bytes', Engine: 'local', Minutes: 15, Limit: 1, Listed: 0 })
  const grant = (await b.api('state')).host.ID
  stage = id + ' call'
  await a.api('call', { Card: grant + '|' + provider, Text: input })
  const request = await a.api('state')
  const code = request.checkCode
  check(/^[0-9a-f]{64}$/.test(code), 'missing original code')
  stage = id + ' answer'
  const state = await wait(async () => {
    const v = await a.api('state')
    return v.result && v
  }, 30000)
  check(state.result === answer && state.out.Job === request.out.Job && !state.out.Done, 'preview')
  const vote = choice === 'accept' ? '验收' : '提出争议'
  stage = id + ' click'
  const tab = await a.page(browser, width)
  await button(tab, vote).click()
  stage = id + ' unresolved'
  await tab.locator('#mine').getByText('联网后会自动核对，无需再次提交。').waitFor()
  const pending = await a.api('state')
  check(pending.confirming && !pending.out.Done && !pending.out.Receipt && !pending.out.Decision, 'premature result')
  for (const name of ['验收', '提出争议', '取消请求', '导出加密回执']) {
    check(!(await button(tab, name).count()), 'control exposed')
  }
  check(s.votes.length === 1 && s.commits === (cut === 'before' ? 0 : 1), 'first cut')
  stage = id + ' crash'
  await a.stop(true)
  await tab.close()
  await b.stop()
  await svc.dispose()
  svc = null
  const split = s.ops.length
  stage = id + ' recover'
  svc = await relay(root)
  const started = Date.now()
  a = await start(caller)
  const recovered = await wait(async () => {
    const v = await a.api('state')
    return v.out.Done && v
  })
  const elapsed = Date.now() - started
  check(s.ops[split] === 'read', 'blind replay')
  check(recovered.out.Receipt.confirm.sig === s.sig && !recovered.confirming &&
    recovered.result === answer && recovered.checkCode === code, 'wrong recovery')
  stage = id + ' export'
  const result = await a.page(browser, width)
  const promise = result.waitForEvent('download')
  await button(result, '导出加密回执').click()
  const download = await promise
  const filename = id + '.json'
  await download.saveAs(join(out, filename))
  const file = fs.readFileSync(join(out, filename))
  const receipt = JSON.parse(file)
  check(receipt.confirm.sig === s.sig && receipt.confirm.p.decision === choice &&
    !file.includes(input) && !file.includes(answer), 'exported proof')
  check(await result.locator('#mine').evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'panel width')
  await result.close()
  await a.stop()
  stage = id + ' verify'
  await svc.dispose()
  svc = null
  const ratings = inspect(root, request.out.Job, choice, s.sig)
  const count = op => s.ops.filter(x => x === op).length
  for (const op of ['call', 'claim', 'answer']) check(count(op) === 1, op + ' repeated')
  check(count('confirm') === (cut === 'before' ? 2 : 1) && new Set(s.votes).size === 1 && s.commits === 1, 'vote replay')
  report.cases.push({ id, width, checkCode: code, receipt: filename, receiptSHA256: sha(file),
    calls: count('call'), claims: count('claim'), answers: count('answer'), confirmAttempts: s.votes.length,
    confirmSHA256: s.votes, firstAfterRestart: s.ops[split], commits: s.commits, ratings, restoredMs: elapsed,
    userActionsAfterRestart: 0, pendingControlsHidden: true, writeBeforeSend: true, forcedClientExit: true, relayReopen: true })
  console.log(id, 'restored ms', elapsed, 'ratings', ratings)
}
async function main() {
  let browser, error
  const local = http.createServer((req, res) => proxy(req, res).catch(e => {
    error ||= e
    res.destroy()
  }))
  try {
    local.listen(0, '127.0.0.1')
    await once(local, 'listening')
    stage = 'compile'
    build(local.address().port)
    stage = 'launch'
    browser = await chromium.launch()
    for (const cut of ['after', 'before']) {
      for (const choice of ['accept', 'dispute']) {
        await run(browser, cut, choice, choice === 'accept' ? 1440 : cut === 'before' ? 320 : 390)
        if (error) throw error
      }
    }
    fs.writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  } finally {
    await terminate()
    if (browser) await browser.close()
    local.closeAllConnections()
    local.close()
    if (svc) await svc.dispose()
    cleanup()
    if (error) throw error
  }
}
main().catch(e => {
  // Browser errors can include a profile-specific address. Only report the stage.
  const reason = (e.message || '').split('\n')[0]
  console.error(stage, e.name, /^[a-zA-Z ]{1,40}\d{0,3}$/.test(reason) ? reason : 'failed')
  process.exitCode = 1
})
