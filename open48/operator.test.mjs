import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {verifyPlan} from '../open48/plan.mjs'
import {now,stamp,keypair} from '../federation/wire.mjs'
const read=f=>JSON.parse(readFileSync(f))
test('public queue operator kit builds two consented configs without crossing operator secrets',t=>{
 const dir=mkdtempSync(join(tmpdir(),'link46-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 function call(name,...args){
  const path=fileURLToPath(new URL('../launch'+name+'.mjs',import.meta.url))
  return JSON.parse(execFileSync(process.execPath,[path,...(name==='46'?['queue']:[]),...args],{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}))
 }
 const sides=['left','right']
 for(const s of sides){
  call('44','init',s)
  const {name}=call('46','init',s,s,s+'.jsonc')
  const k=keypair()
  const card=stamp(k,'runtime46',{origin:'https://'+name+'.'+s+'.workers.dev',at:now(),side:s,active:0})
  writeFileSync(join(dir,s+'.card'),JSON.stringify(card))
  assert.throws(()=>call('46','site',s,s+'.card',keypair().key,s,s+'.site'))
  call('46','site',s,s+'.card',k.key,s,s+'.site')
 }
 const {digest}=call('46','plan','left.site','right.site','plan')
 for(const s of sides)call('46','sign',s,'plan',s,digest,s+'.sig')
 for(const s of sides){
  const args=['enable',s,'plan','left.sig','right.sig',s,digest]
  call('46',...args,s+'.live')
  const cfg=read(join(dir,s+'.live'))
  assert.equal(verifyPlan(cfg.vars.PLAN).d,digest)
  assert.ok(cfg.main.endsWith('runtime.mjs')&&cfg.main.includes('open48'))
  assert.equal(cfg.services,undefined)
  assert.ok(!JSON.stringify(cfg).includes('secret'))
  assert.throws(()=>call('46',...args,s+'.again'))
  call('46','pause',s,s+'.off')
  assert.equal(read(join(dir,s+'.off')).ai,undefined)
 }
})
