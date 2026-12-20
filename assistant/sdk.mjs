// One consenting peer, one explicit /ask, one model invocation. No shell or tools.
import {client,pins} from '../mesh/sdk.mjs'
import {home,address,now,id,hex,ref,exact,stamp,proof,route,check,must} from '../mesh/wire.mjs'
import {setTimeout as pause} from 'node:timers/promises'
import {Buffer} from 'node:buffer'

import {verifyOpening} from './later-protocol.mjs'
import {binding,limits} from '../talk/protocol.mjs'
const prefix='/ask ',replyPrefix='↪ Agent · '
const digest=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x)
const integer=Number.isSafeInteger
const suspicious=/(?:-----BEGIN [^-]*PRIVATE KEY-----|\b(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[\w-]{12,}|\b(?:Authorization|Bearer|api[-_ ]?key|access[-_ ]?token|password|private[-_ ]?key)\s*[:= ]\s*\S{4,}|\beyJ[\w-]{8,}\.[\w-]{6,}\.[\w-]+)/iu
function safeText(s,max){
 return typeof s==='string'&&s.trim().length>0&&Buffer.byteLength(s)<=max&&s.isWellFormed()&&
  !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(s)&&!suspicious.test(s)
}
export function asQuestion(value){
 if(typeof value!=='string'||!value.startsWith(prefix))return null
 const question=value.slice(prefix.length)
 return safeText(question,900)?question.trim():null
}
export function asLater(value){
 if(typeof value!=='string'||!value.startsWith('/later '))return null
 const q=asQuestion(prefix+value.slice(7))
 return q&&!/^\/(?:ask|later)(?:\s|$)/iu.test(q)&&!q.startsWith(replyPrefix)?q:null
}
export function asTurn(value,token){
 if(typeof token!=='string'||!/^[0-9a-f]{16}$/.test(token))return null
 const start='/talk '+token+' '
 if(typeof value!=='string'||!value.startsWith(start))return null
 const q=asQuestion(prefix+value.slice(start.length))
 return q&&Buffer.byteLength(q)<=limits.questionBytes&&!/^(?:\/|↪|↗)/u.test(q)?q:null
}
function context({me,peer,profile=pins,transport=fetch}){
 const src=me.address,node=profile[home(src)],remote=profile[home(peer)]
 must(node&&remote&&me.homeKey===node.key&&home(src)!==home(peer)&&node.key!==remote.key&&address(src)[2]!==address(peer)[2],403)
 const c=client(me,transport,profile)
 const make=(kind,fields)=>stamp(me.signing,kind,{src,dst:peer,id:id(),at:now(),...fields})
 async function post(q){
  const r=await transport(node.url+'/v1/cmd',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(q),signal:AbortSignal.timeout(20000)})
  must(r.ok,r.status)
  const s=await r.text()
  must(s.length<60000,413)
  return proof(JSON.parse(s),node.key,'proof',q)
 }
 async function confirm(q,state,result=''){
  const d=await post(q),p=q.p
  exact(d,'target ticket state result deadline')
  must(d.target===p.target&&d.deadline===p.deadline&&d.ticket===(p.ticket||ref(q))&&d.state===state&&d.result===result,403)
  return d
 }
 return {me,c,peer,make,post,confirm}
}
async function settle(ctx,q,first){
 const {me,peer,c,confirm}=ctx
 const p=check(q,me.signing.key,'agent.finish','src dst id at target tag rev deadline ticket packet'+(Object.hasOwn(q.p,'booking')?' booking':''))
 const packet=JSON.parse(p.packet),{m}=route(packet)
 must(p.src===me.address&&p.dst===peer&&m.kind==='send'&&m.src===p.src&&m.dst===p.dst&&m.type==='text',403)
 const submit=()=>confirm(q,'submitted',m.id)
 // If the response vanished, reconcile the exact signed packet before retrying.
 // Nothing in this function can call a model.
 if(first)try{await submit()}catch(e){if([400,403,410,429].includes(e.status))throw e}
 let evidence
 try{evidence=await c.status(peer,m.id)}catch(e){
  if(e.status!==404||now()>=p.deadline||Math.abs(now()-p.at)>60)throw e
  await submit()
  evidence=await c.status(peer,m.id)
 }
 const data=evidence.data
 must(data.tag===ref(packet)&&['queued','delivered','read','failed','revoked','cancelled','expired'].includes(data.state),403)
 const info={request:p.target,reply:m.id,state:data.state,acknowledged:false,evidence}
 if(['read','delivered'].includes(data.state)){
  try{
   const ack=await c.read(peer,p.target)
   info.acknowledged=ack.id===p.target&&ack.state==='read'
  }catch{/* retain signed reply status even when the read receipt could not be confirmed */}
 }
 return info
}
export function reconcile(options,command){
 return settle(context(options),command,false)
}
async function guarded(answer,question,verify,deadline,signal,timeoutMs){
 const controller=new AbortController()
 let checking=false,heartbeat,clock,stop
 try{
  const end=new Promise((_,reject)=>{
   stop=()=>{controller.abort();reject(Object.assign(Error('Stopped'),{status:410}))}
   signal?.addEventListener('abort',stop,{once:true})
   clock=setTimeout(stop,Math.min(timeoutMs,(deadline-now()-5)*1000))
   heartbeat=setInterval(async()=>{
    if(checking)return
    checking=true
    try{await verify()}catch{stop()}finally{checking=false}
   },12000)
  })
  signal?.throwIfAborted()
  return await Promise.race([end,Promise.resolve().then(()=>answer(question,controller.signal))])
 }finally{
  clearInterval(heartbeat);clearTimeout(clock)
  signal?.removeEventListener('abort',stop)
 }
}
export async function armOnce(options){
 const {answer,save,messageId,listenSeconds,signal,timeoutMs=95000}=options
 must(typeof answer==='function'&&typeof save==='function')
 must(integer(timeoutMs)&&timeoutMs>=1&&timeoutMs<=105000)
 const booked=options.reservation!==undefined
 const dialogue=options.dialogue!==undefined
 if(dialogue)must(booked,403)
 const turn=dialogue?binding(options.reservation,options.dialogue,options.profile||pins):null
 const later=booked?verifyOpening(options.reservation,options.profile||pins):null
 if(booked){
  must(later.src===options.me.address&&later.dst===options.peer&&later.policy===options.policy,403)
  must(messageId===undefined&&listenSeconds===undefined&&now()<later.until-15,410)
 }else must((hex(messageId)&&listenSeconds===undefined)||(messageId===undefined&&integer(listenSeconds)&&listenSeconds>=1&&listenSeconds<=180))
 signal?.throwIfAborted()
 const ctx=context(options),{peer,c,make,post,confirm}=ctx
 const g=await c.grant(peer),rev=g.rev
 must(integer(rev)&&rev>0&&integer(g.until)&&g.until>now()+15&&(g.mask&1),403)
 if(options.expectedGrant!==undefined){
  const expected=options.expectedGrant
  must(expected&&expected.rev===rev&&expected.mask===g.mask&&expected.until===g.until,403)
 }
 const scope=booked?{booking:later.booking}:{}
 if(booked)must(rev===later.rev&&g.until>=later.until,403)
 const pending=async()=>{
  const rows=await post(booked?make('agent.waiting',scope):make('agent.pending',{rev}))
  must(Array.isArray(rows)&&rows.length<=120,403)
  for(const r of rows){
   exact(r,'id tag until')
   must(hex(r.id)&&digest(r.tag)&&integer(r.until),403)
  }
  return rows
 }
 // Ignore the entire pre-existing inbox, even items beyond the normal page of four.
 const seen=new Set(messageId||booked?[]:(await pending()).map(r=>r.id))
 const until=booked&&options.follow===true?Math.min(g.until,later.until)-15:Math.min(now()+(listenSeconds||60),g.until,later?.until??Infinity)
 let busy=false,used=false
 async function poll(){
  must(!busy&&!used,409)
  busy=true
  try{
   signal?.throwIfAborted()
   must(now()<until,410)
   const rows=await pending()
   for(const row of rows){
    if(seen.has(row.id)||(messageId&&messageId!==row.id))continue
    const deadline=Math.min(now()+155,row.until,g.until,later?.until??Infinity)
    const meta={target:row.id,tag:row.tag,rev,deadline,...scope}
    if(deadline<=now()+15){seen.add(row.id);continue}
    const {packet}=await post(make('agent.get',meta))
    const msg=c.openPacket(peer,packet)
    must(ref(packet)===row.tag&&msg.id===row.id&&msg.type==='text'&&msg.at>=(later?.opens??now()-600)&&msg.at<=now()+60,403)
    const question=turn?asTurn(msg.value,turn.token):booked?asLater(msg.value):asQuestion(msg.value)
    seen.add(row.id)
    if(question===null)continue
    signal?.throwIfAborted()
    must(now()<until,410)
    used=true
    const take=make('agent.take',meta)
    const {ticket}=await confirm(take,'working')
    const verify=async()=>{
     signal?.throwIfAborted()
     await confirm(make('agent.check',{...meta,ticket}),'working')
     signal?.throwIfAborted()
     must(now()<deadline-5,410)
    }
    let handed=false
    try{
     await verify()
     must(now()<until,410)
     const output=await guarded(answer,question,verify,deadline,signal,timeoutMs)
     must(safeText(output,turn?limits.answerBytes:1800),422)
     await verify()
     const reply=c.prepare(peer,'text',replyPrefix+output.trim())
     const finish=make('agent.finish',{...meta,ticket,packet:JSON.stringify(reply)})
     // Only signed routing metadata and ciphertext are journalled. Never save prompts or model inputs.
     await save(structuredClone(finish))
     signal?.throwIfAborted()
     must(now()<deadline,410)
     handed=true
     return await settle(ctx,finish,true)
    }finally{
     if(!handed)await confirm(make('agent.stop',{...meta,ticket}),'stopped').catch(()=>{})
    }
   }
   if(messageId)throw Object.assign(Error('No eligible message'),{status:404})
   return null
  }finally{busy=false}
 }
 async function wait(){
  while(now()<until){
   const result=await poll()
   if(result)return result
   await pause(Math.min(6000,Math.max(1,(until-now())*1000)),undefined,{signal})
  }
  throw Object.assign(Error('No request in the authorized interval'),{status:410})
 }
 return {poll,wait,until,rev,get claimed(){return used}}
}
