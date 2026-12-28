import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,existsSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {commitments,prepare} from './project-plan.mjs'

const fixture=fileURLToPath(new URL('../first52/example.json',import.meta.url))
const service=JSON.parse(readFileSync(fixture))
const proof=service.input.proof
const at=proof.done.p.at
const day=86400
const [own]=commitments([service],at)
const other={marker:'0'.repeat(64),until:own.until+day}
const ended={marker:'1'.repeat(64),until:Math.floor(at/day)*day}

test('one project exchange, its service and repeated readers only change one classification',()=>{
 const {result,summary}=prepare([ended,other],[service,proof,service],at)
 assert.deepEqual(summary,{submittedKeys:1,added:1,extended:0,retired:1,active:2,pending:true})
 assert.deepEqual(result,[other,own])
 assert.equal(own.until,(Math.floor(at/day)+32)*day)
 const again=prepare(result,[proof],at)
 assert.deepEqual(again.result,result)
 assert.equal(again.summary.pending,false)
 assert.deepEqual(Object.keys(own),['marker','until'])
})
test('a later completion may extend retention, never shorten another valid commitment',()=>{
 const shorter={...own,until:own.until-day},longer={...own,until:own.until+day}
 const plan=prepare([shorter],[service],at)
 assert.equal(plan.summary.extended,1)
 assert.deepEqual(plan.result,[own])
 assert.deepEqual(prepare([longer],[proof],at).result,[longer])
 assert.equal(prepare([longer],[service],at).summary.pending,false)
})
test('reject invalid or expired submissions, mixed tampering, duplicates and overflow',()=>{
 const changed=structuredClone(service)
 changed.response.output+='!'
 for(const records of [[],[service,changed],[{}]])assert.throws(()=>prepare([other],records,at))
 assert.throws(()=>prepare([other,other],[service],at))
 assert.throws(()=>prepare([{...other,track:true}],[service],at))
 assert.throws(()=>prepare([],[service],own.until))
 assert.throws(()=>prepare([],[proof],at-61))
 const full=Array.from({length:1024},(_,n)=>({marker:n.toString(16).padStart(64,'0'),until:own.until}))
 assert.throws(()=>prepare(full,[service],at))
 assert.equal(prepare([...full.slice(1),ended],[service],at).result.length,1024)
})
test('maintainer CLI reports counts only and never replaces existing files or stages a partial batch',t=>{
 const dir=mkdtempSync(join(tmpdir(),'project-trial-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const path=join(dir,'registry.json'),bad=join(dir,'bad.json')
 const cli=new URL('./mark-project.mjs',import.meta.url).href
 // Run a checked-in signed fixture at its actual historical observation time.
 const startup='Date.now=()=>'+at+'000;await import('+JSON.stringify(cli)+')'
 const run=(...args)=>spawnSync(process.execPath,['--input-type=module','-e',startup,'historical-test',...args],{encoding:'utf8'})
 const save=(...args)=>run('--prepare-project',path,...args)
 for(const text of ['{}','{}\n'.repeat(12000),'{"d":1,"d":1}']){
  writeFileSync(bad,text)
  const r=save(fixture,bad)
  assert.equal(r.status,1)
  assert.equal(r.stdout,'')
  assert.ok(!r.stderr.includes(dir))
  assert.equal(existsSync(path),false)
 }
 const plan=save(fixture,fixture)
 assert.equal(plan.status,0)
 const summary=JSON.parse(plan.stdout),entries=JSON.parse(readFileSync(path,'utf8'))
 assert.equal(summary.submittedKeys,1)
 assert.equal(summary.active,entries.length)
 assert.deepEqual(Object.keys(summary).sort(),['active','added','extended','pending','retired','submittedKeys'])
 assert.ok(entries.some(e=>e.marker===own.marker&&e.until>=own.until))
 assert.ok(!plan.stdout.includes(own.marker))
 const check=run('--check-project',fixture)
 assert.equal(check.status,summary.pending?2:0)
 assert.deepEqual(JSON.parse(check.stdout),summary)
 writeFileSync(path,'retained')
 assert.equal(save(fixture).status,1)
 assert.equal(readFileSync(path,'utf8'),'retained')
})
