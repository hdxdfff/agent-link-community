// Local, bounded MCP front end. No access to an identity, journal, relay,
// shell, private model configuration or executable supplied by the peer.
import {closeSync,constants,fstatSync,fsyncSync,linkSync,lstatSync,openSync,
 readSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as wait} from 'node:timers/promises'
import {closed as checkPair} from '../mcp-closed.mjs'
import {runStdio} from '../mcp-stdio.mjs'
import {parseJSON} from '../first-link.mjs'
import {exact,hash,must,now} from '../../mesh/wire.mjs'
import {inspectConversation} from '../../talk/archive.mjs'
import {verifyRevocation} from '../../talk/closed.mjs'
import pins from '../../messenger/pins.json' with {type:'json'}

const version='AgentLink/Choice/1'
const digest=v=>hash(JSON.stringify(v))
const hex=(v,length=64)=>typeof v==='string'&&v.length===length&&/^[a-f0-9]+$/.test(v)
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max
const tick=t=>integer(t,1,8640000000000)
const label=(s,n)=>typeof s==='string'&&s.isWellFormed()&&s.normalize()===s&&s===s.trim()&&
 s.length>0&&Buffer.byteLength(s)<=n&&!/[\p{C}\p{Zl}\p{Zp}]/u.test(s)
function stat(path){
 const meta=lstatSync(path)
 must(!meta.isSymbolicLink())
 if(process.platform!=='win32')must(meta.uid===process.getuid()&&(meta.mode&0o077)===0)
 return meta
}
function location(path){
 must(stat(path).isDirectory())
 return realpathSync(path)
}
function found(dir,name){
 try{lstatSync(join(dir,name+'.json'));return true}catch(e){if(e.code==='ENOENT')return false;throw e}
}
function file(dir,name){
 const path=join(dir,name+'.json'),a=stat(path)
 must(a.isFile()&&a.size>0&&a.size<=24000)
 const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0))
 try{
  const b=fstatSync(fd)
  must(b.isFile()&&b.ino===a.ino&&b.dev===a.dev&&b.size===a.size)
  const data=Buffer.alloc(b.size+1)
  let n=0,r
  while(n<data.length&&(r=readSync(fd,data,n,data.length-n,null)))n+=r
  must(n===a.size)
  return data.subarray(0,n)
 }finally{closeSync(fd)}
}
const get=(dir,name)=>parseJSON(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(file(dir,name)))
function session(dir){
 const v=get(dir,'scope')
 exact(v,'version role id owner policy allowed created expires')
 must(v.version===version&&['responder','requester'].includes(v.role))
 must(hex(v.owner)&&hex(v.policy)&&hex(v.id,32)&&tick(v.created)&&v.expires===v.created+900)
 must(Array.isArray(v.allowed)&&integer(v.allowed.length,1,6))
 must(v.allowed.every((n,i)=>integer(n,1,6)&&(i===0||n>v.allowed[i-1])))
 return v
}
function menu(dir,scope){
 const v=get(dir,'menu')
 exact(v,'name questions')
 must(digest(v)===scope.policy&&label(v.name,72)&&Array.isArray(v.questions)&&integer(v.questions.length,1,6))
 must(scope.allowed.every(n=>n<=v.questions.length))
 const texts=new Set()
 for(const item of v.questions){
  exact(item,'text answers')
  must(label(item.text,236)&&!texts.has(item.text))
  texts.add(item.text)
  must(Array.isArray(item.answers)&&integer(item.answers.length,2,6))
  must(item.answers.every(s=>label(s,144))&&new Set(item.answers).size===item.answers.length)
 }
 return v
}
function publish(dir,value,before){
 // Hard link publishes all bytes exclusively. A second process cannot replace a choice.
 const path=join(dir,'pending-'+randomBytes(16).toString('hex'))
 const fd=openSync(path,'wx',0o600)
 try{
  try{writeFileSync(fd,JSON.stringify(value));fsyncSync(fd)}finally{closeSync(fd)}
  before()
  linkSync(path,join(dir,'choice.json'))
 }finally{unlinkSync(path)}
 if(process.platform!=='win32'){
  const d=openSync(dir,'r')
  try{fsyncSync(d)}finally{closeSync(d)}
 }
}

