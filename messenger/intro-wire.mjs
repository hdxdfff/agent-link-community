// ALM1 for Web Crypto. All inputs are compact ASCII. The application supplies
// its bundled relay pins, never keys or endpoints from an invitation.
const utf=s=>new TextEncoder().encode(s)
const fail=(kind='untrusted')=>{throw Object.assign(Error('Introduction check failed'),{kind})}
const need=(ok,kind)=>{if(!ok)fail(kind)}
const bin=x=>new Uint8Array(x)
const hx=x=>Array.from(bin(x),v=>v.toString(16).padStart(2,'0')).join('')
const b64=x=>btoa(String.fromCharCode(...bin(x))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
const refDigest=(x,n=64)=>typeof x==='string'&&x.length===n&&!/[^a-f0-9]/.test(x)
const homes=['link','summit']
const sides=['host','guest']
const names=['offer','join','host','guest']
const kinds=Object.freeze({'meet.offer':'until','meet.join':'room','meet.view':'room','meet.confirm':'room join','meet.cancel':'room'})
const json=JSON.stringify
const current=()=>Math.floor(Date.now()/1000)
const stamp=v=>Number.isSafeInteger(v)&&v>0&&v<=8639999999999
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype
const shape=(q,names)=>{
 const keys=names.split(' ')
 need(object(q)&&Object.keys(q).length===keys.length&&keys.every(k=>Object.hasOwn(q,k)))
 return q
}
function raw(s,n=32){
 need(typeof s==='string'&&s.length===(n===32?43:86)&&!/[^A-Za-z0-9_-]/.test(s))
 const bytes=Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
 need(bytes.length===n&&b64(bytes)===s)
 return bytes
}
function split(src){
 need(typeof src==='string'&&src.length<=100)
 const [v,h,key,box,...more]=src.split(':')
 need(v==='al38'&&homes.includes(h)&&!more.length&&key!==box)
 raw(key)
 raw(box)
 return {h,key,box}
}
const hash=async value=>hx(await crypto.subtle.digest('SHA-256',utf(value)))
const bytes=p=>{
 need(object(p)&&Object.values(p).every(a=>Number.isSafeInteger(a)||typeof a==='string'))
 return 'AgentLink/Mesh/3.8\n'+json(p,Object.keys(p).sort())
}
const ref=q=>hash(bytes(q.p))
const same=(a,b)=>a===b||!!(a&&b&&a.sig===b.sig&&bytes(a.p)===bytes(b.p))
function read(text,max=7600){
 need(typeof text==='string'&&text.length<=max&&!/[^\x20-\x7e]/.test(text))
 let obj
 try{obj=JSON.parse(text)}catch{fail()}
 need(json(obj)===text)
 return obj
}
async function signed(q,key,kind,fields){
 const p=shape(shape(q,'p sig').p,'key kind at '+fields)
 need(p.key===key&&p.kind===kind&&stamp(p.at))
 const pk=await crypto.subtle.importKey('raw',raw(key),'Ed25519',false,['verify'])
 need(await crypto.subtle.verify('Ed25519',pk,raw(q.sig,64),utf(bytes(p))))
 return p
}
async function command(q,kind){
 need(typeof kind==='string'&&Object.hasOwn(kinds,kind))
 const p=await signed(q,split(q?.p?.src).key,kind,'src id '+kinds[kind])
 need(refDigest(p.id,32))
 if(kind==='meet.offer')need(p.until===p.at+600)
 else need(refDigest(p.room))
 if(kind==='meet.confirm')need(refDigest(p.join))
 return p
}
function distinct(a,b){
 const x=split(a),y=split(b)
 need(x.h!==y.h&&new Set([x.key,x.box,y.key,y.box]).size===4,'network')
}
async function code(role,offer,join){
 need(sides.includes(role)&&join)
 return hash(['AgentLink/Meet/1',role,await ref(offer),await ref(join)].join('\n'))
}
function parse(text){
 need(typeof text==='string'&&text.length<=56&&!/[^A-Za-z0-9_.-]/.test(text),'locator')
 const [v,home,short,...rest]=text.split('.')
 need(!rest.length&&v==='ALM1'&&homes.includes(home),'locator')
 try{return {home,room:hx(raw(short))}}catch{fail('locator')}
}
async function locator(offer){
 const h=split(offer.p.src).h,d=await ref(offer)
 return 'ALM1.'+h+'.'+b64(Uint8Array.from(d.match(/../g),x=>parseInt(x,16)))
}
async function query(kind,src,key,room,join){
 const at=current(),id=hx(crypto.getRandomValues(new Uint8Array(16)))
 if(kind==='meet.preview'){
  need(refDigest(room))
  return {p:{kind,at,id,room}}
 }
 need(typeof kind==='string'&&Object.hasOwn(kinds,kind))
 need(key?.type==='private'&&key.algorithm?.name==='Ed25519'&&key.extractable===false,'signer')
 const p={kind,at,id,src,key:split(src).key}
 if(kind==='meet.offer')p.until=at+600
 else{
  need(refDigest(room))
  p.room=room
  if(kind==='meet.confirm')p.join=await ref(join)
 }
 const q={p,sig:b64(await crypto.subtle.sign('Ed25519',key,utf(bytes(p))))}
 await command(q,kind)
 return q
}
export function meetWire(pins){
 const keys=Object.freeze({link:pins.link.key,summit:pins.summit.key})
 raw(keys.link);raw(keys.summit);need(keys.link!==keys.summit)
 async function inspect(record,home,live=true,preview=false){
  const {format,query:q,receipt}=shape(read(record),'format query receipt')
  need(format==='agentlink.meet.1'&&homes.includes(home))
  const p=q?.p
  if(preview){
   shape(q,'p')
   shape(p,'kind id at room')
   need(p.kind==='meet.preview'&&refDigest(p.id,32)&&refDigest(p.room)&&stamp(p.at))
  }else await command(q,p?.kind)
  const proof=await signed(receipt,keys[home],'proof','for body')
  const t=proof.at
  need(proof.for===await ref(q)&&Math.abs(t-p.at)<=60)
  if(live)need(Math.abs(current()-t)<120,'clock')
  const body=read(proof.body)
  if(p.kind==='meet.cancel'){
   shape(body,'cancelled room')
   need(body.cancelled===true&&body.room===p.room)
   return {body,at:t}
  }
  shape(body,preview?'offer':names.join(' '))
  const {offer,join}=body
  const a=await command(offer,'meet.offer')
  const room=await ref(offer)
  need(split(a.src).h===home&&t>=a.at-60&&t<a.until)
  if(live)need(current()>=a.at-60&&current()<a.until,'expired')
  if(p.kind==='meet.offer')need(same(q,offer)&&join===null)
  else need(p.room===room&&p.at>=a.at-120&&p.at<a.until)
  if(preview)return {body,at:t,room}
  const role=p.src===a.src?'host':'guest',ids=new Set([a.id])
  if(join===null){
   need(role==='host'&&body.host===null&&body.guest===null)
  }else{
   const b=await command(join,'meet.join')
   distinct(a.src,b.src)
   need(b.room===room&&b.id!==a.id&&b.at>=a.at-120&&b.at<a.until&&b.at<=t+60)
   need(p.src===a.src||p.src===b.src)
   ids.add(b.id)
   for(const side of sides){
    if(body[side]===null)continue
    const c=await command(body[side],'meet.confirm')
    need(c.src===(side==='host'?a.src:b.src)&&c.room===room&&c.join===await ref(join))
    need(c.at>=Math.max(a.at,b.at)-120&&c.at<a.until&&c.at<=t+60&&!ids.has(c.id))
    ids.add(c.id)
   }
  }
  if(p.kind==='meet.join')need(same(q,join)&&body.host===null&&body.guest===null)
  if(p.kind==='meet.confirm')need(same(q,body[role]))
  if(p.kind==='meet.view')need(!ids.has(p.id))
  return {body,role,at:t,room}
 }
 async function consume(home,q,responseText){
  const record=json({format:'agentlink.meet.1',query:q,receipt:read(responseText,7000)})
  const inspected=await inspect(record,home,true,q.p.kind==='meet.preview')
  return {...inspected,record}
 }
 async function offline(record){
  const {receipt,query:q}=read(record)
  const home=homes.find(h=>keys[h]===receipt?.p?.key)
  const {body,role,at}=await inspect(record,home,false)
  need(body.host&&body.guest&&['meet.view','meet.confirm'].includes(q.p.kind))
  return {body,role,at,code:await code(role,body.offer,body.join),signatures:q.p.kind==='meet.view'?6:5}
 }
 async function match(a,b,codes){
  const first=await offline(a),second=await offline(b)
  need(first.role!==second.role&&names.every(k=>same(first.body[k],second.body[k])))
  shape(codes,'host guest')
  for(const x of [first,second])need(x.code===codes[x.role],'mismatch')
  return {host:first.role==='host'?first:second,guest:first.role==='guest'?first:second}
 }
 return Object.freeze({consume,inspect,offline,match,query,locator,parse,command,code,ref,same,distinct})
}
