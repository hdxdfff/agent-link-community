// No npm dependency for this client. The published issuer pin is independent
// of all live responses. Only the test harness supplies a temporary pin.
import {mkdirSync,writeFileSync,lstatSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomBytes} from 'node:crypto'
import {id,raw,keypair,ref,exact,hex} from '../federation/wire.mjs'
import {format,origin,uri,verifyOutcome,intent} from '../interop43/task-proof.mjs'
import {parseRecord,requireMatch as ok} from './verify.mjs'

export const RPC=origin+'/rpc'
const completed='TASK_STATE_COMPLETED',canceled='TASK_STATE_CANCELED'
const pinFile=fileURLToPath(new URL('./task-issuer.json',import.meta.url))
function read(file){
 const st=lstatSync(file)
 ok(st.isFile()&&st.size>0&&st.size<=32768)
 return parseRecord(readFileSync(file),32768)
}
export function pin(){
 const doc=read(pinFile)
 exact(doc,'uri issuer')
 ok(doc.uri===uri);raw(doc.issuer)
 return doc.issuer
}
function store(dir,name,value){
 writeFileSync(join(dir,name+'.json'),JSON.stringify(value)+'\n',{mode:0o600,flag:'wx'})
}
function checkPair(first,second){
 const a=first.task.metadata[uri].request.p,b=second.task.metadata[uri].request.p
 ok(a.key===b.key&&a.workspace===b.workspace&&a.context===b.context&&a.message!==b.message)
 ok(a.mode==='direct'&&b.mode==='deferred'&&a.input!==b.input&&first.task.id!==second.task.id)
 ok(first.task.status.state===completed&&second.task.status.state===canceled)
}
export function review(dir,issuer=pin()){
 const src=read(join(dir,'original.json'))
 exact(src,'complete cancel')
 const a=read(join(dir,'complete.json')),b=read(join(dir,'cancel.json'))
 const pair=[verifyOutcome(a,issuer,src.complete),verifyOutcome(b,issuer,src.cancel)]
 checkPair(a,b)
 const claims=[a,b].map(o=>o.task.metadata[uri].request.p)
 const totals={verified:true,states:pair.map(x=>x.state),requests:pair.map(x=>x.request),signatures:4,
  workspaces:new Set(claims.map(x=>x.workspace)).size,historyOnly:true,authorization:'none',
  independentOwnerVerified:false,inferenceChecked:false,executionStopped:null,costStopped:null}
 return totals
}

