import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {classify} from './read.mjs'
import {replay} from './replay.mjs'
import {pair} from '../fixture.mjs'
import {reserve,visit} from '../protocol.mjs'
import {stamp} from '../../mesh/wire.mjs'

const text=path=>readFileSync(new URL('./cases/'+path,import.meta.url),'utf8')
const key=['34895e99337b44a96e125718b1422aeb7883d109df8361d873a5fbbbc8f1d620',
 '6aa76718da442cdf46196f47f9ca5cb7bdf2ec62c8dd9f0ac3dd511c38257ac1']
const [stop,recover]=['stop','recover'].map((name,i)=>[key[i],...['record','closure'].map(t=>JSON.parse(text(name+'-'+t+'.json')))])
test('data-only files and local observations match published digests',()=>{
 const lines=text('SHA256SUMS').trim().split(/\r?\n/)
 assert.equal(lines.length,6)
 for(const line of lines){
  const [,hash,name]=/^([a-f0-9]{64})  ((?:recover|stop)-(?:record|closure|observation)\.json)$/.exec(line)
  assert.equal(createHash('sha256').update(text(name)).digest('hex'),hash)
 }
})
test('equal counts and opposite verdicts, never an execution permit',()=>{
 for(const [i,args] of [stop,recover].entries()){
  const v=classify(...args),one=classify(...args.slice(0,2))
  assert.equal(v.signatures,17)
  assert.equal(v.checks,2)
  assert.equal(v.acknowledgements,2)
  assert.equal(v.completionClosures,i+1)
  assert.equal(v.jointCompletion,i===1)
  assert.equal(v.status,i?'complete':'cancelled')
  assert.equal(one.status,'visitor-only')
  assert.equal(one.signatures,16)
  assert.equal(one.host,'unknown')
  assert.equal(one.transcript,v.transcript)
  for(const r of [v,one]){
   assert.equal(r.independentOperatorConfirmed,false)
   assert.equal(r.action,'none')
   assert.equal(r.workAuthorized,false)
  }
 }
})
test('either side of completed exchange can supply the record; receipt format preserved',()=>{
 const [c,{bundle,closed},other]=recover
 const swap={bundle,closed:other.closed}
 assert.equal(classify(c,swap).status,'host-only')
 assert.deepEqual(classify(c,swap,{closed}),classify(...recover))
 const receipt={bundle,closures:[closed,other.closed]}
 assert.deepEqual(classify(c,receipt),classify(...recover))
 assert.throws(()=>classify(c,receipt,other))
 assert.throws(()=>classify(c,{...receipt,closures:receipt.closures.toReversed()}))
})
test('missing host evidence is unknown; invalid host evidence fails without downgrade',()=>{
 for(const [code,r,second] of [stop,recover]){
  for(const bad of [null,{}, {closed:null},{closed:r.closed},{...second,extra:0}, {...second,closed:undefined},
   code===key[0]?recover[2]:stop[2]])assert.throws(()=>classify(code,r,bad))
  assert.throws(()=>classify('a'.repeat(64),r,second))
 }
 const [,r,s]=stop
 assert.throws(()=>classify(key[0],{bundle:r.bundle,closures:[s.closed,r.closed]}))
 assert.throws(()=>classify(key[0],{bundle:r.bundle,closed:s.closed}))
})
test('every signed statement is required exactly as signed',()=>{
 for(const args of [stop,recover]){
  const copy=structuredClone(args)
  const b=copy[1].bundle
  const all=[...b.offers,...b.votes,...b.legs].flatMap(o=>Object.values(o))
  all.push(copy[1].closed,copy[2].closed)
  assert.equal(all.length,17)
  for(const obj of all){
   const before=obj.sig
   obj.sig=(before.startsWith('A')?'B':'A')+before.slice(1)
   assert.throws(()=>classify(...copy))
   obj.sig=before
  }
  assert.deepEqual(classify(...copy),classify(...args))
 }
})
test('validly signed early closure or unrelated summary is not a joint result',async t=>{
 const w=await pair(t,{wait:[3600,0]})
 w.votes[0]=reserve(w.deal,0,w.owners[0],w.agents[0].signing)
 const slot=(await w.run(0,'open')).invitation
 w.votes[1]=visit(w.deal,1,w.owners[1],w.agents[1].signing,slot,180)
 await w.run(1,'open')
 w.advance(3)
 await w.run(1,'step')
 const {bundle,closed}=await w.run(1,'status')
 const x=(await w.run(0,'status')).closed
 const v={bundle,closed}
 assert.equal(classify(w.deal.code,v,{closed:x}).status,'complete')
 for(const bad of [{at:x.p.at-1},{summary:'0'.repeat(64)},{until:x.p.until-1},{state:'expired',summary:''},
  {state:'closed'},{state:'closed',summary:'',at:x.p.until}]){
  const fresh=stamp(w.nodes[0].key,'trial.closed',{...x.p,...bad})
  assert.throws(()=>classify(w.deal.code,v,{closed:fresh}))
 }
})
test('CLI rejects ambiguous files and exits 2 on valid partial evidence',t=>{
 const dir=mkdtempSync(join(tmpdir(),'al-read-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const cli=fileURLToPath(new URL('./read.mjs',import.meta.url))
 const run=(n,...paths)=>{
  const r=spawnSync(process.execPath,[cli,key[0],...paths],{cwd:dir,encoding:'utf8',env:{...process.env,AL38_PEERS:'does-not-exist'}})
  assert.equal(r.status,n)
  if(n===1)assert.equal(r.stdout,'')
  else assert.equal(JSON.parse(r.stdout).jointCompletion,false)
 }
 const a=JSON.stringify(stop[1]),b=JSON.stringify(stop[2])
 writeFileSync(join(dir,'record'),a)
 writeFileSync(join(dir,'closure'),b)
 run(2,'record')
 run(2,'record','closure')
 run(1,'record','closure','closure')
 for(const value of ['{"closed":null,'+b.slice(1),b.replace('"closed"','"\\u0063losed"'),b.replace('"side":0','"side":-0'),
  b+' '.repeat(32768),'\ufeff'+b,Buffer.from([0xff,0xfe])]){
  writeFileSync(join(dir,'extra'),value)
  run(1,'record','extra')
 }
})
for(const host of [0,1])for(const cancel of [true,false])
 test('SQLite crash after commit, host '+host+(cancel?' closes':' collects'),{timeout:30000},async()=>{
  const {code,record,closure,observation}=await replay(host,cancel)
  const v=classify(code,record,closure)
  assert.equal(v.status,cancel?'cancelled':'complete')
  assert.equal(observation.hops.filter(h=>h==='ack').length,2)
  assert.equal(observation.hops.filter(h=>h==='ask').length,2)
  assert.equal(observation.hops.filter(h=>h==='closed').length,cancel?0:1)
 })
