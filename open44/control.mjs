import {check,exact,hex,must,now,raw,ref,stamp} from '../federation/wire.mjs'
import {endpoint} from '../federation/agreement.mjs'

export function binding(site,owner,agent){
 const {operator,url,node,relay}=site
 must(owner.key===operator)
 const grant=stamp(owner,'link44',{url,node,relay,agent:agent.key})
 return {grant,accept:stamp(agent,'accept44',{grant:ref(grant)})}
}
export function bound(site,agent,pair){
 endpoint(site);raw(agent)
 const {operator,url,node,relay}=site
 must(new Set([operator,node,relay,agent]).size===4)
 exact(pair,'grant accept')
 const p=check(pair.grant,operator,'link44','url node relay agent')
 must(p.url===url&&p.node===node&&p.relay===relay&&p.agent===agent)
 must(check(pair.accept,agent,'accept44','grant').grant===ref(pair.grant))
 return ref(pair.accept)
}
export function verifyControl(proof,site,agent,nonce,at=now()){
 exact(proof,'pair response')
 const p=check(proof.response,site.relay,'control44','nonce at binding active link')
 must(hex(nonce)&&nonce===p.nonce&&Number.isSafeInteger(p.at)&&Math.abs(p.at-at)<90)
 must(p.binding===bound(site,agent,proof.pair))
 must(p.active===1?hex(p.link):p.active===0&&p.link==='')
 return {address:'al44:'+agent,origin:site.url,active:p.active,link:p.link,at:p.at}
}
