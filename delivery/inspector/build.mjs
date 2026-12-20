// node delivery/inspector/build.mjs DIR
// Standalone, verification-only file. Pin the official homes and public sample
// at build time. Neither the query string nor selected documents can supply keys.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {verifyExchange,publicSampleCode as sampleCode} from '../exchange-core.mjs'
import {brand,pick,lock} from '../../talk/inspector/art.mjs'
import {water} from './water.mjs'
const read=name=>readFileSync(new URL(name,import.meta.url),'utf-8').replaceAll('\r\n','\n')
const unpack=name=>read(name).replace(/^import .*$/gm,'').replace(/^export /gm,'')
const sri=s=>'sha256-'+createHash('sha256').update(s).digest('base64')
const dir=process.argv[2]
assert(dir&&process.argv.length===3,'Provide a new output directory.')
const pins=JSON.parse(read('../../messenger/pins.json'))
assert.deepEqual(Object.keys(pins).sort(),['link','summit'])
const examples=['request','result'].map(role=>read('../example/'+role+'.exchange.json').trim())
const sample=await verifyExchange(...examples.map(x=>Buffer.from(x)),sampleCode,{pins})
assert.equal(sample.signatures,20)
assert.equal(sample.publishedSample,true)
assert.equal(sample.closures,2)
assert.equal(sample.independentOperatorsConfirmed,false)
const js=[
 '"use strict";',
 '(()=>{',
 'const pins='+JSON.stringify(pins)+',examples='+JSON.stringify(examples)+',sampleCode='+JSON.stringify(sampleCode),
 'const {verifyDelivery,verifyStatement:check,deliveryAccount,messageTag:ref,fingerprint:hash}=(()=>{',
 unpack('../proof.mjs'),
 'return {verifyDelivery,verifyStatement,deliveryAccount,messageTag,fingerprint}})()',
 'const {verifyExchangeSide,verifyExchange}=(()=>{',
 unpack('../exchange-core.mjs'),
 'return {verifyExchangeSide,verifyExchange}})()',
 read('inspect.js'),
 '})()',''
].join('\n')
const css=read('page.css')
assert.doesNotMatch(js,/<\/script|\beval\(|\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|innerHTML|sessionStorage|localStorage|indexedDB|readText\(/i)
assert.doesNotMatch(css,/<\/style|url\s*\(|@import/i)
const policy="default-src 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; script-src '"+sri(js)+"'; style-src '"+sri(css)+"'"
const html=read('page.html')
 .replace('BRAND_517',()=>brand).replaceAll('LOCK_517',()=>lock)
 .replace('PICK_517',()=>pick.replace('选择凭证文件','')).replace('WATER_517',()=>water())
 .replace('SECURITY_517',()=>policy).replace('STYLE_517',()=>css).replace('SCRIPT_517',()=>js)
assert.doesNotMatch(html,/\b[A-Z]+_517\b|\s(?:src|action|ping|srcset|poster)\s*=|\shref=(?!["']#)/i)
mkdirSync(dir,{recursive:true})
const name='agent-link-exchange-5.17.html'
writeFileSync(join(dir,name),html,{flag:'wx'})
console.log(name,Buffer.byteLength(html),createHash('sha256').update(html).digest('hex'))
