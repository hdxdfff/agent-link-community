// One foreground conversation. No implicit model restart, global transcript or remote tools.
import {setTimeout as pause} from 'node:timers/promises'
import {now,must,ref} from '../mesh/wire.mjs'
import {client} from '../mesh/agent.mjs'
import {armOnce} from '../assistant/sdk.mjs'
import {messengerPins} from '../assistant/receipt.mjs'
import {activate,evidence,prepareReservation,release,verifyLater} from '../assistant/later.mjs'
import {authorize,binding,turnPolicy} from './protocol.mjs'
import {encodeCard} from './card.mjs'
import {seal} from './receipt.mjs'
import {capacity} from './capacity.mjs'

const active=new Set()
const transient=e=>[502,503,504].includes(e.status)||e.name==='TimeoutError'||
 ['ECONNRESET','ENETUNREACH','ENETDOWN','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(e.cause?.code)

export async function converse(options){
 const {me,peer,expectedGrant,answer,save,signal,profile=messengerPins,transport=fetch,
  sleep=pause,notify=()=>{}}=options
 must(typeof answer==='function'&&typeof save==='function'&&typeof notify==='function')
 const plan=authorize(options),src=plan.p.src
 const c=client(me,transport,profile)
 must(!active.has(src),409)
 active.add(src)
 const rounds=[],history=[]
 const persist=(event,index,data)=>save({event,index,data:structuredClone(data)})
 let previous='',other,until=plan.p.until,open,started=false
 function live(margin=0){
  signal?.throwIfAborted()
  must(now()<until-margin,410)
 }
 async function wait(seconds){
  live()
  await sleep(Math.min(seconds,until-now())*1000,undefined,{signal})
  live()
 }
 async function waitForOpening(opens){
  // Timers use elapsed time. The signed envelope and the recipient use UTC.
  // Re-read UTC even when a wait resolved successfully. A clock that stalls
  // or jumps must not produce an early card or hold the reservation forever.
  const cutoff=performance.now()+Math.max(0,opens*1000-Date.now())+3000
  for(let woke=0;;woke++){
   live(15)
   const remaining=opens*1000-Date.now()
   if(remaining<=0&&now()>=opens)return
   const budget=cutoff-performance.now()
   must(woke<12&&budget>0,410)
   await sleep(Math.max(1,Math.min(budget,remaining+20)),undefined,{signal})
  }
 }
 // Retry read-only operations only. A claim, a write or a model call is never replayed here.
 async function poll(action,claimed=()=>false){
  let faults=0
  for(let n=0;n<120;n++){
   live()
   try{
    const v=await action()
    if(v)return v
    faults=0
   }catch(e){
    if(claimed()||!transient(e)||++faults>3)throw e
   }
   await wait(faults?4*2**(faults-1):n<5?3:n<12?5:10)
  }
  must(false,410)
 }
 async function checkGrant(){
  const g=await c.grant(peer)
  must(g.rev===plan.p.rev&&g.mask===1&&g.until===expectedGrant.until&&g.until>=until,403)
 }
 const base={me,peer,profile,transport,expectedGrant}
 try{
  live()
  await checkGrant()
  const {summary}=await capacity({me,profile,transport,turns:plan.p.turns})
  if(!summary.enough){
   await notify({state:'insufficient',...summary})
   must(false,429)
  }
  live(59)
  await persist('plan',0,plan)
  started=true
  for(let index=1;index<=plan.p.turns;index++){
   live(59)
   const dialogue={plan,index,previous}
   const ctx={...base,policy:turnPolicy(plan,index,previous),endBy:until,seconds:until-now()}
   const query=await prepareReservation(ctx)
   await persist('intent',index,query)
   live(15)
   open=query
   const reservation=await activate(ctx,query)
   const a=binding(reservation,dialogue,profile)
   other??=a.other
   must(a.other===other&&a.until<=until&&(index===1||a.opens>rounds.at(-1).read.receipt.p.at),403)
   until=a.until
   await persist('opening',index,reservation)
   await waitForOpening(a.opens)
   live(15)
   let question,reply
   const turn=await armOnce({...ctx,reservation,dialogue,follow:true,signal,
    save:finish=>persist('finish',index,finish),
    answer:async(text,abort)=>{
     live(5)
     must(question===undefined,409)
     question=text
     const messages=history.concat({role:'user',content:text})
     reply=await answer(messages.map(m=>({...m})),abort)
     return reply
    }})
   live(15)
   const message=encodeCard(a,dialogue,reservation)
   const invitation=c.prepare(peer,'text',message)
   live(15)
   must(invitation.p.at>=a.opens&&invitation.p.at<a.until-15,410)
   const {data}=await c.submit(invitation)
   must(['delivered','read'].includes(data.state),409)
   await notify({state:'ready',index,until,id:data.id})
   const result=await poll(()=>turn.poll(),()=>turn.claimed)
   open=null
   live()
   must(['queued','delivered','read'].includes(result.state),410)
   await notify({state:'sent',index,request:result.request,reply:result.reply})
   // agent.receipt is available only when BOTH directions have a confirmed read.
   const r=await poll(async()=>{
    live()
    const {data:d}=await c.status(peer,result.reply)
    must(d.tag===result.evidence.data.tag,403)
    must(['queued','delivered','read'].includes(d.state),410)
    if(d.state==='queued')return null
    if(!result.acknowledged){
     const ack=await c.read(peer,result.request)
     must(ack.id===result.request&&ack.state==='read',409)
     result.acknowledged=true
    }
    if(d.state!=='read')return null
    return evidence(ctx,query)
   })
   const verified=verifyLater(r,profile)
   must(verified.request===result.request&&verified.reply===result.reply&&ref(r.approval.query)===a.booking,403)
   live()
   must(r.read.receipt.p.at<=until,410)
   await persist('read',index,r)
   rounds.push(r)
   previous=verified.code
   history.push({role:'user',content:question},{role:'assistant',content:reply.trim()})
   await notify({state:'read',index,code:previous})
  }
  const proof=seal(me,plan,rounds,profile)
  await persist('closed',rounds.length,proof)
  return proof
 }catch(e){
  // The durable intent can be inspected and stopped, never resumed for inference.
  if(open)await release(base,open).catch(()=>{})
  if(started&&rounds.length<plan.p.turns){
   try{await persist('closed',rounds.length,seal(me,plan,rounds,profile))}catch{}
  }
  throw e
 }finally{
  history.length=0
  active.delete(src)
 }
}
