import handler,{Hub as Relay} from './worker.mjs'
import {approved,sides} from './agreement.mjs'
import {must,now} from './wire.mjs'

// Dedicated entrypoint. Neither relay can widen the countersigned plan through simple config changes.
export class Hub extends Relay{
 policy(){
  super.policy()
  const e=this.env
  if(!this.permit){
   const bundle=JSON.parse(e.CONSENT42)
   const ready=approved(bundle,e.EXPECT42)
   must(sides.includes(e.SIDE42),403)
   const p=bundle.plan,a=p[e.SIDE42],b=p[e.SIDE42==='left'?'right':'left']
   must(a.relay===this.a&&a.node===this.node&&b.relay===this.b&&b.node===e.NODE&&b.url===e.ORIGIN,403)
   must(p.mode===e.MODE&&p.link===this.link&&Number(e.UNTIL)===p.until&&Number(e.AUTO_UNTIL)===p.until,403)
   must(e.PUBLIC==='no'&&e.PUBLISH==='yes'&&e.EXAMPLE===(e.SIDE42==='left'?'retry':'replay'),403)
   this.permit={ready,mode:p.mode}
  }
  must(this.permit.ready<=now(),403)
 }
 allowed(p,inbound){
  super.allowed(p,inbound)
  must(p.at>=this.permit.ready&&p.service===this.permit.mode,403)
  if(p.service==='incident')must(p.input===(inbound?(this.env.EXAMPLE==='retry'?'replay':'retry'):this.env.EXAMPLE),403)
 }
 async reserve(p){
  await this.s.transaction(async tx=>{
   this.allowed(p,true)
   const key='consent42:'+this.link
   must(!await tx.get(key),429)
   await tx.put(key,p.id)
  })
 }
}
export default handler
