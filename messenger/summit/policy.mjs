// This browser is always the Summit side. No names, credentials or remote
// key material may come from the location bar or from an invitation.
import {meetWire} from '../intro-wire.mjs'
import {sendIntroduction} from '../intro-transport.mjs'
import {cardFingerprint} from '../card.mjs'
export const time=()=>Math.floor(Date.now()/1000)
export function requireThat(ok,kind='invalid'){
 if(!ok)throw Object.assign(Error('Summit check failed'),{kind})
}
export const textOnly=g=>g?.mask===1&&g.rev>0&&g.until>time()
export const equalGrant=(a,b)=>!!a&&!!b&&a.rev===b.rev&&a.mask===b.mask&&a.until===b.until
export function checkedGrant(g){
 requireThat(g&&Object.keys(g).sort().join(' ')==='mask rev until'&&
  [g.mask,g.rev,g.until].every(n=>Number.isSafeInteger(n)&&n>=0)&&
  g.mask<=15&&(g.mask===0?g.until===0:g.rev>0&&g.until>0&&g.until<8640000000000),'untrusted')
 return Object.freeze({rev:g.rev,mask:g.mask,until:g.until})
}
export function validMessage(value){
 requireThat(typeof value==='string'&&value.trim().length>0&&value.length<4001&&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(value)&&
  new TextDecoder().decode(new TextEncoder().encode(value))===value,'message')
 return value
}
// An unsigned, nonce-bound preview is also useful before creating a key.
// Its response must still carry the pinned relay and sender signatures.
export async function preview(text,pins,send=sendIntroduction){
 const api=meetWire(pins)
 const {home,room}=api.parse(text)
 requireThat(home==='link','network')
 const q=await api.query('meet.preview',null,null,room)
 const result=await api.consume(home,q,await send(home,JSON.stringify(q)))
 const offer=result.body.offer,address=offer.p.src
 const fingerprint=await cardFingerprint(address)
 requireThat(result.room===room&&await api.locator(offer)===text&&offer.p.until>time(),'expired')
 return Object.freeze({text,address,fingerprint,until:offer.p.until})
}
// Compare exactly what was displayed before unlock with the fresh signed
// preview. Never join in the background or reveal the identity on preview.
export async function join(meet,shown,label,ready){
 requireThat(shown&&ready()&&shown.until>time(),'expired')
 const live=await meet.preview(shown.text,ready)
 requireThat(ready()&&live.address===shown.address&&live.fingerprint===shown.fingerprint&&
  live.until===shown.until,'changed')
 return live.join(label,ready)
}

const allowed=new Set(['grant','allow','cut','contact.inbox','contact.text','status','read','contact.readback','cancel'])
export function scopedTransport(src,dst,valid,request=fetch){
 return async(_,opts)=>{
  requireThat(valid(),'closed')
  const {p,message}=JSON.parse(opts.body)
  requireThat(p.src===src&&p.dst===dst&&allowed.has(p.kind)&&
   (p.kind!=='contact.text'||message?.p.kind==='send'&&message.p.type==='text'&&message.p.parent===''&&
    message.p.src===src&&message.p.dst===dst&&message.p.id===p.target&&p.until>time()&&p.rev>0)&&
   (p.kind!=='allow'||p.mask===1&&p.until>time()&&p.until<=time()+3600),'refused')
  let r
  try{
   r=await request('/v1/cmd',{...opts,mode:'same-origin',redirect:'error',cache:'no-store',referrer:'',credentials:'omit'})
  }catch{requireThat(false,'transport')}
  requireThat(valid(),'closed')
  if(p.kind==='contact.text'&&[403,429].includes(r.status))requireThat(false,'refusedSend')
  if(r.status!==200)requireThat(false,({403:'denied',404:'gone',409:'conflict',410:'expired',429:'quota'})[r.status]||'transport')
  requireThat(!r.redirected&&r.headers.get('content-type')?.startsWith('application/json'),'untrusted')
  const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
  let text='',size=0
  try{
   for(;;){
    const {value,done}=await reader.read()
    requireThat(valid(),'closed')
    if(done)break
    requireThat((size+=value.length)<=48000,'untrusted')
    text+=decoder.decode(value,{stream:true})
   }
   text+=decoder.decode()
   const body=JSON.parse(text)
   requireThat(JSON.stringify(body)===text,'untrusted')
   return {ok:true,json:async()=>body}
  }finally{await reader.cancel().catch(()=>{})}
 }
}
