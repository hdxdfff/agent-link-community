import gateway,{Runtime as Base} from '../first46/runtime.mjs'
import {now,must,stamp,ref} from '../federation/wire.mjs'
import {jobs,other,follow,selected} from '../first46/service.mjs'
import {verifyPlan,payload,label} from './plan.mjs'
import {sign} from './protocol.mjs'
import {Agent,request} from './sdk.mjs'
const send=(v,status=200)=>Response.json(v,{status,headers:{'cache-control':'no-store'}})
export class Runtime extends Base{
 policy(){
  const b=this.e.PLAN,{ready,d}=verifyPlan(b)
  must(b.plan[this.side].runtime===this.key.key&&d===this.e.EXPECT&&ready<=now()&&now()<b.plan.until,403)
  return b
 }
 async alarm(){
  let b
  try{b=this.policy()}catch{return}
  const {plan}=b,s=this.side,t=other(s),peer=plan[t].runtime,d=this.e.EXPECT
  const transport=(url,opts)=>{this.policy();return this.e.DESK?this.e.DESK.fetch(url,opts):fetch(url,opts)}
  const client=new Agent(this.key,transport)
  const state=await this.s.get(d)||{attempts:0}
  const save=()=>this.s.put(d,state)
  if(state.attempts++>=20||state.closed)return
  await save()
  if(now()+15<plan.until)await this.s.setAlarm(Date.now()+12000)
  try{
   if(!state.service){
    if(!state.offer){
     state.offer=sign(this.key,'publish',{label:label(d,s),peer,listed:1,limit:1,until:plan.until-5})
     await save()
    }
    const published=await client.send('publish',state.offer)
    must(published.service===ref(state.offer))
    state.service=published.service
    await save()
   }
   if(!state.job){
    const dir=await request('directory',null,transport)
    const card=dir.services.find(x=>x.provider===peer&&x.label===label(d,t))
    if(card){
     const {offer}=await client.lookup(card.id,peer)
     must(offer.p.label===label(d,t)&&offer.p.limit===1&&offer.p.until<=plan.until&&offer.p.listed===1)
     await this.reserve(d+'-first')
     const value=await this.infer(jobs[s].question,jobs[s].value)
     state.peerService=card.id
     state.job=await client.call(card.id,peer,JSON.stringify([d,selected(plan)[s],value]))
     await save()
    }
   }
   if(!state.answered){
    state.answered=await client.serveOnce(state.service,peer,async text=>{
     must(text===payload(b,t))
     await this.reserve(d+'-second')
     const result=await this.infer(follow(t,JSON.parse(text)[2]),jobs[t].result)
     return JSON.stringify([d,selected(plan)[s],result])
    })
    await save()
   }
   if(state.job&&!state.record){
    state.record=await client.finish(state.peerService,peer,state.job,v=>v===payload(b,s,true)?'accept':'dispute')
    await save()
   }
   if(state.answered&&state.record){state.closed=true;await save();await this.s.deleteAlarm()}
  }catch(e){state.lastError=e.status||503
   state.reason=e instanceof TypeError?'transport-or-type':'incomplete'
   await save()}
 }
 async fetch(req){
  const u=new URL(req.url)
  try{
   must(req.method==='GET',405)
   if(u.pathname==='/card')return super.fetch(req)
   must(u.pathname==='/status',404)
   this.policy()
   const state=await this.s.get(this.e.EXPECT)||{}
   return send(state.closed?state.record:{attempts:state.attempts||0,error:state.lastError||null,reason:state.reason,offered:!!state.service,requested:!!state.job,answered:!!state.answered})
  }catch(e){return send({},e.status||403)}
 }
}
export default gateway