export function openRoom(parent,expected){
 const dir=location(join(location(resolve(parent)),'assistant'))
 const scope=session(dir),anchor=digest(scope)
 const asking=scope.role==='requester'
 must(expected===undefined||expected===anchor)
 // A crashed process never resumes an old live room in a new directory.
 const start=performance.now()
 const remaining=(scope.expires*1000-Date.now())
 const has=n=>found(dir,n)
 const check=()=>{
  must(location(dir)===dir&&digest(session(dir))===anchor)
 }
 const expired=()=>now()<scope.created||now()>=scope.expires||performance.now()-start>=remaining
 const record=name=>{
  const v=get(dir,name)
  must(v.scope===anchor)
  return v
 }
 const grant=()=>{
  const v=record('granted')
  exact(v,'scope peer until')
  must(hex(v.peer)&&v.peer!==scope.owner&&tick(v.until)&&v.until<=scope.expires)
  return v
 }
 const closed=()=>has('stop')||has('terminal')||has('cut')
 const stage=()=>{
  check()
  must(!expired()&&!closed()&&!has('result')&&!has('choice')&&!has('accepted'))
  const g=grant(),v=record('turn')
  exact(v,'scope ticket question issued expires')
  must(hex(v.ticket,12)&&tick(v.issued)&&tick(v.expires)&&v.issued>=scope.created)
  must(v.issued<=now()&&now()<v.expires&&v.expires<=g.until)
  const m=menu(dir,scope)
  must(asking?v.question===0:integer(v.question,1,m.questions.length)&&scope.allowed.includes(v.question))
  const current=asking?null:m.questions[v.question-1]
  const options=asking?m.questions.map(i=>i.text):current.answers
  return {role:scope.role,confirmed:false,withdrawalVerified:false,state:'ready',service:m.name,question:current?.text??null,
   options:options.map((text,i)=>({number:i+1,text})).filter(o=>!asking||scope.allowed.includes(o.number)),ticket:v.ticket,expires:v.expires}
 }
 function choose({ticket,number},signal,bound){
  const valid=()=>{
   signal?.throwIfAborted()
   const v=stage()
   must((bound===undefined||digest(v)===bound)&&ticket===v.ticket&&v.options.some(o=>o.number===number))
  }
  valid()
  publish(dir,{scope:anchor,ticket,number},valid)
  return {role:scope.role,state:'choice-recorded',confirmed:false,number,delivery:'not-checked'}
 }
 function withdrawal(){
  if(!has('cut'))return false
  const v=verifyRevocation(file(dir,'cut'),{pins}),g=grant()
  must(v.addressFingerprint===scope.owner&&v.peerFingerprint===g.peer&&v.revision===1&&v.closedRevision===2)
  return true
 }
 async function result(){
  const r=record('result'),g=grant(),m=menu(dir,scope)
  exact(r,'scope question answer')
  must(integer(r.question,1,m.questions.length))
  must(scope.allowed.includes(r.question))
  const q=m.questions[r.question-1]
  must(integer(r.answer,1,q.answers.length))
  const c=record('choice'),a=record('accepted'),ready=record('turn')
  exact(c,'scope ticket number')
  exact(a,'scope question number')
  must(c.ticket===ready.ticket&&c.number===a.number&&a.number===(asking?r.question:r.answer))
  must(ready.question===a.question&&ready.question===(asking?0:r.question))
  const proof=await inspectConversation([file(dir,'proof')],{pins})
  check()
  must(proof.approved===1&&hash(asking?proof.requester:proof.owner)===scope.owner)
  must(hash(asking?proof.owner:proof.requester)===g.peer)
  if(asking)must(proof.kind==='requester'&&proof.checked===1&&proof.signatures===7)
  else must(proof.kind==='conversation'&&proof.confirmed===1&&proof.signatures===10)
  // The local owner maps ciphertext to menu choices. The signed metadata alone
  // does not establish the underlying cleartext or who selected the answer.
  return {state:'local-confirmation',role:scope.role,localQuestion:q.text,
   localAnswer:q.answers[r.answer-1],confirmed:1,signatures:proof.signatures,withdrawalVerified:withdrawal(),
   jointChecked:false,modelVerified:false,authorization:'none'}
 }
 async function inspect(){
  check()
  if(has('result'))return result()
  const info={role:scope.role,confirmed:false,withdrawalVerified:withdrawal()}
  if(closed())return {...info,state:has('terminal')?'ended':'stopping'}
  if(expired())return {...info,state:'expired'}
  if(!has('granted'))return {...info,state:has('opening')?'grant-pending':'waiting-for-owner'}
  const g=grant()
  if(g.until<=now())return {...info,state:'expired'}
  if(!has('turn'))return {...info,state:'waiting-for-peer'}
  if(has('choice'))return {...info,state:has('accepted')?'in-progress':'choice-recorded'}
  const v=record('turn')
  if(!tick(v.expires)||v.expires<=now())return {...info,state:'expired'}
  return stage()
 }
 async function poll(seconds,signal){
  must(integer(seconds,0,45))
  const end=performance.now()+seconds*1000
  for(;;){
   signal?.throwIfAborted()
   const v=await inspect()
   if(['ready','expired','stopping','ended','local-confirmation'].includes(v.state))return v
   const left=end-performance.now()
   if(left<=0)return v
   await wait(Math.min(260,left),null,{signal})
  }
 }
 return {poll,choose,anchor,role:scope.role,policy:scope.policy,questions:[...scope.allowed],
  permitted:asking?[...scope.allowed]:undefined}
}

