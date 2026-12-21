import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'

const text=file=>readFileSync(file,'utf8')
const digest=(value,fmt)=>createHash('sha256').update(value).digest(fmt)
const here=relative=>new URL(relative,import.meta.url)

test('a fresh kit contains the local files linked from the two entry points',()=>{
 for(const name of ['../../START-HERE.md','README.md']){
  const file=here(name)
  const document=text(file)
  let count=0
  for(const [,target] of document.matchAll(/\]\(([^)]+)\)/g)){
   if(target.startsWith('https://')||target.startsWith('#'))continue
   const route=new URL(target,file)
   assert.equal(route.protocol,'file:')
   assert.ok(route.href.startsWith(here('../../').href),target)
   route.hash=''
   assert.ok(statSync(route).isFile(),target)
   count++
  }
  assert.ok(count>5)
  assert.ok(document.includes('/check-joint')&&document.includes('/agent-link-compare-5.28.html'))
  assert.ok(document.includes('64'))
 }
})

test('standalone reader rebuilds byte for byte and the hosted files pin the same JS and CSS',t=>{
 const dir=mkdtempSync(join(tmpdir(),'agent-link-reader-'))
 t.after(()=>rmSync(dir,{force:true,recursive:true}))
 const run=(name,...args)=>execFileSync(process.execPath,[fileURLToPath(here(name)),...args],{cwd:dir,timeout:25000})
 const filename='agent-link-compare-5.28.html'
 const standalone=join(dir,filename)
 const web=join(dir,'web')
 run('build.mjs',dir)
 const html=text(standalone)
 const hash=digest(html,'hex')
 assert.ok(text(here('README.md')).includes(hash))
 assert.equal(text(standalone+'.sha256'),hash+'  '+filename+'\n')
 assert.ok(html.includes("connect-src 'none'"))
 run('web.mjs',standalone,web)
 assert.equal(text(join(web,'compare-5.28.bin')),html)
 const page=text(join(web,'check-joint.html'))
 assert.ok(page.includes("connect-src 'none'"))
 for(const ext of ['css','js']){
  const file='compare-reader-5.28.'+ext
  const data=text(join(web,file))
  const sri='sha256-'+digest(data,'base64')
  assert.ok(html.includes(data)&&html.includes(sri))
  assert.ok(page.includes(file+'" integrity="'+sri+'"'))
  assert.ok(!page.includes(data))
 }
})
