// Generate two new, unrelated trials. Fixed HTTPS labels are signed test data.
// The only transport is IPC and all keys originate here or in disposable children.
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {realpathSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {keypair} from '../../mesh/wire.mjs'
import {generateKeyPairSync} from 'node:crypto'
import {agreement,issueOffer,reserve,visit} from '../protocol.mjs'
import {getCard,signedControl,sendControl} from '../client.mjs'
import {verifyAfterClose} from '../after-close.mjs'
import {classify} from './read.mjs'

function identity(name){
 const signing=keypair(),{publicKey}=generateKeyPairSync('x25519')
 return {signing,address:['al38',name,signing.key,publicKey.export({format:'jwk'}).x].join(':')}
}
const names=['cedar','pine'],origins=names.map(s=>'https://lab-'+s+'.case27.workers.dev')
const child=new URL('./relay.mjs',import.meta.url)
const save=(folder,name,obj)=>writeFileSync(join(folder,name),JSON.stringify(obj,null,2)+'\n',{mode:0o600,flag:'wx'})
async function round(dir,h,cancel){
 const g=1-h,owners=names.map(()=>keypair()),agents=names.map(identity),slots=[],hops=[],exits=[]
 let seq=0
 function ask(i,route,body){
  const id=++seq,{proc,tasks}=slots[i]
  assert(proc.connected)
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Stalled child')),12000)
   tasks.set(id,result=>{clearTimeout(timer);resolve(result)})
   proc.send({type:'request',id,route,body})
  })
 }
 async function launch(i,stop=false){
  const proc=fork(child,[names[i],owners[i].key,names[1-i],stop?'stop-after-ack':'normal'],
   {cwd:dir,execArgv:['--no-warnings'],stdio:['ignore','ignore','inherit','ipc']})
  const tasks=new Map(),exit=once(proc,'exit')
  slots[i]={proc,tasks,exit}
  proc.on('exit',code=>{
   exits.push({side:i,code})
   for(const finish of tasks.values())finish({status:502,body:'{}'})
   tasks.clear()
  })
  const ready=once(proc,'message')
  proc.on('message',async m=>{
   if(m.type==='ready')return
   if(m.type==='answer'){
    const finish=tasks.get(m.id)
    assert(finish)
    tasks.delete(m.id)
    finish({status:m.status,body:m.body})
    return
   }
   assert.equal(m.type,'hop')
   hops.push(JSON.parse(m.body).p.mode)
   const result=await ask(1-i,'hop',m.body)
   if(proc.connected)proc.send({type:'reply',id:m.id,...result})
  })
  const [first]=await Promise.race([ready,exit])
  assert.equal(first?.type,'ready')
 }
 async function stop(i){
  const slot=slots[i]
  if(!slot)return
  if(slot.proc.connected)slot.proc.disconnect()
  return (await slot.exit)[0]
 }
 const transport=async(url,init)=>{
  const u=new URL(url),i=origins.indexOf(u.origin)
  assert(i>=0&&!u.search&&/^\/v1\/pilot\/(card|admin)$/.test(u.pathname))
  const {status,body}=await ask(i,u.pathname.split('/').at(-1),init.body)
  return new Response(body,{status})
 }
 try{
  await launch(h)
  await launch(g,true)
  const cards=await Promise.all(names.map((name,i)=>getCard(origins[i],{name,owner:owners[i].key},transport)))
  const offers=cards.map((c,i)=>issueOffer(c,owners[i],agents[i].address,i===h?3600:0))
  const deal=agreement(offers),code=deal.code
  assert.equal(deal.host,h)
  const run=(i,op,vote)=>sendControl(deal,i,signedControl(deal,i,owners[i],op,vote),transport)
  const approval=reserve(deal,h,owners[h],agents[h].signing)
  const slot=(await run(h,'open',approval)).invitation
  await run(g,'open',visit(deal,g,owners[g],agents[g].signing,slot,180))
  await assert.rejects(run(g,'step'),{status:502})
  assert.deepEqual(exits,[{side:g,code:72}])
  assert.deepEqual(hops,['ready','ask','ack','assist','ask','ack'])
  const hostBefore=await run(h,'status')
  assert.equal(hostBefore.phase,'active')
  assert.equal(hostBefore.sent,false)
  assert.equal(hostBefore.received,true)
  // Restart the still-active peer too. No process state is reused.
  assert.equal(await stop(h),0)
  await launch(g)
  await launch(h)
  const after=await run(g,'status')
  assert.equal(after.phase,'complete')
  assert.equal(after.remote,undefined)
  assert.deepEqual(await run(h,'status'),hostBefore)
  const record={bundle:after.bundle,closed:after.closed}
  const partial=classify(code,record)
  assert.equal(partial.status,'visitor-only')
  if(cancel)await run(h,'close')
  else await run(g,'collect')
  const host=await run(h,'status')
  const guest=await run(g,'status')
  const closure={closed:host.closed}
  assert.deepEqual(guest.closed,after.closed)
  const verdict=classify(code,record,closure)
  assert.equal(verdict.status,cancel?'cancelled':'complete')
  assert.equal(verdict.signatures,17)
  if(cancel){
   assert.equal(host.bundle,undefined)
   assert.equal(guest.remote,undefined)
   assert.equal(verifyAfterClose({offer:offers[h],approval,slot,closing:{code},closure},record,code).status,'cancelled')
  }else{
   assert.deepEqual(guest.remote,host.closed)
   assert.deepEqual(host.remote,guest.closed)
  }
  assert.deepEqual(hops.slice(6),cancel?[]:['closed'])
  return {code,record,closure,observation:{hostSide:h,visitorExit:72,hostBefore:hostBefore.phase,
   visitorAfterRestart:after.phase,hostAfterRestart:hostBefore.phase,final:verdict.status,hops}}
 }finally{
  await Promise.all([stop(0),stop(1)])
 }
}
export async function replay(h,cancel){
 assert(h===0||h===1)
 const dir=mkdtempSync(join(tmpdir(),'al-pipes-'))
 try{return await round(dir,h,cancel)}
 finally{rmSync(dir,{recursive:true,force:true,maxRetries:3})}
}
if(process.argv[1]&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
 assert.equal(process.argv.length,3,'Choose a new output folder')
 const dir=resolve(process.argv[2])
 mkdirSync(dir,{mode:0o700})
 for(const [h,label] of ['stop','recover'].entries()){
  const {code,record,closure,observation}=await replay(h,h===0)
  save(dir,label+'-record.json',record)
  save(dir,label+'-closure.json',closure)
  save(dir,label+'-observation.json',observation)
  console.log(label,code,observation.final)
 }
}
