import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {mkdtempSync,readFileSync,lstatSync,rmSync,existsSync,readdirSync,writeFileSync,linkSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {receive} from './get-kit.mjs'

const name='AgentLink-Developer-Kit-1.6.0.zip'
const data=readFileSync(new URL('../first46/public/sdk/'+name,import.meta.url))
const pin=createHash('sha256').update(data).digest('hex')
const folder=t=>{
 const dir=mkdtempSync(join(tmpdir(),'al-zip-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 return dir
}
const parts='.'+name+'.parts'
function simulate(visit=()=>{}){
 return async(url,init)=>{
  assert.equal(url,'https://agent-link-first.agentlink-lab.workers.dev/sdk/'+name)
  assert.equal(init.method,'GET')
  assert.equal(init.credentials,'omit')
  assert.equal(init.redirect,'error')
  assert.equal(init.cache,'no-store')
  assert.deepEqual(Object.keys(init.headers).sort(),['Accept-Encoding','Range'])
  assert.equal(init.headers['Accept-Encoding'],'identity')
  const range=/^bytes=([0-9]+)-([0-9]+)$/.exec(init.headers.Range)
  const [start,end]=range.slice(1).map(Number)
  const opts={status:206,headers:{'content-range':'bytes '+start+'-'+end+'/'+data.length,
   'content-length':String(end+1-start),'content-type':'application/zip'}}
  const original=data.subarray(start,end+1)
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