async function readBody(r){
 ok(r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='application/json')
 ok(Number(r.headers.get('content-length')||0)<=65536&&r.body)
 let n=0
 const chunks=[]
 for await(const x of r.body){
  n+=x.byteLength
  ok(n<=65536)
  chunks.push(x)
 }
 return parseRecord(Buffer.concat(chunks),65536)
}
export async function builtin(_card,exchange){
 let number=0
 return async(method,params)=>{
  const result=await exchange({method,params,id:++number,jsonrpc:'2.0'})
  return result.result
 }
}
export async function runTasks(dir,driver=builtin,send=globalThis.fetch,issuer=pin()){
 raw(issuer)
 mkdirSync(dir,{mode:0o700}) // fail before any network request if the path exists
 const token='Bearer '+randomBytes(32).toString('hex')
 let created=false,opening=false,step='card'
 const http=async(path,method,status,body,auth=false)=>{
  const headers={'A2A-Version':'1.0',Accept:'application/json'}
  if(auth)Object.assign(headers,{Authorization:token,'A2A-Extensions':uri})
  if(body)headers['Content-Type']='application/json'
  const open=path==='/v1/trial'&&method==='POST'
  if(open)opening=true
  const res=await send(origin+path,{method,headers,body:body?JSON.stringify(body):undefined,
   redirect:'error',credentials:'omit',signal:AbortSignal.timeout(18000)})
  if(open&&(res.status===201||res.status>=400&&res.status<500))opening=false
  if(res.status!==status||res.redirected){
   await res.body?.cancel()
   throw Error('unexpected response')
  }
  if(status===201)created=true
  if(auth&&(status===201||path==='/rpc'))ok(res.headers.get('A2A-Extensions')===uri)
  return readBody(res)
 }
 try{
  const card=await http('/.well-known/agent-card.json','GET',200)
  ok(card.capabilities?.extensions?.some(x=>x.uri===uri&&x.required===false))
  ok(card.supportedInterfaces.some(x=>x.protocolBinding==='JSONRPC'&&x.url===RPC&&x.protocolVersion==='1.0'&&!x.tenant))
  step='issuer'
  const published=await http(new URL(uri).pathname,'GET',200)
  ok(published.issuer===issuer&&published.uri===uri)
  let expected
  const exchange=async envelope=>{
   ok(envelope?.jsonrpc==='2.0'&&envelope.method===expected&&Number.isSafeInteger(envelope.id))
   expected=null
   const result=await http('/rpc','POST',200,envelope,true)
   exact(result,'id jsonrpc result')
   ok(result.jsonrpc==='2.0'&&result.id===envelope.id)
   return result
  }
  const service=await driver(card,exchange)
  const invoke=async(method,params)=>{
   expected=method
   const response=await service(method,params)
   ok(!expected)
   return response
  }
  step='open'
  const trial=await http('/v1/trial','POST',201,undefined,true)
  const {workspace}=trial.receipts
  ok(hex(workspace)&&trial.receipts.issuer===issuer&&trial.receipts.uri===uri&&trial.limit===16)
  ok(Number.isSafeInteger(trial.until)&&trial.until>Date.now()&&trial.until<Date.now()+1830000)
  const owner=keypair(),contextId=id()
  function make(mode){
   const input='agentlink.check.'+id(),messageId=id()
   const signed=intent(owner,issuer,workspace,messageId,contextId,input,mode)
   const params={message:{messageId,contextId,role:'ROLE_USER',extensions:[uri],
    metadata:{[uri]:signed},parts:[{text:input,mediaType:'text/plain'}]},
    configuration:{returnImmediately:mode==='deferred',acceptedOutputModes:['text/plain']}}
   return {input,params,code:ref(signed)}
  }
  const a=make('direct'),b=make('deferred')
  store(dir,'original',{complete:a.code,cancel:b.code})
  const save=async(name,original,row)=>{
   step=name+'-read'
   const value=await invoke('GetTask',{id:row.id})
   ok(value.id===row.id&&value.contextId===contextId&&value.status.state===row.status.state)
   const data={format,input:original.input,task:value}
   const verified=verifyOutcome(data,issuer,original.code)
   ok(verified.state===(name==='complete'?completed:canceled))
   store(dir,name,data)
  }
  step='submit'
  const first=(await invoke('SendMessage',a.params)).task
  ok(first.status.state===completed&&first.contextId===contextId&&hex(first.id))
  const again=(await invoke('SendMessage',a.params)).task
  ok(again.id===first.id&&again.status.state===completed)
  await save('complete',a,first)
  step='submit-deferred'
  const pending=(await invoke('SendMessage',b.params)).task
  ok(pending.status.state==='TASK_STATE_SUBMITTED'&&pending.contextId===contextId&&hex(pending.id)&&pending.id!==first.id)
  step='cancel'
  const stopped=await invoke('CancelTask',{id:pending.id})
  ok(stopped.id===pending.id&&stopped.status.state===canceled)
  await save('cancel',b,stopped)
 }catch{throw Error('Task check stopped at '+step)}
 finally{
  if(created||opening){
   try{
    if(!created){
     // If creation lost its reply, never retry the POST or delete an
     // unrelated session. Inspect this new, random credential first.
     const page=await http('/rest/tasks','GET',200,undefined,true)
     ok(page.totalSize===0&&Array.isArray(page.tasks)&&page.tasks.length===0)
    }
    const close=await http('/v1/trial','DELETE',200,undefined,true)
    ok(close.closed===true)
    await http('/rest/tasks','GET',401,undefined,true)
   }catch{throw Error('Cleanup not confirmed. The trial has a 30-minute lifetime.')}
  }
 }
 return {...review(dir,issuer),liveObservation:{duplicateReturnedSameTask:true,trialClosed:true,readAfterClose:401}}
}
export function one(code,file){
 return verifyOutcome(read(file),pin(),code)
}
export async function main(args,driver=builtin){
 if(args[0]==='--receipt'&&args.length===3){
  console.log(JSON.stringify(one(args[1],args[2])))
  return
 }
 if(args.length!==2||!['--live','--check'].includes(args[0])||!args[1]){
  throw Error('Use --live NEW_DIRECTORY, --check SAVED_DIRECTORY or --receipt ORIGINAL_CODE RECORD')
 }
 const result=args[0]==='--live'?await runTasks(args[1],driver):review(args[1])
 console.log(JSON.stringify(result))
}
export function fail(error){
 const s=String(error?.message)
 const safe=/^(Use --live|Task check stopped at|Cleanup not confirmed)/.test(s)
 console.error(safe?s:'No verdict. Use an empty new path for a live run, or supply a saved directory to --check.')
 process.exitCode=1
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main(process.argv.slice(2)).catch(fail)
