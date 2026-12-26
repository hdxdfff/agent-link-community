import {check,exact,hash,hex,id,must,now,raw,stamp} from './wire.mjs'
export const sides=['left','right']
const domain='agent-link/4.2.1/one-public-synthetic-exchange-each'
const origin=/^https:\/\/([a-z][a-z0-9-]{3,48}[a-z0-9])\.([a-z0-9-]{1,63})\.workers\.dev$/
export function endpoint(site){
 exact(site,'url relay node operator')
 must(typeof site.url==='string'&&origin.test(site.url))
 for(const k of [site.relay,site.node,site.operator])raw(k)
 return site.url.match(origin).slice(1)
}
export function plan(left,right,mode,minutes=15){
 must(Number.isInteger(minutes)&&minutes>=5&&minutes<=60)
 const start=now()
 return {left,right,mode,start,until:start+60*minutes,link:id()}
}
export function review(p){
 exact(p,'left right mode start until link')
 const {left:a,right:b,start,until,mode,link}=p
 endpoint(a);endpoint(b)
 must(a.url!==b.url&&new Set([a.relay,b.relay,a.node,b.node,a.operator,b.operator]).size===6)
 must(['checksum','incident'].includes(mode)&&hex(link)&&Number.isSafeInteger(start)&&start>0&&
  Number.isSafeInteger(until)&&until-start>=300&&until-start<=3600)
 const flat=s=>[s.url,s.relay,s.node,s.operator]
 return hash(JSON.stringify([domain,...flat(a),...flat(b),mode,start,until,link]))
}
export function signPlan(p,side,expected,operator,at=now()){
 must(sides.includes(side)&&review(p)===expected&&p[side].operator===operator.key&&at>=p.start&&at<p.until)
 return stamp(operator,'consent42',{side,digest:expected,at})
}
export function approved(bundle,expected){
 exact(bundle,'plan left right')
 const p=bundle.plan
 must(review(p)===expected)
 let ready=p.start
 for(const side of sides){
  const s=check(bundle[side],p[side].operator,'consent42','side digest at')
  must(s.side===side&&s.digest===expected&&Number.isSafeInteger(s.at)&&s.at>=p.start&&s.at<p.until)
  ready=Math.max(ready,s.at)
 }
 return ready
}
