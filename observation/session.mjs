import {join} from 'node:path'
import {client,verifyStatus} from '../mesh/agent.mjs'
import {stamp,now,must,id,ref,home} from '../mesh/wire.mjs'
import {assess,validate,live,agreement,pack,receive,returnID} from './protocol.mjs'
import {observe} from './review.mjs'

export function session(dir,box,transport=fetch){
 const {me,pins,save,read,has}=box
 const get=k=>has(k)?read(k):undefined
 let closing=false
 const sendLimited=async(url,opt)=>{
  must(url===pins[home(me.address)].url+'/v1/cmd'&&opt.method==='POST'&&opt.redirect==='error')
  const n=get('calls.json')??0
  must(Number.isInteger(n)&&n>=0&&n<(closing?12:10),429)
  if(!closing){
   must(!has('stopped.json'),403)
   live(plan())
  }
  save('calls.json',n+1,true)
  return transport(url,opt)
 }
 const c=client(me,sendLimited,pins)
 const plan=()=>validate(read('plan.json'))
 function info(p){
  const sender=me.address===p.source
  must(sender||me.address===p.destination,403)
  const peer=sender?p.destination:p.source
  return {sender,peer,code:agreement(p,pins)}
 }
 const grant=async(p,peer)=>{
  const g=await c.grant(peer)
  must(g.rev===1&&g.mask===12&&g.until===p.end,403)
 }
 const once=(k,meta={})=>{
  must(!has(k+'.json'),409)
  save(k+'.json',{at:now(),...meta})
 }
 const active=()=>{
  const p=plan(),{sender,peer,code}=info(p)
  must(get('approved.json')?.code===code&&!has('stopped.json'),403)
  live(p)
  return {p,sender,peer}
 }
 async function submit(p,peer,type,value,parent,mid){
  const q=c.prepare(peer,type,value,parent,mid)
  // An uncertain POST cannot be repeated. Status queries never write a new message.
  once('submitted',{id:mid,tag:ref(q)})
  const {data}=await c.submit(q)
  return {id:mid,transport:data.state}
 }
 return {
  review(p){
   validate(p)
   const {sender,peer,code}=info(p)
   if(has('plan.json'))must(info(plan()).code===code,409)
   else save('plan.json',p)
   return {role:sender?'sender':'observer',code,peer,plan:p,contacts:pins,
    scope:'One fixed report and one signed observation. Both peers allow request and result until the agreed end. Up to 12 client POSTs each including stop. No automatic report resend.'}
  },
  async approve(code){
   const p=plan(),local=info(p)
   must(code===local.code&&!has('stopped.json')&&!has('approved.json'),403)
   live(p)
   const g=await c.grant(local.peer)
   must(g.rev===0&&g.mask===0,409)
   const q=stamp(me.signing,'allow',{id:id(),at:now(),src:me.address,dst:local.peer,rev:0,mask:12,until:p.end})
   once('opening',{code})
   const {data}=await c.submit(q)
   must(data.rev===1&&data.until===p.end&&data.mask===12,403)
   once('approved',{code})
   return {ready:true,until:data.until}
  },
  async send(bytes){
   const {p,peer,sender}=active()
   must(sender&&!has('submitted.json'),409)
   const body=pack(p,bytes,pins)
   await grant(p,peer)
   return submit(p,peer,'request',body,'',p.id)
  },
  async receive(){
   const {p,peer,sender}=active()
   must(!has('observation.json')&&!has('accepting.json'),409)
   if(sender)must(has('submitted.json'),409)
   const list=await c.inbox(peer)
   if(!list.length)return {transport:'no-new-envelope',...assess(p)}
   must(list.length===1,409)
   const [item]=list
   live(p,item.at)
   let obs
   if(sender){
    must(item.type==='result'&&item.parent===p.id&&item.id===returnID(p,pins)&&item.src===peer&&item.dst===me.address,403)
    obs=item.value
    must(assess(p,obs).verified&&obs.p.at<=item.at,403)
   }else{
    const bytes=receive(p,pins,item)
    obs=observe(join(dir,'review.sqlite'),p,bytes,me)
   }
   once('accepting',{id:item.id})
   save('observation.json',obs)
   const read=await c.read(peer,item.id)
   must(read.id===item.id&&read.state==='read',409)
   once('read',{id:item.id})
   if(sender)return {saved:'observation.json',transport:'read',decision:'use the offline comparison'}
   const result=await submit(p,peer,'result',obs,p.id,returnID(p,pins))
   return {...result,observed:assess(p,obs)}
  },
  async status(){
   const {p,peer,sender}=active()
   const out=get('submitted.json')
   if(!out)return {transport:'not-submitted',...assess(p)}
   must(out.id===(sender?p.id:returnID(p,pins)),409)
   const snap=await c.status(peer,out.id)
   const status=verifyStatus(snap,pins)
   must(status.id===out.id&&status.tag===out.tag,403)
   save('status.json',{q:snap.q,receipt:snap.receipt},true)
   return {id:out.id,transport:status.state,applicationWithoutObservation:assess(p)}
  },
  async stop(){
   const p=plan(),{peer}=info(p)
   if(!has('stopped.json'))once('stopped')
   if(!has('opening.json')||has('closed.json'))return {stopped:true}
   if(now()>=p.end)return {stopped:true,expired:true}
   closing=true
   const g=await c.grant(peer)
   if(g.mask){
    must(g.rev===1&&g.mask===12&&g.until===p.end,403)
    const {data}=await c.submit(stamp(me.signing,'cut',{src:me.address,dst:peer,id:id(),at:now(),rev:1}))
    must(data.mask===0&&data.rev===2,403)
   }
   once('closed')
   return {stopped:true,grant:'closed'}
  },
  calls:()=>get('calls.json')??0
 }
}
