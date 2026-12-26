// Compare two local application-boundary logs. No sockets, keys or packet capture.
import {createHash,createPublicKey,verify} from 'node:crypto'
import {openSync,closeSync,fstatSync,readSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual as same} from 'node:util'

export const sha=b=>createHash('sha256').update(b).digest('hex')
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
function requireValue(ok){ if(!ok)throw Error('invalid evidence') }
function fields(o,names){
  requireValue(o&&typeof o==='object'&&!Array.isArray(o)&&same(Object.keys(o).sort(),names.split(' ').sort()))
}
function decode(s,max){
  requireValue(typeof s==='string'&&s.length>0&&s.length<=Math.ceil(max*4/3)&&/^[a-zA-Z0-9_-]+$/.test(s))
  const b=Buffer.from(s,'base64url')
  requireValue(b.length>0&&b.length<=max&&b.toString('base64url')===s)
  return b
}
function parse(bytes){
  // This profile has plain ASCII fields. Reject duplicate members, escaped
  // aliases and alternate number spellings. Preserve input bytes separately.
  const s=utf8.decode(bytes),v=JSON.parse(s)
  let normalized='',quoted=false,escape=false
  for(const c of s){
    if(quoted||!' \t\n\r'.includes(c))normalized+=c
    if(escape)escape=false
    else if(quoted&&c==='\\')escape=true
    else if(c==='"')quoted=!quoted
  }
  requireValue(JSON.stringify(v)===normalized)
  return v
}
const token=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(x)
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x)
const opposite=side=>side==='left'?'right':'left'
function validatePlan(p){
  fields(p,'format run path gateway left right requests')
  requireValue(p.format==='agent-link/data-plan/1'&&token(p.run)&&p.run!=='al-ipvx-20261226-01')
  requireValue(['offline-fixture','isolated-ipvx'].includes(p.path))
  requireValue(['none','left','right','both'].includes(p.gateway))
  requireValue(p.path!=='offline-fixture'||p.gateway==='none')
  for(const role of [p.left,p.right]){
    fields(role,'id publicKey')
    requireValue(token(role.id)&&decode(role.publicKey,32).length===32)
    // The completed HTTPS round is closed. Do not import its pinned keys.
    requireValue(!['rua4nGvobH7da6ggyBRnkAF26mTlAT7G5Q35HqmCfwg',
                   'DYK9Rxxi2ZXMGWcksXO62vhjBfej26Qs907kJW1JHx8'].includes(role.publicKey))
  }
  requireValue(p.left.id!==p.right.id&&p.left.publicKey!==p.right.publicKey)
  requireValue(Array.isArray(p.requests)&&[1,2].includes(p.requests.length))
  const ids=new Set(),sides=new Set()
  for(const r of p.requests){
    fields(r,'id from')
    requireValue(uuid(r.id)&&['left','right'].includes(r.from))
    ids.add(r.id.toLowerCase())
    sides.add(r.from)
  }
  requireValue(ids.size===p.requests.length&&sides.size===ids.size)
}

function authenticate(payload,plan,req,kind){
  try{
    const msg=parse(payload)
    const isReply=kind==='receipt'
    const sender=plan[req.from],recipient=plan[opposite(req.from)]
    const from=isReply?recipient:sender
    const base=[plan.run,req.id,sender.id,recipient.id]
    const question=['receipt_probe',...base]
    const digest=sha(JSON.stringify(question))
    const transcript=isReply?['receipt',...base,digest]:question
    const signature=msg[isReply?'result':'params'].message.parts[0].data.signature
    const data={action:transcript[0],runId:plan.run,requestId:req.id,sender:sender.id,
      recipient:recipient.id,...(isReply?{digest}:{}),signature}
    const message={role:isReply?'ROLE_AGENT':'ROLE_USER',messageId:(isReply?'receipt-':'')+req.id,parts:[{data}]}
    const expected={jsonrpc:'2.0',id:req.id,...(isReply?{result:{message}}:{method:'SendMessage',params:{message}})}
    requireValue(same(msg,expected))
    const key=createPublicKey({format:'jwk',key:{kty:'OKP',crv:'Ed25519',x:from.publicKey}})
    const sig=decode(signature,64)
    return sig.length===64&&verify(null,Buffer.from(JSON.stringify(transcript)),key,sig)
  }catch{return false}
}
function observations(log,plan,side){
  fields(log,'format run side complete events')
  requireValue(log.format==='agent-link/data-log/1'&&log.run===plan.run&&log.side===side)
  requireValue(typeof log.complete==='boolean'&&Array.isArray(log.events)&&log.events.length<=16)
  return log.events.map((event,index)=>{
    fields(event,'id kind edge bytes')
    const req=plan.requests.find(r=>r.id===event.id)
    requireValue(req&&['request','receipt'].includes(event.kind))
    const outgoing=(req.from===side)===(event.kind==='request')
    requireValue(event.edge===(outgoing?'send':'deliver'))
    const bytes=decode(event.bytes,4096)
    return {index,id:req.id,kind:event.kind,edge:event.edge,bytes,auth:authenticate(bytes,plan,req,event.kind)}
  })
}

