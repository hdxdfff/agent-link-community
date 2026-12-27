// In-memory keys. Only synthetic signed public statements leave this process.
import {keypair, stamp, ref, now, hash} from '../../mesh/wire.mjs'
import {identity} from '../../mesh/sdk.mjs'
import {agreement,issueOffer,permit,reserve,visit,slotFor,marker,verifyClosed} from '../../pilot/protocol.mjs'
import assert from 'node:assert/strict'

function build(host, fault='', local=false){
 // The relay-name order and the full address order deliberately differ.
 const names=['oak','oak-us'],operators=names.map(()=>keypair()),relays=names.map(()=>keypair())
 const clients=names.map(n=>identity(n))
 const publicURL=i=>'https://test-'+names[i]+'.example-'+i+'.workers.dev'
 const offers=names.map((name,i)=>{
  const visitor=local&&host!==i
  const card=stamp(relays[i],visitor?'trial.local.card':'trial.card',{
   name,origin:visitor?'urn:agentlink:local:'+relays[i].key:publicURL(i),
   at:now(),operator:operators[i].key})
  return issueOffer(card,operators[i],clients[i].address,host===null?undefined:(i===host?3600:0),
   local?publicURL(host):undefined)
 })
 const deal=agreement(offers)
 const votes=[]
 if(host===null){
  for(const i of [0,1])votes[i]=permit(deal,i,operators[i],clients[i].signing,90,i===1)
 }else{
  const guest=1-host
  const reservation=reserve(deal,host,operators[host],clients[host].signing)
  const slot=slotFor(deal,relays[host],reservation)
  votes[host]=reservation
  votes[guest]=visit(deal,guest,operators[guest],clients[guest].signing,{reservation,slot},90)
 }
 const at=Math.max(...votes.map(v=>v.owner.p.at)),until=Math.min(...votes.map(v=>v.owner.p.until))
 if(fault==='wider'){
  const p=votes[0].owner.p
  votes[0].owner=stamp(operators[0],'trial.permit',{...p,until:at+720})
  votes[0].job=stamp(clients[0].signing,'trial.request',{...votes[0].job.p,permit:ref(votes[0].owner),until:at+720})
 }
 if(fault==='wrong-host-job'){
  const {owner,job}=votes[host]
  const changed=stamp(operators[host],'trial.approval',{...owner.p,id:'9'.repeat(32)})
  votes[host]={owner:changed,job:stamp(clients[host].signing,'trial.request',{...job.p,permit:ref(changed)})}
 }
 if(fault==='stops'){
  const sign=(side,state,time,x={})=>({closed:stamp(relays[side],'trial.closed',
   {code:deal.code,side,at:time,until,state,summary:'',...x})})
  return {offers,code:deal.code,invitation:{reservation:votes[host],slot:votes[1-host].slot},
   good:[sign(0,'closed',at+3),sign(1,'expired',until+1)],
   invalid:[sign(0,'expired',at), sign(0,'closed',until), sign(0,'complete',at+1),
            sign(0,'closed',at+1,{summary:'1'.repeat(64)}),sign(1,'expired',until+1,{side:0}),
            sign(1,'expired',until+1,{code:'f'.repeat(64)})]}
 }
 const legs=[0,1].map(side=>{
  const other=1-side
  const q=stamp(relays[side],'trial.challenge',{code:deal.code,side,at:at+1,
   request:ref(votes[side].job),remote:ref(votes[other].owner)})
  const a=stamp(relays[other],'trial.answer',{at:at+2,challenge:ref(q),
   output:hash(marker(deal,fault==='other-task'?other:side))})
  const ack=stamp(relays[side],'trial.ack',{at:fault==='late'?until:at+3,answer:ref(a)})
  return {challenge:q,answer:a,ack}
 })
 const summary=hash(JSON.stringify([deal.protocol,deal.code,...votes.map(v=>ref(v.job)),...legs.map(l=>ref(l.ack))]))
 const closures=relays.map((key,side)=>{
  const cancelled=side===0&&fault==='cancelled'
  return stamp(key,'trial.closed',{at:at+4,code:deal.code,side,until,
   state:cancelled?'closed':'complete',summary:cancelled?'':summary})
 })
 const bundle={version:deal.protocol,offers,votes,legs}
 if(fault)assert.throws(()=>verifyClosed(bundle,deal.code,closures))
 else assert.equal(verifyClosed(bundle,deal.code,closures).summary,summary)
 return {bundle,closures,code:deal.code}
}
if(process.argv[2]==='local'){
 console.log(JSON.stringify([build(0,'',true),build(1,'',true),build(0,'cancelled',true),
  build(1,'other-task',true),build(0,'wrong-host-job',true),build(1,'late',true)]))
}else{
const cases=[build(null),build(0),build(1),build(null,'cancelled'),build(0,'other-task'),
 build(1,'late'),build(null,'wider'),build(0,'wrong-host-job')]
console.log(JSON.stringify(process.argv[2]==='stops'?[build(0,'stops'),build(1,'stops')]:cases))
}
