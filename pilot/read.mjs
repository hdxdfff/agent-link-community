// Shared strict input reader. Does not load SQLite, SDK configuration or key material.
import {lstatSync,readFileSync} from 'node:fs'
import {must} from '../mesh/wire.mjs'

export function read(file,local=false,strict=false){
 const meta=lstatSync(file)
 must(meta.isFile()&&meta.size>=2&&meta.size<=32768)
 if(local)must(meta.nlink===1&&(process.platform==='win32'||!(meta.mode&0o077)),403)
 const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(readFileSync(file))
 const value=JSON.parse(text)
 // Ignore JSON whitespace outside strings. Compare the remaining bytes before
 // interpreting an offer, reservation, receipt or local trial file. This catches
 // duplicate names, escaped aliases and non-canonical numbers, including -0.
 let compact='',quoted=false,escape=false
 for(const c of text){
  if(quoted||!' \r\n\t'.includes(c))compact+=c
  if(escape)escape=false
  else if(c==='"')quoted=!quoted
  else if(quoted&&c==='\\')escape=true
 }
 const original=JSON.stringify(value)
 must(compact===original,403)
 if(strict){
  const normalized=text.replaceAll('\r\n','\n').trim()
  must(normalized===JSON.stringify(value,null,2)||normalized===original,403)
 }
 return value
}