// Log coverage and the declared path are observations, independent of the two
// application signatures. Report missing data separately from observed failures.
export function compare(planBytes,leftBytes,rightBytes,expectedPlanHash){
  requireValue([planBytes,leftBytes,rightBytes].every(b=>Buffer.isBuffer(b)&&b.length>0&&b.length<=131072))
  const planHash=sha(planBytes)
  requireValue(planHash===expectedPlanHash)
  const plan=parse(planBytes)
  validatePlan(plan)
  const left=parse(leftBytes),right=parse(rightBytes)
  const sides={left:observations(left,plan,'left'),right:observations(right,plan,'right')}
  const complete=left.complete&&right.complete
  const checks=[]
  let failed=false
  for(const request of plan.requests){
    const id=request.id
    const ordered={}
    for(const [name,log] of Object.entries(sides)){
      const seq=log.filter(row=>row.id===id)
      const a=seq.filter(row=>row.kind==='request')
      const b=seq.filter(row=>row.kind==='receipt')
      ordered[name]=a.length===1&&b.length===1?a[0].index<b[0].index:null
      if(ordered[name]===false)failed=true
    }
    for(const kind of ['request','receipt']){
      const from=kind==='request'?request.from:opposite(request.from)
      const selected=side=>sides[side].filter(x=>x.id===id&&x.kind===kind)
      const sent=selected(from),delivered=selected(opposite(from))
      const entries=[...sent,...delivered]
      const bytesMatch=sent.length&&delivered.length?entries.every(e=>e.bytes.equals(sent[0].bytes)):null
      const valid=entries.some(e=>!e.auth)?false:bytesMatch===null?null:true
      const duplicate=sent.length>1||delivered.length>1
      const missing=(sent.length===0&&(from==='left'?left:right).complete)||
        (delivered.length===0&&(from==='left'?right:left).complete)
      const observedOnce=duplicate||missing?false:complete?true:null
      if(valid===false||bytesMatch===false||observedOnce===false)failed=true
      checks.push({id,kind,from,sends:sent.length,deliveries:delivered.length,observedOnce,
        bytesMatch,applicationVerified:valid,sha256:{send:sent.map(e=>sha(e.bytes)),deliver:delivered.map(e=>sha(e.bytes))},
        ...(kind==='receipt'?{requestBeforeReceipt:ordered}:{})})
    }
  }
  return {run:plan.run,planHash,pathAsReported:plan.path,httpsGatewayAsReported:plan.gateway,
    networkReceipts:'not-evaluated',coverage:{left:left.complete,right:right.complete},
    verdict:failed?'mismatch':complete?'match':'incomplete',checks}
}

function read(path){
  const fd=openSync(path,'r')
  try{
    const info=fstatSync(fd)
    requireValue(info.isFile()&&info.size>0&&info.size<=131072)
    const b=Buffer.alloc(info.size)
    requireValue(readSync(fd,b)===info.size)
    return b
  }finally{closeSync(fd)}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    let [pin,plan,left,right,...rest]=process.argv.slice(2)
    if(pin==='--example'&&process.argv.length===3){
      pin='75d461bdde8b823bd8a71e488504b40140fa56d32c68d9a1532e6a2a1b471e09'
      ;[plan,left,right]=['plan','left','right'].map(name=>new URL('./example/'+name+'.json',import.meta.url))
    }
    requireValue(!rest.length&&/^[0-9a-f]{64}$/.test(pin)&&plan&&left&&right)
    const result=compare(read(plan),read(left),read(right),pin)
    console.log(JSON.stringify(result,null,2))
    process.exitCode={match:0,mismatch:1,incomplete:2}[result.verdict]
  } catch {
    console.error('Cannot verify evidence. Use --example or a checked plan SHA-256 followed by plan.json left.json right.json.')
    process.exitCode=1
  }
}
