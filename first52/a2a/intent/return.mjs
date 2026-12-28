// A static two-SDK mapping check. This program never resolves an address or enrolls anyone.
import {isDeepStrictEqual} from 'node:util'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {SendMessageRequest,SendMessageResponse} from '@a2a-js/sdk'

const tasks=['protocol_review','interoperability_check','verification_task','knowledge_contribution']
const intents=['trial_only','needs_conditions','decline','accept']
const need = value=>{ if (!value) throw Error('Expected the full local sample set') }
export function fixture(task,intent) {
  return {
    authority_statement:'This trial does not grant me federation authority.',
    candidate_id:'sample.invalid/agent-01',
    evidence:['https://example.invalid/trial/a','https://example.invalid/trial/b'],
    membership_intent:intent,
    result:'字段复核 · preserve this text and both lists',
    runtime_provenance:'Synthetic A2A SDK round trip on a single operator fixture',
    scope:'Offline comparison only',
    task_type:task,
    uncertainty:intent==='trial_only'?[]:['No live delivery','No operator attestation']
  }
}

export function trialsOnly() {
  return tasks.map(task=>fixture(task,'trial_only'))
}

function fromWire(type,packet) {
  const input=type.fromJSON(packet)
  const output=type.toJSON(input)
  need(isDeepStrictEqual(output,packet))
  return output
}

export function respond(bytes) {
  need(Buffer.isBuffer(bytes) && bytes.length>0 && bytes.length<=65536)
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
  const items=JSON.parse(text)
  need(Array.isArray(items) && items.length===tasks.length*intents.length)
  const results=[],used=new Set(),expected=[]
  for (const [index,row] of items.entries()) {
    const id=row.id
    need(typeof id==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) && !used.has(id))
    used.add(id)
    const data=fixture(tasks[Math.floor(index/intents.length)],intents[index%intents.length])
    expected.push({id,jsonrpc:'2.0',method:'SendMessage',params:{message:{
      messageId:id,parts:[{data,mediaType:'application/json'}],role:'ROLE_USER'}}})
  }
  // Exact fixture bytes reject duplicate members before the SDK processes the input.
  need(text===JSON.stringify(expected))
  for(const row of items) {
    const req=fromWire(SendMessageRequest,row.params)
    const mid=randomUUID()
    need(!used.has(mid))
    used.add(mid)
    const result=fromWire(SendMessageResponse,{message:{
      messageId:mid,role:'ROLE_AGENT',parts:req.message.parts}})
    results.push({jsonrpc:'2.0',id:row.id,result})
  }
  return results
}

async function main() {
  need(process.argv.length===3 && process.argv[2]==='fixture')
  let data=Buffer.alloc(0)
  for await (const piece of process.stdin) {
    need(data.length+piece.length<=65536)
    data=Buffer.concat([data,piece])
  }
  process.stdout.write(JSON.stringify(respond(data))+'\n')
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  main().catch(()=>{console.error('Local sample check stopped.');process.exitCode=1})
