// Run the public synchronous Python and asynchronous JS APIs against a scoped
// loopback broker. Runs use a private disposable descriptor and no relay.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {copyFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const js=`import {serveSession} from './agentlink52.mjs'
let last
const mode=process.argv[2]
async function answer(value,active){
 if(last&&await last())throw Error('old guard')
 last=active
 if(value!=='hello')throw Error()
 console.log('called')
 if(mode==='refuse')throw Error('not allowed')
 if(!await active())return 'reject'
 return mode==='oversize'?'界'.repeat(467):'yes'
}
try{
 const args=mode==='invalid'?{maxJobs:4,seconds:30}:{maxJobs:2,seconds:30}
 const report=await serveSession(answer,args)
 if(last&&await last())throw Error('active after close')
 console.log('returned',report.answered)
}catch{console.log('stopped')}`
const py=`import sys
from agentlink52 import serve_session
mode=sys.argv[1]
last=None
def run(value,active):
    global last
    if last and last():raise ValueError()
    last=active
    if value!='hello':raise ValueError()
    print('called')
    if mode=='refuse':raise ValueError()
    if not active():return 'reject'
    return '界'*467 if mode=='oversize' else 'yes'
try:
    report=serve_session(run,max_jobs=4 if mode=='invalid' else 2,seconds=30)
    if last and last():raise ValueError()
    print('returned',report['answered'])
except Exception:print('stopped')`
const samples=[
 ['success','called called returned 2',2,2],
 ['cap','called returned 1',1,1],
 ['duplicate','called stopped',1,1],
 ['start-unclear','stopped',1,0],
 ['start-change','stopped',1,0],
 ['active-lost','called stopped',1,0],
 ['active-lie','called stopped',1,0],
 ['refuse','called stopped',1,0],
 ['oversize','called stopped',1,0],
 ['wrong-claim','stopped',0,0],
 ['wrong-grant','stopped',0,0],
 ['over-budget','stopped',0,0],
 ['too-late','stopped',0,0],
 ['invalid','stopped',0,0],
 ['timeout','returned 0',0,0],
 ['unconfirmed','called stopped',1,1],
 ['mid-rotation','called stopped',1,0],
 ['revoke','called stopped',1,0],
 ['no-listener','stopped',0,0]
]
const key=()=>randomBytes(32).toString('hex')
for(const suffix of ['mjs','py'])test('one desktop grant for the entire listener · '+suffix,async t=>{
 const root=mkdtempSync(join(tmpdir(),'al bound 测试 '))
 t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:4}))
 const name='agentlink52.'+suffix
 copyFileSync(new URL('./'+name,import.meta.url),join(root,name))
 writeFileSync(join(root,'handler.'+suffix),suffix==='py'?py:js)
 let state
 const file=join(root,'service52.json')
 const save=cfg=>writeFileSync(file,JSON.stringify(cfg),{mode:0o600})
 const server=createServer(async(req,res)=>{
  const s=state
  const finish=(obj,code=200)=>{
   res.writeHead(code,{'Content-Type':'application/json','Connection':'close'})
   res.end(JSON.stringify(obj))
  }
  try{
   const {mode,profile,handle}=s
   let body=''
   for await(const chunk of req)body+=chunk
   const x=JSON.parse(body)
   assert.equal(req.url,'/v1/agent')
   assert.ok(req.headers.authorization==='Bearer '+profile.token)
   s.calls++
   if(x.op==='listen'){
    assert.ok(x.grant===profile.grant&&x.limit===2&&x.seconds===30&&s.calls===1)
    if(mode==='no-listener')return finish({},400)
    s.end=Math.floor(Date.now()/1000)+(mode==='timeout'?1:mode==='too-late'?40:28)
    return finish({listener:handle,limit:mode==='cap'?1:mode==='over-budget'?3:2,until:s.end})
   }
   assert.ok(x.listener===handle)
   if(x.op==='finish'){s.closes++;return finish({closed:true})}
   if(x.op==='next'){
    assert.equal(x.slot,s.answers+1)
    if(mode==='timeout')return finish({waiting:true})
    const job=mode==='duplicate'?s.jobs[0]:s.jobs[x.slot-1]
    return finish({job:mode==='wrong-grant'?'bad':job,text:'hello',until:s.end+(mode==='wrong-claim'?1:0)})
   }
   assert.ok(x.job===s.jobs[s.answers])
   if(x.op==='start'){
    s.starts++
    if(mode==='start-unclear')return req.socket.destroy()
    if(mode==='start-change')save({...profile,token:key()})
    return finish({active:true,until:s.end})
   }
   if(x.op==='active'){
    s.checks++
    if(mode==='active-lost')return finish({},409)
    if(mode==='active-lie')return finish({active:1,until:s.end})
    if(mode==='mid-rotation')save({...profile,grant:key()})
    return finish({active:true,until:s.end})
   }
   assert.ok(x.op==='answer'&&x.text==='yes')
   if(mode==='revoke')return finish({},403)
   s.answers++
   if(mode==='unconfirmed')return finish({answered:true,extra:1})
   return finish({answered:true})
  }catch{s.failed=true;finish({},400)}
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 for(const [mode,wanted,starts,answers] of samples)await t.test(mode,async()=>{
  const profile={port:server.address().port,until:Math.floor(Date.now()/1000)+90,token:key(),grant:key()}
  save(profile)
  state={mode,profile,handle:key(),jobs:[key(),key()],starts:0,answers:0,calls:0,closes:0,checks:0,failed:false}
  const target=suffix==='py'?(process.platform==='win32'?'python':'python3'):process.execPath
  const proc=spawn(target,[...(suffix==='py'?['-B','-X','utf8']:[]),'handler.'+suffix,mode],
   {cwd:root,env:{...process.env,AL49_HOME:root},windowsHide:true,timeout:9000,stdio:['ignore','pipe','pipe']})
  let out='',noise=0
  proc.stdout.on('data',b=>out+=b)
  proc.stderr.on('data',b=>noise+=b.length)
  const [code]=await once(proc,'close')
  assert.equal(code,0)
  assert.equal(noise,0)
  assert.ok(![profile.token,profile.grant,state.handle,...state.jobs].some(s=>out.includes(s)))
  assert.equal(out.trim().split(/\s+/).join(' '),wanted)
  assert.deepEqual([state.failed,state.starts,state.answers],[false,starts,answers])
  if(mode==='invalid')assert.equal(state.calls,0)
  if(['success','cap','refuse','duplicate','start-unclear'].includes(mode))assert.equal(state.closes,1)
 })
})
