import {evidence} from '../federation/agreement-proof.mjs'
import {sides} from '../federation/agreement.mjs'
import {exact,check,now,must,ref,stamp} from '../federation/wire.mjs'
const audience='github.com/hdxdfff/agent-link-community'
export function attest(record,key,login,issue,digest){
 const {bundle,left,right}=record
 const side=sides.find(s=>bundle.plan[s].operator===key.key)
 must(side)
 const claim=stamp(key,'report44',{side,login,issue,digest,audience,at:now(),left:ref(left),right:ref(right)})
 const entry={bundle,left,right,claim}
 inspectReport(entry,login,issue,0)
 return entry
}
export function inspectReport(entry,login,issue,created,at=now()){
 exact(entry,'bundle left right claim')
 const {bundle,left,right,claim}=entry
 const {plan}=bundle
 const side=claim.p.side
 must(sides.includes(side)&&Number.isSafeInteger(issue)&&issue>0&&/^[a-zA-Z0-9-]{1,39}$/.test(login))
 const x=check(claim,plan[side].operator,'report44','side login issue digest audience at left right')
 must(x.audience===audience&&x.login===login&&x.issue===issue&&x.left===ref(left)&&x.right===ref(right))
 must(Number.isSafeInteger(x.at)&&x.at>=created-60&&x.at>=at-1800&&x.at<=at+30)
 const result=evidence(bundle,x.digest,left,right)
 for(const stats of [left,right]){
  const t=JSON.parse(stats.p.data).proof.done.p.at
  must(t>=at-86400&&t<=x.at+60)
 }
 return {...result,side,operator:plan[side].operator,sameNamespace:new URL(plan.left.url).hostname.split('.')[1]===new URL(plan.right.url).hostname.split('.')[1]}
}
