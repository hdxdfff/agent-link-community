// Linux integration check. A temporary Go overlay changes only the HTTP
// destination. Both clients keep the normal signed audience and formats.
// No production endpoint, profile, or credential is needed for this run.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const cp = require('node:child_process')
const http = require('node:http')
const { createHash } = require('node:crypto')
const { once } = require('node:events')
const { DatabaseSync } = require('node:sqlite')
const { Miniflare, convertV4MiniflareOptions } = require('miniflare')
const { chromium } = require('playwright')
const { setTimeout: sleep } = require('node:timers/promises')
const { join } = path
const sha = x => createHash('sha256').update(x).digest('hex')
const origin = 'https://agent-link-open.agentlink-lab.workers.dev'
const source = path.resolve(__dirname, '..')
const endpoint = 'const market = origin + "/v1/"'
const script = fs.readFileSync(process.argv[2], 'utf8')
const out = path.resolve(process.argv[3])
process.umask(0o077)
fs.mkdirSync(out)
const lab = fs.mkdtempSync(join(out, '.test-'))
const binary = join(lab, 'test-client')
const report = { transport: 'loopback-only', relaySHA256: sha(script), cases: [] }
function check(value, label) {
  if (!value) throw new Error(label)
}
let stage = 'setup'
async function wait(condition, ms = 18000) {
  const end = Date.now() + ms
  do {
    const result = await condition()
    if (result) return result
    await sleep(65)
  } while (Date.now() < end)
  throw new Error('timeout')
}
function build(port) {
  const file = join(source, 'wire.go')
  const initial = fs.readFileSync(file, 'utf8')
  check(initial.split(endpoint).length === 2, 'endpoint definition')
  const temp = join(lab, 'overlay.go')
  fs.writeFileSync(temp, initial.replace(endpoint, 'const market = "http://127.0.0.1:' + port + '/v1/"'))
  const overlay = join(lab, 'overlay.json')
  fs.writeFileSync(overlay, JSON.stringify({ Replace: { [file]: temp } }))
  cp.execFileSync('go', ['build', '-trimpath', '-buildvcs=false', '-ldflags=-s -w', '-overlay=' + overlay, '-o', binary, '.'],
    { cwd: source, stdio: 'pipe', env: { ...process.env, GOPROXY: 'off', CGO_ENABLED: '0' } })
}
const processes = new Set()
async function start(home) {
  const running = join(home, 'running')
  check(!fs.existsSync(running), 'active profile')
  const proc = cp.spawn(binary, ['--background'], {
    stdio: 'ignore', env: { HOME: lab, AL49_HOME: home, NO_PROXY: '127.0.0.1' }
  })
  processes.add(proc)
  const ended = once(proc, 'exit').then(() => processes.delete(proc))
  await wait(() => fs.existsSync(running) && fs.readFileSync(running, 'utf8').includes('#'))
  const address = fs.readFileSync(running, 'utf8')
  const [base, token] = address.split('#')
  check(/^http:\/\/127\.0\.0\.1:\d+\/$/.test(base) && /^[a-f0-9]{64}$/.test(token), 'bootstrap')
  const api = async (op, value = {}) => {
    const r = await fetch(base + 'local', { method: 'POST', headers: {
      Origin: base.slice(0, -1), 'Content-Type': 'application/json', 'X-Local': token
    }, body: JSON.stringify({ op, ...value }), signal: AbortSignal.timeout(23000) })
    check(r.ok, op + ' rejected ' + r.status)
    return r.json()
  }
  const page = async (browser, width) => {
    const p = await browser.newPage({ viewport: { width, height: 900 } })
    p.setDefaultTimeout(12000)
    await p.route('**/*', route => route.request().url().startsWith(base) ? route.continue() : route.abort())
    await p.goto(address)
    await p.waitForSelector('#mine')
    return p
  }
  const stop = async (crash = false) => {
    if (crash) proc.kill('SIGKILL')
    else await api('quit')
    await ended
    if (crash && fs.existsSync(running)) fs.unlinkSync(running)
  }
  return { api, page, stop }
}
async function relay(root) {
  const mf = new Miniflare({ ...convertV4MiniflareOptions({ host: '127.0.0.1', port: 0, workers: [
    { name: 'market', modules: true, script, compatibilityDate: '2026-12-08', compatibilityFlags: ['nodejs_compat'],
      durableObjects: { DESK: { className: 'Desk', useSQLite: true } },
      ratelimits: { LIMIT: { namespace_id: '424821', simple: { limit: 60, period: 60 } } } }
  ] }), resourcePersistencePath: join(root, 'shared'), isolatedResourcePersistencePath: join(root, 'instance'), logRequests: false })
  await mf.ready
  return mf
}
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
    for (const child of processes) {
      const exited = once(child, 'exit')
      child.kill('SIGKILL')
      await exited
    }
    if (browser) await browser.close()
    local.closeAllConnections()
    local.close()
    if (svc) await svc.dispose()
    if (path.dirname(lab) === out && path.basename(lab).startsWith('.test-') && !processes.size) {
      fs.rmSync(lab, { recursive: true })
    }
    if (error) throw error
  }
}
main().catch(e => {
  // Browser errors can include a profile-specific address. Only report the stage.
  const reason = (e.message || '').split('\n')[0]
  console.error(stage, e.name, /^[a-zA-Z ]{1,40}\d{0,3}$/.test(reason) ? reason : 'failed')
  process.exitCode = 1
})
