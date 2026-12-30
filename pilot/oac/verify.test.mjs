import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {route} from '../../mesh/wire.mjs'
import {verifyReview} from './verify.mjs'

const bytes=readFileSync(new URL('request.json',import.meta.url))
const edited=change=>{
 const v=JSON.parse(bytes)
 change(v)
 return Buffer.from(JSON.stringify(v,null,2)+'\n')
}
test('a verified review grants no work, publication or routing rights',()=>{
 assert.deepEqual(verifyReview(bytes),{fileMatched:true,pinnedSigner:true,verifiedSignatures:1,
    eventIdMatched:true,reviewOnly:true,workAuthorized:false,jointPublicationApproved:false})
 assert.throws(()=>route(JSON.parse(bytes)))
})
test('changing any field or signature invalidates the review',()=>{
 for(const field of Object.keys(JSON.parse(bytes).p)){
  assert.throws(()=>verifyReview(edited(({p})=>{
    if(field==='at')p.at++
    else p[field]=(p[field].startsWith('a')?'b':'a')+p[field].slice(1)
  })))
 }
 for(const f of [v=>v.sig=Buffer.alloc(64).toString('base64url'),v=>v.p.kind='send',
                 v=>v.p.authority='execute',v=>v.p.extra='tool',v=>v.sig+='=',
                 v=>delete v.p.source,v=>v.extra=1])assert.throws(()=>verifyReview(edited(f)))
})
test('require the exact published file, including encoding and no duplicate keys',()=>{
 for(const bad of [bytes.toString().replace('"p":','"p": {}, "p":'),
                   bytes.toString().replaceAll('\n','\r\n'),
                   bytes.toString().trim(),JSON.stringify(JSON.parse(bytes)),'null','{'])
  assert.throws(()=>verifyReview(Buffer.from(bad)))
})
