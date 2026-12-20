// node talk/inspector/build.mjs OUTPUT_DIRECTORY
// Build from the two checked-in JS modules only. No install step or third-party CDN.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {inspectConversation} from '../archive.mjs'
import {slips,brand,pick,lock} from './art.mjs'

const read=f=>readFileSync(new URL(f,import.meta.url),'utf8').replaceAll('\r\n','\n')
const sri=text=>'sha256-'+createHash('sha256').update(text).digest('base64')
const unpack=f=>read(f).replace(/^export /gm,'').replace(/^import .*$/gm,'')
const out=process.argv[2]
assert(out&&process.argv.length===3,'provide an output directory')
mkdirSync(out,{recursive:true})
const write=(f,data)=>writeFileSync(join(out,f),data)
const pins=JSON.parse(read('../../messenger/pins.json'))
const example=read('../sample.json').trim()
const v=await inspectConversation([example],{pins})
assert.equal(v.signatures,26)
assert.equal(v.state,'complete')
assert.deepEqual(Object.keys(pins).sort(),['link','summit'])
const css=read('reader.css')
const js=[
 '"use strict";',
 '(()=>{',
 'const pins='+JSON.stringify(pins)+',example='+JSON.stringify(example),
 'const {reviewStatements}=(()=>{',unpack('../review-rules.mjs'),'return {reviewStatements}})()',
 'const {inspectConversation,EvidenceError}=(()=>{',unpack('../archive.mjs'),'return {inspectConversation,EvidenceError}})()',
 read('view.js'), '})()',''
].join('\n')
assert.doesNotMatch(js,/<\/script|\beval\(|\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|innerHTML|sessionStorage|localStorage|indexedDB/i)
assert.doesNotMatch(css,/<\/style|url\s*\(|@import/i)
const base=read('page.html').replace('BRAND_511',()=>brand).replace('LOCK_511',()=>lock)
 .replace('PICK_511',()=>pick).replace('TICKETS_511',()=>slips())
const file='agent-link-verify-5.11.html'
const policy="default-src 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none';"
function page(offline){
 const rules=offline?" script-src '"+sri(js)+"'; style-src '"+sri(css)+"'":" script-src 'self'; style-src 'self'"
 const link='<a href="/verify-5.11.bin" download="'+file+'">下载离线版 ↓</a>'
 const code=offline?'<script>'+js+'</script>':'<script src="/verify.js" integrity="'+sri(js)+'"></script>'
 const style=offline?'<style>'+css+'</style>':'<link rel="stylesheet" href="/verify.css" integrity="'+sri(css)+'">'
 return base.replace('OFFLINE_511',offline?'离线工具':link).replace('POLICY_511',policy+rules)
  .replace('STYLE_511',()=>style).replace('SCRIPT_511',()=>code)
}
write(file,page(true))
write('verify.html',page(false))
write('verify.js',js)
write('verify.css',css)
