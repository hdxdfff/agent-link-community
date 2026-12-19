import base,{Relay as Base,json} from '../mesh/worker.mjs'
import {now,stamp,check,hex,id,address,home,must,ref} from '../mesh/wire.mjs'
import {verifyClaim,validName} from './names.mjs'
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
  this.db('CREATE TABLE IF NOT EXISTS aliases(name TEXT PRIMARY KEY,addr TEXT UNIQUE)')
 }
 signal(src){
  for(const ws of this.ctx.getWebSockets?.()||[]){
   const a=ws.deserializeAttachment()
   if(a?.until<=now())ws.close(4000,'renew')
   else if(a?.src===src)try{ws.send('sync')}catch{}
  }
 }
 hop(input){
  const result=super.hop(input)
  if(input.q.p.op==='put')this.signal(input.msg.p.dst)
  if(input.q.p.op==='ack')this.signal(input.msg.p.src)
  return result
 }
 async command(cmd){
  const result=await super.command(cmd)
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
 book(q){
  const p=check(q,address(q.p.src)[2],'book','id at src')
  must(home(p.src)===this.self&&hex(p.id)&&Number.isInteger(p.at)&&Math.abs(now()-p.at)<90)
  this.db('DELETE FROM cmds WHERE at<?',now()-180)
  must(!this.one('SELECT 1 FROM cmds WHERE id=?',p.id),409)
  this.db('INSERT INTO cmds VALUES(?,?,?,NULL)',p.id,now(),ref(q))
  const rows=this.db("SELECT peer,mask,until,EXISTS(SELECT 1 FROM mail WHERE src=grants.peer AND dst=grants.me AND dir='in' AND state='delivered' AND mail.until>?) AS unread FROM grants WHERE me=? AND mask>0 AND until>? ORDER BY until DESC LIMIT 64",now(),p.src,now())
  return this.reply(q,rows.filter(x=>Object.hasOwn(this.peers,home(x.peer))))
 }
 webSocketMessage(ws,msg){
  try{
   const a=ws.deserializeAttachment()
   must(a?.challenge&&a.until>=now()&&typeof msg==='string'&&msg.length<1100)
   const q=JSON.parse(msg),p=check(q,address(q.p.src)[2],'subscribe','src at challenge')
   must(p.challenge===a.challenge&&home(p.src)===this.self&&Math.abs(p.at-now())<90)
   ws.serializeAttachment({src:p.src,until:now()+1500})
   ws.send('ready')
  }catch{ws.close(4003,'rejected')}
 }
 webSocketClose(ws){try{ws.close(1000,'bye')}catch{}}
 webSocketError(ws){try{ws.close(4000,'disconnect')}catch{}}
 async fetch(req){
  const url=new URL(req.url),path=url.pathname
  try{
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
 if(['/.well-known/agent-link.json','/v1/homes'].includes(path))return json({version:'4.0',name:e.SELF,origin:u.origin,peers:Object.fromEntries(Object.entries(e.PEERS).map(([k,{key,url}])=>[k,{key,url}]))})
 if(['/v1/alias','/v1/book','/v1/signal','/v1/lookup'].includes(path)){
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
