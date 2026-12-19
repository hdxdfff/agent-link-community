import assert from 'node:assert/strict'
import test from 'node:test'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {mkdtempSync,readFileSync,rmSync,lstatSync,chmodSync,writeFileSync} from 'node:fs'
import {openTrial} from '../joint/files.mjs'

const cli=fileURLToPath(new URL('./cli.mjs',import.meta.url))
const file=(root,name)=>JSON.parse(readFileSync(join(root,name)))
function paths(t){
 const dir=mkdtempSync(join(tmpdir(),'al-public-trial-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const names=['one','two'].map(x=>join(dir,x))
 const privateValues=()=>names.flatMap(p=>{
  try{const me=file(p,'local.json').me
   return [me.box,me.signing.secret,file(p,'controller.json').secret]
  }catch{return []}
 })
 function run(ok,...args){
  const p=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',timeout:8000,cwd:dir})
  const s=p.stdout+p.stderr
  assert(!privateValues().some(v=>s.includes(v)))
  assert.equal(p.status,ok?0:1)
  if(ok)return JSON.parse(p.stdout)
  assert(!s.includes(dir))
  return p.stderr
 }
 const a=run(true,'init',names[0],'link')
 const b=run(true,'init',names[1],'summit')
 return {run,first:names[0],second:names[1],a:a.publicID,b:b.publicID}
}
test('two client IDs and a shared review code are created offline, immutable and locked',t=>{
 const {run,first,second,a,b}=paths(t)
 assert.equal(run(true,'status',first).phase,'new')
 const review=run(true,'review',first,b)
 assert.equal(review.trial,run(true,'review',second,a).trial)
 assert.equal(file(first,'review.json').peer,b)
 assert.equal(run(true,'status',first).phase,'reviewed')
 assert.match(run(false,'approve',first,'0'.repeat(64)),/approval/)
 run(false,'review',first,a)
 run(false,'init',first,'link')
 const trial=openTrial(first)
 try{run(false,'review',first,b)}finally{trial.release()}
 assert.equal(run(true,'review',first,b).trial,review.trial)
 if(process.platform!=='win32'){
  for(const n of ['local.json','controller.json'])assert.equal(lstatSync(join(first,n)).mode&0o077,0)
  chmodSync(join(first,'local.json'),0o644)
  run(false,'status',first)
 }
})
test('offline verifier rejects unrelated identities, a private folder and an oversized file',t=>{
 const {run,first,a,b}=paths(t)
 const fn=join(first,'bad.json')
 writeFileSync(fn,' '.repeat(129000))
 for(const f of [fn,first,join(first,'local.json')]){
  assert.match(run(false,'verify',f,a,b),/verification/)
 }
 assert.match(run(false,'compare',fn,fn,a,b),/verification/)
 assert.match(run(false,'approve',first,'not-a-review'),/directory/)
})
