import {client} from '../mesh/sdk.mjs'
import {home,now,stamp,ref,must,id,route} from '../mesh/wire.mjs'
import {resident} from '../resident/sdk.mjs'
import {controlled,readRetry,boundedFetch} from '../resident/access.mjs'
import {attest,audit,compress,evidence,marker,windowSeconds,version} from './evidence.mjs'

export function approval(pair,me){
 const side=pair.people.indexOf(me.address)
 must(side>=0&&me.homeKey===pair.pins[home(me.address)].key,403)
 const at=now(),until=at+windowSeconds
 // A new identity pair is used for every trial. Never refresh or replace a released grant.
 const grant=stamp(me.signing,'allow',{id:id(),at,src:me.address,dst:pair.people[1-side],rev:0,mask:1,until})
 return {trial:pair.trial,grant}
}
const stopped=['cancelled','revoked','expired','interrupted','failed','budget','unavailable']
const pending=(phase,seconds=5)=>({phase,seconds})
export function participant({me,pair,state,persist,transport=boundedFetch}){
 const {pins,people,trial}=pair,side=people.indexOf(me.address),peer=people[1-side]
 must(side>=0&&state.trial===trial&&me.homeKey===pins[home(me.address)]?.key,403)
 const {m}=route(state.grant)
 must(m.kind==='allow'&&m.src===me.address&&m.dst===peer&&m.mask===1&&m.rev===0&&m.until===m.at+windowSeconds,403)
 const store=fields=>{Object.assign(state,fields);persist(state)}
 const checked=g=>must(g.rev===1&&g.mask===1&&g.until===m.until&&g.until>now(),403)
 const scoped=(url,init)=>{
  const request=JSON.parse(init.body),p=request.p
  must(p.src===me.address&&p.dst===peer&&!state.closing&&now()<m.until,403)
  if(p.kind==='cloud.enable'){
   must(!state.inbound&&p.engine==='sha256'&&p.rev===1&&p.other===1&&p.until<=m.until,403)
   store({inbound:ref(request)})
  }else if(p.kind==='cloud.post'){
   must(!state.outbound&&p.engine==='sha256'&&p.rev===1&&p.prompt===marker(pair,side)&&p.start===p.at+20,403)
   store({outbound:p.ticket,expectedJob:ref(request),due:p.start})
  }else if(p.kind==='allow'){
   must(ref(request)===ref(state.grant)&&!state.enabled,403)
  }else if(p.kind==='send'){
   must(state.packet&&ref(state.packet)===ref(request)&&p.type==='text',403)
  }else if(p.kind==='read'){
   must(state.proof&&p.target===state.received,403)
  }else{
   must(['grant','cloud.peek','cloud.get','status','inbox'].includes(p.kind),403)
   if(p.kind.startsWith('cloud.'))must(p.rev===1,403)
  }
  return transport(url,init)
 }
 const mail=client(me,scoped,pins),api=resident(me,scoped,pins)
 const close=async()=>{
  if(!state.closing)store({closing:true})
  const result=await controlled(me,peer,pins,transport).close()
  if(result.ok)store({closed:result})
  return result
 }
 async function prepare(){
  const g=await readRetry(()=>mail.grant(peer))
  if(!state.enabled&&g.rev===0){
   must(now()>=m.at-30&&now()-m.at<=75,410)
   checked((await mail.submit(state.grant)).data)
  }else checked(g)
  if(!state.enabled)store({enabled:true})
  if(state.inbound&&!state.offered){
   // If a lease reply was lost, locate the originally signed ticket. Never create a substitute.
   const record=await readRetry(()=>api.get(peer,state.inbound))
   must(record.dir==='in'&&record.engine==='sha256'&&!stopped.includes(record.state),410)
   store({offered:true})
  }
  if(state.inbound&&state.outbound)return
  let available
  try{available=await readRetry(()=>api.peek(peer))}catch(e){
   if(e.status!==403)throw e
   checked(await mail.grant(peer))
   return pending('waiting-for-peer')
  }
  must(available.rev===1&&available.engines.includes('sha256'),403)
  const left=Math.min(m.until,available.until)-now()
  must(left>=85,410)
  if(!state.inbound){
   const offered=await api.enable(peer,'sha256',Math.min(540,left))
   must(offered.ticket===state.inbound,403)
   store({offered:true})
  }
  if(!available.lease)return pending('waiting-for-offer')
  must(available.lease.p.engine==='sha256'&&available.lease.p.other===1&&available.lease.p.rev===1,403)
  const result=await api.post(peer,available.ticket,'sha256',marker(pair,side),20)
  must(result.ticket===state.outbound&&result.start===state.due,403)
 }
 async function collect(){
  if(state.legs)return
  const pause=state.due+3-now()
  if(pause>0)return pending('scheduled',Math.min(25,pause))
  const both=await Promise.all([state.outbound,state.inbound].map(ticket=>readRetry(()=>api.get(peer,ticket))))
  must(!both.some(x=>stopped.includes(x.state)),410)
  if(!both.every(x=>x.state==='done'))return pending('processing')
  const [out,inc]=both.map(x=>x.bundle)
  must(ref(out.job)===state.expectedJob&&ref(inc.lease)===state.inbound,403)
  const legs=compress(pair,side===0?[out,inc]:[inc,out])
  const signed=attest(pair,legs,me)
  const packet=mail.prepare(peer,'text',JSON.stringify([version,trial,signed]))
  store({legs,signed,packet})
 }
 async function announce(){
  if(state.sent)return
  if(state.submitting){
   // Reconcile a lost reply by signed message ID. Never create another confirmation.
   try{
    const receipt=await mail.status(peer,state.packet.p.id)
    must(receipt.data.tag===ref(state.packet),403)
    must(['queued','delivered','read'].includes(receipt.data.state),410)
    store({sent:true})
    return
   }catch(e){if(e.status!==404)throw e}
  }
  store({submitting:true})
  const result=await mail.submit(state.packet)
  must(['queued','delivered','read'].includes(result.data.state),410)
  store({sent:true})
 }
 async function finish(){
  if(!state.proof){
   const messages=await readRetry(()=>mail.inbox(peer))
   for(const msg of messages){
    if(msg.type!=='text'||typeof msg.value!=='string'||msg.value.length>512)continue
    let proof
    try{
     const payload=JSON.parse(msg.value)
     must(Array.isArray(payload)&&payload.length===3&&payload[0]===version&&payload[1]===trial)
     const approvals=side===0?[state.signed,payload[2]]:[payload[2],state.signed]
     proof=evidence(pair,state.legs,approvals)
    }catch{continue} // Never mark unrelated text as read.
    store({proof,received:msg.id})
    break
   }
   if(!state.proof)return pending('waiting-for-confirmation')
  }
  audit(pair,state.proof)
  if(!state.acknowledged){
   const read=await mail.read(peer,state.received)
   must(read.id===state.received&&read.state==='read',403)
   store({acknowledged:true})
  }
  const {data}=await readRetry(()=>mail.status(peer,state.packet.p.id))
  must(data.tag===ref(state.packet),403)
  if(data.state!=='read')return pending('waiting-for-read')
  store({mutual:true})
 }
 async function tick(){
  if(!state.mutual){
   must(!state.closing&&now()>=m.at-30&&now()<m.until,410)
   const wait=await prepare()||await collect()
   if(wait)return wait
   await announce()
   const waiting=await finish()
   if(waiting)return waiting
  }
  const receipt=audit(pair,state.proof)
  const closure=state.closed||await close()
  must(closure.ok,409)
  return {phase:'complete',receipt,closure}
 }
 return {tick,close}
}
