import test from 'node:test'
import assert from 'node:assert/strict'
import {keypair,now,stamp,hash} from '../federation/wire.mjs'
import {History} from './worker.mjs'
import {publication,directoryBody} from './freshness.mjs'
import {signDirectory,readDirectory,listingTag} from './directory-receipt.mjs'

const k=keypair(),peer=keypair().key,at=1798326096
const origin={source:'issues',run:'987',revision:'f'.repeat(40)}
const entry={key:peer,login:'example-local',role:'research',digest:'e'.repeat(64),issue:3,
 expires:at+400,reviewed:true,reviewedUntil:at+30}
function publish(rows=[entry],time=at,changes={}){
 const snap={at:time,limited:false,partial:false,goal:10,rows,verified:rows.filter(x=>x.reviewed).length,...changes}
 return publication(null,directoryBody(snap),origin,time+1)
}
const read=(p,t=at+2,live=true)=>readDirectory(p,{key:k.key,at:t,live})
const signed=()=>signDirectory(k,publish(),at+2)
const route=async(s,query='',method='GET')=>{
 const req=new Request('https://unit.invalid/api/directory-receipt'+query,{method})
 const local={identity:k,s:{get:async name=>{assert.equal(name,'directory');return s}}}
 return History.prototype.fetch.call(local,req)
}
test('signed public receipt omits account name, Agent key, role and unbound claim digest',()=>{
 const packet=signed(),serialized=JSON.stringify(packet)
 for(const privateValue of [peer,entry.login,entry.role,entry.digest])assert.ok(!serialized.includes(privateValue))
 assert.deepEqual(packet.rows[0],[listingTag(entry.login,peer,entry.role,entry.expires,entry.digest),3,at+400,at+30])
 const result=read(packet)
 assert.equal(result.reviewedAtObservation,1)
 assert.equal(result.listedAtObservation,1)
 assert.equal(result.freshBefore,at+30)
 assert.equal(result.authorization,'none')
 assert.equal(result.currentGrantChecked,false)
 assert.equal(result.submissionChecked,false)
 assert.equal(result.historyOnly,false)
 assert.throws(()=>readDirectory(packet))
})
test('a changed binding cannot match the original issue, login, role, expiry or Agent',()=>{
 const packet=signed()
 for(const [field,value] of Object.entries({login:'other-user',role:'messaging',key:keypair().key,digest:'3'.repeat(64),expires:at+401})){
  const alt=signDirectory(k,publish([{...entry,[field]:value}]),at+2)
  assert.notEqual(packet.rows[0][0],alt.rows[0][0])
 }
 for(const alter of [p=>p.rows[0][1]++,p=>p.rows[0][2]++,p=>p.rows[0][3]=0,p=>p.rows=[],p=>p.rows.push(...p.rows),
   p=>p.rows[0].push('unknown'),p=>p.seal.p.at++,p=>p.seal.p.kind='other',p=>p.extra=1]){
  const wrong=structuredClone(packet);alter(wrong)
  assert.throws(()=>read(wrong))
 }
})
test('current receipt ends at review expiry; an archive always describes its own instant',()=>{
 const p=signed(),snap=publish()
 assert.equal(read(p,at+29).reviewedAtObservation,1)
 assert.throws(()=>read(p,at+30))
 const old=read(p,at+40000,false)
 assert.equal(old.historyOnly,true)
 assert.equal(old.reviewedAtObservation,1)
 assert.equal(read(signDirectory(k,snap,at+30),at+30).reviewedAtObservation,0)
 assert.equal(read(signDirectory(k,snap,at+400),at+400).listedAtObservation,0)
 assert.throws(()=>read(p,at-19,false))
 assert.throws(()=>signDirectory(k,snap,at+7201))
})
test('an empty receipt still expires and a missing, limited or partial source cannot become zero',async()=>{
 const empty=signDirectory(k,publish([]),at+7200)
 assert.equal(read(empty,at+7200).freshBefore,at+7201)
 assert.throws(()=>read(empty,at+7201))
 const t=now()-10
 const current=publish([],t)
 const response=await route(current)
 assert.equal(response.status,200)
 assert.equal(response.headers.get('cache-control'),'no-store')
 const body=await response.json()
 assert.equal(read(body,now()).listedAtObservation,0)
 for(const bad of [null,{},publish([],t-8000),{...current,publication:undefined},
  {...current,limited:true},{...current,partial:true},{...current,verified:1},{...current,publication:{...current.publication,run:''}}]){
  const r=await route(bad)
  assert.equal(r.status,503)
  assert.deepEqual(await r.json(),{available:false})
 }
 assert.equal((await route(current,'?lookup=other')).status,400)
 assert.equal((await route(current,'','HEAD')).status,400)
})
test('even a signed malformed body is rejected, including unsorted, ambiguous or expired records',()=>{
 for(const rows of [[[entry.digest,2,at+36,0],[entry.digest,3,at+35,0]],
   [['a'.repeat(64),2,at+36,0],[entry.digest,2,at+35,0]],
   [[entry.digest,2,at+36,0],['a'.repeat(64),1,at+35,0]],
   [[entry.digest,2,at,0]],[[entry.digest,2,at+100,at+101]],[[entry.digest,true,at+36,0]]]){
  const fields={...signed().seal.p,until:at+35,digest:hash(JSON.stringify(['AgentLink/Directory/1',rows]))}
  assert.throws(()=>read({seal:stamp(k,'directory.receipt.1',fields),rows}))
 }
})
test('100-member projection is bounded, order independent and rejects a 101st member',()=>{
 const rows=Array.from({length:100},(_,i)=>({...entry,login:'user-'+i,issue:i+1,key:keypair().key,digest:hash('row'+i)}))
 const receipt=signDirectory(k,publish(rows),at+2)
 assert.ok(JSON.stringify(receipt).length<32768)
 assert.deepEqual(receipt,signDirectory(k,publish(rows.reverse()),at+2))
 assert.equal(read(receipt).reviewedAtObservation,100)
 assert.throws(()=>publish([...rows,entry]))
})
