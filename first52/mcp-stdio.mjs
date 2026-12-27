// MCP stdio shared by the separate local products. Only the fixed registry
// of the running product can bind a call. Requests never name an executable.
import {parseJSON} from './first-link.mjs'

const versions=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const only=(v,fields)=>object(v)&&Object.keys(v).every(k=>fields.includes(k))
const validId=x=>typeof x==='string'&&x.length<=256||Number.isSafeInteger(x)
export function stdioProtocol(server,write){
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
   return out(id,{protocolVersion:version,capabilities:{tools:{}},serverInfo:server.info})
  }
  if(state!=='ready')return fail(id,-32600,'Initialize first')
  if(method==='tools/list'){
   if(!only(params,['_meta','cursor'])||params.cursor!=null)return fail(id,-32602,'Invalid cursor')
   return out(id,{tools:server.tools})
  }
  if(method!=='tools/call')return fail(id,-32601,'Unknown method')
  if(!only(params,['name','arguments','_meta'])||typeof params.name!=='string'||
   (Object.hasOwn(params,'arguments')&&!object(params.arguments)))return fail(id,-32602,'Invalid tool parameters')
  if(!server.tools.some(tool=>tool.name===params.name))return fail(id,-32602,'Unknown tool')
  let fn
  try{fn=server.bind(params.name,params.arguments??{})}catch{}
  if(typeof fn!=='function')return fail(id,-32602,'Invalid tool arguments')
  if(active.size>=8)return fail(id,-32603,'Busy')
  const control=new AbortController()
  active.set(id,control)
  void (async()=>{
   try{
    const data=await fn(control.signal)
    if(!control.signal.aborted)out(id,{content:[{type:'text',text:JSON.stringify(data)}],
      ...(versions.indexOf(version)<2?{structuredContent:data}:{})})
   }catch{
    if(!control.signal.aborted)out(id,server.failed())
   }finally{
    if(active.get(id)===control)active.delete(id)
   }
  })()
 }
 return {receive,stop}
}

export async function runStdio(server,input=process.stdin,output=process.stdout){
 const write=x=>output.write(JSON.stringify(x)+'\n')
 const {receive,stop}=stdioProtocol(server,write)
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
