// Entry for self-hosted station/operator.mjs deployments with names enabled.
// Link and Summit retain their original entry points and trust stores.
import messenger,{Relay as MessengerRelay} from '../messenger/worker.mjs'
import {json} from '../mesh/worker.mjs'
import {must,now,stamp} from '../mesh/wire.mjs'
import {active,commandAllowed,admissionState} from './access.mjs'
import {refuse,lookup,initRefusals,checkProbe,DestinationRefused,saveRefusal} from './records.mjs'
import {features,reviewPair} from './pair-wire.mjs'

function challenge(request,u){
 const m=/^\?pair=([0-9a-f]{64})&nonce=([0-9a-f]{32})(?:&proof=([0-9a-f]{64}))?$/.exec(u.search)
 must(request.method==='GET'&&!request.headers.has('Origin')&&!request.body&&
   m&&u.protocol==='https:'&&!u.username&&!u.password&&!u.hash&&u.pathname==='/v1/station')
 return {network:m[1],nonce:m[2],proof:m[3]}
}

export class Relay extends MessengerRelay{
 constructor(ctx,env){
  super(ctx,env)
  if(env.PRIVATE_STATION)initRefusals(this)
 }
 async alarm(){
  if(this.env.PRIVATE_STATION)this.db('DELETE FROM station_refusals WHERE until<?',now())
  return super.alarm()
 }
 permit(me,peer,kind,rev){
  if(this.env.PRIVATE_STATION)active(this.env.ACCESS,me,peer)
  return super.permit(me,peer,kind,rev)
 }
 command(cmd){
  if(this.env.PRIVATE_STATION){
   if(cmd?.p?.kind==='station.lookup')return lookup(this,cmd)
   if(cmd?.p?.kind==='send'){
    const rejected=refuse(this,cmd)
    if(rejected)return rejected
   }
   commandAllowed(this.env.ACCESS,cmd)
  }
  return super.command(cmd).catch(e=>{
   if(this.env.PRIVATE_STATION&&cmd?.p?.kind==='send'&&e instanceof DestinationRefused)
    return saveRefusal(this,cmd,e.record)
   throw e
  })
 }
 hop(input){
  if(this.env.PRIVATE_STATION){
   if(['probe','put'].includes(input?.q?.p?.op)){
    const refusal=refuse(this,input.msg,input)
    if(refusal)return this.reply(input.q,{refusal})
   }
   const p=input?.msg?.p
   active(this.env.ACCESS,p?.src,p?.dst)
   must(input.q?.p?.kind==='hop'&&['probe','put','live','ack','readback','service.readback','exchange'].includes(input.q.p.op),403)
  }
  return super.hop(input)
 }
 async cross(peer,op,msg,...rest){
  if(this.env.PRIVATE_STATION)active(this.env.ACCESS,msg?.p?.src,msg?.p?.dst)
  const res=await super.cross(peer,op,msg,...rest)
  if(this.env.PRIVATE_STATION&&op==='probe'&&res.data?.refusal)
   checkProbe(this,peer,msg,res.data.refusal)
  return res
 }
 async fetch(request){
  const u=new URL(request.url)
  if(u.pathname!=='/v1/station')return super.fetch(request)
  try{
   const {network,nonce,proof}=challenge(request,u)
   const self={url:u.origin,key:this.key.key}
   for(const [name,{url,key}] of Object.entries(this.peers)){
    let pair
    try{pair=reviewPair({[this.self]:self,[name]:{url,key}})}catch{continue}
    if(pair.code===network){
     if(proof){
      const at=now()
      const state=admissionState(this.env.PRIVATE_STATION&&this.env.ACCESS,network,nonce,proof,at)
      return json(stamp(this.key,'station.policy',{v:1,name:this.self,network,nonce,proof,at,state}))
     }
     return json(stamp(this.key,'station.pair',{v:1,name:this.self,network,nonce,features,at:now()}))
    }
   }
  }catch{}
  return json({},404)
 }
}
export default {async fetch(request,env){
 const url=new URL(request.url)
 if(env.PRIVATE_STATION&&!['/v1/station','/v1/card','/v1/cmd','/v1/hop'].includes(url.pathname))return json({},404)
 if(url.pathname!=='/v1/station')return messenger.fetch(request,env)
 try{challenge(request,url)}catch{return json({},400)}
 if(!(await env.LIMIT.limit({key:request.headers.get('CF-Connecting-IP')||'service'})).success)return json({},429)
 return env.MESH.get(env.MESH.idFromName('mail')).fetch(request)
}}
