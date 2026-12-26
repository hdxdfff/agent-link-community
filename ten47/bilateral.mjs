import {inspect} from '../open48/plan.mjs'
import {audit,sides} from '../first46/service.mjs'
import {check,must,ref,stamp,now,hash} from '../federation/wire.mjs'

// Both parties acknowledge exactly the same signed receipts and shutdown cards.
// Never infer real-world ownership from account namespaces or public keys.
export function review(record,d){
 const {bundle,rows,closed}=record,queue=!!rows.left?.offer
 const results=queue?inspect(bundle,rows,d).map((x,i)=>({...x,at:rows[sides[i]].confirm.p.at})):audit(bundle,rows,d)
 const receipts=sides.map(s=>{
  const site=bundle.plan[s],c=check(closed[s],site.runtime,'runtime46','origin active at side')
  must(c.origin===site.url&&c.side===s&&c.active===0&&Number.isSafeInteger(c.at)&&c.at>=Math.max(...results.map(x=>x.at))&&c.at<=now()+60)
  return [ref(queue?rows[s].confirm:rows[s].receipt),ref(closed[s])]
 })
 return {summary:hash(JSON.stringify([queue?'open-services/close':'first-ten/close',d,receipts])),results}
}
export function attest(record,d,s,owner){
 must(sides.includes(s)&&owner.key===record.bundle.plan[s].owner)
 const {summary}=review(record,d)
 return stamp(owner,'close47',{summary,side:s,at:now()})
}
export function reconcile(record,d,acks){
 const verified=review(record,d)
 const spaces=sides.map(s=>{
  const site=record.bundle.plan[s]
  const p=check(acks[s],site.owner,'close47','summary side at')
  must(p.summary===verified.summary&&p.side===s&&Number.isSafeInteger(p.at)&&p.at<=now()+60&&p.at>=Math.max(...sides.map(k=>record.closed[k].p.at))-60)
  return new URL(site.url).hostname.split('.')[1]
 })
 return {...verified,operatorSignatures:2,separateNamespaces:spaces[0]!==spaces[1],independentOwnership:null}
}
