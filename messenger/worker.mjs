import {accepts as parcelRequest,readPacket,processPacket,prune as pruneParcels} from './parcel-worker.mjs'
import {profile as parcelProfile} from './parcel-wire.mjs'
import {summitPage} from './summit/site.mjs'
import {webParcel} from './web-parcel.mjs'
import {browserMeet} from './web-meet.mjs'
import {meet,meetProfile,meetRequest,pruneMeet} from './meet.mjs'
import {observeRead,readback,readbackProfile,
        observeChecksumRead,checksumReadback,checksumReadbackProfile} from './readback.mjs'
import {observeExchange,witnessExchange,exchangeReceiptProfile} from './exchange-receipt.mjs'
import {checkedTextStart} from './text-window.mjs'
import {checkedRead,checkedProfile} from './checked.mjs'
import {review,reviewProfile,witness} from '../talk/review-worker.mjs'
import {arrived,changedGrant,expireListeners,listenProfile,nativeRequest,openListener} from './listen.mjs'
import {capacity as capacity50} from '../talk/capacity-worker.mjs'
import {PublicCheck} from '../quick/worker.mjs'
import {limits as checkProfile} from '../quick/protocol.mjs'
import projectPins from './pins.json' with {type:'json'}
import {History,historyProfile} from '../history/worker.mjs'
import {Screens} from '../reader/worker.mjs'
import {profile as readerProfile} from '../reader/schema.mjs'
import {actions as laterActions,laterProfile} from '../assistant/later-protocol.mjs'
import {ReplySlots} from '../assistant/slots.mjs'
import {Resident,services} from '../resident/resident.mjs'
import base,{Relay as Base,json} from '../mesh/worker.mjs'
import {now,stamp,check,hex,id,address,home,must,ref,exact} from '../mesh/wire.mjs'
import {verifyClaim,validName,resolved} from './names.mjs'
import {createPublicKey,verify} from 'node:crypto'
import {Buffer} from 'node:buffer'
const central='https://agent-link-connect.agentlink-lab.workers.dev'
const connectKey='-utx0ol3ApDmz1QCVzwvqcHar5pyFxpdjA0PHa1pB0c'
async function directory(env,alias){
 const query='?id='+alias
 const response=await env.CONNECT.fetch(central+'/v1/directory'+query,{redirect:'manual'})
 must(response.ok,response.status)
 const {p,key,signature}=await response.json()
 must(key===connectKey&&p.op==='directory'&&p.query===query&&Math.abs(p.time-now())<110)
 const pub=createPublicKey({key:{kty:'OKP',crv:'Ed25519',x:key},format:'jwk'})
 must(verify(null,Buffer.from('agent-link-connect/2.2\n'+JSON.stringify(p,Object.keys(p).sort())),pub,Buffer.from(signature,'base64url')))
 const data=JSON.parse(p.data)
 must(data.handle===alias&&data.address)
 const [,sig,box]=data.address.split('.')
 return ['al38',env.SELF,sig,box].join(':')
}
export class Relay extends Base{
 constructor(ctx,env){
  super(ctx,env);this.ctx=ctx
  this.publicCheck=this.self==='summit'&&this.key.key===projectPins.summit.key&&
   this.peers.link?.key===projectPins.link.key&&this.peers.link?.url===projectPins.link.url?
   new PublicCheck(this,projectPins):null
  this.slots=new ReplySlots(this)
  this.history=new History(this)
  this.screens=new Screens(this)
  this.cloud=services(env).length?new Resident(this):null
  if(!this.cloud&&this.one("SELECT 1 FROM sqlite_master WHERE name='cl_jobs'"))new Resident(this)
  this.db('CREATE TABLE IF NOT EXISTS contact_pins(me TEXT,peer TEXT,rev INTEGER,until INTEGER,proof TEXT,PRIMARY KEY(me,peer))')
  this.db('CREATE INDEX IF NOT EXISTS expiring_pins ON contact_pins(until)')
  this.db('CREATE TABLE IF NOT EXISTS aliases(name TEXT PRIMARY KEY,addr TEXT UNIQUE)')
 }
 signal(src,event='sync'){
  for(const ws of this.ctx.getWebSockets?.()||[]){
   const a=ws.deserializeAttachment()
   if(a?.native===1)continue
   if(a?.until<=now())ws.close(4000,'renew')
   else if(a?.src===src)try{ws.send(event)}catch{}
  }
 }
 cross(peer,op,msg,version=0,claim=''){
  if(op==='put')claim=this.slots.link(msg)
  return super.cross(peer,op,msg,version,claim)
 }
 insert(msg,dir,local,remote,until){
  super.insert(msg,dir,local,remote,until)
  this.history.inserted(msg,dir,local,remote)
  if(dir==='in')arrived(this,msg.p,local)
 }
 beforePut(input){
  if(this.publicCheck&&['request','result'].includes(input.msg.p.type))this.publicCheck.beforePut(input.msg.p)
  if(input.q.p.claim)this.slots.accept(input)
 }
 hop(input){
  if(input?.q?.p?.kind==='hop'&&input.q.p.op==='exchange')return witnessExchange(this,input)
  if(input?.q?.p?.kind==='hop'&&input.q.p.op==='service.readback')return observeChecksumRead(this,input)
  if(input?.q?.p?.kind==='hop'&&input.q.p.op==='readback')return observeRead(this,input)
  if(input?.q?.p?.kind==='hop'&&input.q.p.op==='review')return witness(this,input)
  if(input?.q?.p?.kind==='later.probe')return this.slots.later.probe(input)
  if(input?.q?.p?.kind==='reader.probe')return this.screens.probe(input)
  if(input?.q?.p?.kind==='history.stop')return this.history.stop(input)
  if(input?.q?.p?.kind==='history.probe')return this.history.probe(input)
  const repeated=input?.q?.p?.op==='ack'&&typeof input?.msg?.p?.id==='string'&&
   this.one("SELECT 1 FROM mail WHERE id=? AND state='read' AND kind='result'",input.msg.p.id)
  const result=super.hop(input)
  if(input.q.p.op==='live'){
   const data=JSON.parse(result.p.body)
   // The original outgoing deadline already intersects both grants and packet TTL.
   const row=this.one("SELECT local,until FROM mail WHERE id=? AND dir='out'",data.id)
   return this.reply(input.q,{...data,grantRevision:row.local,expires:row.until})
  }
  if(input.q.p.op==='put')this.signal(input.msg.p.dst)
  if(input.q.p.op==='ack'&&!repeated)this.signal(input.msg.p.src)
  return result
 }
 async command(cmd){
  if(cmd?.p?.kind==='contact.exchange')return observeExchange(this,cmd)
  if(cmd?.p?.kind==='contact.service.readback')return checksumReadback(this,cmd)
  if(cmd?.p?.kind==='contact.readback')return readback(this,cmd)
  if(cmd?.p?.kind==='contact.inbox')return checkedRead(this,cmd)
  if(cmd?.p?.kind==='talk.review')return review(this,cmd)
  if(['history.set','history.page'].includes(cmd?.p?.kind))return this.history.command(cmd)
  if(cmd?.p?.kind==='agent.reserve'||laterActions.includes(cmd?.p?.kind))return this.slots.later.command(cmd)
  if(cmd?.p?.kind==='agent.capacity')return capacity50(this,this.slots.later,cmd)
  if(cmd?.p?.kind==='agent.receipt')return this.slots.receipt(cmd)
  if(cmd?.p?.kind==='agent.pending')return this.slots.pending(cmd)
  if(['agent.get','agent.take','agent.finish','agent.check','agent.stop'].includes(cmd?.p?.kind))return this.slots.command(cmd)
  if(cmd?.p?.kind==='contact.text')cmd=checkedTextStart(this,cmd)
  const result=await super.command(cmd)
  if(cmd.p.kind==='read')this.history.read(cmd)
  if(['cut','allow'].includes(cmd.p.kind)){
   const {src,dst}=cmd.p
   this.db('DELETE FROM contact_pins WHERE me=? AND peer=? AND rev!=COALESCE((SELECT rev FROM grants WHERE me=? AND peer=?),-1)',src,dst,src,dst)
   changedGrant(this,src,dst,JSON.parse(result.p.body).rev)
   this.slots.later.changed(src,dst)
   const notice=this.history.changed(src,dst)
   this.cloud?.changed(src,dst)
   if(this.ctx.waitUntil)this.ctx.waitUntil(notice)
   else await notice
  }
  if(['cut','allow','read','cancel','send'].includes(cmd.p.kind))this.signal(cmd.p.src)
  return result
 }
 async alias(alias){
  must(validName(alias))
  const addr=this.env.CONNECT?await directory(this.env,alias):this.one('SELECT addr FROM aliases WHERE name=?',alias)?.addr
  must(addr&&home(addr)===this.self,404)
  return stamp(this.key,'alias',{alias,name:this.self,at:now(),addr})
 }
 claim(q){
  must(!this.env.CONNECT,403)
  const p=verifyClaim(q,this.self)
  this.db('DELETE FROM cmds WHERE at<?',now()-180)
  must(!this.one('SELECT 1 FROM cmds WHERE id=?',p.id),409)
  this.db('INSERT INTO cmds VALUES(?,?,?,NULL)',p.id,now(),ref(q))
  const old=this.one('SELECT addr FROM aliases WHERE name=? OR addr=?',p.name,p.src)
  if(old)must(this.one('SELECT addr FROM aliases WHERE name=? AND addr=?',p.name,p.src),409)
  else {
   must(this.one('SELECT COUNT(*) n FROM aliases').n<2000,429)
   this.db('INSERT INTO aliases VALUES(?,?)',p.name,p.src)
  }
  return this.alias(p.name)
 }
 pin(packet){
  exact(packet,'q card')
  const {q,card}=packet
  const p=check(q,address(q.p.src)[2],'contact.pin','src dst at id rev tag')
  must(home(p.src)===this.self&&hex(p.id)&&Number.isSafeInteger(p.at)&&Math.abs(p.at-now())<90,403)
  const g=this.permit(p.src,p.dst,'text',p.rev)
  const target=this.peer(home(p.dst))
  const handle=card.p.alias+'@'+new URL(target.url).hostname
  must(resolved(card,handle,this.peers)===p.dst&&p.tag===ref(card),403)
  must(!this.one('SELECT 1 FROM cmds WHERE id=?',p.id),409)
  this.db('INSERT INTO cmds VALUES(?,?,?,NULL)',p.id,now(),ref(q))
  const old=this.one('SELECT * FROM contact_pins WHERE me=? AND peer=? AND rev=?',p.src,p.dst,p.rev)
  if(old)must(JSON.parse(old.proof).card.p.alias===card.p.alias,409)
  else this.db('INSERT OR REPLACE INTO contact_pins VALUES(?,?,?,?,?)',p.src,p.dst,g.rev,g.until,JSON.stringify({q,card}))
  this.signal(p.src)
  return this.reply(q,{rev:g.rev,tag:p.tag})
 }
 book(q){
  const p=check(q,address(q.p.src)[2],'book','id at src')
  must(home(p.src)===this.self&&hex(p.id)&&Number.isInteger(p.at)&&Math.abs(now()-p.at)<90)
  this.db('DELETE FROM cmds WHERE at<?',now()-180)
  must(!this.one('SELECT 1 FROM cmds WHERE id=?',p.id),409)
  this.db('INSERT INTO cmds VALUES(?,?,?,NULL)',p.id,now(),ref(q))
  const rows=this.db("SELECT peer,mask,until,rev,(SELECT proof FROM contact_pins c WHERE c.me=grants.me AND c.peer=grants.peer AND c.rev=grants.rev AND c.until=grants.until) AS contact,EXISTS(SELECT 1 FROM mail WHERE src=grants.peer AND dst=grants.me AND dir='in' AND state='delivered' AND mail.until>?) AS unread FROM grants WHERE me=? AND mask>0 AND until>? ORDER BY until DESC LIMIT 64",now(),p.src,now())
  if(this.cloud){
   const latest=this.db('SELECT j.peer,j.state FROM cl_jobs AS j JOIN grants AS g ON j.me=g.me AND j.peer=g.peer AND j.rev=g.rev WHERE j.me=? AND j.keep>? ORDER BY j.rowid DESC',p.src,now())
   for(const x of rows)x.cloud=latest.find(r=>r.peer===x.peer)?.state||''
  }
  this.history.book(p.src,rows)
  return this.reply(q,rows.filter(x=>Object.hasOwn(this.peers,home(x.peer))))
 }
 webSocketMessage(ws,msg){
  try{
   const a=ws.deserializeAttachment()
   must(a?.challenge&&a.until>=now()&&typeof msg==='string'&&msg.length<1100)
   const signed=JSON.parse(msg)
   if(signed?.p?.kind==='reader.subscribe'){
    ws.serializeAttachment(this.screens.subscribe(signed,a.challenge))
    ws.send('ready')
    return
   }
   const q=signed,p=check(q,address(q.p.src)[2],'subscribe','src at challenge')
   must(p.challenge===a.challenge&&home(p.src)===this.self&&Math.abs(p.at-now())<90)
   ws.serializeAttachment({src:p.src,until:now()+1500})
   ws.send('ready')
  }catch{ws.close(4003,'rejected')}
 }
 webSocketClose(ws){try{ws.close(1000,'bye')}catch{}}
 webSocketError(ws){try{ws.close(4000,'disconnect')}catch{}}
 async alarm(){
  pruneMeet(this)
  pruneParcels(this)
  expireListeners(this)
  this.history.prune()
  this.screens.prune()
  this.db('DELETE FROM contact_pins WHERE until<=?',now())
  this.slots.later.cleanup()
  this.publicCheck?.prune()
  this.db('DELETE FROM agent_replies WHERE created<?',now()-86580)
  try{await super.alarm()}finally{
   if(this.publicCheck)await this.publicCheck.planCleanup()
   if(this.cloud)await this.cloud.drain()
  }
 }
 async fetch(req){
  const url=new URL(req.url),path=url.pathname
  try{
   if(path==='/v1/parcel'){
    const packet=await readPacket(req)
    const reply=processPacket(this,packet,req.headers.get('CF-Connecting-IP')||'local')
    if(packet.q.p.action==='join')await this.arm(300000)
    return json(reply)
   }
   if(path==='/v1/meet'){
    must(meetRequest(req))
    const text=await req.text()
    must(text.length<=1100)
    const q=JSON.parse(text)
    must(JSON.stringify(q)===text)
    const reply=meet(this,q,req.headers.get('CF-Connecting-IP')||'local')
    if(q.p.kind==='meet.offer')await this.arm(300000)
    return json(reply)
   }
   if(path==='/v1/public-check'){
    must(this.publicCheck,404)
    if(req.method==='GET'){
     must(!req.headers.has('Origin')&&/^\?nonce=[0-9a-f]{32}$/.test(url.search))
     return json(this.publicCheck.readiness(url.search.slice(7),req.headers.get('CF-Connecting-IP')||'local'))
    }
    must(req.method==='POST'&&!url.search&&req.headers.get('content-type')==='application/json'&&!req.headers.has('Origin'),403)
    const s=await req.text()
    must(s.length<=2300,413)
    try{return json(await this.publicCheck.command(JSON.parse(s),req.headers.get('CF-Connecting-IP')||'local'))}
    finally{await this.publicCheck.planCleanup()}
   }
   if(path==='/v1/reader'){
    must(req.method==='POST'&&req.headers.get('content-type')==='application/json',400)
    must(!req.headers.has('Origin')||req.headers.get('Origin')===url.origin,403)
    const text=await req.text()
    must(text.length<=51000,413)
    const data=JSON.parse(text)
    if(data?.q?.p?.kind==='reader.offer'||data?.q?.p?.kind==='reader.give')await this.arm(120000)
    return json(await this.screens.command(data))
   }
   if(path==='/v1/cloud'||path==='/v1/cloud-hop'){
    must(this.cloud,404)
    const text=await req.text()
    must(text.length<=12000,413)
    const packet=JSON.parse(text)
    const result=path==='/v1/cloud-hop'?this.cloud.hop(packet):await this.cloud.command(packet)
    await this.cloud.schedule()
    return json(result)
   }
   if(path==='/v1/listen')return openListener(this,req)
   if(path==='/v1/signal'){
    must(req.headers.get('Upgrade')?.toLowerCase()==='websocket'&&req.headers.get('Origin')===url.origin&&this.ctx.getWebSockets().length<128,403)
    const [c,s]=Object.values(new WebSocketPair()),challenge=id()
    this.ctx.acceptWebSocket(s);s.serializeAttachment({challenge,until:now()+20})
    s.send(JSON.stringify(stamp(this.key,'challenge',{challenge,at:now()})))
    return new Response(null,{status:101,webSocket:c})
   }
   if(path==='/v1/alias'){
    if(req.method==='GET')return json(await this.alias(url.searchParams.get('id')))
    must(req.method==='POST'&&Number(req.headers.get('content-length')||9999)<1024)
    return json(await this.claim(await req.json()))
   }
   if(path==='/v1/contact-pin'){
    must(req.method==='POST'&&Number(req.headers.get('content-length')||9999)<2400)
    return json(this.pin(await req.json()))
   }
   if(path==='/v1/book'){
    must(req.method==='POST'&&Number(req.headers.get('content-length')||9999)<1024)
    return json(this.book(await req.json()))
   }
   return super.fetch(req)
  }catch(e){return json({error:'refused'},e.status||400)}
 }
}
export default {async fetch(r,e){
 const u=new URL(r.url),path=u.pathname
 if(e.SUMMIT_WEB&&(path==='/join'||path.startsWith('/summit/')))return summitPage(r,e)
 if(path==='/v1/parcel'){
  if(e.SELF!=='link'||u.origin!==projectPins.link.url)return json({},404)
  if(!parcelRequest(r))return json({},400)
  if(!(await e.LIMIT.limit({key:'parcel:'+String(r.headers.get('CF-Connecting-IP')||'local')})).success)return json({},429)
  return e.MESH.get(e.MESH.idFromName('mail')).fetch(r)
 }
 if(path==='/v1/web-meet')return browserMeet(r,e)
 if(path==='/v1/web-parcel')return webParcel(r,e)
 if(path==='/v1/listen'){
  if(!nativeRequest(r))return json({},403)
  if(!(await e.LIMIT.limit({key:'listen:'+String(r.headers.get('CF-Connecting-IP')||'local')})).success)return json({},429)
  return e.MESH.get(e.MESH.idFromName('mail')).fetch(r)
 }
 if(path==='/v1/meet'){
  if(!Object.hasOwn(projectPins,e.SELF)||u.origin!==projectPins[e.SELF].url)return json({},404)
  if(!meetRequest(r))return json({},400)
  if(!(await e.LIMIT.limit({key:'meet:'+String(r.headers.get('CF-Connecting-IP')||'local')})).success)return json({},429)
  return e.MESH.get(e.MESH.idFromName('mail')).fetch(r)
 }
 if(path==='/v1/public-check'){
  if(e.SELF!=='summit'||u.origin!==projectPins.summit.url)return json({},404)
  if(r.headers.has('Origin'))return json({},403)
  const preflight=r.method==='GET'&&/^\?nonce=[0-9a-f]{32}$/.test(u.search)
  if(!preflight&&(u.search||r.method!=='POST'||r.headers.get('content-type')!=='application/json'||!/^\d{1,4}$/.test(r.headers.get('content-length')||'')||Number(r.headers.get('content-length'))>2300))return json({},400)
  if(!(await e.LIMIT.limit({key:'public-check:'+String(r.headers.get('CF-Connecting-IP')||'local')})).success)return json({},429)
  return e.MESH.get(e.MESH.idFromName('mail')).fetch(r)
 }
 if(path==='/v1/reader'){
  if(r.headers.has('Origin')&&r.headers.get('Origin')!==u.origin)return json({},403)
  if(r.method!=='POST'||r.headers.get('content-type')!=='application/json'||!/^\d{1,5}$/.test(r.headers.get('content-length')||'')||Number(r.headers.get('content-length'))>51000)return json({},400)
  if(!(await e.LIMIT.limit({key:r.headers.get('CF-Connecting-IP')||'local'})).success)return json({},429)
  return e.MESH.get(e.MESH.idFromName('mail')).fetch(r)
 }
 if(['/v1/cloud','/v1/cloud-hop'].includes(path)){
  if(!services(e).length)return json({},404)
  if(r.headers.has('Origin')&&(path==='/v1/cloud-hop'||r.headers.get('Origin')!==u.origin))return json({},403)
  if(r.method!=='POST'||r.headers.get('content-type')!=='application/json'||!/^\d{1,5}$/.test(r.headers.get('content-length')||'')||Number(r.headers.get('content-length'))>12000)return json({},400)
  if(!(await e.LIMIT.limit({key:r.headers.get('CF-Connecting-IP')||'local'})).success)return json({},429)
  return e.MESH.get(e.MESH.idFromName('mail')).fetch(r)
 }
 if(['/.well-known/agent-link.json','/v1/homes'].includes(path))return json({version:'4.0',...(e.SELF==='link'&&u.origin===projectPins.link.url?{parcel:parcelProfile}:{}),meet:projectPins[e.SELF]?.url===u.origin?meetProfile:null,official:e.SELF==='summit'&&u.origin===projectPins.summit.url?checkProfile:null,later:laterProfile,exchange:{version:'4.6',resultReadRecovery:true},listen:listenProfile,review:reviewProfile,checked:checkedProfile,exchangeReceipt:exchangeReceiptProfile,checksumReadback:checksumReadbackProfile,readback:readbackProfile,history:historyProfile,reader:readerProfile,assistant:{version:'4.2',single:true,window:180,maxDaily:16},cloud:services(e).length?{version:'4.1',engines:services(e),maxCalls:1}:null,name:e.SELF,origin:u.origin,peers:Object.fromEntries(Object.entries(e.PEERS).map(([k,{key,url}])=>[k,{key,url}]))})
 if(path==='/v1/contact-pin'&&((r.headers.has('Origin')&&r.headers.get('Origin')!==u.origin)||r.headers.get('content-type')!=='application/json'))return json({},403)
 if(['/v1/contact-pin','/v1/alias','/v1/book','/v1/signal','/v1/lookup'].includes(path)){
  if(!(await e.LIMIT.limit({key:r.headers.get('CF-Connecting-IP')||'local'})).success)return json({},429)
  if(path==='/v1/lookup'){
   const n=u.searchParams.get('node'),alias=u.searchParams.get('id')
   if(!Object.hasOwn(e.PEERS,n)||!validName(alias)||r.method!=='GET')return json({},400)
   const p=e.PEERS[n],target=p.url+'/v1/alias?id='+alias
   const init={redirect:'manual',signal:AbortSignal.timeout(10000)}
   const res=await (p.binding?e[p.binding].fetch(target,init):fetch(target,init))
   if(!res.ok)return json({},404)
   const text=await res.text()
   if(text.length>1800)return json({},502)
   try{return json(JSON.parse(text))}catch{return json({},502)}
  }
  return e.MESH.get(e.MESH.idFromName('mail')).fetch(r)
 }
 if(['/v1/hop','/v1/cmd','/v1/card','/v1/stats'].includes(path))return base.fetch(r,e)
 if(e.CONNECT&&(path.startsWith('/v1/')||path==='/a2a')){
  if(!/^\/(?:a2a|v1\/(?:directory|agents|exchange|seal|stream|operations|reputation|(?:orgs|agents)\/[A-Za-z0-9_-]+))$/.test(path))return json({},404)
  if(r.headers.has('Origin')&&r.headers.get('Origin')!==u.origin)return json({},403)
  const next=new Request(central+path+u.search,r)
  if(next.headers.has('Origin'))next.headers.set('Origin',central)
  return e.CONNECT.fetch(next,{redirect:'manual'})
 }
 if(e.ASSETS)return e.ASSETS.fetch(r)
 return json({},404)
}}
