import nacl from './vendor/nacl-fast.cjs'
import {keypair,id,now,hex,home,raw,stamp,check,must,address,ref,route,proof,types} from './wire.mjs'
import {Buffer} from 'node:buffer'
export function identity(name){
 const signing=keypair(),keys=nacl.box.keyPair()
 return {address:['al38',name,signing.key,Buffer.from(keys.publicKey).toString('base64url')].join(':'),signing,box:Buffer.from(keys.secretKey).toString('base64url')}
}
function encrypt(me,dst,data){
 const plain=Buffer.from(JSON.stringify(data))
 must(plain.length>0&&plain.length<=4000,413)
 const nonce=nacl.randomBytes(nacl.box.nonceLength)
 return Buffer.concat([nonce,nacl.box(plain,nonce,raw(address(dst)[3]),raw(me.box))]).toString('base64url')
}
function open(me,peer,msg,profile){
 const {m}=route(msg)
 must(m.kind==='send'&&m.src===peer&&m.dst===me.address&&m.at>=now()-86400&&m.at<=now()+90)
 const body=Buffer.from(m.body,'base64url')
 const bytes=nacl.box.open(body.subarray(24),body.subarray(0,24),raw(address(peer)[3]),raw(me.box))
 must(bytes,403)
 const data=JSON.parse(Buffer.from(bytes).toString())
 must(data.id===m.id&&data.parent===m.parent&&data.type===m.type&&data.src===m.src&&data.dst===m.dst&&data.at===m.at)
 return data
}
export function client(me,transport=fetch,profile){
 const src=me.address,local=home(src),node=profile[local]
 must(node&&address(src)[2]===me.signing.key)
 const make=(kind,dst,extra={})=>stamp(me.signing,kind,{id:id(),at:now(),src,dst,...extra})
 const submit=async q=>{
  const {m,dest}=route(q)
  must(m.src===src&&Object.hasOwn(profile,dest))
  const r=await transport(node.url+'/v1/cmd',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify(q),signal:AbortSignal.timeout(35000)})
  must(r.ok,r.status)
  const s=await r.text()
  must(s.length<60000)
  const receipt=JSON.parse(s)
  const data=proof(receipt,node.key,'proof',q)
  if(['send','status'].includes(m.kind)){
   must(data.id===(m.target||m.id))
   if(m.kind==='send')must(data.tag===ref(q))
   verifyNotice(data,src,m.dst,profile)
  }
  return {q,receipt,data}
 }
 const call=async(kind,peer,fields)=>(await submit(make(kind,peer,fields))).data
 return {address:src,submit,
  grant:peer=>call('grant',peer),
  async allow(peer,scopes=['text'],hours=24){
   must(Array.isArray(scopes)&&scopes.length>0&&scopes.every(x=>types.includes(x)))
   const {rev}=await call('grant',peer)
   return call('allow',peer,{rev,mask:scopes.reduce((m,k)=>m|(1<<types.indexOf(k)),0),until:now()+hours*3600})
  },
  async cut(peer){return call('cut',peer,{rev:(await call('grant',peer)).rev})},
  async cutWithReceipt(peer,expected){
   // Snapshot the caller's explicit choice before waiting on any I/O.
   const {rev,mask,until}=expected??{}
   must(Number.isSafeInteger(rev)&&rev>0&&rev<Number.MAX_SAFE_INTEGER&&
    Number.isSafeInteger(mask)&&mask>0&&mask<=15&&Number.isSafeInteger(until)&&until>0,403)
   const prior=await call('grant',peer)
   must(prior.rev===rev&&prior.mask===mask&&prior.until===until,403)
   const {q:query,receipt,data}=await submit(make('cut',peer,{rev}))
   must(data.rev===rev+1&&data.mask===0&&data.until===0&&
    Object.keys(data).length===3&&receipt.p.body===JSON.stringify(data)&&
    Math.abs(receipt.p.at-query.p.at)<=95,403)
   return {format:'agentlink.revoke.1',query,receipt}
  },
  prepare(peer,type,value,parent='',messageId=id()){
   // Retrying a delayed, pre-approved exchange keeps the same logical message ID.
   must(hex(messageId))
   must(value!==undefined&&types.includes(type)&&(type!=='text'||typeof value==='string'))
   const data={src,dst:peer,id:messageId,at:now(),type,parent}
   return stamp(me.signing,'send',{...data,body:encrypt(me,peer,{...data,value})})
  },
  async inbox(peer){return (await call('inbox',peer)).map(msg=>open(me,peer,msg,profile))},
  openPacket:(peer,msg)=>open(me,peer,msg,profile),
  read:(peer,target)=>call('read',peer,{target}),
  cancel:(peer,target)=>call('cancel',peer,{target}),
  status:(peer,target)=>submit(make('status',peer,{target}))
 }
}
export function verifyNotice(data,src,dst,profile){
 const a=home(src),b=home(dst),n=data.notice
 if(data.state==='read'){
  const h=check(n,profile[b].key,'hop','op from to at nonce tag version claim')
  must(h.op==='ack'&&h.from===b&&h.to===a&&h.tag===data.tag)
  const r=route(JSON.parse(h.claim)).m
  must(r.kind==='read'&&r.target===data.id&&r.src===dst&&r.dst===src)
 }else if(data.state==='delivered'){
  const h=check(n.q,profile[a].key,'hop','op from to at nonce tag version claim')
  must(h.op==='put'&&h.from===a&&h.to===b&&h.tag===data.tag)
  const p=check(n.receipt,profile[b].key,'proof','for at body')
  must(p.for===ref(n.q)&&JSON.parse(p.body).id===data.id)
 }
}
export function verifyStatus(snapshot,profile){
 const {q,receipt}=snapshot,{m,from}=route(q)
 must(m.kind==='status')
 const p=check(receipt,profile[from].key,'proof','for at body')
 const data=JSON.parse(p.body)
 must(p.for===ref(q)&&m.target===data.id)
 verifyNotice(data,m.src,m.dst,profile)
 return {id:data.id,state:data.state,tag:data.tag}
}
