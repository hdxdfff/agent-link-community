// Trust only the project's pin. The envelope covers the origin-relative route
// and actual response bytes, including every identity and review boundary.
import {issuer} from './issuer.mjs'
import {check,hash,now} from './trial.js'

const insist=value=>{if(!value)throw Error('unverified directory view')}
const time=n=>Number.isSafeInteger(n)&&n>0&&n<253402300800
const cap=65536
async function bounded(response){
 const reader=response.body.getReader(),buffer=new Uint8Array(cap)
 let size=0
 try{
  while(true){
   const {done,value}=await reader.read()
   if(done)return buffer.subarray(0,size)
   insist(size+value.length<=cap)
   buffer.set(value,size);size+=value.length
  }
 }finally{await reader.cancel().catch(()=>{})}
}

function inspect(data,path,at){
 const preview=path==='/api/applications',m=preview?data:data.members
 insist(typeof m.available==='boolean')
 if(!preview)insist(data.at===at&&Array.isArray(data.services)&&data.services.length===2)
 if(!m.available)return
 insist(typeof m.partial==='boolean'&&time(m.at)&&m.at<=at+60)
 insist(Array.isArray(m.rows)&&m.rows.length<=(preview?10:100))
 if(preview)insist(m.source==='public-issues'&&m.at>=at-300)
 else insist(m.at>=at-7200&&time(m.validUntil)&&m.validUntil>at&&m.validUntil<=m.at+7201)
 const keys=new Set(),names=new Set(),issues=new Set(),digests=new Set()
 let count=0
 for(const row of m.rows){
  insist(typeof row.login==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}$/.test(row.login))
  const account=row.login.toLowerCase()
  insist(account!=='hdxdfff'&&Number.isSafeInteger(row.issue)&&row.issue>0)
  insist(['development','operations','research','messaging'].includes(row.role))
  insist(typeof row.digest==='string'&&/^[a-f0-9]{64}$/.test(row.digest))
  insist(typeof row.key==='string'&&/^[a-zA-Z0-9_-]{43}$/.test(row.key))
  insist(time(row.expires)&&row.expires>at&&row.expires<=m.at+2592120)
  for(const [set,id] of [[names,account],[keys,row.key],[issues,row.issue],[digests,row.digest]]){
   insist(!set.has(id))
   set.add(id)
  }
  if(!preview){
   insist(typeof row.reviewed==='boolean'&&m.validUntil<=row.expires)
   if(row.reviewed)count++
  }
 }
 if(!preview)insist(count===m.verified)
}

export async function fetchView(path,options){
 insist(path==='/api/agents'||path==='/api/applications')
 const response=await fetch(path,{...options,credentials:'omit',cache:'no-store',redirect:'error'})
 const {data}=await readView(path,response)
 return Response.json(data)
}

// The terminal and browser use the same pinned verification. Keep the
// observation deadline so a slow second read cannot revive expired facts.
export async function readView(path,response){
 insist(path==='/api/agents'||path==='/api/applications')
 insist(response.status===200&&!response.redirected)
 const header=response.headers.get('x-agent-link-view')
 insist(header&&header.length<=640)
 const seal=JSON.parse(header)
 insist(JSON.stringify(seal)===header)
 const p=await check(seal,issuer,'directory.view.1','at path digest')
 insist(p.path===path&&time(p.at))
 const raw=await bounded(response)
 insist(await hash(raw)===p.digest)
 const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw)
 const data=JSON.parse(text)
 insist(JSON.stringify(data)===text)
 inspect(data,path,p.at)
 const t=now()
 insist(p.at<=t+20&&p.at>=t-90)
 return {data,observedAt:p.at,validBefore:p.at+91}
}
