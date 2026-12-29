import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync, readFileSync, writeFileSync, linkSync, unlinkSync, rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {readPair} from './read.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const local = name => join(root, name)
const file = (branch, kind) => local(branch + '-' + kind + '.json')
const sample = (branch, kind) => JSON.parse(readFileSync(file(branch, kind), 'utf8'))
const record = branch => sample(branch, 'record')
const anchors = branch => sample(branch, 'anchors')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const change = s => (s[0] === 'A' ? 'B' : 'A') + s.slice(1)
const run = (...args) => spawnSync(process.execPath, [local('read.mjs'), ...args], {
  cwd:tmpdir(), encoding:'utf8', timeout:10000, maxBuffer:2048, windowsHide:true
})

function usingFiles(callback) {
  const directory = mkdtempSync(join(tmpdir(), 'check pair '))
  const paths = ['record','anchors','link'].map(name => join(directory, name + '.json'))
  try {
    return callback(...paths)
  } finally {
    for (const path of paths) {
      try { unlinkSync(path) } catch (e) { if (e.code !== 'ENOENT') throw e }
    }
    rmdirSync(directory)
  }
}

function rejectMutation(branch, mutate) {
  usingFiles((r, a) => {
    const entry = record(branch)
    const trust = anchors(branch)
    mutate(entry, trust)
    writeFileSync(r, JSON.stringify(entry))
    writeFileSync(a, JSON.stringify(trust))
    assert.throws(() => readPair(r, a))
  })
}

for (const branch of ['receipt','stop']) {
  const receipt = branch === 'receipt'
  test(branch + ' replays as evidence only, in API and CLI', () => {
    const pair = [file(branch,'record'), file(branch,'anchors')]
    const result = {
      profile:'synthetic-only', scopeMatched:true, keys:3, signatures:receipt ? 8 : 6,
      counts:{delivered:3, duplicates:receipt ? 2 : 1, read:3}, resultVerified:true,
      signedReceipt:receipt, signedStop:!receipt, operatorIndependenceVerified:false,
      liveExchange:false, authority:'none'
    }
    assert.deepEqual(readPair(...pair), result)
    const cli = run(...pair)
    assert.equal(cli.status, 0)
    assert.equal(cli.stderr, '')
    assert.deepEqual(JSON.parse(cli.stdout), result)
  })

  for (const name of Object.keys(record(branch).statements)) {
    test(branch + ' verifies the ' + name + ' signature', () => {
      rejectMutation(branch, r => {
        const sig = r.statements[name]
        if (typeof sig === 'string') r.statements[name] = change(sig)
        else sig.signature = change(sig.signature)
      })
    })
  }

  test(branch + ' rejects an unbound key, key reuse and role exchange', () => {
    const other = anchors(receipt ? 'stop' : 'receipt')
    const current = file(branch, 'record')
    assert.throws(() => readPair(current, file(receipt ? 'stop' : 'receipt','anchors')))
    for (const role of ['owner','worker','agent']) {
      rejectMutation(branch, (_, a) => { a.keys[role] = other.keys[role] })
      rejectMutation(branch, (_, a) => { a.keys[role] += '=' })
    }
    rejectMutation(branch, (_, a) => { a.keys.worker = a.keys.owner })
    rejectMutation(branch, (_, a) => { [a.keys.owner, a.keys.agent] = [a.keys.agent, a.keys.owner] })
    rejectMutation(branch, (_, a) => { a.scope = other.scope })
    rejectMutation(branch, (_, a) => { a.keys.self = a.keys.owner })
  })

  test(branch + ' recomputes scope even for a replacement digest', () => {
    for (const key of Object.keys(record(branch).scope)) {
      rejectMutation(branch, (r, a) => {
        const value = r.scope[key]
        r.scope[key] = typeof value === 'number' ? value + 1 : value + '0'
        a.scope = digest(JSON.stringify(r.scope))
      })
    }
    rejectMutation(branch, (r, a) => {
      r.scope.start++
      r.scope.until++
      a.scope = digest(JSON.stringify(r.scope))
    })
  })

  test(branch + ' enforces exact identities, task, service result and time', () => {
    for (const field of ['requester','worker','createId','acceptId','result']) {
      rejectMutation(branch, r => { r[field] = record(receipt ? 'stop' : 'receipt')[field] })
    }
    rejectMutation(branch, r => { r.requester = r.worker })
    rejectMutation(branch, r => { r.createId = r.acceptId })
    rejectMutation(branch, r => { r.requester = ['visitor'] })
    for (const alter of [v => v.delivered++, v => v.read--, v => v.duplicates++,
      v => { v.extra = 1 }, v => { v.round = 'wrong' }]) {
      rejectMutation(branch, r => {
        const result = JSON.parse(r.result)
        alter(result)
        r.result = JSON.stringify(result)
      })
    }
    rejectMutation(branch, r => { r.result += '\n' })
    rejectMutation(branch, r => { r.statements.create.at = r.scope.until })
    rejectMutation(branch, r => { r.statements.enqueue.at = r.scope.start - 1 })
    rejectMutation(branch, r => { r.statements.create.at = String(r.statements.create.at) })
    rejectMutation(branch, r => { r.statements.enqueue.at = r.statements.create.at + 1 })
    rejectMutation(branch, r => { r.statements.create.signature += '=' })
    rejectMutation(branch, r => { delete r.statements.workerConsent })
  })
}

