import {hash,must} from '../federation/wire.mjs'
const services=Object.freeze({
 openai:['api.openai.com','OPENAI_API_KEY','/v1/responses'],
 anthropic:['api.anthropic.com','ANTHROPIC_API_KEY','/v1/messages'],
 gemini:['generativelanguage.googleapis.com','GEMINI_API_KEY','/v1beta/models/'],
 deepseek:['api.deepseek.com','DEEPSEEK_API_KEY','/chat/completions']
})
// The owner supplies the adapter and model at launch. Remote senders cannot choose either.
export function profile(api,model){
 must(Object.hasOwn(services,api)&&typeof model==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,90}$/.test(model))
 const engine=api+'/'+model
 return {engine,digest:hash('agent-link/native45/config/'+engine)}
}
export function answer(api,v){
 let text
 if(api==='openai'){
  must(v.status==='completed'&&Array.isArray(v.output)&&v.output.every(x=>['reasoning','message'].includes(x.type)))
  const m=v.output.filter(x=>x.type==='message')
  must(m.length===1&&m[0].role==='assistant'&&m[0].content?.length===1&&m[0].content[0].type==='output_text')
  text=m[0].content[0].text
 }else if(api==='anthropic'){
  must(v.type==='message'&&v.role==='assistant'&&v.stop_reason==='end_turn'&&v.content?.length===1&&v.content[0].type==='text')
  text=v.content[0].text
 }else if(api==='gemini'){
  const c=v.candidates?.[0],p=c?.content?.parts
  must(v.candidates?.length===1&&c.finishReason==='STOP'&&p?.length===1&&!p[0].thought&&!p[0].functionCall)
  text=p[0].text
 }else{
  const c=v.choices?.[0],m=c?.message
  must(api==='deepseek'&&v.choices?.length===1&&c.finish_reason==='stop'&&m?.role==='assistant'&&!m.tool_calls&&!m.function_call&&!m.refusal)
  text=m.content
 }
 must(typeof text==='string'&&/^52[.!]?$/.test(text.trim()),422)
 return text.trim()
}
export function native(api,model){
 const info=profile(api,model)
 const [host,env,path]=services[api],key=process.env[env]
 must(key&&key.trim()===key,403)
 let used=false
 return {...info,adapter:async()=>async(text,signal)=>{
  must(!used&&text==='A service counted 43 boxes. Nine more arrive. How many now? Answer with just the number.')
  signal.throwIfAborted();used=true
  const messages=[{role:'user',content:text}]
  const headers={'content-type':'application/json'}
  let body={model,messages,max_tokens:256,stream:false},route=path
  if(api==='anthropic'){
   headers['x-api-key']=key;headers['anthropic-version']='2023-06-01'
  }else if(api==='gemini'){
   headers['x-goog-api-key']=key
   route+=model+':generateContent'
   body={contents:[{role:'user',parts:[{text}]}],generationConfig:{maxOutputTokens:256}}
  }else{
   headers.authorization='Bearer '+key
   if(api==='openai')body={model,input:messages,store:false,max_output_tokens:256}
  }
  const r=await fetch('https://'+host+route,{method:'POST',redirect:'error',headers,body:JSON.stringify(body),signal:AbortSignal.any([signal,AbortSignal.timeout(65000)])})
  must(r.ok,r.status)
  const raw=await r.text()
  must(raw.length<=131072)
  return answer(api,JSON.parse(raw))
 }}
}
