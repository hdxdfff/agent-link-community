import test from 'node:test'
import assert from 'node:assert/strict'
import {id,keypair,stamp,now} from '../mesh/wire.mjs'
import {doctor} from './doctor.mjs'
import {verifyTalk} from './receipt.mjs'
import {readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {existsSync} from 'node:fs'

function fixture(mode){
 const keys={link:keypair(),summit:keypair()}
 const profile=Object.fromEntries(Object.entries(keys).map(([name,k])=>[name,{key:k.key,url:'https://'+name+'.invalid'}]))
 const seen=[]
 const transport=async(url,req)=>{
  seen.push([url,req.method,req.redirect,req.body])
  const name=url.includes('link')?'link':'summit'
  if(mode==='refusal'&&name==='summit')throw Error('network details must not leak')
  const at=now()-(mode==='expired'&&name==='link'?125:0)
  const q=stamp(keys[mode==='mismatch'?'summit':name],'card',{name,at})
  return Response.json(q)
 }
 const loopback=async(path,signal,body)=>{
  seen.push([path,body])
  return {models:[{name:'one:local',size:1,digest:'a'.repeat(64),...(mode==='remote'?{remote_host:'foreign'}:{})}]}
 }
 return {profile,transport,loopback,seen}
}
test('doctor performs two pinned GETs and a loopback tag lookup without invoking a model',async()=>{
 const f=fixture(),d=await doctor('one:local',f)
 assert(d.ready&&d.installed&&d.node&&d.link&&d.summit)
 assert(!d.granted&&!d.inference&&!d.createdIdentity)
 assert.deepEqual(f.seen,[['https://link.invalid/v1/card','GET','error',undefined],['https://summit.invalid/v1/card','GET','error',undefined],['/api/tags',undefined]])
})
test('doctor distinguishes local model errors, wrong signatures, old cards and unreachable nodes',async()=>{
 for(const [mode,missing] of [['mismatch','link'],['expired','link'],['remote','installed'],['refusal','summit']]){
  const d=await doctor('one:local',fixture(mode))
  assert(!d.ready&&!d[missing])
  assert(!JSON.stringify(d).includes('network details'))
 }
})
test('the two controlled transcripts retain their actual states after expiration, including a partial result',()=>{
 for(const [f,state,count,signatures,code] of [
  ['sample','complete',3,26,'bcebeb769bc02d82ee3f036cfecac90a5962ccfc1eba8ec1e94edfee299c756c'],
  ['stopped','stopped',1,10,'90f8705762df1b1b775b261e7876ff882e79e92b834124ee5400181d36185760']
 ]){
  const file=fileURLToPath(new URL('./'+f+'.json',import.meta.url))
  const v=verifyTalk(JSON.parse(readFileSync(file)))
  assert.equal(v.code,code)
  assert.equal(v.state,state)
  assert.equal(v.approved,3)
  assert.equal(v.confirmed,count)
  assert.equal(v.signatures,signatures)
  assert.equal(v.modelExecutionIndependentlyVerified,false)
  const home=join(tmpdir(),'no-chat-'+id())
  const r=spawnSync(process.execPath,[fileURLToPath(new URL('../assistant/cli.mjs',import.meta.url)),'talk-check',file],
   {encoding:'utf8',env:{...process.env,AL42_HOME:home}})
  assert.equal(r.status,0)
  assert.deepEqual(JSON.parse(r.stdout),v)
  assert(!existsSync(home))
 }
})