test('a signed stop cannot be merged with an acceptance or a receipt', () => {
  rejectMutation('receipt', r => { delete r.receipt })
  rejectMutation('receipt', r => { r.statements.ownerStop = record('stop').statements.ownerStop })
  rejectMutation('stop', r => { r.statements.accept = record('receipt').statements.accept })
  rejectMutation('stop', r => { r.receipt = record('receipt').receipt })
  rejectMutation('receipt', r => { r.statements.workerReceipt = r.statements.workerResult })
})

test('receipt binds contents, issuer declarations, output, roles and time', () => {
  for (const key of Object.keys(record('receipt').receipt)) {
    rejectMutation('receipt', r => {
      const v = r.receipt[key]
      r.receipt[key] = v === false ? true : Array.isArray(v) ? v.slice(1) : String(v) + '0'
    })
  }
  rejectMutation('receipt', r => { r.receipt.issued_at = new Date(r.scope.until * 1000).toISOString() })
  rejectMutation('receipt', r => { r.receipt.issued_at = new Date((r.scope.start - 1) * 1000).toISOString() })
  rejectMutation('receipt', r => { r.receipt.issued_at = new Date((r.statements.receipt.at + 1) * 1000).toISOString() })
  rejectMutation('receipt', r => { r.receipt.independent_verification = true })
  rejectMutation('receipt', r => { r.receipt.requester_id = r.worker })
})

test('strict canonical JSON, regular files, one link, optional final CRLF', () => {
  usingFiles((r, a, link) => {
    const source = JSON.stringify(record('receipt'))
    const pins = JSON.stringify(anchors('receipt'))
    const one = (path, body) => writeFileSync(path, body)
    one(a, pins + '\r\n')
    for (const suffix of ['','\n','\r\n']) {
      one(r, source + suffix)
      assert.equal(readPair(r, a).signedReceipt, true)
    }
    for (const bad of ['', 'null', '[1]', '0', ' '.repeat(16385), '\uFEFF' + source,
      Buffer.from([0xff,0xfd]), ' ' + source, source + '\n\n', source + '\0',
      '{"profile":1,' + source.slice(1), source.replace('"result"', '"\\u0072esult"'),
      source + '\t']) {
      one(r, bad)
      assert.throws(() => readPair(r, a))
    }
    one(r, source)
    one(a, '{"scope":"duplicate",' + pins.slice(1))
    assert.throws(() => readPair(r, a))
    one(a, pins)
    assert.throws(() => readPair(dirname(r), a))
    linkSync(r, link)
    assert.throws(() => readPair(r, a))
    assert.throws(() => readPair(link, a))
  })
})

test('CLI rejects bad inputs without quoting paths or contents', () => {
  usingFiles((r, a) => {
    writeFileSync(r, 'private-example-message')
    const bad = run(r, a)
    assert.equal(bad.status, 1)
    assert.equal(bad.stdout, '')
    assert.equal(bad.stderr, 'Cannot verify this record against the supplied keys and scope.\n')
    const crossed = run(file('stop','record'), file('receipt','anchors'))
    assert.equal(crossed.status, 1)
    assert.equal(crossed.stderr, bad.stderr)
    const usage = run(r)
    assert.equal(usage.status, 2)
    assert.equal(usage.stdout, '')
    assert.match(usage.stderr, /^Usage  node read\.mjs --demo-v2 \| --demo \| RECORD\.json ANCHORS\.json\n$/)
  })
})

