// A read-only probe. Contact only the configured relays, with no client identity.
import {id,check,now,must} from '../mesh/wire.mjs'
import {limits,policyTag} from './protocol.mjs'
export async function readiness(profile,transport=fetch){
 const nonce=id()
 const read=async(n,path)=>{
  const response=await transport(profile[n].url+path,{method:'GET',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(12000)})
  must(response.ok,response.status)
  const text=await response.text()
  must(text.length<=1550,413)
  return JSON.parse(text)
 }
 const [card,snapshot]=await Promise.all([read('link','/v1/card'),read('summit','/v1/public-check?nonce='+nonce)])
 const first=check(card,profile.link.key,'card','name at')
 const second=check(snapshot,profile.summit.key,'public.availability','nonce at wait policy home')
 must(first.name==='link'&&first.key!==second.key&&second.home===first.key&&second.policy===policyTag&&second.nonce===nonce,403)
 must([first,second].every(p=>Number.isSafeInteger(p.at)&&Math.abs(p.at-now())<=45),408)
 const wait=second.wait
 must(Number.isSafeInteger(wait)&&wait>=0&&wait<=86400&&wait%300===0,403)
 return {phase:wait?'busy':'ready',version:limits.version,homes:['link','summit'],signatures:2,grantCreated:false,
  seconds:limits.seconds,requests:limits.requests,results:limits.results,modelCalls:0,retryAfterSeconds:wait}
}
