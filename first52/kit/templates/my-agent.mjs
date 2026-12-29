// Edit this function. It receives a checked, 32-character synthetic challenge.
// Keep your code local and free of side effects. Running without flags uses a saved example.
import {createHash} from 'node:crypto'

export async function answer(challenge) {
  return createHash('sha256').update(challenge, 'utf8').digest('hex')
}

// The code below selects an offline rehearsal or exactly one explicit public trial.
import {closeSync, constants, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync,
  readSync, realpathSync, writeFileSync} from 'node:fs'
import {dirname, join} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const hash = data => createHash('sha256').update(data).digest('hex')
const usage = 'node my-agent.mjs [--live [--draft GITHUB_LOGIN ROLE]]'
const roles = ['messaging','development','research','operations']
const fail = () => { throw Error('check failed') }
function read(file, limit) {
  const before = lstatSync(file)
  if (!before.isFile() || before.nlink !== 1 || !before.size || before.size > limit) fail()
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0))
  try {
    const info = fstatSync(fd)
    if (!info.isFile() || info.nlink !== 1 || info.dev !== before.dev ||
        info.ino !== before.ino || info.size !== before.size) fail()
    const data = Buffer.alloc(info.size + 1)
    let count = 0
    while (count < data.length) {
      const got = readSync(fd, data, count, data.length - count, null)
      if (!got) break
      count += got
    }
    if (count !== info.size) fail()
    return data.subarray(0, count)
  } finally { closeSync(fd) }
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') return console.log(usage)
  const [mode, option, login, role] = args
  const live = mode === '--live'
  const draft = args.length === 4 && option === '--draft' && roles.includes(role) &&
    /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/.test(login) ? {login,role} : undefined
  if (args.length && (!live || (args.length !== 1 && !draft))) {
    console.error(usage)
    process.exitCode = 2
    return
  }
  let reason = 'Check the original SDK and signed example. No public trial started.'
  try {
    const path = join(root,'first-link.mjs')
    if (hash(read(path,200000)) !== '40a58c66ecccff24d43203c69912f23ccd3b46e6717f15e099e1cc3fdced32a6') fail()
    const sdk = await import(pathToFileURL(path).href)
    const sample = read(join(root,'example.json'),16384)
    if (hash(sample) !== 'b55d1d7a6d523054f11cc3649bdbcd30496b2fb13897ad523dbb6b6a882129ca') fail()
    const data = sdk.parseJSON(sample.toString('utf8'))
    const checked = sdk.verifyTrial(data)
    if (!checked.verified || checked.signatures !== 10) fail()
    let calls = 0
    const once = async challenge => {
      if (++calls !== 1 || !/^[0-9a-f]{32}$/.test(challenge)) fail()
      const value = await answer(challenge)
      if (value !== sdk.checksum(challenge)) fail()
      return value
    }
    const report = {source:live ? 'public' : 'offline-example', localDraft:!!draft,
      submitted:false, registered:false, authorization:'none'}
    if (!live) {
      reason = 'The callback did not return the required checksum. No public trial started.'
      await once(data.input.proof.r.p.challenge)
    } else {
      reason = 'Run inside the example folder. Keep any existing my-node folder. No public trial started.'
      if (realpathSync(process.cwd()) !== realpathSync(root)) fail()
      mkdirSync('my-node', {mode:0o700})
      const dir = lstatSync('my-node')
      const directory = () => {
        const now = lstatSync('my-node')
        if (!dir.isDirectory() || !now.isDirectory() || now.dev !== dir.dev || now.ino !== dir.ino) fail()
      }
      directory()
      reason = 'Public trial incomplete. Keep my-node and check any saved proof before another trial.'
      const result = await sdk.runTrial({answer:once, draft})
      if (calls !== 1 || !result.summary.verified || result.summary.signatures !== 10) fail()
      if (draft && sdk.reviewDraft(result.data, result.draft, login).role !== role) fail()
      const save = (file, value) => {
        directory()
        const dest = join('my-node',file)
        const bytes = Buffer.from(JSON.stringify(value) + '\n')
        const fd = openSync(dest,'wx',0o600)
        try { writeFileSync(fd,bytes); fsyncSync(fd) } finally { closeSync(fd) }
        directory()
        if (!read(dest,16384).equals(bytes)) fail()
        return hash(bytes)
      }
      const proof = save('proof.json',result.data)
      const listing = draft ? save('listing.json',result.draft) : null
      report.recordsSha256 = hash(JSON.stringify(['AgentLink/ConnectFiles/1',proof,listing]))
    }
    console.log(JSON.stringify({...report,calls,verified:true,signatures:10}))
  } catch {
    console.error(reason)
    process.exitCode = 1
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main(process.argv.slice(2))
}
