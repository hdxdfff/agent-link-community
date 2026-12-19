// Shared verification for browser and Node. A restored item is read-only.
// A page cannot acknowledge unread mail, call a model, or mutate a grant.
const utf=new TextEncoder(),decode=new TextDecoder('utf-8',{fatal:true})
const now=()=>Math.floor(Date.now()/1000),int=Number.isSafeInteger
const positive=n=>int(n)&&n>0
const token=v=>typeof v==='string'&&/^[0-9a-f]{32}$/.test(v)
function must(v,status=400){
 if(!v)throw Object.assign(new Error('History verification failed ('+status+')'),{status})
}
function shape(obj,items){
 const fields=items.split(' ')
 must(obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).length===fields.length&&fields.every(k=>Object.hasOwn(obj,k)))
}
function raw(s,n=32){
 must(typeof s==='string'&&s.length<=5600)
 const b=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),ch=>ch.charCodeAt(0))
 must((n?b.length===n:b.length>40)&&btoa(String.fromCharCode(...b)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')===s)
 return b
}
function bytes(p){
 must(Object.values(p).every(v=>typeof v==='string'||int(v)))
 return utf.encode('AgentLink/Mesh/3.8\n'+JSON.stringify(p,Object.keys(p).sort()))
}
async function tag(q){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(q.p))),n=>n.toString(16).padStart(2,'0')).join('')
}
function parts(address,pins){
 const [v,node,sign,box,...more]=address.split(':')
 must(!more.length&&v==='al38'&&/^[a-z][a-z0-9-]{1,23}$/.test(node)&&Object.hasOwn(pins,node)&&sign!==box)
 raw(sign);raw(box)
 return {node,sign,box,home:pins[node].key}
}
export function setting(item){
 must(item&&positive(item.rev)&&positive(item.until)&&(item.mask&1),403)
 const h=item.history,enabled=h?.enabled||0
 if(h){
  shape(h,'marker enabled until other')
  must(token(h.marker)&&[0,1].includes(h.enabled)&&positive(h.until)&&h.until<=item.until)
  must(enabled?positive(h.other):h.other===0)
 }
 if(Object.hasOwn(item,'historyStopped'))must(item.historyStopped===true&&h&&enabled===0)
 return {rev:item.rev,until:item.until,marker:h?.marker||'',enabled,through:h?.until||0,other:h?.other||0,stopped:item.historyStopped===true}
}
export function historyClient({address,peer,pins,nacl,box,sign,transport}){
 const a=parts(address,pins),b=parts(peer,pins)
 must(a.node!==b.node)
 function validate(q,key,kind,fields){
  shape(q,'p sig')
  const p=q.p
  shape(p,'key kind '+fields)
  must(p.key===key&&p.kind===kind&&positive(p.at)&&nacl.sign.detached.verify(bytes(p),raw(q.sig,64),raw(key)),403)
  return p
 }
 async function verified(q,receipt,key){
  const p=validate(receipt,key,'proof','for at body')
  must(p.for===await tag(q)&&Math.abs(p.at-now())<=90&&typeof p.body==='string',403)
  return JSON.parse(p.body)
 }
 async function send(path,q){
  const response=await transport(path,{method:'POST',headers:{'content-type':'application/json'},redirect:'error',body:JSON.stringify(q),signal:AbortSignal.timeout(18000)})
  must(response.ok,response.status)
  const text=await response.text()
  must(text.length<210000,502)
  return verified(q,JSON.parse(text),a.home)
 }
 async function status(){
  const rows=await send('/v1/book',sign('book',{}))
  must(Array.isArray(rows)&&rows.length<=64)
  const contacts=rows.filter(x=>x.peer===peer)
  must(contacts.length===1&&contacts[0].until>now(),403)
  return setting(contacts[0])
 }
 async function remote(input,cmd){
  shape(input,'q receipt')
  const p=validate(input.q,a.home,'history.probe','from to at tag id')
  must(p.from===a.node&&p.to===b.node&&p.tag===await tag(cmd)&&token(p.id)&&Math.abs(p.at-now())<=90,403)
  const r=await verified(input.q,input.receipt,b.home)
  shape(r,'rev until')
  must(positive(r.rev)&&int(r.until)&&r.until>now(),403)
  return r
 }
 const base=(s)=>{
  must(s&&positive(s.rev)&&s.until>now()&&(token(s.marker)||s.marker===''),403)
  return {dst:peer,rev:s.rev,marker:s.marker}
 }
 async function set(s,enable){
  must(typeof enable==='boolean'&&s.enabled===(enable?0:1),409)
  const cmd=sign('history.set',{...base(s),enabled:enable?1:0})
  const d=await send('/v1/cmd',cmd)
  shape(d,'marker enabled until probe')
  must(d.marker===cmd.p.id&&d.enabled===cmd.p.enabled&&positive(d.until)&&d.until<=s.until&&d.until>now())
  const r=enable?await remote(d.probe,cmd):null
  if(r)must(d.until<=r.until&&d.until<=now()+86400)
  else must(d.probe===null)
  return {...s,marker:d.marker,enabled:d.enabled,through:d.until,other:r?.rev||0,stopped:false}
 }
 function open(item,activation,until){
  shape(item,'n packet ack')
  must(positive(item.n))
  const mine=item.packet.p.src===address
  const p=validate(item.packet,mine?a.sign:b.sign,'send','src dst at id type body parent')
  must(p.type==='text'&&p.parent===''&&token(p.id)&&p.src===(mine?address:peer)&&p.dst===(mine?peer:address))
  must(p.at>=activation.at&&p.at<=now()+90&&p.at<until&&p.at>now()-86400)
  const ack=validate(item.ack,mine?b.sign:a.sign,'read','src dst at id target')
  must(token(ack.id)&&ack.target===p.id&&ack.src===p.dst&&ack.dst===p.src&&ack.at>=p.at-180&&ack.at<=now()+90&&ack.at<until+90)
  const sealed=raw(p.body,0)
  const plain=nacl.box.open(sealed.slice(24),sealed.slice(0,24),raw(b.box),raw(box))
  must(plain&&plain.length<=4000,403)
  const data=JSON.parse(decode.decode(plain))
  shape(data,'src dst id at type parent value')
  for(const k of ['src','dst','id','at','type','parent'])must(data[k]===p[k])
  must(typeof data.value==='string')
  return Object.freeze({id:p.id,at:p.at,value:data.value,mine,acked:true,used:true,archived:true,state:'read',n:item.n})
 }
 async function page(s,before=0){
  must(s?.enabled===1&&s.through>now()&&positive(s.other)&&int(before)&&before>=0,403)
  const cmd=sign('history.page',{...base(s),before})
  const d=await send('/v1/cmd',cmd)
  shape(d,'marker until next items probe activation')
  const other=await remote(d.probe,cmd)
  must(d.marker===s.marker&&other.rev===s.other&&positive(d.until)&&d.until<=Math.min(s.through,other.until,s.until)&&d.until>now(),403)
  const v=validate(d.activation,a.sign,'history.set','src dst id at rev marker enabled')
  must(v.src===address&&v.dst===peer&&v.id===s.marker&&v.rev===s.rev&&v.enabled===1&&v.at<=now()+90&&v.at<d.until,403)
  must(Array.isArray(d.items)&&d.items.length<=8)
  const ids=new Set()
  let cursor=before||Number.MAX_SAFE_INTEGER
  const items=d.items.map(entry=>{
   const m=open(entry,v,d.until)
   must(m.n<cursor&&!ids.has(m.id));ids.add(m.id);cursor=m.n
   return m
  })
  must(d.next===0||(d.next===cursor&&items.length===8))
  return {items,until:d.until,next:d.next,marker:s.marker}
 }
 return {status,set,page}
}
