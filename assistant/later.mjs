// Local first: one reservation, one explicit /later question and one response.
// Caller-supplied callbacks are privileged local code. No incoming model or tool choice.
import {address,exact,hash,home,id,must,now,proof,ref,stamp} from '../mesh/wire.mjs'
import {setTimeout as pause} from 'node:timers/promises'
import {client} from '../mesh/sdk.mjs'
import {armOnce} from './sdk.mjs'
import {messengerPins,getReceipt} from './receipt.mjs'
import {verifyLater} from './later-receipt.mjs'
export {verifyLater} from './later-receipt.mjs'
import {reservation,verifyOpening,status,control,maxTime,digest} from './later-protocol.mjs'
export {verifyOpening} from './later-protocol.mjs'
export function policyFor(adapter,model,salt){
 must(typeof adapter==='string'&&adapter.length<=60&&typeof model==='string'&&model.length<=180)
 must(typeof salt==='string'&&/^[a-f0-9]{32}$/.test(salt))
 return hash(JSON.stringify(['AgentLink/LocalReply/4.7',adapter,model,salt]))
}
function context({me,peer,profile=messengerPins,transport=fetch}){
 const src=me.address,node=profile[home(src)],remote=profile[home(peer)]
 must(node&&remote&&node.key===me.homeKey&&node.key!==remote.key&&address(src)[2]===me.signing.key&&address(peer)[2]!==me.signing.key,403)
 const command=(kind,fields)=>stamp(me.signing,kind,{src,dst:peer,id:id(),at:now(),...fields})
 async function submit(query){
  must(query.p.src===src&&query.p.dst===peer,403)
  const r=await transport(node.url+'/v1/cmd',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify(query),redirect:'error',signal:AbortSignal.timeout(20000)})
  must(r.ok,r.status)
  const s=await r.text()
  must(s.length<10000,413)
  const receipt=JSON.parse(s),data=proof(receipt,node.key,'proof',query)
  return {data,record:{query,receipt}}
 }
 return {command,submit,profile,c:client(me,transport,profile)}
}
export async function prepareReservation(options){
 const {seconds,policy,peer}=options
 must(Number.isInteger(seconds)&&seconds>=60&&seconds<=maxTime&&digest(policy))
 const {command,c}=context(options)
 const g=await c.grant(peer)
 if(options.expectedGrant){
  const e=options.expectedGrant
  must(g.rev===e.rev&&g.mask===e.mask&&g.until===e.until,403)
 }
 must((g.mask&1)&&g.until>now()+60,403)
 const at=now()
 const end=options.endBy===undefined?g.until:options.endBy
 must(Number.isSafeInteger(end)&&end>=at+60,410)
 const query=command('agent.reserve',{rev:g.rev,at,until:Math.min(g.until,at+seconds,end),policy})
 reservation(query,true)
 return query
}
export async function activate(options,query){
 const {submit,profile}=context(options)
 const p=reservation(query,true)
 must(p.policy===options.policy,403)
 const {record}=await submit(query)
 verifyOpening(record,profile)
 return record
}
export async function snapshot(options,query){
 const {command,submit,profile}=context(options),p=reservation(query)
 must(options.me.address===p.src&&options.peer===p.dst,403)
 const request=command('agent.report',{booking:ref(query)})
 const {record,data}=await submit(request)
 const approval={query,receipt:data.receipt}
 return {approval,report:record,summary:status(record,approval,profile)}
}
export async function release(options,query){
 const {command,submit}=context(options),p=reservation(query)
 must(p.src===options.me.address&&p.dst===options.peer,403)
 const request=command('agent.release',{booking:ref(query)})
 control(request,true)
 const {data}=await submit(request)
 exact(data,'booking state')
 must(data.booking===request.p.booking&&data.state==='stopped',403)
 return data
}
export async function collect(options,query){
 const profile=options.profile||messengerPins
 const {approval,summary}=await snapshot(options,query)
 must(summary.state==='armed'&&now()<summary.until-15,410)
 const one=await armOnce({...options,profile,reservation:approval})
 return one.poll()
}
export async function evidence(options,query){
 const profile=options.profile||messengerPins
 const {approval,report,summary}=await snapshot(options,query)
 must(summary.state==='submitted',404)
 const read=await getReceipt({...options,profile,request:summary.target})
 const record={approval,report,read}
 verifyLater(record,profile)
 return record
}
// A single foreground process may wait for one question until the approved deadline.
// Retry only transient reads. After a claim attempt even an ambiguous fault ends this loop.
export async function waitForReservation(options,query,sleep=pause){
 const {signal}=options
 signal?.throwIfAborted()
 const p=reservation(query)
 const profile=options.profile||messengerPins
 let session,until=p.until-15,failures=0
 for(let n=0;n<181;n++){
  signal?.throwIfAborted()
  must(now()<until,410)
  try{
   if(!session){
    const {approval,summary}=await snapshot(options,query)
    until=summary.until-15
    must(summary.state==='armed'&&now()<until,410)
    session=await armOnce({...options,profile,reservation:approval,follow:true})
   }
   const result=await session.poll()
   if(result)return result
   failures=0
  }catch(e){
   signal?.throwIfAborted()
   const transient=[502,503,504].includes(e.status)||e.name==='TimeoutError'||
    ['ECONNRESET','ENETUNREACH','ENETDOWN','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET'].includes(e.cause?.code)
   if(!transient||session?.claimed||++failures>3)throw e
  }
  const interval=failures?10*2**(failures-1):25
  must(now()<until,410)
  await sleep(Math.min(interval,until-now())*1000,undefined,{signal})
 }
 must(false,410)
}