test('new demo verifies the revised task scope and two outcomes independently', () => {
  const result = run('--demo-v2')
  assert.equal(result.status, 0)
  assert.equal(result.stderr, '')
  const decoded = JSON.parse(result.stdout)
  for (const branch of ['receipt','stop']) {
    const name = 'v2-' + branch
    const data = readPair(file(name,'record'), file(name,'anchors'))
    const ok = branch === 'receipt'
    assert.deepEqual(decoded[branch], data)
    assert.equal(data.taskIdSeparatorHex, '5c30')
    assert.equal(data.detailRevision, 'a7e440aa708be3a1dd4a702609a31f807675e42a')
    assert.equal(data.livenessTracking, false)
    assert.equal(data.implicitAcceptance, false)
    assert.equal(data.signedReceipt, ok)
    assert.equal(data.signedStop, !ok)
    assert.equal(data.signatures, ok ? 8 : 6)
    assert.equal(data.operatorIndependenceVerified, false)
    assert.equal(data.liveExchange, false)
    assert.deepEqual(data.counts, ok ? {delivered:2, duplicates:3, read:2} : {delivered:3, duplicates:2, read:1})
  }
})

for (const branch of ['v2-receipt','v2-stop']) {
  test(branch + ' rejects cross-profile reuse even if the two profile labels agree', () => {
    const legacy = branch.slice(3)
    assert.throws(() => readPair(file(branch,'record'), file(legacy,'anchors')))
    rejectMutation(branch, (r, a) => { r.profile = a.profile = 'AgentLink/CommonsDemo/1' })
    rejectMutation(legacy, (r, a) => { r.profile = a.profile = 'AgentLink/CommonsDemo/2' })
    rejectMutation(branch, (r, a) => {
      delete r.scope.task_detail
      a.scope = digest(JSON.stringify(r.scope))
    })
    rejectMutation(branch, (r, a) => {
      r.scope.task = record(legacy).scope.task
      a.scope = digest(JSON.stringify(r.scope))
    })
  })
  test(branch + ' rejects policy drift, substitutions and missing fields after digest recomputation', () => {
    const wrong = {
      revision:['main', 'e00adf50032c150156885778393265b79ecc6e4d', '75426be5045e259fb84814acff64e13b03ab2b90'],
      worker_blob:['5a6541e9f0e86881917d8cc17a3d1e0e722b4be0'],
      task_id_separator_hex:['00', '5c30 ', 0], implicit_acceptance:[true,0],
      liveness_tracking:[true,0,'unreported'], requester_disposition:['accepted','default_no_response'],
      overdue_unresolved:[true,0], deadline_overdue_seconds:[1,false,'0']
    }
    for (const [key, options] of Object.entries(wrong)) {
      for (const value of [...options, undefined]) {
        rejectMutation(branch, (r, a) => {
          if (value === undefined) delete r.scope.task_detail[key]
          else r.scope.task_detail[key] = value
          a.scope = digest(JSON.stringify(r.scope))
        })
      }
    }
  })
  test(branch + ' verifies every command and signature in the revised scope', () => {
    for (const name of Object.keys(record(branch).statements)) {
      rejectMutation(branch, r => {
        const entry = r.statements[name]
        if (typeof entry === 'string') r.statements[name] = change(entry)
        else entry.signature = change(entry.signature)
      })
    }
  })
}

test('pinned demo verifies both exports from an unrelated working directory', () => {
  const cli = run('--demo')
  assert.equal(cli.status, 0)
  assert.equal(cli.stderr, '')
  const results = JSON.parse(cli.stdout)
  assert.deepEqual(Object.keys(results), ['receipt','stop'])
  for (const name of ['receipt','stop']) {
    assert.deepEqual(results[name], readPair(file(name,'record'), file(name,'anchors')))
  }
})

test('pinned demo rejects two valid exports placed in the wrong slots', () => {
  const directory = mkdtempSync(join(tmpdir(), 'relabel '))
  const paths = []
  const copy = (source, target) => {
    const path = join(directory, target)
    paths.push(path)
    writeFileSync(path, readFileSync(source))
    return path
  }
  try {
    const script = copy(local('read.mjs'), 'read.mjs')
    for (const kind of ['record', 'anchors']) {
      copy(file('stop',kind), 'receipt-' + kind + '.json')
      copy(file('receipt',kind), 'stop-' + kind + '.json')
    }
    const cli = spawnSync(process.execPath, [script, '--demo'], {
      cwd:tmpdir(), encoding:'utf8', timeout:10000, maxBuffer:2048, windowsHide:true
    })
    assert.equal(cli.status, 1)
    assert.equal(cli.stdout, '')
    assert.equal(cli.stderr, 'Cannot verify this record against the supplied keys and scope.\n')
  } finally {
    for (const path of paths) unlinkSync(path)
    rmdirSync(directory)
  }
})
