import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {mkdtempSync,readFileSync,lstatSync,rmSync,existsSync,readdirSync,writeFileSync,linkSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {receive} from './get-kit.mjs'

const name='AgentLink-Developer-Kit-1.7.0.zip'
const data=readFileSync(new URL('../first46/public/sdk/'+name,import.meta.url))
const pin=createHash('sha256').update(data).digest('hex')
const folder=t=>{
 const dir=mkdtempSync(join(tmpdir(),'al-zip-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 return dir
}
const parts='.'+name+'.parts'
function simulate(visit=()=>{},filename=name){
 const bytes=filename===name?data:operator
 return async(url,init)=>{
  assert.equal(url,'https://agent-link-first.agentlink-lab.workers.dev/sdk/'+filename)
  assert.equal(init.method,'GET')
  assert.equal(init.credentials,'omit')
  assert.equal(init.redirect,'error')
  assert.equal(init.cache,'no-store')
  assert.deepEqual(Object.keys(init.headers).sort(),['Accept-Encoding','Range'])
  assert.equal(init.headers['Accept-Encoding'],'identity')
  const range=/^bytes=([0-9]+)-([0-9]+)$/.exec(init.headers.Range)
  const [start,end]=range.slice(1).map(Number)
  const opts={status:206,headers:{'content-range':'bytes '+start+'-'+end+'/'+bytes.length,
   'content-length':String(end+1-start),'content-type':'application/zip'}}
  const original=bytes.subarray(start,end+1)
  const result=visit(start,end,opts,original)
  return result??new Response(original,opts)
 }
}
const none=async()=>assert.fail('unexpected network')
test('no-argument, help and invalid invocation create no files and never run a download',t=>{
 const dir=folder(t)
 for(const [args,code] of [[[],0],[['--zh'],0],[['--check'],1],[['--fetch','--check'],2],[['--fetch','https://other.invalid'],2],[['--fetch','--fetch'],2]]){
  const r=spawnSync(process.execPath,[fileURLToPath(new URL('./get-kit.mjs',import.meta.url)),...args],{cwd:dir,timeout:5000})
  assert.equal(r.status,code)
  assert.deepEqual(readdirSync(dir),[])
 }
})
test('offline check, one clean download, local replay and absence of unpacked code',async t=>{
 const dir=folder(t)
 await assert.rejects(receive({folder:dir,get:none}),/absent/)
 const r=await receive({folder:dir,download:true,get:simulate()})
 assert.equal(r.requests,8)
 assert.equal(r.partsReused,0)
 assert.equal(r.sha256,pin)
 assert.deepEqual(readFileSync(join(dir,name)),data)
 assert.deepEqual(readdirSync(dir).sort(),[name,parts].sort())
 for(const download of [false,true])
  assert.equal((await receive({folder:dir,get:none,download})).requests,0)
})
test('abrupt interruption preserves only whole verified pieces and the next process skips those bytes',async t=>{
 const dir=folder(t)
 const first=[],second=[]
 await assert.rejects(receive({folder:dir,download:true,get:simulate(start=>{
  first.push(start)
  if(first.length===4)throw Error('do not print external details')
 })}),/^Error: network$/)
 assert.equal(first.length,4)
 assert.equal(existsSync(join(dir,name)),false)
 assert.deepEqual(readdirSync(join(dir,parts)).sort(),['01.part','02.part','03.part'])
 const d=await receive({folder:dir,download:true,get:simulate(start=>{second.push(start)})})
 assert.equal(d.requests,5)
 assert.equal(d.partsReused,3)
 assert.equal(second[0],first[3])
 assert.deepEqual(readFileSync(join(dir,name)),data)
})
test('stop at a bad part, a wrong range, a whole response, extra bytes or a truncated body',async t=>{
 for(const [reason,change] of [
  ['integrity',(o,b)=>new Response(Buffer.alloc(b.length),o)],
  ['range',(o,b)=>{o.headers['content-range']='bytes 1-3/10'}],
  ['range',(o,b)=>{o.headers['content-encoding']='gzip'}],
  ['range',(o,b)=>{o.status=200}],
  ['range',(o,b)=>{o.headers['content-length']='1'}],
  ['range',(o,b)=>{o.headers['content-type']='text/html'}],
  ['range',(o,b)=>new Response(Buffer.concat([b,Buffer.alloc(1)]),o)],
  ['network',(o,b)=>new Response(b.subarray(0,-1),o)]]){
  const dir=folder(t)
  let calls=0
  await assert.rejects(receive({folder:dir,download:true,get:simulate((s,e,o,b)=>{
   calls++
   return change(o,b)
  })}),{message:reason})
  assert.equal(calls,1)
  assert.deepEqual(readdirSync(join(dir,parts)),[])
  assert.equal(existsSync(join(dir,name)),false)
 }
})
test('a preexisting different file or corrupt cache stays untouched and prevents network reads',async t=>{
 for(const path of [name,parts,join(parts,'07.part')]){
  const dir=folder(t)
  if(path.startsWith(parts+'/')||path.startsWith(parts+'\\'))mkdirSync(join(dir,parts))
  const input=path===name?Buffer.alloc(data.length):Buffer.alloc(98304)
  writeFileSync(join(dir,path),input)
  let calls=0
  await assert.rejects(receive({folder:dir,download:true,get:simulate(()=>{calls++})}),/local/)
  assert.equal(calls,0)
  assert.deepEqual(readFileSync(join(dir,path)),input)
 }
})
test('a concurrent final file wins without being overwritten',async t=>{
 const dir=folder(t)
 await assert.rejects(receive({folder:dir,download:true,get:simulate((start,end)=>{
  if(end===data.length-1)writeFileSync(join(dir,name),'other writer',{flag:'wx'})
 })}),{code:'EEXIST'})
 assert.equal(readFileSync(join(dir,name),'utf8'),'other writer')
 assert.equal(readdirSync(dir).filter(x=>x.endsWith('.tmp')).length,0)
})
test('a linked ZIP cannot double as an independently verified local file',async t=>{
 const dir=folder(t)
 writeFileSync(join(dir,'source'),data)
 linkSync(join(dir,'source'),join(dir,name))
 assert.equal(lstatSync(join(dir,name)).nlink,2)
 await assert.rejects(receive({folder:dir,download:true,get:none}),/local/)
})

const other='AgentLink-Operator-Check-1.8.0.zip'
const operator=readFileSync(new URL('../first46/public/sdk/'+other,import.meta.url))
const operatorPin=createHash('sha256').update(operator).digest('hex')
const operatorParts='.'+other+'.parts'
const chunk=98304
const script=fileURLToPath(new URL('./get-kit.mjs',import.meta.url))
const invoke=(dir,...args)=>spawnSync(process.execPath,[script,...args],{cwd:dir,timeout:5000,encoding:'utf8'})
const recover=(dir,extra={})=>receive({folder:dir,kit:'operator',importPartial:true,get:none,...extra})

test('only the two pinned archives are selectable, no implicit fetch, ambiguous modes fail',async t=>{
 const dir=folder(t)
 for(const kit of ['other',other,'__proto__','../operator',null,{}])
  await assert.rejects(receive({folder:dir,download:true,kit,get:none}),/local/)
 await assert.rejects(recover(dir,{download:true}),/local/)
 for(const args of [['--operator','--operator'],['--operator','--fetch','--import-partial'],
  ['--import-partial','--check'],['--operator','--fetch','https://other.invalid/']])
  assert.equal(invoke(dir,...args).status,2)
 for(const args of [['--operator'],['--zh','--operator','--help']]){
  const help=invoke(dir,...args)
  assert.equal(help.status,0)
  assert.ok(help.stdout.includes(other))
 }
 assert.deepEqual(readdirSync(dir),[])
})
test('operator and developer ZIPs coexist without sharing parts, progress or target paths',async t=>{
 const dir=folder(t)
 const seq=[]
 const start=await receive({kit:'operator',folder:dir,download:true,get:simulate((s,e)=>{seq.push([s,e])},other)})
 assert.deepEqual(seq,[[0,98303],[98304,196607],[196608,226193]])
 assert.equal(start.sha256,operatorPin)
 assert.equal(start.archive,other)
 assert.equal(start.requests,3)
 const dev=await receive({folder:dir,download:true,get:simulate()})
 assert.equal(dev.partsReused,0)
 assert.equal(dev.archive,name)
 assert.equal(dev.sha256,pin)
 assert.deepEqual(readFileSync(join(dir,name)),data)
 assert.deepEqual(readFileSync(join(dir,other)),operator)
 for(const download of [true,false]){
  assert.equal((await receive({kit:'operator',folder:dir,download,get:none})).requests,0)
 }
 for(const args of [['--fetch','--operator','--zh'],['--operator','--check']]){
  const result=invoke(dir,...args)
  assert.equal(result.status,0)
  assert.match(result.stdout,/node meet\.mjs demo/)
  assert.doesNotMatch(result.stdout,/start\.mjs/)
 }
})
test('the observed 177857-byte interrupted HTTP 200 prefix saves exactly one verified part offline',async t=>{
 const dir=folder(t)
 const prefix=operator.subarray(0,177857)
 const input=join(dir,other+'.partial')
 writeFileSync(input,prefix)
 const result=invoke(dir,'--operator','--import-partial','--json')
 assert.equal(result.status,0)
 assert.deepEqual(JSON.parse(result.stdout),{archive:other,verified:false,requests:0,
  partsImported:1,partsReady:1,totalParts:3,ignoredBytes:79553})
 assert.deepEqual(readdirSync(join(dir,operatorParts)),['01.part'])
 assert.equal(invoke(dir,'--operator','--check').status,1)
 assert.equal((await recover(dir)).partsImported,0)
 const ranges=[]
 const done=await receive({folder:dir,kit:'operator',download:true,get:simulate((s,e)=>{ranges.push([s,e])},other)})
 assert.deepEqual(ranges,[[98304,196607],[196608,226193]])
 assert.equal(done.partsReused,1)
 assert.equal(done.requests,2)
 assert.deepEqual(readFileSync(input),prefix)
 assert.deepEqual(readFileSync(join(dir,other)),operator)
})
test('a later invalid complete chunk prevents all partial imports, short and wrong versions also stop',async t=>{
 const modified=Buffer.from(operator)
 modified[chunk+11]^=1
 const last=Buffer.from(operator)
 last[last.length-1]^=1
 for(const bytes of [modified,last,Buffer.alloc(chunk-1),Buffer.concat([operator,Buffer.of(0)]),data.subarray(0,chunk)]){
  const dir=folder(t)
  const input=join(dir,other+'.partial')
  writeFileSync(input,bytes)
  await assert.rejects(recover(dir),/prefix|integrity/)
  assert.deepEqual(readdirSync(dir),[other+'.partial'])
  assert.deepEqual(readFileSync(input),bytes)
 }
})
test('a complete local partial copy can be assembled with zero requests, both products',async t=>{
 const dir=folder(t)
 for(const [kit,file,bytes,count] of [['operator',other,operator,3],['developer',name,data,8]]){
  writeFileSync(join(dir,file+'.partial'),bytes)
  const result=await recover(dir,{kit})
  assert.equal(result.partsImported,count)
  assert.equal(result.ignoredBytes,0)
  assert.equal(result.verified,false)
  assert.equal(existsSync(join(dir,file)),false)
  const done=await receive({folder:dir,kit,download:true,get:none})
  assert.equal(done.verified,true)
  assert.equal(done.requests,0)
  assert.deepEqual(readFileSync(join(dir,file)),bytes)
 }
})
test('regular downloads ignore a stray partial copy, while hard-linked imports and caches fail closed',async t=>{
 const dir=folder(t)
 writeFileSync(join(dir,'other'),operator)
 linkSync(join(dir,'other'),join(dir,other+'.partial'))
 await assert.rejects(recover(dir),/local/)
 let seen=0
 await assert.rejects(receive({kit:'operator',folder:dir,download:true,get:simulate(()=>{
  if(++seen===2)throw Error('interrupt')
 },other)}),/network/)
 assert.deepEqual(readdirSync(join(dir,operatorParts)),['01.part'])
 const last=join(dir,operatorParts,'03.part')
 writeFileSync(last,Buffer.alloc(operator.length-2*chunk))
 let requests=0
 await assert.rejects(receive({kit:'operator',folder:dir,download:true,get:simulate(()=>{requests++},other)}),/local/)
 assert.equal(requests,0)
 assert.equal(existsSync(join(dir,other)),false)
})
test('partial network and identical-length wrong bytes never become a complete operator download',async t=>{
 for(const cause of ['range','network','integrity']){
  const dir=folder(t)
  await assert.rejects(receive({folder:dir,kit:'operator',download:true,get:simulate((s,e,o,b)=>{
   if(e!==operator.length-1)return
   if(cause==='range')o.headers['content-range']='bytes 196608-226193/226195'
   if(cause==='network')return new Response(b.subarray(1),o)
   if(cause==='integrity')return new Response(Buffer.alloc(b.length),o)
  },other)}),{message:cause})
  assert.equal(existsSync(join(dir,other)),false)
  assert.deepEqual(readdirSync(join(dir,operatorParts)).sort(),['01.part','02.part'])
  const last=await receive({folder:dir,kit:'operator',download:true,get:simulate(undefined,other)})
  assert.equal(last.requests,1)
  assert.equal(last.partsReused,2)
  assert.deepEqual(readFileSync(join(dir,other)),operator)
 }
})
