import {test} from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {chmodSync,copyFileSync,linkSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,
 rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {createNode,station,save} from '../files.mjs'
import {keypair,now,stamp} from '../../mesh/wire.mjs'
import {relayCheck,verifyFiles} from '../../relay.mjs'

const entry=fileURLToPath(new URL('../../relay.mjs',import.meta.url))
function snapshot(path){
 return Object.fromEntries(readdirSync(path).sort().map(f=>
  [f,createHash('sha256').update(readFileSync(join(path,f))).digest('hex')]))
}
const failed=stage=>e=>e.message==='Relay check stopped'&&e.stage===stage
function fixture(t){
 const base=mkdtempSync(join(tmpdir(),'relay-自检-'))
 t.after(()=>rmSync(base,{recursive:true,force:true}))
 const dir=join(base,'test profile')
 const node=createNode(dir,'cedar')
 const url='https://'+node.script+'.home-owner.workers.dev'
 const peer=keypair()
 const config=join(dir,'wrangler.json')
 const api=(op,...args)=>[op,dir,...args]
 const old=(main='/other/previous version/pilot/worker.mjs')=>{
  writeFileSync(config,JSON.stringify({...station(node),main}))
 }
 const pin=(v={url,key:peer.key,owner:node.owner})=>save(join(dir,'relay.json'),v)
 const card=(fields={},signer=peer)=>stamp(signer,'trial.card',{origin:url,operator:node.owner,name:node.name,at:now(),...fields})
 function command(args,script=entry){
  const run=spawnSync(process.execPath,['--no-warnings',script,...args],{timeout:12000,cwd:base,
   input:'',encoding:'utf8',windowsHide:true})
  assert.ok(Number.isInteger(run.status))
  const message=run.stdout+run.stderr
  assert.ok(![dir,base,url,node.owner,node.script,peer.key].some(s=>message.includes(s)))
  assert.doesNotMatch(message,/PRIVATE|[a-zA-Z0-9_-]{40,}/)
  return run
 }
 return {api,base,dir,node,config,old,pin,command,card,url,peer}
}
const refuse=()=>{throw Error('unexpected network access')}

test('a fresh profile checks offline without a pin, disclosure or local changes',async t=>{
 const {api,dir,command}=fixture(t)
 const before=snapshot(dir)
 const result=await relayCheck(api('check'),refuse)
 assert.equal(verifyFiles(),15)
 assert.equal(result.state,'config-current')
 assert.equal(result.networkRequests,0)
 assert.equal(result.authorization,'none')
 assert.equal(result.localKeyChecked,true)
 assert.equal(result.previousPin,false)
 const proc=command([...api('check'),'--json'])
 assert.equal(proc.status,0)
 assert.equal(proc.stderr,'')
 assert.deepEqual(JSON.parse(proc.stdout),result)
 assert.equal(command(api('check')).status,0)
 assert.match(command([...api('check'),'--zh']).stdout,/已核实/)
 assert.deepEqual(snapshot(dir),before)
 await assert.rejects(relayCheck(api('relink','test'),refuse),failed('config'))
})

test('moved runtime is detected even if the old file is present, and never executed',async t=>{
 const {api,base,config,dir,node,old,command}=fixture(t)
 const previous=join(base,'prior','pilot')
 mkdirSync(previous,{recursive:true})
 const file=join(previous,'worker.mjs')
 writeFileSync(file,'throw Error("PRIVATE")')
 old(file)
 const before=snapshot(dir)
 const stale=command([...api('check'),'--json'])
 assert.equal(stale.status,2)
 assert.equal(JSON.parse(stale.stdout).state,'relink-required')
 assert.deepEqual(snapshot(dir),before)
 rmSync(file)
 assert.equal((await relayCheck(api('check'),refuse)).state,'relink-required')
 const r=await relayCheck(api('relink','fresh2'),refuse)
 assert.equal(r.configWritten,true)
 assert.equal(r.originalCurrent,false)
 assert.equal(r.config,'wrangler.relay-fresh2.json')
 assert.equal(r.networkRequests,0)
 const current=JSON.parse(readFileSync(join(dir,r.config)))
 assert.ok(JSON.parse(readFileSync(config)).main===file)
 assert.ok(JSON.stringify(current)===JSON.stringify(station(node)))
 const after=snapshot(dir)
 delete after[r.config]
 assert.deepEqual(after,before)
 assert.equal((await relayCheck(api('check','fresh2'),refuse)).state,'config-current')
 await assert.rejects(relayCheck(api('relink','fresh2'),refuse),failed('destination'))
 assert.equal(command([...api('check','fresh2'),'--zh']).status,0)
})

test('old paths can originate on Windows or Linux, always preserving the profile',async t=>{
 const {api,dir,old,command}=fixture(t)
 for(const [i,path] of ['D:\\Previous Folder\\pilot\\worker.mjs','/previous/location/pilot/worker.mjs'].entries()){
  old(path)
  const before=snapshot(dir),label='release-'+i
  assert.equal(command([...api('relink',label),'--json']).status,0)
  const cfg=await relayCheck(api('check',label),refuse)
  assert.equal(cfg.configCurrent,true)
  const after=snapshot(dir)
  delete after[cfg.config]
  assert.deepEqual(before,after)
 }
})

test('no migration for altered bindings, routes, permissions, script or invalid old entry',async t=>{
 const {api,dir,config,node}=fixture(t)
 for(const change of [
   c=>{c.services=[{binding:'TEST_PEER',service:'other'}]},
   c=>{c.vars.TEST_URL='https://unrelated.invalid'},
   c=>{c.workers_dev=false}, c=>{c.preview_urls=true},
   c=>{c.ai={binding:'MODEL'}}, c=>{c.account_id='other'},c=>{c.name+='-other'},
   c=>{c.vars.OWNER=keypair().key}, c=>{c.ratelimits[0].simple.limit++},
   c=>{c.durable_objects.bindings=[]},c=>{c.migrations=[]},
   c=>{c.main='https://other.invalid/pilot/worker.mjs'},
   c=>{c.main='../../pilot/worker.mjs'},c=>{c.main='/old/pilot/driver.mjs'},
   c=>{c.main='/old/../pilot/worker.mjs'},c=>{c.main=123}
 ]){
  const cfg={...station(node),main:'/old/pilot/worker.mjs'}
  change(cfg)
  writeFileSync(config,JSON.stringify(cfg))
  const before=snapshot(dir)
  await assert.rejects(relayCheck(api('relink','fresh'),refuse),failed('config'))
  assert.deepEqual(snapshot(dir),before)
 }
 const cfg=station(node)
 writeFileSync(config,'{"main":"ignored",'+JSON.stringify(cfg).slice(1))
 await assert.rejects(relayCheck(api('check'),refuse),failed('config'))
})

test('unrelated key with a copied public field cannot pass the local proof',async t=>{
 const {api,dir,node,old,command}=fixture(t)
 old()
 const other=keypair()
 writeFileSync(join(dir,'operator.key'),JSON.stringify({...other,key:node.owner}))
 const before=snapshot(dir)
 await assert.rejects(relayCheck(api('relink','again'),refuse),failed('operator'))
 const p=command([...api('check'),'--json'])
 assert.equal(p.status,1)
 assert.equal(p.stdout,'')
 assert.deepEqual(JSON.parse(p.stderr),{state:'unconfirmed',stage:'operator',authorization:'none'})
 assert.deepEqual(snapshot(dir),before)
})

test('reject null or foreign pins before any request or write',async t=>{
 for(const replace of [()=>null,v=>({...v,owner:keypair().key}),v=>({...v,key:v.owner}),
                       v=>({...v,url:'https://other.host.workers.dev'}),v=>({...v,extra:true})]){
  const {api,dir,pin,url,node,peer,old}=fixture(t)
  old()
  pin(replace({url,key:peer.key,owner:node.owner}))
  const before=snapshot(dir)
  let n=0
  await assert.rejects(relayCheck(api('online',url,'--own'),()=>{n++;return refuse()}),failed('profile'))
  await assert.rejects(relayCheck(api('relink','next'),refuse),failed('profile'))
  assert.equal(n,0)
  assert.deepEqual(snapshot(dir),before)
 }
})

test('online requires the exact own origin and explicit flag, never follows a different saved origin',async t=>{
 const {api,url,pin}=fixture(t)
 let calls=0
 const network=()=>{calls++;return refuse()}
 await assert.rejects(relayCheck(api('online',url),network),failed('usage'))
 for(const candidate of [url+'/',url+'?x',url+'#part',url+'/v1/pilot/card',url.replace('https:','http:'),
   url.replace('cedar','other'),url.replace('home-owner','x.y'),url.replace('https://','https://abc@')]){
  await assert.rejects(relayCheck(api('online',candidate,'--own'),network),failed('origin'))
 }
 pin()
 await assert.rejects(relayCheck(api('online',url.replace('home-owner','other-home'),'--own'),network),failed('origin'))
 assert.equal(calls,0)
})

test('a first public card and an already pinned relay produce distinct observations',async t=>{
 const {api,dir,card,url,pin}=fixture(t)
 let count=0
 async function network(target,options){
  count++
  assert.equal(target,url+'/v1/pilot/card')
  assert.equal(options.method,'GET')
  assert.equal(options.redirect,'error')
  assert.equal(options.credentials,'omit')
  assert.equal(options.cache,'no-store')
  assert.equal(options.body,undefined)
  assert.deepEqual(options.headers,{Accept:'application/json'})
  return Response.json(card())
 }
 for(const current of [false,true]){
  if(current)pin()
  const before=snapshot(dir)
  const result=await relayCheck(api('online',url,'--own'),network)
  assert.equal(result.cardVerified,true)
  assert.equal(result.previousPin,current)
  assert.equal(result.state,current?'relay-matched':'first-observation')
  assert.equal(result.versionAttested,false)
  assert.equal(result.independentOperatorConfirmed,false)
  assert.equal(result.networkRequests,1)
  assert.equal(result.newRounds+result.deployments+result.grants+result.modelCalls,0)
  assert.equal(result.authorization,'none')
  assert.deepEqual(snapshot(dir),before)
 }
 assert.equal(count,2)
})

test('stop after one response on stale, mismatched, malformed and oversized cards',async t=>{
 const {api,dir,card,url,pin}=fixture(t)
 pin()
 const stored=snapshot(dir)
 const damaged=card()
 damaged.sig=(damaged.sig[0]==='A'?'B':'A')+damaged.sig.slice(1)
 const json=data=>new Response(data,{headers:{'Content-Type':'application/json'}})
 for(const response of [
  ()=>Response.json(card({at:now()-46})),()=>Response.json(card({at:now()+90})),
  ()=>Response.json(card({operator:keypair().key})),()=>Response.json(card({name:'oak'})),
  ()=>Response.json(card({origin:url.replace('home-owner','other-home')})),
  ()=>Response.json(card({},keypair())),()=>Response.json(damaged),
  ()=>new Response('',{status:403}),()=>Response.redirect(url),()=>new Response(JSON.stringify(card())),
  ()=>json('{"p":null,'+JSON.stringify(card()).slice(1)),()=>json(Buffer.alloc(2049)),
  ()=>json('{"x":'),()=>json(Buffer.from([255])),()=>{throw Error('PRIVATE')}
 ]){
  let count=0
  await assert.rejects(relayCheck(api('online',url,'--own'),async()=>{count++;return response()}),failed('card'))
  assert.equal(count,1)
  assert.deepEqual(snapshot(dir),stored)
 }
})

test('labels, arguments and errors cannot select another file or leak the profile',async t=>{
 const {api,dir,command,old}=fixture(t)
 old()
 const before=snapshot(dir)
 for(const args of [api('relink','..'),api('check','../../x'),api('relink','label.json'),
  api('relink','UPPER'),api('check',''),api('relink'),api('check','a'.repeat(25)),api('upload','x')]){
  await assert.rejects(relayCheck(args,refuse),failed('usage'))
 }
 const r=command([...api('check'),'--zh','--zh','--json'])
 assert.equal(r.status,1)
 assert.equal(JSON.parse(r.stderr).stage,'usage')
 assert.equal(command(['--help']).status,0)
 assert.deepEqual(snapshot(dir),before)
})

test('aliased profile files stop before work, including nonprivate POSIX profiles',async t=>{
 const {api,dir,base}=fixture(t)
 const key=join(dir,'operator.key')
 const alias=join(base,'alias')
 linkSync(key,alias)
 await assert.rejects(relayCheck(api('check'),refuse),failed('operator'))
 rmSync(alias)
 if(process.platform!=='win32'){
  chmodSync(dir,0o755)
  await assert.rejects(relayCheck(api('check'),refuse),failed('profile'))
  chmodSync(dir,0o700)
  symlinkSync(dir,alias,'dir')
  await assert.rejects(relayCheck(['check',alias],refuse),failed('profile'))
 }
})

test('a different installation fails closed before profile loading',t=>{
 const {base,api,command}=fixture(t)
 const copy=join(base,'relay.mjs')
 copyFileSync(entry,copy)
 const p=command([...api('check'),'--json'],copy)
 assert.equal(p.status,1)
 assert.equal(JSON.parse(p.stderr).stage,'runtime')
})
