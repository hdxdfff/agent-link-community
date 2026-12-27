// MCP stdio, local only. No dynamic path, message, URL or permission input.
import {realpathSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {allow,revoke,receipt,session,history} from './mcp-grant.mjs'
import {closed} from './mcp-closed.mjs'
import {parseJSON} from './first-link.mjs'

const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
const meta='agent-link-first'
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const only=(v,fields)=>object(v)&&Object.keys(v).every(k=>fields.includes(k))
const validId=x=>typeof x==='string'&&x.length<=256||Number.isSafeInteger(x)
const empty={type:'object',properties:{},required:[],additionalProperties:false}
const checkTool={name:'agent_link_check',description:'Check the single local Agent Link record or trial status selected by the owner. Offline only. A status does not grant permission to act.',
 inputSchema:empty,annotations:{readOnlyHint:true,openWorldHint:false}}
const exchangeTool={name:'agent_link_exchange',description:'Spend the one local trial approval to exchange a synthetic checksum and four fixed event labels with the public Agent Link test relays. No user text or model calls. Once only, never retry. Check the stored receipt with agent_link_check.',
 inputSchema:empty,annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:true}}
const failed=()=>({isError:true,content:[{type:'text',text:'No verified result. Inspect the local status. Do not retry automatically.'}]})

export function protocol(binding,write){
 let state='new',version
 const active=new Map()
 const out=(id,result)=>write({jsonrpc:'2.0',id,result})
 const fail=(id,code,message)=>write({jsonrpc:'2.0',id,error:{code,message}})
 const stop=()=>{
  state='closed'
  for(const controller of active.values())controller.abort()
  active.clear()
 }
 function receive(req){
  if(state==='closed')return
  if(!object(req)||req.jsonrpc!=='2.0'||typeof req.method!=='string'){
   return fail(null,-32600,'Invalid request')
  }
  const {id,method,params={}}=req
  if(!Object.hasOwn(req,'id')){
   if(method==='notifications/initialized'&&state==='negotiated')state='ready'
   if(method==='notifications/cancelled'&&validId(params?.requestId)){
    const abort=active.get(params.requestId)
    if(abort){active.delete(params.requestId);abort.abort()}
   }
   return
  }
  if(!validId(id)||!only(req,['jsonrpc','id','method','params'])||active.has(id))
   return fail(null,-32600,'Invalid request')
  if(method==='ping')return out(id,{})
  if(method==='initialize'){
   if(state!=='new'||!object(params)||!object(params.capabilities)||!object(params.clientInfo)||
     typeof params.clientInfo.name!=='string'||typeof params.clientInfo.version!=='string'||
     typeof params.protocolVersion!=='string')return fail(id,-32602,'Invalid initialization')
   version=versions.includes(params.protocolVersion)?params.protocolVersion:versions[0]
   state='negotiated'
   return out(id,{protocolVersion:version,capabilities:{tools:{}},serverInfo:{name:meta,version:'1.0.0'}})
  }
  if(state!=='ready')return fail(id,-32600,'Initialize first')
  if(method==='tools/list'){
   if(!only(params,['_meta','cursor'])||params.cursor!=null)return fail(id,-32602,'Invalid cursor')
   return out(id,{tools:binding.exchange?[checkTool,exchangeTool]:[checkTool]})
  }
  if(method!=='tools/call')return fail(id,-32601,'Unknown method')
  if(!only(params,['name','arguments','_meta'])||
   (Object.hasOwn(params,'arguments')&&!only(params.arguments,[])))return fail(id,-32602,'Expected empty arguments')
  const fn=params.name===checkTool.name?binding.check:params.name===exchangeTool.name?binding.exchange:null
  if(typeof fn!=='function')return fail(id,-32602,'Unknown tool')
  if(active.size>=8)return fail(id,-32603,'Busy')
  const control=new AbortController()
  active.set(id,control)
  void (async()=>{
   try{
    const data=await fn(control.signal)
    if(!control.signal.aborted)out(id,{content:[{type:'text',text:JSON.stringify(data)}],
      ...(versions.indexOf(version)<2?{structuredContent:data}:{})})
   }catch{
    if(!control.signal.aborted)out(id,failed())
   }finally{
    if(active.get(id)===control)active.delete(id)
   }
  })()
 }
 return {receive,stop}
}

