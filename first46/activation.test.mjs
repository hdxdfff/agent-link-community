import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {keypair,now,hash} from '../federation/wire.mjs'
import {fingerprint} from '../ten47/protocol.mjs'
import {History} from './worker.mjs'
import {reportTrials,verifyTrials,projectMarker,catalogue} from './activation.mjs'
import {encodeReport} from './public/activation.mjs'

const at=now(),day=86400,today=Math.floor(at/day)
const signer=keypair(),alice=keypair().key,bob=keypair().key,carol=keypair().key,guest=keypair().key
const options={key:signer.key,at}
const triple=(started,confirmed,used)=>({started,confirmed,used})
const event=(key,done,used,when=at)=>({tag:fingerprint(key),at:when,done,used})
const member=(key,reviewed)=>({key,expires:at+600,reviewed,reviewedUntil:at+120})
const snapshot={at:at-15,partial:false,limited:false,rows:[member(bob,true),member(carol,false)]}
const views=[{day:today-29,hits:1},{day:today,hits:202}]
const rows=[event(alice,1,1),event(bob,1,0),event(carol,1,1),event(guest,0,0)]
const known=[{marker:projectMarker(fingerprint(alice)),until:(today+3)*day}]
const report=(changes={},r=rows,markers=known)=>reportTrials(signer,r,{...snapshot,...changes},views,at,markers)
const inspect=o=>verifyTrials(o,options).current

test('known project, reviewed and unclassified activity are disjoint; unreviewed listings stay unclassified',()=>{
 const raw=report(),s=inspect(raw),a=s.attribution
 assert.deepEqual(a.project,triple(1,1,1))
 assert.deepEqual(a.unattributed,triple(2,1,1))
 assert.deepEqual(a.independentlyReviewed,triple(1,1,0))
 assert.deepEqual([s.started,s.confirmed,s.used,s.listed,s.reviewed],[4,3,2,2,1])
 assert.deepEqual([s.confirmationPct,s.servicePct,s.listingPct],[75,66.7,66.7])
 for(const text of [alice,bob,carol,guest,fingerprint(alice),known[0].marker,signer.secret])
  assert.ok(!JSON.stringify(raw).includes(text))
})

test('count keys once, include both timing edges correctly, ignore unconfirmed service flags',()=>{
 const s=inspect(report({},[...rows,rows[0],event(keypair().key,1,1,at+1),
  event(keypair().key,1,1,at-day*30),event(keypair().key,0,1,at-day*30+1)]))
 assert.deepEqual([s.started,s.confirmed,s.used],[5,3,2])
 assert.equal(s.attribution.validBefore,at+1)
 assert.deepEqual(s.attribution.unattributed,triple(3,1,1))
})

test('empty and missing directory do not both report zero approvals',()=>{
 const empty=inspect(report({rows:[]},[]))
 assert.equal(empty.reviewed,0)
 assert.deepEqual([empty.confirmationPct,empty.servicePct,empty.listingPct],[null,null,null])
 const absent=inspect(reportTrials(signer,[],undefined,[],at,[]))
 assert.equal(absent.attribution.state,'missing')
 assert.equal(absent.listed,null)
 assert.equal(absent.reviewed,null)
})

for(const [state,changes] of [['expired',{at:at-7201}],['partial',{limited:true}],['partial',{partial:true}],
 ['clock-skew',{at:at+61}],['conflict',{rows:[member(alice,true),...snapshot.rows]}]]){
 test('hide reviews when '+state+' '+Object.keys(changes)[0],()=>{
  const s=inspect(report(changes)),a=s.attribution
  assert.equal(a.state,state)
  assert.deepEqual([a.independentlyReviewed,s.reviewed,s.listed,s.listingPct],[null,null,null,null])
  assert.deepEqual(a.unattributed,triple(3,2,1))
  assert.deepEqual(a.project,triple(1,1,1))
 })
}

