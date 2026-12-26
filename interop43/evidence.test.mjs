import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {audit} from './chain.mjs'
import {network} from './metrics.mjs'
import {createInterest,verifyInterest} from './offer.mjs'
import {decide} from '../intake.mjs'
import {keypair,stamp,now} from '../federation/wire.mjs'
const read=f=>JSON.parse(fs.readFileSync(new URL(f,import.meta.url)))
test('two-model archive requires both signatures, model input, actual read and both final grants',()=>{
 const source=read('chain.json')
 assert.equal(audit(source).grantsClosed,2)
 for(const edit of [x=>x.cloud.answer.p.output='42',x=>x.declarations.reverse(),x=>x.declarations[0].p.output='53',
   x=>x.closures.reverse(),x=>x.local.receipt.p.at++,x=>x.closures[0].receipt.p.body='{}']){
  const t=structuredClone(source);edit(t);assert.throws(()=>audit(t))
 }
})
test('ignore unauthenticated totals, fail on stale or duplicate signed feeds',()=>{
 const {snapshots,report}=read('network.json'),at=snapshots.east.p.at
 assert.deepEqual(network(snapshots,at),report)
 assert.throws(()=>network(snapshots,at+3600))
 assert.throws(()=>network({...snapshots,east:snapshots.west},at))
 snapshots.west.p.data+=' '
 assert.throws(()=>network(snapshots,at))
})
test('operator interest is bound to the author, issue, paused card and expiry. No automatic admission',()=>{
 const op=keypair(),relay=keypair(),node=keypair(),at=now()
 const site={url:'https://fresh-relay.test-account.workers.dev',node:node.key,operator:op.key,relay:relay.key}
 const card=stamp(relay,'card',{node:node.key,at,peer:'',link:'',active:0,until:0})
 const r=createInterest(site,op,card,'ana',42)
 assert.equal(verifyInterest(r,'ana',42,at).relay,relay.key)
 for(const args of [['other',42,at],['ana',43,at],['ana',42,at,at+1810]])assert.throws(()=>verifyInterest(r,...args))
 const user={type:'User',login:'ana',id:9},created_at=new Date(at*1000).toISOString()
 const issue={user,number:42,title:'/agent-link trial',comments:2,state:'open',created_at}
 const rows=[{user:{type:'Bot',login:'github-actions[bot]'},body:'<!-- agent-link-35-welcome -->'},
   {user,body:'/agent-link operator\n'+JSON.stringify(r),created_at,updated_at:created_at,id:5}]
 assert.match(decide(issue,rows).body,/Verified the operator signature/)
 rows[1].updated_at='edited'
 assert.equal(decide(issue,rows),undefined)
 r.statement.p.scope='execute'
 assert.throws(()=>verifyInterest(r,'ana',42,at))
})
