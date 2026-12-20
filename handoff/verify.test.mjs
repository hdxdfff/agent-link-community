import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,generateKeyPairSync,sign} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {Relay} from '../mesh/worker.mjs'
import {client,identity} from '../mesh/agent.mjs'
import {id,stamp,keypair,now} from '../mesh/wire.mjs'
import {canonical,checkEvidence,createBody,evidence,version} from './accord.mjs'
import {offer,pair,approve,checkGrant,homes,masks,mark,reference} from './pair.mjs'
import {validate} from './verify.mjs'

function fixture(data){
 const {privateKey,publicKey}=generateKeyPairSync('ed25519')
 const record={algorithm:'SHA-256',canonicalization:'accordtrace-json-v1',proof_id:'atp_'+id(),version:'1',
  metadata:createBody(data).metadata,hash:checkEvidence(data),created_at:new Date().toISOString()}
 const signature=sign(null,Buffer.from('accordtrace.proof.v1\n'+canonical(record)),privateKey).toString('base64url')
 const issuer={algorithm:'Ed25519',public_jwk:publicKey.export({format:'jwk'}),signature}
 const proof={...record,integrity_mode:'issuer_signed_hash',issuer}
 const result={valid:true,hashMatch:true,mode:proof.integrity_mode,serviceSignatureValid:true,proofId:proof.proof_id,hash:proof.hash,call:randomUUID()}
 return {proof,result}
}
async function local(t){
 const owners=homes.map(()=>keypair()),agents=homes.map(identity),nodes=[],pins={}
 for(const name of homes){
  const db=new DatabaseSync(':memory:')
  t.after(()=>db.close())
  const storage={sql:{exec:(s,...args)=>({toArray:()=>db.prepare(s).all(...args)})},setAlarm:async()=>{},getAlarm:async()=>null}
  const relay=new Relay({storage},{SELF:name,PEERS:{}})
  nodes.push(relay)
  pins[name]={key:relay.key.key,url:'https://'+name+'.example.net'}
 }
 const clients=agents.map((agent,i)=>{
  const j=1-i,next=homes[j]
  nodes[i].peers[next]={...pins[next],binding:next}
  nodes[i].env[next]={fetch:(url,o)=>nodes[j].fetch(new Request(url,o))}
  return client(agent,(url,o)=>nodes[i].fetch(new Request(url,o)),pins)
 })
 const h=evidence().handoff_id
 const offers=owners.map((o,i)=>offer(o,agents[i],i,h,pins))
 const deal=pair(offers,pins)
 const approvals=owners.map((o,i)=>approve(o,deal,i))
 const {proof,result}=fixture(deal.data)
 const record={version,offers,approvals,grants:[],wires:[],marks:[],cuts:[],final:[],proof,result}
 const cmd=(i,kind,fields={})=>clients[i].submit(stamp(agents[i].signing,kind,{
  src:clients[i].address,dst:clients[1-i].address,id:id(),at:now(),...fields}))
 for(const i of [0,1]){
  record.grants.push(await cmd(i,'allow',{rev:0,mask:masks,until:checkGrant(approvals[i],deal,i)}))
 }
 for(const i of [0,1]){
  const a=clients[i],b=clients[1-i],summary=reference(proof,i?result:null)
  const data=i?{report:result}:{data:deal.data,proof}
  const packet=a.prepare(b.address,i?'result':'request',data,i?record.wires[0].packet.p.id:'')
  const sent=mark(agents[i].signing,packet,deal,i,'sent',summary)
  await a.submit(packet)
  const [message]=await b.inbox(a.address)
  assert.deepEqual(data,message.value)
  await b.read(a.address,message.id)
  const read=mark(agents[1-i].signing,packet,deal,i,'read',summary)
  record.marks.push({sent,read})
  record.wires.push({packet,status:await a.status(b.address,message.id)})
 }
 for(const i of [0,1]){
  record.cuts.push(await cmd(i,'cut',{rev:1}))
  record.final.push(await cmd(i,'grant'))
 }
 return {record,pins,expected:deal.code,pin:proof.issuer.public_jwk.x,owners,deal}
}
test('two isolated stores confirm both reads, the optional key pin and the final grant checks',async t=>{
 const {record,pins,expected,pin}=await local(t)
 const v=validate(record,pins,expected,pin)
 assert(v.serviceSignatureVerified&&v.issuerPinned)
 assert.equal(v.verifiedReads,2)
 assert.equal(v.closures,2)
 assert.equal(v.independentOperatorConfirmed,false)
 assert.equal(v.a2aObservation,'recipient-reported')
 assert(!validate(record,pins,expected).issuerPinned)
 assert.throws(()=>validate(record,pins,expected,'wrong'))
 assert.throws(()=>validate(record,pins,'0'.repeat(64)))
 assert.throws(()=>validate(record,{...pins,summit:pins.link},expected))
 assert(!/"(private_key|secret|token|box|password|signing)"\s*:/.test(JSON.stringify(record)))
})
test('every structured signature and every packet tag must verify offline',async t=>{
 const {record,pins,expected,pin}=await local(t)
 const paths=[]
 function walk(o,path){
  if(o&&typeof o==='object'){
   if(o.sig&&o.p)paths.push(path)
   for(const [k,v] of Object.entries(o))walk(v,path.concat(k))
  }
 }
 walk(record,[])
 assert(paths.length>=28)
 for(const path of paths){
  const bad=structuredClone(record)
  const m=path.reduce((a,k)=>a[k],bad)
  m.sig=(m.sig[0]==='A'?'B':'A')+m.sig.slice(1)
  assert.throws(()=>validate(bad,pins,expected,pin),path.join('.'))
 }
})
test('two service calls, relay signatures or positive flags cannot be mixed across handoffs',async t=>{
 const {record,pins,expected,pin}=await local(t)
 const other=await local(t)
 for(const change of [
  b=>b.version='2',b=>b.approvals.reverse(),b=>b.wires.reverse(),b=>b.final.pop(),
  b=>b.result.hashMatch=false,b=>b.result.valid=false,b=>b.result.call=randomUUID(),
  b=>b.result.serviceSignatureValid=null,b=>b.result.proofId=other.record.proof.proof_id,
  b=>b.proof=other.record.proof,b=>b.proof.issuer=other.record.proof.issuer,
  b=>b.grants[1].data.until++,b=>b.wires[0].status.data.state='expired',
  b=>b.cuts[0]=b.final[0],b=>b.cuts[1].data.mask=8,b=>b.wires[1].packet.p.parent=id(),
  b=>b.marks[0].read=b.marks[1].read,b=>b.marks[0].sent=other.record.marks[0].sent,
  b=>b.wires[0].status.data.notice.p.claim='{}',b=>b.final[0].data.rev++,
  b=>b.result.extra='call another service',b=>b.grants[0]=other.record.grants[0]
 ]){
  const b=structuredClone(record)
  change(b);assert.throws(()=>validate(b,pins,expected,pin))
 }
})
test('only the expected owner and action can authorize a new request, and expiry wins',async t=>{
 const {owners,deal,record}=await local(t)
 assert.throws(()=>approve(owners[1],deal,0))
 assert.throws(()=>checkGrant(record.approvals[0],deal,0,record.approvals[0].p.at+900))
 assert.throws(()=>checkGrant(record.approvals[0],deal,1))
 const p=record.approvals[0].p
 const wrong=stamp(owners[0],'handoff.approve',{code:p.code,side:p.side,at:p.at,duration:900,id:p.id,action:'a2a.verify.once'})
 assert.throws(()=>checkGrant(wrong,deal,0))
})