test('a review expiring sooner than its directory bounds the measurement',()=>{
 const one=report({rows:[{...member(bob,true),reviewedUntil:at+3}]})
 assert.equal(one.attribution.validBefore,at+3)
 assert.equal(verifyTrials(one,{...options,at:at+2}).status,'complete')
 assert.equal(verifyTrials(one,{...options,at:at+3}).current,null)
 assert.equal(inspect(report({rows:[{...member(bob,true),reviewedUntil:at}]})).reviewed,0)
 assert.equal(inspect(report({rows:[{...member(bob,true),expires:at}]})).listed,0)
 assert.equal(inspect(report({at:at-7200})).attribution.validBefore,at+1)
})

test('public flags cannot mark a project or promote a key; expired marker cannot persist',()=>{
 const markers=[{...known[0],until:today*day}]
 const s=inspect(report({rows:[]},[{...rows[0],reviewed:true,project:true,marker:known[0].marker}],markers))
 assert.deepEqual(s.attribution.unattributed,triple(1,1,1))
 assert.equal(s.reviewed,0)
 for(const bad of [[...known,...known],[{...known[0],marker:'a'}],[{...known[0],until:at+5.5}],
  [{...known[0],key:alice}],[{...known[0],marker:'z'.repeat(64)}]])assert.throws(()=>catalogue(bad,at))
})

test('signer pin, replay window, aggregate, state, page hits and schema are checked independently',()=>{
 const source=report()
 assert.throws(()=>verifyTrials(source))
 assert.throws(()=>verifyTrials(source,{...options,at:at-21}))
 assert.equal(verifyTrials(source,{...options,at:at+91}).current,null)
 const edits=[s=>s.at++,s=>s.started++,s=>s.days--,s=>s.servicePct=0,s=>s.pages[0].hits++,s=>s.attribution.state='partial',
  s=>s.attribution.unit='people',s=>s.attribution.project.confirmed++,s=>s.attribution.validBefore--,s=>s.extra=true,
  s=>s.observation.p.digest=hash('wrong'),s=>s.pages.reverse(),s=>s.pages[0].key=bob,s=>s.pages[0].hits='1']
 for(const change of edits){
  const copy=structuredClone(source)
  change(copy)
  assert.throws(()=>inspect(copy))
 }
 const {observation,...original}=source
 const reordered=Object.fromEntries(Object.entries(original).reverse())
 assert.equal(encodeReport(reordered),encodeReport(original))
 assert.deepEqual(inspect({...reordered,observation}),original)
})

test('SQLite rollover, repeated trial events and a withdrawn review across the actual API',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close())
 const kv=new Map([['directory',snapshot]])
 let ready
 const h=new History({blockConcurrencyWhile:f=>ready=f(),storage:{
  sql:{exec:(q,...args)=>({toArray:()=>db.prepare(q).all(...args)})},
  get:k=>kv.get(k),put:(k,v)=>kv.set(k,v)
 }},{})
 await ready
 h.event(bob,false,false);h.event(bob,true,true);h.event(bob,true,false)
 h.event(carol,true,false)
 h.sql('UPDATE cohort47 SET at=? WHERE tag=?',now()-30*day,fingerprint(carol))
 await h.fetch(new Request('https://local/view47'))
 const query=async()=>{
  const r=await h.fetch(new Request('https://local/api/funnel'))
  assert.equal(r.headers.get('cache-control'),'no-store')
  return verifyTrials(await r.json(),{key:h.identity.key}).current
 }
 const first=await query()
 assert.deepEqual(first.attribution.independentlyReviewed,triple(1,1,1))
 assert.equal(first.pages[0].hits,1)
 kv.set('directory',{...snapshot,rows:[]})
 const second=await query()
 assert.deepEqual(second.attribution.unattributed,triple(1,1,1))
 assert.equal(second.reviewed,0)
 assert.equal(h.sql('SELECT * FROM cohort47').length,2)
})

test('offline operator tool only emits commitments from verified records and deduplicates by key',()=>{
 const name=path=>fileURLToPath(new URL(path,import.meta.url))
 const run=(...args)=>execFileSync(process.execPath,[name('./mark-project.mjs'),...args],{stdio:'pipe',encoding:'utf8'})
 const file=name('../first52/example.json')
 const list=JSON.parse(run('--project-fixtures',file,file))
 assert.equal(list.length,1)
 assert.equal(catalogue(list,1).size,1)
 assert.throws(()=>run(file))
 assert.throws(()=>run('--project-fixtures',file,name('./project-trials.json')))
})
