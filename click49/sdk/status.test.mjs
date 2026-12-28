// Only a disposable loopback server and descriptor. No public network.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const fresh=()=>randomBytes(32).toString('hex')
const pause={listening:true,retryAfterSeconds:56,stage:'rate_limited'}
const cases=[
 ['valid',pause],
 ['finished',{...pause,retryAfterSeconds:0,stage:'submitted',listening:false}],
 ['extra',{...pause,text:'unsafe'}],
 ['wrong-stage',{...pause,stage:'approved'}],
 ['missing',{retryAfterSeconds:3,stage:'rate_limited'}],
 ['flag',{...pause,listening:1}],
 ['false-seconds',{...pause,retryAfterSeconds:true}],
 ['large',{...pause,retryAfterSeconds:86401}],
 ['zero',{...pause,retryAfterSeconds:0}],
 ['indeterminate',{...pause,stage:'waiting'}],
 ['rotation',pause],
 ['duplicate',pause],
 ['revoked',pause]
]
for(const lang of ['mjs','py'])test('private status observer • '+lang,async t=>{
 const home=mkdtempSync(join(tmpdir(),'al idle 账号 '))
 const save=x=>writeFileSync(join(home,'service52.json'),JSON.stringify(x),{mode:0o600})
 t.after(()=>rmSync(home,{recursive:true,force:true,maxRetries:3}))
 let state
 const server=createServer(async(req,res)=>{
  const s=state
  s.calls++
  let body=''
  for await(const chunk of req)body+=chunk
  if(req.method!=='POST'||req.url!=='/v1/agent'||req.headers.authorization!=='Bearer '+s.cfg.token||
     JSON.stringify(JSON.parse(body))!==JSON.stringify({op:'status'}))s.invalid=true
  if(s.mode==='rotation')save({...s.cfg,grant:fresh()})
  res.writeHead(s.mode==='revoked'?403:200,{'Content-Type':'application/json','Connection':'close'})
  if(s.mode==='revoked')return res.end('unsafe')
  const raw=JSON.stringify(s.row)
  res.end(s.mode==='duplicate'?'{"stage":"unsafe",'+raw.slice(1):raw)
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 for(const [mode,row] of cases)await t.test(mode,async()=>{
  const cfg={port:server.address().port,token:fresh(),grant:fresh(),until:Math.floor(Date.now()/1000)+100}
  save(cfg)
  state={mode,row,cfg,calls:0,invalid:false}
  const path=fileURLToPath(new URL('./agentlink52.'+lang,import.meta.url))
  const exe=lang==='py'?(process.platform==='win32'?'python':'python3'):process.execPath
  const args=[...(lang==='py'?['-IB','-X','utf8']:[]),path,'--status']
  const p=spawn(exe,args,{cwd:home,env:{...process.env,AL49_HOME:home},windowsHide:true,timeout:10000,stdio:['ignore','pipe','pipe']})
  let out='',err=''
  p.stdout.on('data',chunk=>out+=chunk)
  p.stderr.on('data',chunk=>err+=chunk)
  const [code]=await once(p,'close')
  assert.equal(state.calls,1)
  assert.equal(state.invalid,false)
  assert.ok(![cfg.token,cfg.grant,'unsafe',home].some(v=>(out+err).includes(v)))
  if(mode==='valid'||mode==='finished'){
   assert.equal(code,0)
   assert.equal(err,'')
   assert.deepEqual(JSON.parse(out),{...row,localOnly:true})
  }else{
   assert.equal(code,1)
   assert.equal(out,'')
   assert.ok(err.startsWith('Stopped.'))
  }
 })
})
