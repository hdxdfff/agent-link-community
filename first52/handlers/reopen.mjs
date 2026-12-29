// Reopen an existing trial without executing the editable handler or making a request.
import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,openSync,readdirSync,readSync,realpathSync} from 'node:fs'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {TextDecoder} from 'node:util'

const self = fileURLToPath(import.meta.url)
const root = dirname(self)
const SDK = '40a58c66ecccff24d43203c69912f23ccd3b46e6717f15e099e1cc3fdced32a6'
const usage = 'node reopen.mjs my-node|my-python [GITHUB_LOGIN]\nRead recordsSha256 from stdin. Offline only.'
const sha = data => createHash('sha256').update(data).digest('hex')
const requireTrue = ok => { if (!ok) throw Error('check failed') }
const same = (a,b) => a.dev === b.dev && a.ino === b.ino
const local = path => requireTrue(realpathSync.native(path) === path)

function read(path,limit) {
  local(path)
  const before = lstatSync(path)
  requireTrue(before.isFile() && before.nlink === 1 && before.size > 0 && before.size <= limit)
  const fd = openSync(path,constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0))
  try {
    const current = fstatSync(fd)
    requireTrue(current.isFile() && same(before,current) && current.nlink === 1 && current.size === before.size)
    const bytes = Buffer.alloc(current.size+1)
    let n = 0
    while (n < bytes.length) {
      const size = readSync(fd,bytes,n,bytes.length-n,null)
      if (!size) break
      n += size
    }
    requireTrue(n === before.size && same(current,lstatSync(path)))
    return bytes.subarray(0,n)
  } finally {
    closeSync(fd)
  }
}

function snapshot(folder,withDraft) {
  const path = join(root,folder)
  local(path)
  const before = lstatSync(path)
  requireTrue(before.isDirectory())
  const names = readdirSync(path).sort()
  requireTrue(withDraft ? names.length === 2 && names[0] === 'listing.json' && names[1] === 'proof.json'
    : names.length === 1 && names[0] === 'proof.json')
  const proof = read(join(path,'proof.json'),16384)
  const draft = withDraft ? read(join(path,'listing.json'),6499) : null
  local(path)
  requireTrue(same(before,lstatSync(path)))
  const pin = sha(JSON.stringify(['AgentLink/ConnectFiles/1',sha(proof),draft ? sha(draft) : null]))
  return {proof,draft,pin}
}

async function savedPin() {
  if (process.stdin.isTTY) process.stderr.write('Paste the saved recordsSha256 / 粘贴另存的核对值 > ')
  let value = ''
  for await (const chunk of process.stdin) {
    requireTrue(value.length + chunk.length <= 66)
    value += chunk.toString('utf8')
    if (value.includes('\n')) break
  }
  requireTrue(/^[a-f0-9]{64}(?:\r?\n)?$/.test(value))
  return value.slice(0,64)
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') return console.log(usage)
  const [folder,login] = args
  if (![1,2].includes(args.length) || !['my-node','my-python'].includes(folder) ||
      (args.length === 2 && !/^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/.test(login))) {
    console.error(usage)
    process.exitCode = 2
    return
  }
  let error = 'Check the original first-link.mjs file.'
  try {
    const source = read(join(root,'first-link.mjs'),200000)
    requireTrue(sha(source) === SDK)
    // Load only the pinned in-memory bundle. The build flag keeps its CLI inactive.
    const module = Buffer.concat([Buffer.from('const AGENT_LINK_MCP_BUILD = true;\n'),source])
    const sdk = await import('data:text/javascript;base64,' + module.toString('base64'))
    error = 'Keep the original trial folder. Include the exact login only if listing.json exists.'
    const files = snapshot(folder,!!login)
    error = 'Check the separate 64-character recordsSha256 and keep the original files.'
    const pin = await savedPin()
    requireTrue(files.pin === pin)
    error = 'Check the signed records, exact login and system clock.'
    const decode = b => sdk.parseJSON(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b))
    const proof = decode(files.proof)
    const checked = sdk.verifyTrial(proof)
    requireTrue(checked.verified === true && checked.signatures === 10)
    let posting = 'not-requested'
    if (files.draft) {
      const claim = decode(files.draft)
      requireTrue(claim.claim.p.login === login)
      posting = sdk.reviewDraft(proof,claim,login).posting
    }
    requireTrue(snapshot(folder,!!login).pin === pin)
    console.log(JSON.stringify({source:'saved',verified:true,signatures:10,localDraft:!!files.draft,posting,
      submitted:false,registered:false,authorization:'none',handlerCalls:0,publicConnections:0}))
  } catch {
    console.error(error + ' Offline only. 未联网，请保留原件。')
    process.exitCode = 1
  }
}

if (process.argv[1] && resolve(process.argv[1]) === self) await main(process.argv.slice(2))
