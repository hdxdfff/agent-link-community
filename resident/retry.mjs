import {setTimeout as delay} from 'node:timers/promises'
const networkCodes=new Set(['ETIMEDOUT','ECONNRESET','ECONNREFUSED','ENETUNREACH','EHOSTUNREACH',
 'ENETDOWN','EPIPE','EAI_AGAIN','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'])
export function transient(e){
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
