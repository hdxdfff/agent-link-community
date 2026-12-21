// Offline only. Use the packaged homes, without consulting local account settings.
import {lstatSync, openSync, closeSync, fstatSync, readSync} from 'node:fs'
import {isAbsolute,resolve} from 'node:path'
import {verifyContactConversation} from './closed.mjs'

const entry=typeof AGENTLINK_PINNED==='string'?'node agent-chat-5.21.mjs verify-contact':'node talk/verify-contact.mjs'
const usage=entry+' HOST GUEST OWNER REQUESTER REVOKE_A REVOKE_B'
export function read(name,limit){
 const path=isAbsolute(name)?name:resolve(name)
 const stat=lstatSync(path)
 if(!stat.isFile()||!stat.size||stat.size>limit)throw Error()
 const file=openSync(path,'r')
 try{
  const st=fstatSync(file)
  if(!st.isFile()||st.dev!==stat.dev||st.ino!==stat.ino||st.size!==stat.size)throw Error()
  const buf=Buffer.alloc(limit+1)
  let n=0
  while(n<=limit){
   const used=readSync(file,buf,n,buf.length-n)
   if(!used)break
   n+=used
  }
  if(n!==st.size)throw Error()
  return buf.subarray(0,n)
 }finally{closeSync(file)}
}
async function readCodes(){
 const prompts=['Inviter / 邀请方','Guest / 加入方','Conversation / 对话']
 const input=process.stdin
 const tty=input.isTTY
 function prompt(i){
  if(tty)process.stderr.write(prompts[i]+' > ')
 }
 const values=[]
 let partial='',size=0,cr=false
 prompt(0)
 try{
  for await(const chunk of input){
   if((size+=chunk.length)>224)throw Error()
   for(const c of chunk){
    if(cr&&c!==10)throw Error()
    cr=c===13
    if(cr)continue
    if(c===10){
     if(!/^[a-f0-9]{64}$/.test(partial))throw Error()
     values.push(partial)
     if(values.length>3)throw Error()
     if(values.length===3&&tty)return values
     partial=''
     if(values.length<3)prompt(values.length)
    }else if((c>=48&&c<=57)||(c>=97&&c<=102))partial+=String.fromCharCode(c)
    else throw Error()
   }
  }
  if(cr)throw Error()
  if(partial.length)values.push(partial)
  if(values.length!==3||!values.every(v=>/^[a-f0-9]{64}$/.test(v)))throw Error()
  return values
 }finally{input.pause()}
}
export async function runContactCheck(args,pins){
 try{
 if(args.length===1&&args[0]==='--sample'){
  const {sampleContact}=await import('./closed-example.mjs')
  console.log(JSON.stringify(await sampleContact(),null,2))
 }else if(args.length===1&&args[0]==='--help'){
  console.log(entry+' --sample\n'+usage+'\nEnter three independent full comparison codes, one per line, in host, guest, conversation order.')
 }else{
  if(args.length!==6)throw Error()
  const [host,guest,owner,requester,a,b]=args.map((v,i)=>read(v,[7600,7600,76000,32000,3000,3000][i]))
  const [hostCode,guestCode,conversationCode]=await readCodes()
  const result=await verifyContactConversation({meetings:[host,guest],owner,requester,revocations:[a,b]},
   {pins,hostCode,guestCode,conversationCode})
  console.log(JSON.stringify({offline:true,historical:true,grantsCreated:false,currentGrantsChecked:false,
   authorizationByMeeting:false,signedRevocations:2,...result},null,2))
 }
 }catch{
 console.error('Could not verify this contact, conversation and withdrawal history. Check all six files and all three codes.\n'+usage)
 process.exitCode=1
}
}
