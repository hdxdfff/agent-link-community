import {home,address,now,ref,must,proof,id,stamp} from '../mesh/wire.mjs'
import {client,pins} from '../mesh/sdk.mjs'
import {inspect,digest,command,engines} from './protocol.mjs'

export function resident(me,transport=fetch,profile=pins){
 const mailbox=client(me,transport,profile),src=me.address,node=profile[home(src)]
 must(!me.homeKey||me.homeKey===node.key,403)
 must(address(src)[2]===me.signing.key,403)
 async function grant(dst){
  const g=await mailbox.grant(dst)
  must((g.mask&1)&&g.until>now(),403)
  return g
 }
 async function call(op,dst,g,fields={}){
  const q=stamp(me.signing,'cloud.'+op,{id:id(),at:now(),src,dst,rev:g.rev,...fields})
  command(q)
  const resp=await transport(node.url+'/v1/cloud',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify(q),redirect:'error',signal:AbortSignal.timeout(25000)})
  must(resp.ok,resp.status)
  const s=await resp.text()
  must(s.length<=50000,502)
  const d=proof(JSON.parse(s),node.key,'proof',q)
  if(op==='peek'){
   must(Number.isSafeInteger(d.rev)&&d.rev>0&&d.until>now()&&Array.isArray(d.engines),403)
   if(d.lease){
    const l=command(d.lease,'cloud.enable')
    must(l.src===dst&&l.dst===src&&l.rev===d.rev&&l.other===g.rev&&l.until>now()&&l.until<=d.until&&d.engines.includes(l.engine),403)
    d.ticket=ref(d.lease)
   }
  }else if(op==='list'){
   must(Array.isArray(d)&&d.every(row=>digest(row.ticket)))
  }else{
   must(d.ticket===(op==='enable'?ref(q):fields.ticket),403)
   if(d.bundle){
    const j=d.bundle.job.p
    inspect(d.bundle,profile,fields.ticket)
    must(d.state==='done'&&(d.dir==='out'?j.src===src&&j.dst===dst&&j.rev===g.rev:
     d.dir==='in'&&j.dst===src&&j.src===dst&&d.bundle.lease.p.rev===g.rev),403)
   }
   if(op==='get'&&d.state==='done')must(d.bundle,403)
  }
  return d
 }
 async function peek(dst,g){return call('peek',dst,g)}
 return {
  address:src,
  peek:async dst=>peek(dst,await grant(dst)),
  list:async dst=>call('list',dst,await grant(dst)),
  get:async(dst,ticket)=>call('get',dst,await grant(dst),{ticket}),
  stop:async(dst,ticket)=>call('stop',dst,await grant(dst),{ticket}),
  async enable(dst,engine,seconds=900){
   must(engines.includes(engine)&&Number.isInteger(seconds)&&seconds>=60&&seconds<=3600)
   const g=await grant(dst),d=await peek(dst,g)
   must(d.engines.includes(engine),403)
   return call('enable',dst,g,{other:d.rev,engine,until:Math.min(now()+seconds,g.until,d.until)})
  },
  async post(dst,ticket,engine,prompt,delay=30){
   must(digest(ticket)&&Number.isInteger(delay)&&delay>=15&&delay<=3500)
   const g=await grant(dst),d=await peek(dst,g)
   must(d.ticket===ticket&&d.lease?.p.engine===engine,409)
   const start=now()+delay,until=Math.min(g.until,d.lease.p.until)
   must(until>=start+30,410)
   return call('post',dst,g,{ticket,engine,start,until,prompt})
  }
 }
}
