import handler,{Hub as Consented} from '../federation/consented.mjs'
import {hex,must,now,stamp} from '../federation/wire.mjs'
import {bound} from './control.mjs'
export class Hub extends Consented{
 identity(){
  const pair=JSON.parse(this.env.BIND44)
  const {key:operator,url,agent}=pair.grant.p
  return {pair,binding:bound({url,operator,node:this.node,relay:this.a},agent,pair)}
 }
 policy(){
  super.policy()
  const {pair}=this.identity()
  const own=JSON.parse(this.env.CONSENT42).plan[this.env.SIDE42]
  must(own.operator===pair.grant.p.key&&own.url===pair.grant.p.url,403)
 }
 async fetch(req){
  const u=new URL(req.url)
  if(u.pathname==='/v1/card'&&req.method==='GET'&&this.link){
   // A previous closed plan may have left an hourly cleanup timer.
   const card=await super.fetch(req)
   if(card.ok&&this.scheduled!==this.link){
    try{
     this.policy()
     await this.s.transaction(async tx=>{
      if(await tx.get('scheduled44')===this.link)return
      await tx.setAlarm(Date.now()+6000)
      await tx.put('scheduled44',this.link)
     })
     this.scheduled=this.link
    }catch{
     if(JSON.parse(await card.clone().text()).p.active===1)return new Response(null,{status:503})
    }
   }
   return card
  }
  if(u.pathname!=='/v1/control')return super.fetch(req)
  try{
   const nonce=u.searchParams.get('nonce')
   must(req.method==='GET'&&hex(nonce))
   const {pair,binding}=this.identity()
   must(u.origin===pair.grant.p.url)
   let active=0
   try{this.policy();active=1}catch{}
   const response=stamp(this.keys.relay,'control44',{nonce,at:now(),binding,active,link:active?this.link:''})
   return Response.json({pair,response},{headers:{'cache-control':'no-store'}})
  }catch{return new Response(null,{status:403})}
 }
}
export default handler