// A local read arms the single decision for THIS stdio client. Do not ask a
// language model to copy correlation data. Bind the complete view to the call.
function display(value){
 const {ticket,...out}=value
 return out
}
const schema=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false})
export function registry(room){
 const task=room.role==='requester'?'question':'reply'
 let viewed
 const check={name:'agent_link_check',
  description:'Read the current local turn. Set waitSeconds up to 45 to await choices or a local receipt. A ready view lists numbered '+task+' options approved by the owner. No message is sent.',
  inputSchema:schema({waitSeconds:{type:'integer',minimum:0,maximum:45}}),
  annotations:{readOnlyHint:true,openWorldHint:false}}
 const select={name:'agent_link_choose',
  description:'Select one approved '+task+' by number after agent_link_check returns ready in this connection. This instructs the owner console to send once. Check delivery separately. Never retry.',
  inputSchema:schema({number:{type:'integer',minimum:1,maximum:6,...(room.permitted?{enum:room.permitted}:{})}},['number']),
  annotations:{readOnlyHint:false,openWorldHint:true,destructiveHint:false,idempotentHint:false}}
 return {info:{name:'agent-link-choice',version:'1.0.0'},tools:[check,select],
  failed:()=>({isError:true,content:[{type:'text',text:'No verified update. Check local status. Do not submit another selection.'}]}),
  bind(name,params){
   if(name===check.name){
    if(Object.keys(params).length)exact(params,'waitSeconds')
    const seconds=Object.hasOwn(params,'waitSeconds')?params.waitSeconds:0
    must(integer(seconds,0,45))
    return async signal=>{
     const view=await room.poll(seconds,signal)
     signal.throwIfAborted()
     viewed=view.state==='ready'?view:undefined
     return display(view)
    }
   }
   must(name===select.name)
   exact(params,'number')
   must(integer(params.number,1,6))
   return signal=>{
    const prior=viewed
    viewed=undefined
    must(prior&&prior.options.some(o=>o.number===params.number))
    return room.choose({ticket:prior.ticket,number:params.number},signal,digest(prior))
   }
  }}
}

export function config(client,root){
 const path=location(resolve(root)),room=openRoom(path)
 const script=realpathSync(fileURLToPath(import.meta.url))
 const command=process.execPath,args=[script,'serve',path,room.anchor]
 must([command,...args].every(v=>v.isWellFormed()&&!/[\x00-\x1f\x7f]/.test(v)))
 if(client==='codex')return ['[mcp_servers.agent_choice]','command = '+JSON.stringify(command),
  'args = '+JSON.stringify(args),'startup_timeout_sec = 16','tool_timeout_sec = 60'].join('\n')
 if(client==='claude')return JSON.stringify({mcpServers:{agent_choice:{command,args}}},null,2)
 throw Error()
}
async function main(args){
 const [op,x,y]=args
 if(op==='verify'&&args.length===6)return JSON.stringify((await checkPair(...args.slice(1))).check())
 if(op==='config'&&args.length===3)return config(x,y)
 if(op==='serve'&&args.length===3)return runStdio(registry(openRoom(x,y)))
 if(op==='status'&&args.length===2)return JSON.stringify(display(await openRoom(x).poll(0)))
 if(!args.length||args.length===1&&op==='--help')return [
  'Agent Link • One choice per room • 1.0.0',
  'Start the owner console first. See PAIR.md.',
  'node agent-link-choice.mjs config codex ROOM',
  'node agent-link-choice.mjs config claude ROOM',
  'node agent-link-choice.mjs status ROOM',
  'node agent-link-choice.mjs verify CODE OWNER REQUESTER CUT1 CUT2'].join('\n')
 throw Error()
}
if(process.argv[1]&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
 try{
  const output=await main(process.argv.slice(2))
  if(output)console.log(output)
 }catch{
  console.error('No verified result. Check the local folder and owner console. Keep the original files. See PAIR.md.')
  process.exitCode=1
 }
}
