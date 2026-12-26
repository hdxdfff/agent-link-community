import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import https from 'node:https'
import {identity,client} from '../mesh/sdk.mjs'
import {must,stamp,check,ref,address,home,id,now,exact} from '../mesh/wire.mjs'
import {controlled,readRetry} from '../resident/access.mjs'
import {resident} from '../resident/sdk.mjs'
import {model,inspect} from '../resident/protocol.mjs'
import {ollama,installedModel} from '../assistant/ollama.mjs'
import {armOnce} from '../assistant/sdk.mjs'
import {messengerPins as pins,getReceipt,verifyReceipt} from '../assistant/receipt.mjs'
// A separate short-lived connection for each signed RPC, including cleanup after local inference.
async function transport(url,options){
 for(let i=0;;i++){
  try{return await attempt(url,options)}
  catch(e){
   if(!e.beforeSend||options.signal?.aborted||i===2)throw e
   await sleep(500*(i+1))
  }
 }
}
function attempt(url,options){
 const u=new URL(url)
 must(Object.values(pins).some(n=>u.origin===n.url)&&u.protocol==='https:'&&!u.username&&!u.password)
 return new Promise((resolve,reject)=>{
  let dispatched=false
  const req=https.request(u,{method:'POST',agent:false,autoSelectFamilyAttemptTimeout:4000,
   headers:{...options.headers,'content-length':Buffer.byteLength(options.body)},signal:options.signal},res=>{
   let text=''
   res.setEncoding('utf8')
   res.on('data',data=>{text+=data;if(text.length>60000)res.destroy(Error('Reply too large'))})
   res.on('error',reject)
   res.on('end',()=>resolve(new Response(text,{status:res.statusCode})))
  })
  req.on('error',e=>reject(Object.assign(e,{beforeSend:!dispatched})))
  req.on('socket',s=>{
   const timer=setTimeout(()=>req.destroy(Error('Connection timeout')),4200)
   s.once('close',()=>clearTimeout(timer))
   s.once('secureConnect',()=>{
    clearTimeout(timer)
    if(req.destroyed)return
    dispatched=true
    req.end(options.body)
   })
  })
 })
}
const first='What is 19 plus 24? Reply with the numeral only.'
function second(output){
 must(/^43[.!]?$/.test(output.trim()))
 return 'A service counted '+Number.parseInt(output,10)+' boxes. Nine more arrive. How many now? Answer with just the number.'
}
function closed(o,src,dst){
 const {query:q,receipt:r}=o
 const p=check(q,address(src)[2],'grant','id at src dst')
 must(p.src===src&&p.dst===dst)
 const v=check(r,pins[home(src)].key,'proof','for at body')
 must(v.for===ref(q)&&Math.abs(v.at-p.at)<=95)
 const g=JSON.parse(v.body)
 must(g.rev===2&&g.mask===0&&g.until===0)
}
export function audit(t,target=null){
 exact(t,'cloud local declarations closures')
 const {cloud:c,local:r,declarations:d,closures:e}=t
 const j=c.job.p,x=j.src,y=j.dst
 const a=inspect(c,pins,j.ticket),b=verifyReceipt(r,pins)
 must(a.engine===model&&j.prompt===first&&a.from==='link'&&a.to==='summit')
 must(r.query.p.src===x&&r.query.p.dst===y&&a.received<=r.receipt.p.at+10)
 must(d.length===2&&e.length===2)
 for(const [i,src] of [x,y].entries()){
  const v=check(d[i],address(src)[2],'exchange43','previous code question engine digest output')
  must(v.previous===a.proof&&v.code===b.code&&v.question===second(c.answer.p.output))
  must((target?v.engine===target.engine&&v.digest===target.digest:v.engine==='qwen3:8b')&&/^[a-f0-9]{64}$/.test(v.digest)&&/^52[.!]?$/.test(v.output))
  closed(e[i],src,i?x:y)
 }
 const {key,...u}=d[0].p
 for(const k of Object.keys(u))must(u[k]===d[1].p[k])
 return {service:a.engine,first:c.answer.p.output,[target?'clientReported':'localReported']:u.engine,second:u.output,read:b.state,grantsClosed:2}
}
export async function run(file,adapter=ollama,target=null){
 must(file&&!existsSync(file))
 const engine=target?.engine??'qwen3:8b'
 const {digest}=target??await installedModel(engine),infer=await adapter(engine)
 const [a,b]=['link','summit'].map(n=>({...identity(n),homeKey:pins[n].key}))
 const [x,y]=[a.address,b.address]
 const [l,r]=[a,b].map(m=>client(m,transport,pins))
 const [left,right]=[a,b].map(m=>resident(m,transport,pins))
 const round={}
 let calls=0
 try{
  const grants=await Promise.allSettled([l.allow(y,['text'],0.25),r.allow(x,['text'],0.25)])
  must(grants.every(g=>g.status==='fulfilled'&&g.value.mask===1&&g.value.rev===1))
  const {ticket}=await right.enable(x,model,300)
  const job=await left.post(y,ticket,model,first,20)
  console.log('Cloud job accepted',job.state)
  for(let i=0;i<18;i++){
   await sleep(i?4000:23500)
   const result=await right.get(x,ticket)
   if(result.state==='done'){round.cloud=result.bundle;break}
   must(['queued','running','scheduled','waiting','leased'].includes(result.state))
  }
  const info=inspect(round.cloud,pins,ticket)
  const other=await left.get(y,ticket)
  must(inspect(other.bundle,pins,ticket).proof===info.proof)
  const question=second(round.cloud.answer.p.output)
  const ask=r.prepare(x,'text','/ask '+question)
  must((await r.submit(ask)).data.state==='delivered')
  const listener=await armOnce({me:a,peer:y,profile:pins,transport,expectedGrant:grants[0].value,messageId:ask.p.id,
   answer:async(text,signal)=>{
    must(text===question&&++calls===1)
    const out=(await infer(text,signal)).trim()
    must(/^52[.!]?$/.test(out))
    return out
   },save:()=>{}})
  const received=await listener.poll()
  must(received.acknowledged&&received.state==='delivered'&&calls===1)
  const message=(await r.inbox(x)).find(m=>m.id===received.reply)
  must(message?.value.startsWith('↪ Agent · '))
  const output=message.value.slice('↪ Agent · '.length)
  await r.read(x,received.reply)
  round.local=await getReceipt({me:a,peer:y,request:ask.p.id,profile:pins,transport})
  const verified=verifyReceipt(round.local,pins)
  must(verified.reply===received.reply)
  round.declarations=[a,b].map(m=>stamp(m.signing,'exchange43',{previous:info.proof,code:verified.code,question,engine,digest,output}))
 }catch(e){
  console.error('Exchange stopped',e.status??e.name,e.code,e.cause?.code,e.stack.split('\n').slice(1,4))
  throw e
 }finally{
  const close=await Promise.allSettled([[a,l,y],[b,r,x]].map(async([me,c,peer])=>{
   const cli=controlled(me,peer,pins,transport)
   let state
   for(let n=0;n<4;n++){
    try{state=await cli.close();if(state.ok)break}catch(e){console.error('Grant check',e.name,e.status,e.code,e.cause?.code)}
    await sleep(2500)
   }
   must(state?.ok&&state.state==='closed',409)
   return readRetry(async()=>{
    const query=stamp(me.signing,'grant',{id:id(),at:now(),src:me.address,dst:peer})
    const {receipt}=await c.submit(query)
    const record={query,receipt}
    closed(record,me.address,peer)
    return record
   },sleep)
  }))
  for(const v of close)if(v.status==='rejected')console.error(v.reason.name,v.reason.status,v.reason.stack.split('\n').slice(1,4))
  console.log('Signed closures',close.filter(v=>v.status==='fulfilled').length)
  must(close.every(v=>v.status==='fulfilled'))
  round.closures=close.map(v=>v.value)
 }
 const report=audit(round,target)
 writeFileSync(file,JSON.stringify(round,null,2)+'\n',{flag:'wx',mode:0o600})
 return report
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [action,file]=process.argv.slice(2)
 must(['verify','--live'].includes(action)&&process.argv.length===4)
 console.log(action==='verify'?audit(JSON.parse(readFileSync(file))):await run(file))
}
