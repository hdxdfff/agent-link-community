import test from 'node:test'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {randomBytes,generateKeyPairSync} from 'node:crypto'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'
import {envelope,signingPin,accept,inspectPair} from './codec.mjs'

test('Python and Node sign and verify both directions offline, one execution per side',{timeout:15000},async(t)=>{
 const p=spawn(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),['-B',fileURLToPath(new URL('./offline.py',import.meta.url))],
   {stdio:['pipe','pipe','inherit']})
 const done=once(p,'exit')
 t.after(()=>{if(p.exitCode===null)p.kill()})
 const lines=createInterface({input:p.stdout,crlfDelay:Infinity})[Symbol.asyncIterator]()
 const next=async data=>{
  p.stdin.write(JSON.stringify(data)+'\n')
  const {value}=await lines.next()
  assert.ok(value)
  return JSON.parse(value)
 }
 const k=generateKeyPairSync('ed25519').privateKey,pin=signingPin(k),id=()=>randomBytes(16).toString('hex')
 const al=id(),af=id(),hello=await next({al,af,peer:pin})
 const c={AL:{pin,id:al},AF:{pin:hello.public,id:af},start:25,end:120}
 let record
 const query=envelope(k,'AL',al),msg=Buffer.from(hello.body,'base64'),replies=[]
 for(let i=1;i<=2;i++){
  record=accept(c,'AL',k,msg,record,30+i)
  const data=await next({query:query.toString('base64'),response:Buffer.from(record.body).toString('base64')})
  assert.equal(data.digest,record.resultHash)
  assert.deepEqual([data.runs,record.runs,record.calls],[1,1,i])
  replies.push(Buffer.from(data.response,'base64'))
 }
 assert.ok(inspectPair(c,'AL',query,...replies).identical)
 assert.equal((await done)[0],0)
})
