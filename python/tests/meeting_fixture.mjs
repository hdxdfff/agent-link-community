// Child process for Python interoperability. Fresh disposable Node keys, no listener.
import {createInterface} from 'node:readline'
import {world} from '../../joint/fixture.mjs'
import {proof,stamp,now,id,ref} from '../../mesh/wire.mjs'
import gateway from '../../messenger/worker.mjs'
import pins from '../../messenger/pins.json' with {type:'json'}
const cleanup=[]
const w=world({mock:{timers:{enable(){},tick(){}}},after:f=>cleanup.push(f)},{cardHomes:true})
const out=x=>process.stdout.write(JSON.stringify(x)+'\n')
out(w.pins)
for await(const line of createInterface({input:process.stdin})){
 const {base,path,body,op}=JSON.parse(line)
 if(op==='independent-clock'){
  // The two test homes otherwise share every UTC adjustment with the client.
  // Keep their normal timestamps ordered. The explicit fault below still
  // exercises a validly signed review at a regressed local home.
  const wall=Date.now
  let last=wall()
  Date.now=()=>last=Math.max(last,wall())
  out(true);continue
 }
 if(op==='restart'){w.start();out(true);continue}
 if(op==='count'){
  out({outbound:w.sent.length,model:w.providers.length,
       grants:Object.values(w.nodes).map(n=>n.one('SELECT count(*) n FROM grants').n),
       mail:Object.values(w.nodes).map(n=>n.one('SELECT count(*) n FROM mail').n)})
  continue
 }
 const name=Object.keys(w.pins).find(h=>base===w.pins[h].url)
 const relay=w.nodes[name]
 const env={SELF:name,LIMIT:{limit:async()=>({success:true})},
  MESH:{idFromName:n=>n,get:()=>relay}}
 const request=new Request(pins[name].url+path,{method:'POST',body,
  headers:{'content-type':'application/json','content-length':String(Buffer.byteLength(body))}})
 if(op==='before-confirm'){
  const p=JSON.parse(body).p
  if(path!=='/v1/cmd'||p.kind!=='talk.review'||!p.target||!p.reply)throw Error('unexpected query')
  const owner=w.nodes[name==='link'?'summit':'link']
  const row=owner.one('SELECT opens FROM later_bookings WHERE booking=?',p.booking)
  const read=relay.one("SELECT state FROM mail WHERE id=? AND dir='in'",p.reply)
  if(read?.state!=='read'||!row?.opens)throw Error('expected existing confirmed answer')
  const actual=Date.now
  Date.now=()=>row.opens*1000-1
  try{
   const result=await relay.fetch(request)
   out({status:result.status,data:await result.json()})
  }finally{Date.now=actual}
  continue
 }
 const r=path==='/v1/cmd'?await relay.fetch(request):await gateway.fetch(request,env)
 let data=await r.json()
 if(op&&r.ok){
  const q=path==='/v1/parcel'?JSON.parse(body).q:JSON.parse(body),result=proof(data,w.pins[name].key,'proof',q)
  if(op==='replace-cipher'){
   result.body=result.body.replace('body','fody')
   data=relay.reply(q,result)
  }else if(op==='tamper-ack'){
   result.state.linkMatch.p.code='1'.repeat(64)
   data=relay.reply(q,result)
  }else if(op==='wrong-key')data=w.nodes[name==='link'?'summit':'link'].reply(q,result)
  else if(op==='wrong-id')data=relay.reply({p:{...q.p,id:id()}},result)
  else if(op==='erase-join')data=relay.reply(q,{...result,join:null,guest:null,host:null})
  else if(op==='erase-guest')data=relay.reply(q,{...result,guest:null})
  else if(op==='alter-offer'){
   result.offer.p.id=id()
   data=relay.reply(q,result)
  }else if(op==='extras')data=relay.reply(q,{...result,grant:1})
  else if(op==='join-splice'){
   result.join.p.room=id()+id()
   data=relay.reply(q,result)
  }else if(op==='stale')data=stamp(relay.key,'proof',{for:ref(q),body:data.p.body,at:now()-90})
  else throw Error('Unknown test command')
 }
 out({status:r.status,data})
}
for(const run of cleanup)run()
