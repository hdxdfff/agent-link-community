import {verify} from './sdk.mjs'
import {stamp,check,ref,must,now,exact} from './wire.mjs'
const audience='github.com/hdxdfff/agent-link-community'
export function signTrial(k,proof,login,issue){
 const p=verify(proof)
 must(p.key===k.key&&/^[a-zA-Z0-9-]{1,39}$/.test(login)&&Number.isSafeInteger(issue)&&issue>0)
 return {proof,statement:stamp(k,'publish',{audience,login,issue,at:now(),receipt:ref(proof.receipt)})}
}
export function validateTrial(value,login,issue,created){
 exact(value,'statement proof')
 const p=verify(value.proof)
 const s=check(value.statement,p.key,'publish','audience login issue at receipt')
 must(s.audience===audience&&s.issue===issue&&s.login===login&&s.receipt===ref(value.proof.receipt))
 must(Number.isSafeInteger(s.at)&&s.at>=created-60&&Math.abs(now()-s.at)<1800)
 must(Math.abs(now()-value.proof.done.p.at)<86400&&p.service==='checksum')
 return p.id
}
