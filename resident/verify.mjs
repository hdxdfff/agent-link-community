export const model='@cf/meta/llama-3.1-8b-instruct-fp8-fast'
export const engines=Object.freeze(['sha256',model])
export const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)
const int=Number.isSafeInteger
const text=(s,limit)=>typeof s==='string'&&s.trim().length>0&&new TextEncoder().encode(s).length<=limit&&
 !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(s)
const fields={
 'cloud.peek':'','cloud.list':'','cloud.get':'ticket','cloud.stop':'ticket',
 'cloud.enable':'other engine until','cloud.post':'ticket engine start until prompt'
}

export function validators({address,home,check,ref,exact,hash,must,hex}){
 // Personal signature  covers both exact addresses, grant version, model and expiration.
 // No clock lookups here: offline receipts remain independently checkable after expiry.
 function command(q,kind=q.p.kind){
  const p=q.p
  must(Object.hasOwn(fields,kind))
  const [,from,key]=address(p.src)
  must(from!==home(p.dst)&&address(p.dst)[2]!==key&&hex(p.id)&&int(p.at)&&p.at>0&&int(p.rev)&&p.rev>0)
  check(q,key,kind,'id at src dst rev'+(fields[kind]?' '+fields[kind]:''))
  if('ticket' in p)must(digest(p.ticket))
  if('engine' in p)must(engines.includes(p.engine)&&int(p.until)&&p.until<=p.at+3600&&p.until>=p.at+45)
  if(kind==='cloud.enable')must(int(p.other)&&p.other>0)
  if(kind==='cloud.post')must(int(p.start)&&p.start>=p.at+15&&p.start+30<=p.until&&text(p.prompt,480))
  return p
 }
 function bind(lease,job){
  const l=command(lease,'cloud.enable'),j=command(job,'cloud.post')
  must(j.src===l.dst&&j.dst===l.src&&l.other===j.rev&&j.engine===l.engine&&j.ticket===ref(lease),403)
  must(j.at+90>=l.at&&j.until<=l.until,403)
  return j
 }
 function take(ready,job,key){
  const j=job.p,r=check(ready,key,'cloud.ready','ticket task at')
  must(r.ticket===j.ticket&&r.task===ref(job)&&int(r.at)&&r.at>=j.start&&r.at<j.until,403)
  return r
 }
 function live(gate,ready,job,key){
  const g=check(gate,key,'cloud.live','ticket ready at')
  must(g.ticket===job.p.ticket&&g.ready===ref(ready)&&int(g.at)&&g.at>=ready.p.at&&g.at<job.p.until,403)
  return g
 }
 function validateAnswer(answer,gate,job,key){
  const p=check(answer,key,'cloud.answer','ticket task gate started at engine output')
  const j=job.p
  must(p.ticket===j.ticket&&p.task===ref(job)&&p.gate===ref(gate)&&p.engine===j.engine,403)
  must(int(p.at)&&int(p.started)&&gate.p.at<=p.started&&p.started<=gate.p.at+12&&p.at>=p.started&&p.at<j.until,403)
  must(text(p.output,1600)&&p.at-p.started<=45,403)
  if(p.engine==='sha256')must(p.output===hash(j.prompt),403)
  return p
 }
 function received(ack,answer,job,key){
  const p=check(ack,key,'cloud.ack','ticket answer at')
  must(p.ticket===job.p.ticket&&p.answer===ref(answer)&&int(p.at)&&p.at>=answer.p.at&&p.at<job.p.until,403)
  return p
 }
 // Relay signatures are attestations, never attributed to an owner's signing key.
 function inspect(bundle,pins,expected){
  exact(bundle,'lease job ready gate answer ack')
  const {lease,job,ready,gate,answer,ack}=bundle,j=bind(lease,job)
  const a=pins[home(j.src)]?.key,b=pins[home(j.dst)]?.key
  must(a&&b&&a!==b&&![a,b].includes(address(j.src)[2])&&![a,b].includes(address(j.dst)[2]),403)
  must(digest(expected)&&j.ticket===expected,403)
  const r=take(ready,job,b)
  const g=live(gate,ready,job,a)
  const p=validateAnswer(answer,gate,job,b)
  const c=received(ack,answer,job,a)
  return {ticket:expected,task:ref(job),id:j.id,from:home(j.src),to:home(j.dst),engine:j.engine,
   posted:j.at,earliest:j.start,queued:r.at,authorized:g.at,started:p.started,answered:p.at,
   received:c.at,expires:j.until,replyDigest:hash(p.output),proof:ref(ack)}
 }

 return {command,bind,take,live,validateAnswer,received,inspect}
}
