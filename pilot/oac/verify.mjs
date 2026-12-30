// Single archival request. Its identifier is data, never a URL to contact.
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {check,hash,hex,must,raw,ref} from '../../mesh/wire.mjs'

const fileHash='1ca565503da8599207fd6e696f06146e843dfd6637a0d154bf8408a52411560a'
const keyHash='9f4921eae293a93ff893397b01c9542b9d67d5b897f924e8a8261b89a26dc8fc'
const payloadHash='675213f26c9f8e3f001bd85eda38f6ad86d1ee1c6ad0bdc99d39f3db8a7934ea'
const event='d49099c42207c09d8582fbc44c9f539144172e4724e9a1012b5a40b715d55481'
const fields='sender recipient source eventId question rows requested scope publication authority id at'

export function verifyReview(bytes){
 must(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=2800)
 const data=JSON.parse(bytes.toString('utf8'))
 const key=data.p.key
 must(hash(raw(key))===keyHash)
 const p=check(data,key,'review.request',fields)
 must(p.eventId===event&&p.authority==='none'&&hex(p.id)&&Number.isSafeInteger(p.at))
 must(ref(data)===payloadHash&&hash(bytes)===fileHash)
 return {fileMatched:true,pinnedSigner:true,verifiedSignatures:1,eventIdMatched:true,
  reviewOnly:true,workAuthorized:false,jointPublicationApproved:false}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  must(process.argv.length===2)
  console.log(JSON.stringify(verifyReview(readFileSync(new URL('request.json',import.meta.url)))))
 }catch{
  console.error('Review file did not verify. Use the original request from the pinned commit.')
  process.exitCode=1
 }
}
