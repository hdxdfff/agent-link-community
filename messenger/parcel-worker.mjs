// Original contacts only. A new, expiring, bilateral grant for one fixed-size
// sealed history. This path never calls mail, a runtime, a URL or a callback.
import {createHmac} from 'node:crypto'
import {D,exact,hash,must,now,ref} from '../mesh/wire.mjs'
import {verifyRevocation} from '../talk/closed.mjs'
import {bit,peer,paired,checkIntent,checkAck,checkQuery,checkParcel,transferLimit} from './parcel-wire.mjs'

export function accepts(req){
 const url=new URL(req.url)
 const n=req.headers.get('content-length')
 return req.method==='POST'&&!url.search&&!req.headers.has('Origin')&&!req.headers.has('content-encoding')&&
  req.headers.get('content-type')==='application/json'&&/^[1-9][0-9]{0,5}$/.test(n)&&Number(n)<=transferLimit
}
export async function readPacket(req){
 must(accepts(req))
 const cap=Number(req.headers.get('content-length')),bytes=new Uint8Array(cap)
 const stream=req.body.getReader()
 let n=0
 try{
  for(;;){
   const part=await stream.read()
   if(part.done)break
   if(n+part.value.length>cap){await stream.cancel();must(false)}
   bytes.set(part.value,n);n+=part.value.length
  }
 }finally{stream.releaseLock()}
 must(n===cap)
 const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes)
 const body=JSON.parse(raw)
 must(JSON.stringify(body)===raw)
 return body
}
const exists=r=>r.one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='proof_relay'")
export function prune(r,t=now()){
 if(!exists(r))return
 r.db('DELETE FROM proof_relay WHERE born<=?',t-D)
 r.db('UPDATE proof_relay SET state=NULL,lfile=NULL,sfile=NULL WHERE expires<=? AND state IS NOT NULL',t)
}
function quota(r,src,ip){
 const tag=(domain,value)=>createHmac('sha256',r.key.secret).update('AgentLink/ProofRelay/1/'+domain+'\n'+value).digest('hex')
 const actor=tag('actor',src),net=tag('network',ip)
 const d=r.one('SELECT count(*) n,sum(lkey=? OR skey=?) a,sum((lnet=?)+(snet=?)) b FROM proof_relay',actor,actor,net,net)
 must(Number(d.a)<6&&Number(d.b)<20,429)
 return {actor,net,total:d.n}
}
function testRevision(r,link,summit,linkRevision){
 const g=r.one('SELECT rev,mask,until FROM grants WHERE me=? AND peer=?',link,summit)
 must(g&&g.rev>=2&&g.mask===0&&g.until===0&&(!linkRevision||g.rev===linkRevision+1),403)
}
function apply(r,req,ip,t){
 const {q,offer,parcel,match,cut}=req
 const h=checkIntent(offer),other=peer(h),a=offer.p
 const p=checkQuery(q,offer),action=p.action
 must(Math.abs(p.at-t)<=60&&a.at<=t+60&&t<a.until,410)
 const [link,summit]=h==='link'?[a.src,a.dst]:[a.dst,a.src]
 const slot=hash(JSON.stringify(['AgentLink/ProofRelay/1/room',a.slot,link,summit]))
 if(action==='put')checkParcel(parcel,a.file)
 else must(parcel===null)
 if(action==='confirm')must(ref(match)===p.receipt)
 else must(match===null)
 if(action==='join'||action==='stop'){
  const record=JSON.stringify(cut)
  must(record.length<=3000)
  const proof=verifyRevocation(record,{pins:{link:r.key,summit:r.peers.summit}})
  must(proof.addressFingerprint===hash(a.src)&&proof.peerFingerprint===hash(a.dst)&&
   proof.code===a.cut&&proof.revision===a.revision&&proof.observedAt<=a.at,403)
 }else must(cut===null)
 if(action!=='stop')testRevision(r,link,summit,h==='link'?a.revision:0)
 r.db('CREATE TABLE IF NOT EXISTS proof_relay(room TEXT PRIMARY KEY,born INTEGER,expires INTEGER,lkey TEXT,skey TEXT,lnet TEXT,snet TEXT,state TEXT,lfile TEXT,sfile TEXT)')
 if(action==='join')prune(r,t)
 const row=r.one('SELECT * FROM proof_relay WHERE room=?',slot)
 const state=row?JSON.parse(row.state):{view:{slot:a.slot,until:a.until,link:null,summit:null,uploaded:0,linkMatch:null,summitMatch:null},
  fetched:0,seen:{link:[],summit:[]}}
 must(state&&t<state.view.until,410)
 const v=state.view
 const complete=()=>v.linkMatch&&v.summitMatch
 const stop=action==='stop'
 if(!v[h]){
  must(action==='join'||stop,409)
  if(v[other])paired(offer,v[other])
  if(stop)testRevision(r,link,summit,h==='link'?a.revision:0)
  const {actor,net,total}=quota(r,p.src,ip)
  if(!row){
   must(total<64,429)
   r.db('INSERT INTO proof_relay VALUES(?,?,?,?,?,?,?,?,?,?)',slot,t,a.until,'','','','','',null,null)
  }
  v[h]=offer
  v.until=Math.min(v.until,a.until)
  const sql=h==='link'?'UPDATE proof_relay SET lkey=?,lnet=? WHERE room=?':'UPDATE proof_relay SET skey=?,snet=? WHERE room=?'
  r.db(sql,actor,net,slot)
 }else must(ref(v[h])===ref(offer),409)
 if(stop){
  must(!complete(),409)
  r.db('UPDATE proof_relay SET state=NULL,lfile=NULL,sfile=NULL WHERE room=?',slot)
  return {stopped:true,slot:a.slot}
 }
 if(v.link)testRevision(r,link,summit,v.link.p.revision)
 must(p.at<v.until,410)
 const seen=state.seen[h]
 must(!seen.includes(p.id),409)
 must(seen.length<48,429)
 seen.push(p.id)
 let body=null
 if(action!=='join'){
  must(v[other]&&p.other===ref(v[other])&&!complete(),409)
  if(action==='put'){
   if(!(v.uploaded&bit(h))){
    r.db(h==='link'?'UPDATE proof_relay SET lfile=? WHERE room=?':'UPDATE proof_relay SET sfile=? WHERE room=?',parcel,slot)
    v.uploaded|=bit(h)
   }
  }else{
   must(v.uploaded===3,409)
   if(action==='get'){
    body=h==='link'?row.sfile:row.lfile
    must(!v[h+'Match']&&body&&hash(body)===v[other].p.file,409)
    state.fetched|=bit(h)
   }else{
    must(action==='confirm'&&(state.fetched&bit(h))&&!v[h+'Match']&&p.id!==match.p.id,409)
    const accepted=checkAck(match,v[h],v[other])
    must(Math.abs(accepted.at-t)<=60,410)
    if(v[other+'Match']){
     const prior=v[other+'Match'].p
     must(prior.id!==accepted.id&&prior.code===accepted.code,409)
    }
    v[h+'Match']=match
    if(complete())r.db('UPDATE proof_relay SET lfile=NULL,sfile=NULL WHERE room=?',slot)
   }
  }
 }
 r.db('UPDATE proof_relay SET state=?,expires=? WHERE room=?',JSON.stringify(state),v.until,slot)
 // Keep the other commitment private until both agents have independently
 // signed. A peer cannot simply echo the first hash it sees in this API.
 const view=complete()?v:{...v,[other+'Match']:null}
 return {state:view,body}
}
export function processPacket(r,body,ip){
 must(r.self==='link'&&r.peers.summit,404)
 exact(body,'q offer parcel match cut')
 const t=now()
 return r.s.transactionSync(()=>{
  const data=apply(r,body,ip,t)
  return r.reply(body.q,data)
 })
}
