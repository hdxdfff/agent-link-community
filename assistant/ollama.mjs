// Use only an explicitly selected, already installed model on this machine.
// No HTTP proxy, discovery URL, redirects, model pull, chat history or tools.
import http from 'node:http'
import {Buffer} from 'node:buffer'
import {must} from '../mesh/wire.mjs'
export function local(path,signal,body){
 return new Promise((resolve,reject)=>{
  const req=http.request({hostname:'127.0.0.1',port:11434,method:body?'POST':'GET',path,agent:false,
   signal,headers:body?{'Content-Type':'application/json'}:{}},r=>{
   if(r.statusCode!==200){r.destroy();reject(Error('Local runtime refused the request'));return}
   let length=0
   const buffers=[]
   r.on('error',reject).on('data',b=>{
    length+=b.length
    if(length>262144){r.destroy(Error('Local reply too large'));return}
    buffers.push(b)
   }).on('end',()=>{
    try{resolve(JSON.parse(Buffer.concat(buffers).toString('utf8')))}catch{reject(Error('Invalid chat response'))}
   })
  })
  req.on('error',reject)
  req.end(body?JSON.stringify(body):undefined)
 })
}
export async function installedModel(model,invoke=local){
 must(typeof model==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,65}:[a-zA-Z0-9][a-zA-Z0-9._-]{0,48}$/.test(model)&&!/cloud/i.test(model))
 const list=await invoke('/api/tags',AbortSignal.timeout(4000))
 const installed=list.models?.find(x=>x.name===model)
 must(installed&&!installed.remote_host&&!installed.remote_model&&installed.size>0,404)
 return installed
}
export async function ollama(model,invoke=local){
 await installedModel(model,invoke)
 return async (question,signal)=>{
  signal.throwIfAborted()
  const r=await invoke('/api/chat',signal,{model,stream:false,think:false,
   messages:[{role:'user',content:question}],options:{num_ctx:2048,num_predict:192,temperature:0}})
  const m=r.message
  must(r.model===model&&r.done===true&&r.done_reason!=='length'&&m?.role==='assistant'&&
   typeof m.content==='string'&&m.content.trim()&&m.tool_calls===undefined&&!r.remote_host&&!r.remote_model,422)
  return m.content
 }
}
