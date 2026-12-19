// Offline verification only. Peer addresses and trusted relay pins are external inputs.
import {address,check,exact,hash,home,must,now,raw,ref,stamp} from '../mesh/wire.mjs'
import {inspect} from '../resident/protocol.mjs'

export const version='AgentLink/Joint/1'
export const windowSeconds=600
const int=Number.isSafeInteger
const list=(x,n)=>must(Array.isArray(x)&&x.length===n)
const compact=x=>JSON.stringify(x)
export function pairing(pins,first,second){
 const people=[first,second].sort()
 const nodes=people.map(person=>home(person))
 must(nodes[0]!==nodes[1])
 const keys=[]
 const peers=nodes.map((name,i)=>{
  must(!['prototype','constructor'].includes(name)&&Object.hasOwn(pins,name))
  const {url,key}=pins[name]
  must(typeof url==='string'&&/^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.[a-z0-9][a-z0-9-]{0,62}\.workers\.dev$/.test(url))
  raw(key)
  keys.push(key,...address(people[i]).slice(2))
  return [name,url,key,people[i]]
 })
 must(new Set(keys).size===6&&peers[0][1]!==peers[1][1])
 const trial=hash(compact([version,'two checksums',windowSeconds,peers]))
 const profile=Object.fromEntries(peers.map(([name,url,key])=>[name,Object.freeze({url,key})]))
 return Object.freeze({people:Object.freeze(people),nodes:Object.freeze(nodes),trial,pins:Object.freeze(profile)})
}
export function marker(pair,side){
 must(side===0||side===1)
 return 'agent-link/joint/v1/'+pair.trial+'/'+side
}
// Each leg retains only random IDs, times and signatures. The verifier reconstructs the
// exact synthetic input, digest, roles and grant revisions instead of accepting payloads.
function project({lease:l,job:j,ready:r,gate:g,answer:a,ack:c}){
 return [[l.p.id,l.p.at,l.p.until,l.sig],[j.p.id,j.p.at,j.p.start,j.p.until,j.sig],
  [r.p.at,r.sig],[g.p.at,g.sig],[a.p.started,a.p.at,a.sig],[c.p.at,c.sig]]
}
function restore(pair,side,leg){
 list(leg,6)
 for(const [i,length] of [4,5,2,2,3,2].entries())list(leg[i],length)
 const [l,j,r,g,a,c]=leg
 const src=pair.people[side],dst=pair.people[1-side]
 const caller=pair.pins[home(src)].key,server=pair.pins[home(dst)].key
 const msg=(kind,fields,key,sig)=>({p:{...fields,kind:'cloud.'+kind,key},sig})
 const engine='sha256',prompt=marker(pair,side)
 const lease=msg('enable',{src:dst,dst:src,id:l[0],at:l[1],rev:1,other:1,engine,until:l[2]},address(dst)[2],l[3])
 const ticket=ref(lease)
 const job=msg('post',{src,dst,id:j[0],at:j[1],rev:1,ticket,engine,start:j[2],until:j[3],prompt},address(src)[2],j[4])
 const task=ref(job)
 const ready=msg('ready',{ticket,task,at:r[0]},server,r[1])
 const gate=msg('live',{ticket,ready:ref(ready),at:g[0]},caller,g[1])
 const answer=msg('answer',{ticket,task,gate:ref(gate),started:a[0],at:a[1],engine,output:hash(prompt)},server,a[2])
 const ack=msg('ack',{ticket,answer:ref(answer),at:c[0]},caller,c[1])
 const data=inspect({lease,job,ready,gate,answer,ack},pair.pins,ticket)
 must(l[2]-l[1]<=windowSeconds&&j[2]===j[1]+20)
 return {leaseAt:l[1],...data}
}
function validate(pair,legs){
 list(legs,2)
 const stats=legs.map((leg,i)=>restore(pair,i,leg))
 const issued=Math.min(...stats.map(s=>s.leaseAt))
 const settled=Math.max(...stats.map(s=>s.received))
 must(settled<=issued+windowSeconds&&stats[0].ticket!==stats[1].ticket)
 return {issued,settled,summary:hash(compact([version,pair.trial,legs])),stats}
}
export function compress(pair,bundles){
 list(bundles,2)
 const legs=bundles.map((bundle,side)=>{
  const j=bundle.job.p
  must(j.src===pair.people[side]&&j.dst===pair.people[1-side]&&j.engine==='sha256'&&j.prompt===marker(pair,side),403)
  inspect(bundle,pair.pins,j.ticket)
  return project(bundle)
 })
 validate(pair,legs)
 return legs
}
function confirm(pair,side,data,part){
 list(part,2)
 const [at,sig]=part,key=address(pair.people[side])[2]
 must(int(at)&&at>=data.settled-90&&at<=data.issued+windowSeconds+90)
 const p={kind:'joint.confirm',trial:pair.trial,summary:data.summary,side,at,key}
 check({p,sig},key,'joint.confirm','trial summary side at')
}
export function attest(pair,legs,me){
 const side=pair.people.indexOf(me.address)
 must(side>=0&&me.homeKey===pair.pins[home(me.address)].key,403)
 const data=validate(pair,legs)
 const signed=stamp(me.signing,'joint.confirm',{trial:pair.trial,summary:data.summary,side,at:now()})
 const part=[signed.p.at,signed.sig]
 confirm(pair,side,data,part)
 return part
}
export function evidence(pair,legs,approvals){
 const proof={version,trial:pair.trial,legs,approvals}
 audit(pair,proof)
 return proof
}
export function audit(pair,proof){
 exact(proof,'version trial legs approvals')
 must(proof.version===version&&proof.trial===pair.trial,403)
 list(proof.approvals,2)
 const data=validate(pair,proof.legs)
 for(const i of [0,1])confirm(pair,i,data,proof.approvals[i])
 return {trial:pair.trial,transcript:data.summary,issued:data.issued,settled:data.settled,
  signatures:14,directions:data.stats.map(r=>({from:r.from,to:r.to,engine:r.engine,received:r.received})),
  scope:'two synthetic checksum results and two client confirmations',
  independentControl:'requires separate operator confirmation'}
}
