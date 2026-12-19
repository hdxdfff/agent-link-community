// The only automatic writes here apply to a fresh controlled trial and its initial text grant.
import {setTimeout as delay} from 'node:timers/promises'
import {client} from '../mesh/sdk.mjs'
import {address,exact,home,id,must,now,stamp} from '../mesh/wire.mjs'
import {resident} from './sdk.mjs'
const networkCodes=new Set(['ETIMEDOUT','ECONNRESET','ECONNREFUSED','ENETUNREACH','EHOSTUNREACH',
 'ENETDOWN','EPIPE','EAI_AGAIN','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'])
function transient(e){
 return e?.name==='TimeoutError'||networkCodes.has(e?.code)||networkCodes.has(e?.cause?.code)||
  e?.retryableTransport===true
}
export async function boundedFetch(url,options){
 const signal=AbortSignal.any([options.signal,AbortSignal.timeout(10000)])
 const result=await fetch(url,{...options,signal})
 if([502,503,504].includes(result.status)){
  await result.body?.cancel().catch(()=>{})
  throw Object.assign(Error('Temporary network error'),{retryableTransport:true,status:result.status})
 }
 return result
}
export async function readRetry(action,wait=delay){
 for(let i=0;;i++){
  try{return await action()}catch(e){
   if(!transient(e)||i>=2)throw e
   await wait(300*2**i)
  }
 }
}
function validGrant(g){
 exact(g,'mask rev until')
 must(Number.isSafeInteger(g.rev)&&g.rev>=0&&Number.isSafeInteger(g.mask)&&g.mask>=0&&g.mask<=15)
 must(Number.isSafeInteger(g.until)&&(g.mask?g.rev>0&&g.until>0:g.until===0))
 return g
}
function summary(grant,attempts){
 const {data,receipt}=grant
 return {ok:data.mask===0,state:data.mask?'changed':'closed',revision:data.rev,observedAt:receipt.p.at,attempts}
}
export function controlled(me,peer,pins,transport=boundedFetch,wait=delay){
 must(me.homeKey===pins[home(me.address)]?.key&&me.homeKey&&home(me.address)!==home(peer))
 must(Object.hasOwn(pins,home(peer))&&address(me.address)[2]!==address(peer)[2])
 const mail=client(me,transport,pins),cloud=resident(me,transport,pins)
 const prepare=(op,extra={})=>stamp(me.signing,op,{id:id(),at:now(),src:me.address,dst:peer,...extra})
 async function observe(){
  return readRetry(async()=>{
   const r=await mail.submit(prepare('grant'))
   validGrant(r.data)
   return r
  },wait)
 }
 // Never obtain a new expected revision during a write. A lost reply may follow a committed cut.
 async function close(){
  let g=await observe()
  if(g.data.mask!==1||g.data.rev!==1)return summary(g,0)
  const signed=prepare('cut',{rev:1})
  for(let attempts=1;attempts<=3;attempts++){
   let uncertain=false
   try{
    const result=validGrant((await mail.submit(signed)).data)
    must(result.rev===2&&result.mask===0,403)
   }catch(e){
    if(e.status!==409&&!transient(e))throw e
    uncertain=transient(e)
   }
   g=await observe()
   if(g.data.mask!==1||g.data.rev!==1)return summary(g,attempts)
   if(!uncertain||attempts===3||now()-signed.p.at>60)break
   await wait(300*2**(attempts-1))
  }
  return {ok:false,state:'unconfirmed',revision:g.data.rev,observedAt:g.receipt.p.at}
 }
 return {
  close,
  async allow(){
   const until=now()+3600
   const r=validGrant((await mail.submit(prepare('allow',{rev:0,mask:1,until}))).data)
   must(r.mask===1&&r.rev===1&&r.until===until,403)
  },
  enable:engine=>cloud.enable(peer,engine,1800),
  post:(ticket,engine,prompt,seconds)=>cloud.post(peer,ticket,engine,prompt,seconds),
  get:ticket=>readRetry(()=>cloud.get(peer,ticket),wait)
 }
}
export async function closeBoth(link,summit){
 const settled=await Promise.allSettled([link.close(),summit.close()])
 const [a,b]=settled.map(x=>x.status==='fulfilled'?x.value:
   {ok:false,state:'unconfirmed',status:Number.isSafeInteger(x.reason?.status)?x.reason.status:null})
 return {ok:a.ok&&b.ok,link:a,summit:b}
}
