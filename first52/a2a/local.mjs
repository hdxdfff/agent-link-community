// Local example only. The peer cannot select a model, port, command or URL.
import {request} from 'node:http'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {answerMessage,serveExecutorSession} from './executor.mjs'

const model='qwen3:8b'
export const tickets=Object.freeze([
  'I was charged twice for my subscription.',
  'My parcel never arrived.',
  'I cannot log in to my account.'
])
const labels=['billing','delivery','account']
const requireLocal=x=>{if(!x)throw Error('Check the authorized local model and grant.')}
function decode(bytes){
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes).trim()
  const data=JSON.parse(text)
  // Accept compact JSON and the HTML escaping used by Go's encoding/json.
  const canonical=JSON.stringify(data)
  const escaped=canonical.replace(/[<>&\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))
  requireLocal(data&&typeof data==='object'&&!Array.isArray(data)&&(text===canonical||text===escaped))
  requireLocal(!data.remote_host&&!data.remote_model)
  return data
}
async function local(port,path,body,signal){
  const stop=AbortSignal.any([signal,AbortSignal.timeout(path==='/api/generate'?85000:10000)])
  const response=await new Promise((ok,fail)=>{
    const req=request({host:'127.0.0.1',port,path,method:body?'POST':'GET',signal:stop,
      agent:false,headers:{'Content-Type':'application/json'}},ok)
    req.on('error',fail)
    req.end(body?JSON.stringify(body):undefined)
  })
  try{
    requireLocal(response.statusCode===200)
    const parts=[]
    let total=0
    for await(const part of response){
      total+=part.length
      requireLocal(total<=512*1024)
      parts.push(part)
    }
    return decode(Buffer.concat(parts))
  }finally{response.destroy()}
}

async function installed(port,signal,previous){
  const tags=await local(port,'/api/tags',null,signal)
  requireLocal(Array.isArray(tags.models))
  const found=tags.models.filter(m=>m.name===model)
  requireLocal(found.length===1)
  const {digest,size,remote_host,remote_model}=found[0]
  requireLocal(!remote_host&&!remote_model&&Number.isSafeInteger(size)&&size>0)
  requireLocal(typeof digest==='string'&&/^[a-f0-9]{64}$/.test(digest)&&(!previous||digest===previous))
  const meta=await local(port,'/api/show',{model},signal)
  requireLocal(meta.capabilities===undefined||
    (Array.isArray(meta.capabilities)&&meta.capabilities.includes('completion')))
  return digest
}

// Each approval pins the operator's installed tag. Every request gets a new
// executor and abort signal. The raw answer never becomes a remote instruction.
export async function localClassifier(port=11434){
  requireLocal(Number.isInteger(port)&&port>=1024&&port<=65535)
  const pin=await installed(port,new AbortController().signal)
  let attempts=0,completed=0
  function factory(active){
    const controller=new AbortController()
    const {signal}=controller
    let task,used=false
    return {
      async execute(ctx,bus){
        const input=ctx.userMessage.parts[0].content.value
        requireLocal(!used&&tickets.includes(input))
        used=true
        task=ctx.taskId
        await installed(port,signal,pin)
        requireLocal(await active()===true&&!signal.aborted)
        attempts++
        const result=await local(port,'/api/generate',{
          model,stream:false,think:false,keep_alive:'1m',
          prompt:'Classify this ticket as billing, delivery or account. Reply with one label only.\n'+input,
          options:{num_ctx:1024,num_predict:12,temperature:0}
        },signal)
        requireLocal(result.done===true&&result.model===model&&typeof result.response==='string')
        requireLocal(Number.isInteger(result.eval_count)&&result.eval_count>0&&result.eval_count<=12)
        const label=result.response.trim()
        requireLocal(labels.includes(label)&&!signal.aborted)
        completed++
        bus.publish(answerMessage(ctx,label))
      },
      async cancelTask(id){if(id===task)controller.abort()}
    }
  }
  return {factory,allow:input=>tickets.includes(input),release:(input,label)=>tickets.includes(input)&&labels.includes(label),
    counts:()=>({generationAttempts:attempts,validLabels:completed})}
}

export async function main(args){
  const [command,max,seconds]=args
  const doctor=command==='doctor'&&args.length===1
  requireLocal(doctor||command==='listen'&&args.length===3&&/^[123]$/.test(max)&&
    /^[1-9][0-9]{0,3}$/.test(seconds)&&Number(seconds)<=3600)
  const tool=await localClassifier()
  if(doctor)return {model,metadataChecked:true,...tool.counts(),desktopOpened:false}
  const report=await serveExecutorSession(tool.factory,{
    allow:tool.allow,release:tool.release,maxJobs:Number(max),seconds:Number(seconds),budget:110
  })
  return {...report,...tool.counts(),acceptedByCustomer:null}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{console.log(JSON.stringify(await main(process.argv.slice(2))))}
  catch{
    console.error('Stopped. Check Ollama, the original grant and the request. No automatic retry.')
    process.exitCode=1
  }
}
