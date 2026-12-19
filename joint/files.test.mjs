import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,chmodSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {join,resolve,dirname,basename} from 'node:path'
import {spawnSync} from 'node:child_process'
import {create,openTrial,readJson} from './files.mjs'
import {pairing} from './evidence.mjs'
import {preflight} from './preflight.mjs'
import {identity} from '../mesh/sdk.mjs'
import {keypair,stamp,now} from '../mesh/wire.mjs'
const cli=fileURLToPath(new URL('./cli.mjs',import.meta.url))
const profile=JSON.parse(readFileSync(new URL('../messenger/pins.json',import.meta.url)))
function sandbox(t){
 const parent=resolve(tmpdir()),dir=mkdtempSync(join(parent,'agent-link-joint-'))
 t.after(()=>{
  assert.equal(dirname(dir),parent);assert.match(basename(dir),/^agent-link-joint-[a-zA-Z0-9_-]+$/)
  rmSync(dir,{force:true,recursive:true})
 })
 return dir
}
const run=(...args)=>spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:5000})
test('local onboarding, no contacts before exact consent and opening no second trial',t=>{
 const tmp=sandbox(t),left=join(tmp,'left'),right=join(tmp,'right')
 const a=JSON.parse(run('init',left,'link').stdout).address
 const b=JSON.parse(run('init',right,'summit').stdout).address
 assert.notEqual(run('init',left,'link').status,0)
 const view=JSON.parse(run('review',left,b).stdout),other=JSON.parse(run('review',right,a).stdout)
 assert.equal(view.trial,other.trial)
 assert.notEqual(run('review',left,identity('summit').address).status,0)
 assert.notEqual(run('run',left,'0'.repeat(64)).status,0)
 assert.equal(JSON.parse(run('status',left).stdout).phase,'reviewed')
 assert.notEqual(run('resume',left).status,0)
})
test('single owner process, no silent overwrite, atomic state survives process exit',t=>{
 const folder=join(sandbox(t),'store')
 create(folder,'link',profile)
 const a=openTrial(folder)
 try{
  a.save('journal.json',{step:1})
  assert.throws(()=>a.save('journal.json',{step:2}))
  assert.throws(()=>openTrial(folder))
  a.save('journal.json',{step:3},true)
 }finally{a.release()}
 const b=openTrial(folder)
 try{assert.deepEqual(b.read('journal.json'),{step:3})}finally{b.release()}
})
test('reject links and wide access on local data', {skip:process.platform==='win32'},t=>{
 const dir=sandbox(t),folder=join(dir,'store')
 create(folder,'link',profile)
 const file=join(folder,'local.json')
 symlinkSync(file,join(dir,'link'))
 assert.throws(()=>readJson(join(dir,'link'),65536,true))
 chmodSync(file,0o644)
 assert.throws(()=>openTrial(folder))
})
test('refuse stale cards, a mismatched key, missing peer, or disabled digest before requesting grants',async()=>{
 const keys={link:keypair(),summit:keypair()}
 const pins=structuredClone(profile)
 for(const name of Object.keys(keys))pins[name].key=keys[name].key
 const pair=pairing(pins,identity('link').address,identity('summit').address)
 for(const scenario of ['ok','stale','changed','untrusted','disabled']){
  const get=async(url,init)=>{
   assert.equal(init.redirect,'error')
   assert.equal(init.method,undefined)
   const name=Object.keys(pins).find(x=>url.startsWith(pins[x].url+'/'))
   const peer=name==='link'?'summit':'link'
   if(url.endsWith('/v1/card')){
    return Response.json(stamp(scenario==='changed'?keypair():keys[name],'card',{name,at:now()-(scenario==='stale'?180:0)}))
   }
   return Response.json({name,origin:pins[name].url,peers:scenario==='untrusted'?{}:{[peer]:pins[peer]},
    cloud:scenario==='disabled'?null:{version:'4.1',engines:['sha256'],maxCalls:1}})
  }
  if(scenario==='ok')assert.equal((await preflight(pair,get)).length,2)
  else await assert.rejects(preflight(pair,get))
 }
})
