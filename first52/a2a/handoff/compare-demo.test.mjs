import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const script=fileURLToPath(new URL('./compare-demo.mjs',import.meta.url))

test('offline check declines absent, different, oversized or extra inputs without running them',t=>{
 const d=mkdtempSync(join(tmpdir(),'report-example-'))
 t.after(()=>rmSync(d,{recursive:true,force:true}))
 const other=join(d,'example.mjs'),large=join(d,'large.mjs')
 writeFileSync(other,'console.log("a different source was executed")')
 writeFileSync(large,' '.repeat(8193))
 for(const args of [[],[other],[large],[d],[other,'--public-demo'],[join(d,'missing.mjs')]]){
  const p=spawnSync(process.execPath,['--permission','--allow-fs-read='+d,script,...args],{encoding:'utf8',timeout:8000})
  assert.equal(p.status,1)
  assert.equal(p.stdout,'')
  assert.equal(p.stderr.trim(),'No comparison. Use the offline command and exact upstream file in the guide.')
 }
})
