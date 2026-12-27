// Exercise both shipped SDKs from a private folder. This loopback broker
// never uses a desktop profile or a public service.
import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {randomBytes} from 'node:crypto'
import {spawn} from 'node:child_process'
import {copyFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const js=String.raw`import {serveOnce,serveCancellable} from './agentlink52.mjs'
const mode=process.argv[2]
try{
 const fn=mode.startsWith('old')?serveOnce:serveCancellable
 await fn(async(text,active)=>{
  console.log('entered')
  if(text!=='demo 试用')throw Error()
  if(active&&!await active()){
   if(await active())throw Error()
   console.log('stopped')
  }
  return 'fixed answer'
 })
 console.log('sent')
}catch{console.log('held')}`
const py=String.raw`import sys
from agentlink52 import serve_once,serve_cancellable
def run(text,active=None):
    print('entered')
    if text!='demo 试用':raise ValueError()
    if active and not active():
        if active():raise ValueError()
        print('stopped')
    return 'fixed answer'
try:
    fn=serve_once if sys.argv[1].startswith('old') else serve_cancellable
    fn(run)
    print('sent')
except Exception:
    print('held')`
const matrix=[
 ['ok','entered sent',3,1],
 ['stopped','entered stopped held',2,0],
 ['before','held',1,0],
 ['stale','held',1,0],
 ['last','entered held',3,0],
 ['wrong-job','held',0,0],
 ['expired','held',0,0],
 ['wider','held',0,0],
 ['old-ok','entered sent',0,1],
 ['retry','entered sent',3,2],
 ['revoked','entered held',3,1]
]
for(const lang of ['mjs','py'])test('live loopback cooperative SDK '+lang,async t=>{
 const root=mkdtempSync(join(tmpdir(),'al cancel 试用 '))
 t.after(()=>rmSync(root,{force:true,recursive:true,maxRetries:3}))
 const file='agentlink52.'+lang
 copyFileSync(new URL('./'+file,import.meta.url),join(root,file))
 writeFileSync(join(root,'sample.'+lang),lang==='py'?py:js)
 const job=randomBytes(32).toString('hex'),until=Math.floor(Date.now()/1000)+600
 const token=randomBytes(32).toString('hex')
 let active,answers,entered,mode,failed
 const server=createServer(async(req,res)=>{
  const reply=(v,status=200)=>{
   res.writeHead(status,{'content-type':'application/json','connection':'close'})
   res.end(JSON.stringify(v))
  }
  try{
   assert.equal(req.method,'POST')
   assert.equal(req.url,'/v1/agent')
   assert.ok(req.headers.authorization==='Bearer '+token)
   let b=''
   req.setEncoding('utf8')
   for await(const chunk of req)b+=chunk
   const obj=JSON.parse(b)
   if(obj.op==='next'){
    entered++
    assert.deepEqual(obj,{op:'next'})
    return reply({job:mode==='wrong-job'?'':job,text:'demo 试用',
     until:mode==='expired'?until-700:mode==='wider'?until+1:until-50})
   }
   if(obj.op==='active'){
    assert.deepEqual(obj,{op:'active',job})
    active++
    if(mode==='before'||mode==='stopped'&&active===2||mode==='last'&&active===3)return reply({},409)
    return reply({active:true,until:until-(mode==='stale'?55:50)})
   }
   answers++
   assert.deepEqual(obj,{op:'answer',job,text:'fixed answer'})
   if(mode==='retry'&&answers===1)return reply({},503)
   if(mode==='revoked')return reply({},410)
   reply({answered:true})
  }catch{failed=true;reply({},400)}
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 writeFileSync(join(root,'service52.json'),JSON.stringify({port:server.address().port,token,
  grant:randomBytes(32).toString('hex'),until}),{flag:'wx',mode:0o600})
 for(const [label,expected,polls,replies] of matrix)await t.test(label,async()=>{
  mode=label
  active=answers=entered=0
  failed=false
  const python=process.platform==='win32'?'python':'python3'
  const child=spawn(lang==='mjs'?process.execPath:python,[...(lang==='py'?['-B','-X','utf8']:[]),'sample.'+lang,mode],
   {cwd:root,env:{...process.env,AL49_HOME:root},timeout:8500,windowsHide:true,stdio:['ignore','pipe','pipe']})
  let output='',noise=0
  child.stdout.on('data',d=>output+=d)
  child.stderr.on('data',d=>noise+=d.length)
  const [code]=await once(child,'close')
  assert.equal(code,0)
  assert.equal(noise,0)
  assert.ok(!output.includes(token))
  assert.equal(output.trim().split(/\s+/).join(' '),expected)
  assert.deepEqual([entered,active,answers,failed],[1,polls,replies,false])
 })
})
