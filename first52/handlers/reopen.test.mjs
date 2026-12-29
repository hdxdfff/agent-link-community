import test,{after,before} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,readdirSync,writeFileSync,linkSync,mkdirSync,rmSync,copyFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const py = process.platform === 'win32' ? 'python' : 'python3'
const dir = mkdtempSync(join(tmpdir(),'agent-link-handlers-'))
const name = 'AgentLink-Handlers-1.7.0'
const out = join(dir,'build')
const unpacked = join(dir,name)
const saved = join(dir,'本机 review')
const boot = join(dir,'offline.mjs')
const net = join(dir,'network-attempt')
const hash = data => createHash('sha256').update(data).digest('hex')
const pin = (proof,draft) => hash(JSON.stringify(['AgentLink/ConnectFiles/1',hash(proof),draft ? hash(draft) : null]))
const proof = folder => join(saved,folder,'proof.json')
const sample = () => readFileSync(join(unpacked,'example.json'))
const enc = data => Buffer.from(JSON.stringify(data))
const expected = {source:'saved',verified:true,signatures:10,localDraft:false,posting:'not-requested',
  submitted:false,registered:false,authorization:'none',handlerCalls:0,publicConnections:0}

function run(args,input='',code=0,entry='reopen.mjs') {
  const r = spawnSync(process.execPath,['--import',pathToFileURL(boot).href,entry,...args],
    {cwd:saved,input,encoding:'utf8',windowsHide:true,timeout:12000})
  assert.equal(r.status,code,r.stderr.slice(0,140))
  assert.equal(existsSync(net),false)
  if (code) {
    assert.equal(r.stdout,'')
    assert.doesNotMatch(r.stderr,/PRIVATE|[a-f0-9]{64}/)
  }
  return r
}

before(()=>{
  for (const args of [[join(here,'pack.py'),out],['-m','zipfile','-e',join(out,name+'.zip'),dir]]) {
    const r = spawnSync(py,['-IB',...args],{cwd:dir,encoding:'utf8',windowsHide:true,timeout:30000})
    assert.equal(r.status,0,r.stderr)
  }
  writeFileSync(boot,[
    'import net from "node:net"',
    'import {writeFileSync} from "node:fs"',
    'const block=()=>{writeFileSync('+JSON.stringify(net)+',"1");throw Error("PRIVATE")}',
    'globalThis.fetch=block',
    'net.Socket.prototype.connect=block'
  ].join('\n'))
  mkdirSync(saved)
  for (const f of readdirSync(unpacked)) copyFileSync(join(unpacked,f),join(saved,f))
  for (const folder of ['my-node','my-python']) {
    mkdirSync(join(saved,folder))
    writeFileSync(proof(folder),sample())
  }
})
after(()=>rmSync(dir,{force:true,recursive:true}))

test('public archive contains exactly the two clients, example, handlers, offline tools, guide and manifest',()=>{
  assert.deepEqual(readdirSync(unpacked).sort(),
    ['CONTENTS.sha256','README.md','example.json','first-link.mjs','first_link.py','my-agent.mjs','my_agent.py','reopen.mjs','reopen.py'])
  assert.ok(readFileSync(join(out,name+'.zip')).length <= 32768)
  const manifest = readdirSync(unpacked).sort().filter(n=>n!=='CONTENTS.sha256')
    .map(n=>hash(readFileSync(join(unpacked,n)))+'  '+n+'\n').join('')
  assert.equal(readFileSync(join(unpacked,'CONTENTS.sha256'),'utf8'),manifest)
})

test('offline defaults and import do not start a public trial',()=>{
  const result = JSON.parse(run([],'',0,'my-agent.mjs').stdout)
  assert.equal(result.source,'offline-example')
  assert.equal(result.calls,1)
  assert.equal(result.signatures,10)
  const p = join(saved,'import.mjs')
  writeFileSync(p,"import {answer} from './my-agent.mjs'; console.log(typeof answer)")
  assert.equal(run([],'',0,'import.mjs').stdout.trim(),'function')
})

test('verify a saved sample from either folder independent of editable code',()=>{
  writeFileSync(join(saved,'my-agent.mjs'),'throw Error("PRIVATE")')
  for (const folder of ['my-node','my-python']) {
    for (const suffix of ['','\n','\r\n']) {
      const r = run([folder],pin(sample())+suffix)
      assert.deepEqual(JSON.parse(r.stdout),expected)
      assert.equal(r.stderr,'')
    }
    assert.deepEqual(readFileSync(proof(folder)),sample())
  }
})

test('stop when the original pin is absent, malformed or for a different file',()=>{
  for (const value of ['',pin(sample())+'\r',pin(sample()).toUpperCase(),'0'.repeat(64),'z'.repeat(200)]) {
    run(['my-node'],value,1)
  }
  const bytes = Buffer.concat([sample(),Buffer.from('\n')])
  writeFileSync(proof('my-node'),bytes)
  run(['my-node'],pin(sample()),1)
  writeFileSync(proof('my-node'),sample())
})

test('reject altered signature or duplicate fields even with a matching local digest',()=>{
  const data = JSON.parse(sample())
  const old = data.input.proof.q.sig
  data.input.proof.q.sig = (old[0] === 'A' ? 'B' : 'A') + old.slice(1)
  const duplicate = Buffer.from('{"input":null,'+sample().toString().trim().slice(1))
  for (const bytes of [enc(data),duplicate,Buffer.from([255,0,1]),Buffer.alloc(16385)]) {
    writeFileSync(proof('my-python'),bytes)
    run(['my-python'],pin(bytes),1)
  }
  writeFileSync(proof('my-python'),sample())
})

test('fixed folder names and exact draft checks only',()=>{
  assert.match(run(['--help']).stdout,/recordsSha256/)
  for (const args of [[],['--live'],['../my-node'],['my-node',''],['my-node','bad_login'],['my-python','ok','--live']]) run(args,'',2)
  run(['my-node','demo'],pin(sample()),1)
  const extra = join(saved,'my-node','listing.json')
  const draft = enc({claim:{p:{login:'demo'}}})
  writeFileSync(extra,draft)
  run(['my-node'],pin(sample()),1)
  run(['my-node','demo'],pin(sample(),draft),1)
  rmSync(extra)
})

test('refuse changed client source and linked evidence',()=>{
  const path=join(saved,'first-link.mjs')
  writeFileSync(path,'throw Error("PRIVATE")')
  run(['my-node'],pin(sample()),1)
  copyFileSync(join(unpacked,'first-link.mjs'),path)
  const alias=join(saved,'linked')
  linkSync(proof('my-node'),alias)
  run(['my-node'],pin(sample()),1)
  rmSync(alias)
  assert.deepEqual(JSON.parse(run(['my-node'],pin(sample())).stdout),expected)
})
