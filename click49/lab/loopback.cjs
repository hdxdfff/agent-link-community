// Linux integration check. A temporary Go overlay changes only the HTTP
// destination. Both clients keep the normal signed audience and formats.
// No production endpoint, profile, or credential is needed for this run.
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const cp = require('node:child_process')
const { createHash } = require('node:crypto')
const { once } = require('node:events')
const { Miniflare, convertV4MiniflareOptions } = require('miniflare')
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
const relaySHA256 = sha(script)
function check(value, label) {
  if (!value) throw new Error(label)
}
async function wait(condition, ms = 18000) {
  const end = Date.now() + ms
  do {
    const result = await condition()
    if (result) return result
    await sleep(65)
  } while (Date.now() < end)
  throw new Error('timeout')
}
function build(port, namePort) {
  const file = join(source, 'wire.go')
  const initial = fs.readFileSync(file, 'utf8')
  check(initial.split(endpoint).length === 2, 'endpoint definition')
  const temp = join(lab, 'overlay.go')
  fs.writeFileSync(temp, initial.replace(endpoint, 'const market = "http://127.0.0.1:' + port + '/v1/"'))
  const overlay = join(lab, 'overlay.json')
  const Replace = { [file]: temp }
  if (namePort) {
    const local = '127.0.0.1:' + namePort
    for (const name of ['network.go', 'withdraw.go', 'live.go']) {
      const src = join(source, name)
      const text = fs.readFileSync(src, 'utf8')
      const live = name === 'live.go'
      const existing = live ? 'wss://agent-link-names.agentlink-lab.workers.dev/' : 'directory+"/v1/'
      const destination = live ? 'ws://' + local + '/' : '"http://' + local + '/v1/'
      check(text.split(existing).length === 2, 'name endpoint definition')
      Replace[src] = join(lab, name)
      fs.writeFileSync(Replace[src], text.replace(existing, destination))
    }
  }
  fs.writeFileSync(overlay, JSON.stringify({ Replace }))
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
async function relay(root, nameScript) {
  const mf = new Miniflare({ ...convertV4MiniflareOptions({ host: '127.0.0.1', port: 0, workers: [
    nameScript ? { name: 'contacts', modules: true, script: nameScript, compatibilityDate: '2026-12-08', compatibilityFlags: ['nodejs_compat'],
      durableObjects: { NAMES: { className: 'Names', useSQLite: true } },
      ratelimits: { LIMIT: { namespace_id: '505019', simple: { limit: 60, period: 60 } } } } :
    { name: 'market', modules: true, script, compatibilityDate: '2026-12-08', compatibilityFlags: ['nodejs_compat'],
      durableObjects: { DESK: { className: 'Desk', useSQLite: true } },
      ratelimits: { LIMIT: { namespace_id: '424821', simple: { limit: 60, period: 60 } } } }
  ] }), resourcePersistencePath: join(root, 'shared'), isolatedResourcePersistencePath: join(root, 'instance'), logRequests: false })
  await mf.ready
  return mf
}

// Invoked by the two labs after all assertions, including failure paths.
async function terminate() {
  for (const child of processes) {
    const exited = once(child, 'exit')
    child.kill('SIGKILL')
    await exited
  }
}
function cleanup() {
  if (path.dirname(lab) === out && path.basename(lab).startsWith('.test-') && !processes.size) {
    fs.rmSync(lab, { recursive: true })
  }
}
module.exports = { build, check, wait, start, relay, terminate, cleanup, sha, relaySHA256, origin, out, lab }
