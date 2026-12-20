// A native listener receives signed invalidation hints only. No message content,
// message ID, remote command, history access or read effect rides this socket.
import {address,check,hex,must,now,ref,stamp} from '../mesh/wire.mjs'

export const listenProfile=Object.freeze({
 version:1,protocol:'agentlink.inbox.v1',maxSeconds:900,maxHints:32
})
export function nativeRequest(req){
 const url=new URL(req.url),h=req.headers
 const token=h.get('X-Agent-Link-Listen')
 return req.method==='GET'&&url.pathname==='/v1/listen'&&!url.search&&
  ['https:','wss:'].includes(url.protocol)&&
  h.get('Upgrade')?.toLowerCase()==='websocket'&&
  h.get('Sec-WebSocket-Protocol')===listenProfile.protocol&&
  !['Origin','Cookie','Authorization','Sec-Fetch-Site','Transfer-Encoding'].some(k=>h.has(k))&&
  (!h.has('Content-Length')||h.get('Content-Length')==='0')&&
  typeof token==='string'&&token.length<1024&&token[0]==='{'&&token.endsWith('}')
}
function frame(h,a,kind){
 return JSON.stringify(stamp(h.key,kind,{for:a.ticket,seq:a.seq,until:a.until,at:now()}))
}
function close(ws,code){
 try{ws.close(code,'end')}catch{}
}
function sockets(h){
 return h.ctx.getWebSockets?.('agentlink-listen-v1')||[]
}
function inspect(h,fn){
 for(const ws of sockets(h)){
  try{
   const a=ws.deserializeAttachment()
   if(a?.native!==1)continue
   if(a.until<=now())close(ws,4101)
   else fn?.(ws,a)
  }catch{close(ws,4100)}
 }
}
export function expireListeners(h){inspect(h)}
export function changedGrant(h,src,dst,rev){
 inspect(h,(ws,a)=>{
  if(a.me===src&&a.peer===dst&&a.rev<rev){
   // A closing WebSocket can remain half-open until its transport times out.
   // Make withdrawal observable without waiting for the TCP close handshake.
   try{ws.send(frame(h,{...a,seq:a.seq+1},'listen.end'))}
   finally{close(ws,4103)}
  }
 })
}
// Called only after a fresh, verified inbound insert. Duplicate puts, outbound
// messages, other contacts, delivery confirmations and reads never notify.
export function arrived(h,m,local){
 inspect(h,(ws,a)=>{
  if(a.me!==m.dst||a.peer!==m.src)return
  if(a.rev!==local||!((a.mask===1&&m.type==='text')||
      (a.mask===12&&['request','result'].includes(m.type))))return close(ws,4103)
  if(a.seq>=listenProfile.maxHints)return close(ws,4101)
  ++a.seq
  ws.serializeAttachment(a)
  ws.send(frame(h,a,'listen.hint'))
 })
}

export function authorizeListener(h,req){
 must(nativeRequest(req),403)
 const text=req.headers.get('X-Agent-Link-Listen'),q=JSON.parse(text)
 must(JSON.stringify(q)===text,400)
 const [,from,key,box]=address(q?.p?.src)
 const p=check(q,key,'listen.open','src dst id at rev mask until span relay')
 const [,remote,other,otherBox]=address(p.dst)
 must(p.relay===h.key.key&&from===h.self&&remote!==from&&key!==other&&box!==otherBox,403)
 h.peer(remote)
 must(hex(p.id)&&Number.isSafeInteger(p.at)&&Math.abs(now()-p.at)<30,403)
 must(Number.isSafeInteger(p.span)&&p.span>=10&&p.span<=listenProfile.maxSeconds,400)
 must((p.mask===1||p.mask===12)&&Number.isSafeInteger(p.rev)&&p.rev>0,403)
 const g=h.permit(p.src,p.dst,p.mask===1?'text':'request',p.rev)
 must(g.until===p.until&&g.mask===p.mask,403)
 const current=h.ctx.getWebSockets()
 let own=0,total=0
 inspect(h,(_,a)=>{total++;if(a.me===p.src)own++})
 must(current.length<128&&total<64&&own<4,429)
 must(!h.one('SELECT 1 FROM cmds WHERE id=?',p.id),409)
 const until=Math.min(now()+p.span,p.until,p.at+p.span)
 must(until>now(),408)
 const a={native:1,ticket:ref(q),me:p.src,peer:p.dst,rev:g.rev,mask:g.mask,
  until,seq:0}
 h.db('INSERT INTO cmds VALUES(?,?,?,NULL)',p.id,now(),a.ticket)
 return {attachment:a,ready:frame(h,a,'listen.ready')}
}

export function openListener(h,req){
 const {attachment,ready}=authorizeListener(h,req)
 const [client,server]=Object.values(new WebSocketPair())
 try{
  h.ctx.acceptWebSocket(server,['agentlink-listen-v1'])
  server.serializeAttachment(attachment)
  server.send(ready)
  return new Response(null,{status:101,webSocket:client,
   headers:{'Sec-WebSocket-Protocol':listenProfile.protocol,'Cache-Control':'no-store'}})
 }catch(e){close(server,4100);throw e}
}
