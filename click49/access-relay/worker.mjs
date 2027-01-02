// One hibernating room per ordered pair, per pairing generation.
// No destination addresses, credentials, traffic logs or filesystem here.
const deny = (status=403) => new Response(null,{status})
const bytes = s => Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
const encoder = new TextEncoder()
export default {
 async fetch(req, env) {
  const url = new URL(req.url)
  if (req.method!=='GET'||url.search) return deny(400)
  if (url.pathname==='/health') return Response.json({service:'agent-link-access',version:1})
  if (url.pathname!=='/v1/link'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket'||req.headers.has('Origin')) return deny()
  if (!(await env.OPENS.limit({key:req.headers.get('CF-Connecting-IP')||'unknown'})).success) return deny(429)
  const room=req.headers.get('X-Link-Room'),role=req.headers.get('X-Link-Side')
  if(!/^[a-f0-9]{64}$/.test(room||'')||!['host','client'].includes(role))return deny(400)
  return env.PAIRS.get(env.PAIRS.idFromName(room)).fetch(req)
 }
}
export class AccessRoom {
 constructor(state){this.state=state}
 all(){return this.state.getWebSockets().filter(ws=>ws.readyState===1)}
 async fetch(req) {
  const room=req.headers.get('X-Link-Room'),role=req.headers.get('X-Link-Side')
  if(this.all().length>=6)return deny(429)
  const [front,socket]=Object.values(new WebSocketPair())
  this.state.acceptWebSocket(socket)
  const nonce=crypto.randomUUID(),now=Date.now()
  socket.serializeAttachment({nonce,role,room,deadline:now+15000})
  socket.send(nonce)
  await this.reschedule()
  return new Response(null,{status:101,webSocket:front})
 }
 async reschedule(){
  const times=this.all().map(x=>x.deserializeAttachment().deadline)
  if(times.length)await this.state.storage.setAlarm(Math.min(...times))
 }
 async alarm(){
  for(const ws of this.all())if(ws.deserializeAttachment().deadline<=Date.now())this.finish(ws)
  await this.reschedule()
 }
 finish(ws){
  const m=ws.deserializeAttachment()
  for(const other of this.all())if(other===ws||m.session&&other.deserializeAttachment().session===m.session) {
   try{other.close(1000,'ended')}catch{}
  }
 }
 webSocketClose(ws){this.finish(ws)}
 webSocketError(ws){this.finish(ws)}
 async webSocketMessage(ws,msg){
  try{
   const s=ws.deserializeAttachment()
   if(Date.now()>=s.deadline)return this.finish(ws)
   if(s.nonce){
    if(typeof msg!=='string'||msg.length>256)return this.finish(ws)
    const [host,client,sig,...rest]=msg.split('.')
    if(rest.length||host===client||![host,client].every(v=>/^[a-zA-Z0-9_-]{43}$/.test(v))||!/^[\w-]{86}$/.test(sig))return this.finish(ws)
    const key=await crypto.subtle.importKey('raw',bytes(s.role==='host'?host:client),'Ed25519',false,['verify'])
    const input=['agent-link-access-1',s.room,s.role,s.nonce,host,client].join('|')
    if(!await crypto.subtle.verify('Ed25519',key,bytes(sig),encoder.encode(input)))return this.finish(ws)
    if(ws.readyState!==1||ws.deserializeAttachment().nonce!==s.nonce||Date.now()>=s.deadline)return this.finish(ws)
    const peers=this.all().filter(w=>w!==ws&&!w.deserializeAttachment().nonce)
    delete s.nonce
    s.host=host;s.client=client;s.volume=0;s.count=0
    if(s.role==='host'){
     if(peers.length)return this.finish(ws)
     s.deadline=Date.now()+30*60*1000
     ws.serializeAttachment(s)
     ws.send('ready')
    }else{
     const p=peers.find(w=>{const a=w.deserializeAttachment();return a.role==='host'&&!a.session&&a.host===host&&a.client===client&&a.deadline>Date.now()})
     if(!p){
      // Only after the client proved its identity. Do not disclose peer details.
      ws.send('unavailable')
      return this.finish(ws)
     }
     s.session=crypto.randomUUID()
     s.deadline=Date.now()+15*60*1000
     p.serializeAttachment({...s,role:'host'})
     ws.serializeAttachment(s)
     p.send('start');ws.send('start')
    }
    await this.reschedule()
    return
   }
   if(!s.session||!(msg instanceof ArrayBuffer)||!msg.byteLength||msg.byteLength>65536)return this.finish(ws)
   const other=this.all().find(w=>w!==ws&&w.deserializeAttachment().session===s.session)
   if(!other||(s.volume+=msg.byteLength)>48*1024*1024||++s.count>60000)return this.finish(ws)
   ws.serializeAttachment(s)
   other.send(msg)
  }catch{this.finish(ws)}
 }
}
