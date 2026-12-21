// Local process only. The test never opens a listener or contacts the Internet.
import {createInterface} from 'node:readline'
import {world} from '../../joint/fixture.mjs'
import {listenProfile,authorizeListener} from '../../messenger/listen.mjs'
import {claim} from '../../messenger/names.mjs'
import {checkHandoff} from '../../delivery/handoff.mjs'
import {checkReceipt} from '../../delivery/node.mjs'
import {setTimeout as pause} from 'node:timers/promises'
import {id,hash,now,stamp as signTestFrame} from '../../mesh/wire.mjs'
import {armOnce} from '../../assistant/sdk.mjs'
import {prepareReservation,activate,evidence,verifyLater,release} from '../../assistant/later.mjs'
import {authorize,turnPolicy,binding} from '../../talk/protocol.mjs'
import {encodeCard} from '../../talk/card.mjs'
import {verifyTalk} from '../../talk/receipt.mjs'
const cleanup=[]
const w=world({mock:{timers:{enable(){},tick(){}}},after:f=>cleanup.push(f)})
const output=value=>process.stdout.write(JSON.stringify(value)+'\n')
const streams=[]
function bind(h){
 h.ctx.getWebSockets=()=>streams.filter(w=>w.h===h&&!w.ended)
}
for(const h of Object.values(w.nodes))bind(h)
function startListener(h,base,data){
 const request=new Request(base+'/v1/listen',{headers:{'Upgrade':'websocket',
  'Sec-WebSocket-Protocol':listenProfile.protocol,'X-Agent-Link-Listen':data}})
 const sub=authorizeListener(h,request)
 const ws={h,attachment:sub.attachment,frames:[sub.ready],readyAt:JSON.parse(sub.ready).p.at,
  deserializeAttachment(){return structuredClone(this.attachment)},
  serializeAttachment(a){this.attachment=structuredClone(a)},
  send(text){this.frames.push(text)},close(code){this.ended=code}}
 streams.push(ws)
 return streams.length-1
}
const node=w.mailbox[1]
const talks=new Map()
let earlyReview=null
async function offer(peer, change) {
 const me=w.agents[1], opts={me,peer,profile:w.pins,transport:w.transport,
  expectedGrant:await node.grant(peer)}
 let s=talks.get(peer)
 if(!s||change==='fresh'){
  const plan=authorize({...opts,policy:hash(id()),turns:3,seconds:500})
  s={plan,index:0,previous:'',hits:0}
  talks.set(peer,s)
 }
 if(s.open&&!['fresh','broken'].includes(change)){
  const record=await evidence(opts,s.open)
  s.previous=verifyLater(record,w.pins).code
 }
 if(change==='broken')s.previous=hash(id())
 ++s.index
 const dialogue={plan:s.plan,index:s.index,previous:s.previous}
 const ctx={...opts,policy:turnPolicy(s.plan,s.index,s.previous),endBy:s.plan.p.until,seconds:s.plan.p.until-now()}
 const q=await prepareReservation(ctx),approval=await activate(ctx,q)
 const a=binding(approval,dialogue,w.pins)
 s.open=q
 s.release=()=>release(ctx,q)
 // Early timer wakeups must never move a signed card outside its authorized interval.
 // A test of sustained conversation can run inside the interval rather
 // than on its first tick. Boundary tests retain the normal opening time.
 const ready=a.opens+(change==='settled'?1:0)
 while(now()<ready)await pause(Math.max(5,ready*1000-Date.now())+35)
 s.once=await armOnce({...ctx,reservation:approval,dialogue,follow:true,save:async()=>{},
  answer:async text=>{s.hits+=1;return 'test answer '+s.index}})
 const value=encodeCard(a,dialogue,approval)
 const {data}=await node.submit(node.prepare(peer,'text',value))
 return {id:data.id,booking:a.booking,turn:s.index}
}
output({pins:w.pins,peer:w.addresses[1]})
async function run({op,base,path,data,peer,id,value,scopes,kind,parent}){
 if(op==='steady-test-relay'){
  // This isolated fixture simulates a relay with a stable UTC source,
  // distinct from a guest clock that can step backwards during WSL sync.
  const wall=Date.now
  let last=wall()
  Date.now=()=>last=Math.max(last,wall())
  return true
 }
 if(op==='regress-listener-hint'){
  const ws=streams[id],m=JSON.parse(ws.frames[0]).p
  if(!ws||m.kind!=='listen.hint'||m.seq!==1)throw Error('expected first hint')
  ws.frames[0]=JSON.stringify(signTestFrame(ws.h.key,'listen.hint',{
   for:m.for,seq:m.seq,until:m.until,at:ws.readyAt-1}))
  return true
 }
 if(op==='start-listener'){
  const name=Object.keys(w.pins).find(name=>w.pins[name].url===base)
  return startListener(w.nodes[name],base,data)
 }
 if(op==='next-event'){
  const ws=streams[id]
  return {text:ws.frames.shift()||null,closed:ws.ended||null}
 }
 if(op==='end-listener'){streams[id].close(1000);return true}
 if(op==='step-back'){
  // Fixture-only, signed by the test mailbox. Regress the outer timestamp
  // once, after a real hop, without touching the client's wall clock.
  const h=Object.entries(w.pins).find(([,v])=>v.url===base)
  if(!h||![0,1].includes(value))throw Error('unknown test')
  const home=w.nodes[h[0]],reply=home.reply
  home.reply=function(cmd,view){
   if(cmd.p.kind!=='contact.service.readback'||cmd.p.repair!==value)return reply.call(home,cmd,view)
   home.reply=reply
   const save=Date.now
   Date.now=()=>1000*(view.hop.p.at-1)
   try{return reply.call(home,cmd,view)}finally{Date.now=save}
  }
  return true
 }
 if(op==='review-before-open'){
  if(earlyReview||!Number.isSafeInteger(value)||Math.abs(now()-value)>30)throw Error('local test clock')
  earlyReview={peer,opens:value}
  return true
 }
 if(op==='post'){
  const entry=Object.entries(w.pins).find(([,h])=>h.url===base)
  if(!entry||!/^\/v1\/(cmd|alias(?:\?id=[a-z0-9-]+)?)$/.test(path))throw Error('unexpected route')
  const submit=()=>w.nodes[entry[0]].fetch(new Request(base+path,data===null?{}:{
   method:'POST',body:data,headers:{'content-type':'application/json','content-length':String(Buffer.byteLength(data))}}))
  const q=earlyReview&&data&&JSON.parse(data).p
  let res
  if(q&&q.kind==='talk.review'&&q.src===earlyReview.peer&&q.target&&q.reply){
   // The fixture processes one local line at a time. Regress its UTC only
   // during this observation and let the real relay check the lease.
   const real=Date.now,stamp=1000*earlyReview.opens-1
   earlyReview=null
   Date.now=()=>stamp
   try{res=await submit()}finally{Date.now=real}
  }else res=await submit()
  return {status:res.status,response:await res.text()}
 }
 if(op==='node-name')return w.nodes.pine.claim(claim(w.agents[1],value))
 if(op==='node-grant')return node.allow(peer,scopes,1)
 if(op==='node-cut')return node.cut(peer)
 if(op==='node-read')return node.read(peer,id)
 if(op==='node-inbox')return node.inbox(peer)
 if(op==='node-send')return (await node.submit(node.prepare(peer,kind,value,parent||''))).data
 if(op==='node-status'){
  const {q:query,receipt}=await node.status(peer,id)
  return {query,receipt}
 }
 if(op==='node-handoff')return checkHandoff(value.out,value.in,value.code,w.pins)
 if(op==='node-verify')return checkReceipt(value,w.pins)
 if(op==='verify-talk')return verifyTalk(value,w.pins)
 if(op==='offer')return offer(peer,value)
 if(op==='release')return talks.get(peer).release()
 if(op==='perform'){
  const x=await talks.get(peer).once.poll()
  return x?{reply:x.reply,request:x.request}:null
 }
 if(op==='hits')return talks.get(peer)?.hits||0
 if(op==='inferences')return w.providers.length
 throw Error('unknown test action')
}
try{
 for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  try{output({value:await run(JSON.parse(line))})}
  catch(e){output({error:e.status||'fixture failure'})}
 }
}finally{for(const f of cleanup)f()}
