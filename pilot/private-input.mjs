// Only for private CLI input. No readline history, environment lookup, file
// fallback or implicit consent. No caller should include the value in an error.
import {Buffer} from 'node:buffer'
import {must} from '../mesh/wire.mjs'

const questions=Object.freeze({
 code:[64,'Paste the full comparison code (hidden).','输入原先核对的 64 位联调码，输入隐藏。'],
 address:[235,'Paste the other operator’s address (hidden).','输入对方发来的临时地址，输入隐藏。'],
 reply:[105,'Paste the other operator’s line (hidden).','输入对方发来的单行签名，输入隐藏。']
})

function accept(kind,line){
 must(typeof line==='string'&&line.length>0&&line.length<=questions[kind][0]&&/^[!-~]+$/.test(line))
 if(kind==='code')must(/^[a-f0-9]{64}$/.test(line))
}
async function fromPipe(fields,input){
 const max=fields.reduce((n,f)=>n+questions[f][0]+2,0)
 const pieces=[]
 let size=0
 for await(const bytes of input){
  size+=Buffer.byteLength(bytes)
  must(size<=max,413)
  pieces.push(Buffer.from(bytes))
 }
 const rows=Buffer.concat(pieces).toString('latin1').replace(/\r?\n$/,'').split(/\r?\n/)
 must(rows.length===fields.length)
 rows.forEach((value,i)=>accept(fields[i],value))
 return rows
}
async function fromTerminal(fields,zh,input,prompt){
 // Raw mode must be active *before* the first prompt is visible. Accept only
 // printable ASCII, Enter and erase. Ctrl-C, EOF and terminal escapes cancel.
 must(typeof input.setRawMode==='function')
 const previous=input.isRaw===true
 const rows=[]
 let line='',cr=false
 const ask=()=>prompt(questions[fields[rows.length]][zh?2:1]+'\n')
 try{
  input.setRawMode(true)
  must(input.isRaw===true)
  ask()
  for await(const chunk of input.iterator({destroyOnReturn:false})){
   for(const c of Buffer.from(chunk)){
    if(cr&&c===10){cr=false;continue}
    cr=false
    must(rows.length<fields.length)
    const kind=fields[rows.length]
    if(c===13||c===10){
     accept(kind,line)
     rows.push(line);line='';cr=c===13
     if(rows.length<fields.length)ask()
    }else if(c===8||c===127)line=line.slice(0,-1)
    else{
     must(c>=33&&c<=126&&line.length<questions[kind][0])
     line+=String.fromCharCode(c)
    }
   }
   if(rows.length===fields.length)return rows
  }
  must(false)
 }finally{
  input.pause()
  input.setRawMode(previous)
 }
}
export async function privateLines(fields,zh=false,input=process.stdin,prompt=m=>process.stderr.write(m)){
 must(Array.isArray(fields)&&fields.length>0&&fields.length<=2&&fields.every(k=>Object.hasOwn(questions,k)))
 return input.isTTY===true?fromTerminal(fields,zh,input,prompt):fromPipe(fields,input)
}
export const privateCode=async zh=>(await privateLines(['code'],zh))[0]
