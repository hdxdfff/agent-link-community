import {generateKeyPairSync,createPrivateKey} from 'node:crypto'
import {build,check,returnGrant,verifySignature,run,me,peer,requireTrue} from './protocol.mjs'
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store','A2A-Version':'1.0'}})
const seconds=()=>Math.floor(Date.now()/1000)
export class Probe{
 constructor(ctx,env){
  this.s=ctx.storage.kv;this.e=env
  if(!this.s.get('pub')){
   const keys=generateKeyPairSync('ed25519')
   this.s.put('private',keys.privateKey.export({format:'jwk'}))
   this.s.put('pub',keys.publicKey.export({format:'jwk'}).x)
  }
 }
 active(){
  const {START,END,PEER,URL}=this.e
  return !!(PEER&&URL&&URL.startsWith('https://')&&END-START===1800&&seconds()>=+START&&seconds()<+END&&!this.s.get('halt'))
 }
 async fetch(req){
  const path=new URL(req.url).pathname,s=this.s,e=this.e,pub=s.get('pub')
  if(path==='/status'&&req.method==='GET')return json({run,pub,active:this.active(),start:e.START,end:e.END,received:!!s.get('in'),sent:s.get('sent')||false,halt:!!s.get('halt')})
  try{
   requireTrue(req.method==='POST'&&Number(req.headers.get('Content-Length'))<=3600)
   const v=await req.json()
   requireTrue(!new URL(req.url).search)
   const key=()=>createPrivateKey({format:'jwk',key:s.get('private')})
   if(path==='/a2a'){
    requireTrue(this.active()&&!s.get('in')&&req.headers.get('A2A-Version')==='1.0')
    try{check(v,e.PEER,peer,v.id)}catch{
     // Stop a mismatching probe in the agreed run. Never process it.
     const d=v?.params?.message?.parts?.[0]?.data
     if(d?.runId===run&&d?.sender===peer)s.put('halt',true)
     return json({error:'rejected'},403)
    }
    const response=build(key(),peer,v.id,true)
    s.put('in',{request:v,response,at:seconds()})
    return json(response)
   }
   const grant=path==='/send'?returnGrant(e,pub,s.get('in'),v.reference,v.signal):[run,path,pub,e.PEER,e.URL,e.START,e.END]
   verifySignature(e.CONTROL,grant,v.signature)
   if(path==='/stop'){s.put('halt',true);return json({stopped:true})}
   if(path==='/record')return json({incoming:s.get('in'),outgoing:s.get('out'),approval:s.get('approval')})
   requireTrue(path==='/send'&&this.active()&&!s.get('sent')&&seconds()+16<+e.END)
   requireTrue(v.signal.observedAt<=seconds()+5&&seconds()-v.signal.observedAt<=30)
   const id=crypto.randomUUID()
   const request=build(key(),me,id)
   s.put('approval',{reference:v.reference,signal:v.signal,signature:v.signature,at:seconds()})
   s.put('sent','attempted')
   try{
    const res=await fetch(e.URL,{method:'POST',redirect:'manual',headers:{'Content-Type':'application/json','A2A-Version':'1.0'},body:JSON.stringify(request),signal:AbortSignal.timeout(15000)})
    requireTrue(res.status===200)
    const reader=res.body.getReader()
    let b=new Uint8Array()
    for(;;){const {done,value}=await reader.read();if(done)break;requireTrue(b.length+value.length<=8192);b=new Uint8Array([...b,...value])}
    const response=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(b))
    check(response,e.PEER,me,id,true)
    requireTrue(this.active())
    s.put('out',{request,response,at:seconds()});s.put('sent','verified')
    return json({verified:true,id})
   }catch{ s.put('halt',true);return json({stopped:true},502) }
  }catch{return json({error:'rejected'},403)}
 }
}
export default {async fetch(req,env){
 if(new URL(req.url).search)return json({},403)
 if(!['/a2a','/status','/record','/send','/stop'].includes(new URL(req.url).pathname))return json({},404)
 if(req.method==='POST'&&(req.headers.has('origin')||req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!/^\d{1,4}$/.test(req.headers.get('content-length'))))return json({},403)
 return env.BOX.get(env.BOX.idFromName(run)).fetch(req)
}}