export async function serve(binding,input=process.stdin,output=process.stdout){
 const write=x=>output.write(JSON.stringify(x)+'\n')
 const {receive,stop}=protocol(binding,write)
 const max=65536,frame=Buffer.alloc(max)
 const invalid=()=>write({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Invalid JSON frame'}})
 let size=0,skip=false
 try{
  for await(const chunk of input){
   for(const byte of chunk){
    if(byte!==10){
     if(size>=max)skip=true
     else frame[size++]=byte
     continue
    }
    if(skip)invalid()
    else{
     let parsed
     try{parsed=parseJSON(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(frame.subarray(0,size)))}
     catch{invalid();size=0;continue}
     try{receive(parsed)}catch{invalid()}
    }
    skip=false;size=0
   }
   if(output.writableNeedDrain)await new Promise(resolve=>output.once('drain',resolve))
  }
 }finally{stop()}
}

async function bind(args){
 const [mode,first,second,third]=args
 if(first&&args.length===2){
  if(mode==='serve')return session(first)
  if(mode==='review')return receipt(first)
 }
 if(mode==='history'&&[3,4].includes(args.length))return history(first,second,third)
 if(mode==='pair'&&args.length===6)return closed(...args.slice(1))
 throw Error('usage')
}

// Print a local snippet, never edit client settings. Validate the binding first.
// JSON strings are also TOML basic strings for these printable path characters.
async function config(client,args){
 if(!['claude','codex'].includes(client))throw Error('client')
 await bind(args)
 const [mode,...paths]=args
 const anchor=['history','pair'].includes(mode)?[paths.shift()]:[]
 const command=process.execPath
 const argv=[realpathSync(fileURLToPath(import.meta.url)),mode,...anchor,...paths.map(path=>resolve(path))]
 if([command,...argv].some(s=>!s.isWellFormed()||/[\x00-\x1f\x7f]/u.test(s)))throw Error('path')
 if(client==='claude')return JSON.stringify({mcpServers:{agent_link:{command,args:argv}}},null,2)
 return ['[mcp_servers.agent_link]','command = '+JSON.stringify(command),'args = '+JSON.stringify(argv),
  'startup_timeout_sec = 24','tool_timeout_sec = 140'].join('\n')
}

const help=[
 'Agent Link • Local MCP 1.0.0 (Node.js 22+)',
 'Run from the extracted folder. No settings are changed.',
 '  node agent-link-mcp.mjs check review example.json',
 '  node agent-link-mcp.mjs config codex review example.json',
 '  node agent-link-mcp.mjs config claude review example.json',
 'Offline bindings: review SERVICE | history CODE RECORD [CLOSURE] | pair CODE OWNER REQUESTER CUT1 CUT2',
 'MCP stdio: node agent-link-mcp.mjs BINDING',
 'Public trial: allow NEW_DIR, then serve DIR. Only the fixed counts exchange is authorized.',
 'Inspect with status DIR. End the permission with close DIR. See MCP.md for limits.'
].join('\n')

export async function main(args){
 if(!args.length||args.length===1&&['--help','help','-h'].includes(args[0]))return console.log(help)
 if(args[0]==='config')return console.log(await config(args[1],args.slice(2)))
 const [mode,first]=args
 if(first&&args.length===2){
  if(mode==='allow')return allow(first)
  if(mode==='close')return revoke(first)
  if(mode==='status')return session(first).check()
 }
 if(mode==='check')return (await bind(args.slice(1))).check()
 return serve(await bind(args))
}

if(process.argv[1]&&realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))){
 try{
  const value=await main(process.argv.slice(2))
  if(value)console.log(JSON.stringify(value))
 }catch(e){
  console.error(e.code==='EEXIST'?'Use a new private folder. Existing approvals are never overwritten.':
   'Stopped. Check the selected mode, protected folder, record and independent code. See the MCP guide.')
  process.exitCode=1
 }
}
