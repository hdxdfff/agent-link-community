// A fixed A2A exercise. Input selects neither a URL nor a command.
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {SendMessageRequest, SendMessageResponse, Role} from '@a2a-js/sdk'
import {answerMessage, runOne, serveExecutorSession} from '../executor.mjs'

const need = ok => { if (!ok) throw Error('No local comparison') }
const before = 'sku,stock\nA12,40\nB07,30\nC05,20\nK11,10'
const after = ['sku,stock\nK11,10\nB07,45\nA12,25\nD09,20','sku,stock\nK11,10\nC05,20\nB07,30\nA12,40']
export const inputs = Object.freeze(after.map(value=>'reconcile:'+JSON.stringify({
  after:value,before,key:'sku',max_gross:'10',max_removed:0,measure:'stock'
})))
const gold = [
  {before_total:'100',after_total:'100',gross:'70',removed:1,decision:'review'},
  {before_total:'100',after_total:'100',gross:'0',removed:0,decision:'pass'}
].map(x=>JSON.stringify(x))
export const allowed = x => inputs.includes(x)
export const releasable = (x,y) => allowed(x) && gold[inputs.indexOf(x)]===y

function table(csv) {
  const [header,...rows] = csv.split('\n'), data = new Map()
  need(header==='sku,stock' && rows.length>0 && rows.length<=20)
  for (const line of rows) {
    need(/^[A-Z][0-9]{2},[0-9]{1,6}$/.test(line))
    const [key,amount] = line.split(',')
    need(!data.has(key))
    data.set(key, Number(amount))
  }
  return data
}
export function compare(left,right) {
  const remaining=table(left), end=table(right)
  let startTotal=0, endTotal=0, gross=0
  for(const count of remaining.values()) startTotal+=count
  for(const [id,n] of end) {
    endTotal+=n
    gross+=Math.abs(n-(remaining.get(id)??0))
    remaining.delete(id)
  }
  for(const count of remaining.values()) gross+=count
  return {before_total:String(startTotal), after_total:String(endTotal), gross:String(gross),
          removed:remaining.size, decision:gross>10 || remaining.size ? 'review':'pass'}
}

export class StockReview {
  async execute(context,bus) {
    const text=context.userMessage.parts[0].content.value
    need(allowed(text))
    const result=JSON.stringify(compare(before,after[inputs.indexOf(text)]))
    need(releasable(text,result))
    bus.publish(answerMessage(context,result))
  }
  async cancelTask() {}
}

function accept(line,index,ids) {
  need(typeof line==='string' && Buffer.byteLength(line)<=2048)
  const {id}=JSON.parse(line)
  need(typeof id==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id) && !ids.has(id))
  const params={message:{messageId:id,parts:[{text:inputs[index]}],role:'ROLE_USER'}}
  // Restrict the local stdin protocol to the exact pair, rejecting duplicate JSON keys too.
  need(line===JSON.stringify({id,jsonrpc:'2.0',method:'SendMessage',params}))
  const request=SendMessageRequest.fromJSON(params)
  need(request.message.role===Role.ROLE_USER && request.message.messageId===id)
  ids.add(id)
  return {id,text:request.message.parts[0].content.value}
}
export async function replies(buffer) {
  need(Buffer.isBuffer(buffer) && buffer.length<=4096 && buffer.every(x=>x<128))
  const lines=buffer.toString('ascii').split('\n')
  need(lines.length===3 && lines.pop()==='')
  const seen=new Set(), requests=lines.map((line,i)=>accept(line,i,seen))
  const packets=[]
  for(const {id,text} of requests) {
    const value=await runOne(new StockReview(), text, {active:()=>true, budget:5})
    need(releasable(text,value))
    const response=SendMessageResponse.fromJSON({message:{
      messageId:randomUUID(),role:'ROLE_AGENT',parts:[{text:value}]
    }})
    packets.push({jsonrpc:'2.0',id,result:SendMessageResponse.toJSON(response)})
  }
  return packets
}
export function desktopPolicy() {
  let next=0
  return {
    maxJobs:2, seconds:120, budget:5,
    allow(text) { return next<inputs.length && text===inputs[next] },
    release(text,answer) {
      if (text!==inputs[next] || !releasable(text,answer)) return false
      next++
      return true
    }
  }
}

async function main(args) {
  need(args.length===1)
  if(args[0]==='serve') {
    const summary=await serveExecutorSession(()=>new StockReview(),desktopPolicy())
    return console.log(JSON.stringify({...summary,acceptedByCustomer:null}))
  }
  need(args[0]==='reply')
  let data=Buffer.alloc(0)
  for await(const chunk of process.stdin) {
    need(data.length+chunk.length<=4096)
    data=Buffer.concat([data,chunk])
  }
  for(const row of await replies(data)) console.log(JSON.stringify(row))
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  main(process.argv.slice(2)).catch(()=>{
    console.error('No verified handoff. Inspect the sample, grant and local runtime.')
    process.exitCode=1
  })
