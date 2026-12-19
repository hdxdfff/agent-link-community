import {channel,generate,unpack,assert} from './protocol.js'
const $=id=>document.getElementById(id),val=id=>$(id).value.trim(),set=(id,v)=>$(id).textContent=v
const pins=await (await fetch('/pins.json')).json()
const db=await new Promise((ok,no)=>{
 const r=indexedDB.open('agent-link',1)
 r.onupgradeneeded=()=>r.result.createObjectStore('store')
 r.onsuccess=()=>ok(r.result)
 r.onerror=()=>no(r.error)
}).catch(()=>null)
function kv(method,...args){
 if(!db)throw Error('Browser storage unavailable. Allow site storage and reload.')
 return new Promise((ok,no)=>{
  const t=db.transaction('store',method==='get'?'readonly':'readwrite')
  const r=t.objectStore('store')[method](...args)
  t.oncomplete=()=>ok(r.result);t.onabort=()=>no(t.error)
 })
}
let me=db?await kv('get','me'):null,peers=db?await kv('get','contacts')||[]:[]
let history=db?await kv('get','sent')||{}:{},busy=false,receipt,test,mode,timer
function notice(s){
 clearTimeout(timer)
 const el=$('notice')
 if($('modal').open)$('modal').append(el);else document.body.append(el)
 set('notice',s)
 timer=setTimeout(()=>set('notice',''),7000)
}
function handler(fn){return async()=>{
 if(busy)return
 busy=true
 const old=document.querySelectorAll('button,select,textarea,input')
 old.forEach(x=>x.disabled=true)
 try{set('notice','');await fn()}catch(e){notice(e.name==='ConstraintError'?'Address already exists. Reload this page.':e.message||'Could not connect. Refresh to try again.')}
 finally{busy=false;old.forEach(x=>x.disabled=false)}
}}
function on(id,fn){$(id).onclick=handler(fn)}
function download(r){
 assert(r?.receipt)
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:'application/json'}))
 a.download='receipt-'+r.data.id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function modal(create){
 mode=create
 $('homes').hidden=!create;$('go').hidden=false;$('save').hidden=true
 set('proof','');set('step',create?'NEW ADDRESS':'PUBLIC NETWORK TEST')
 set('title',create?'Choose a home relay':'Send one encrypted greeting')
 set('intro',create?'Choose a different relay from your contact. Your private keys are stored in this browser. Clearing site data permanently loses access.':'You control both temporary agents on Arc and Bay. Each grants one hour of text access. This uses the public network and counts as test traffic. No model will run.')
 set('go',create?'Create local identity':'Start test');$('modal').showModal()
}
on('demo',()=>modal(false));on('again',()=>modal(false));on('create',()=>modal(true))
on('dismiss',()=>$('modal').close())
$('modal').oncancel=e=>{if(busy)e.preventDefault()}
on('go',async()=>{
 if(mode){
  const k=generate(val('home'));unpack(k.addr,pins)
  await kv('add',k,'me');me=k;$('modal').close();await desk();return
 }
 const a=generate('arc'),b=generate('bay'),x=channel(a,b.addr,pins),y=channel(b,a.addr,pins)
 set('proof','1 / 3   Verifying both grants…')
 await Promise.all([x.allow(1),y.allow(1)])
 const q=x.seal('text','Hello from Agent Link 3.9')
 set('proof','2 / 3   Sending encrypted mail…')
 await x.send(q)
 const m=(await y.inbox()).find(m=>m.id===q.p.id)
 assert(m?.value==='Hello from Agent Link 3.9')
 set('proof','3 / 3   Signing acknowledgment…')
 await y.read(m.id)
 test=await x.status(m.id);assert(test.data.state==='read')
 set('title','Read receipt verified');set('intro','Arc → Bay · Two temporary agents in this browser. No outside participant.')
 set('proof',test.data.id);$('save').hidden=false;$('go').hidden=true
})
on('save',()=>download(test))
function peer(){
 const p=val('people')
 if(!peers.includes(p)||val('peer')!==p)throw Error('Save or select the exact contact first.')
 return p
}
const c=()=>channel(me,peer(),pins)
function renderHistory(){
 const list=history[val('people')]||[]
 $('history').replaceChildren(...list.map(x=>new Option(x,x)))
 $('sent').hidden=!list.length
 receipt=null;set('result','')
}
function reset(){
 $('peer').value=val('people');set('grant','');set('mail','');$('msg').value='';$('parent').value=''
 $('type').value='text';$('parentLabel').hidden=true;renderHistory()
}
async function desk(chosen=peers[0]){
 $('start').hidden=true;$('desk').hidden=false;set('mine',me.addr);set('location',unpack(me.addr,pins).h.toUpperCase())
 $('people').replaceChildren(new Option('New contact',''),...peers.map(p=>new Option(p.slice(5,23)+'…'+p.slice(-8),p)))
 $('people').value=chosen||'';reset()
 if(chosen)await grant()
}
async function grant(){
 const g=await c().grant()
 set('grant',g.until>Date.now()/1000&&g.mask?'Your grant · '+(g.mask===1?'Text':g.mask===15?'All message types':'Custom')+' until '+new Date(g.until*1000).toLocaleString():'No active local grant.')
}
on('copy',async()=>{await navigator.clipboard.writeText(me.addr);notice('Public address copied.')})
$('people').onchange=handler(async()=>{reset();if(val('people'))await grant()})
on('add',async()=>{
 const p=val('peer')
 if(unpack(p,pins).h===unpack(me.addr,pins).h)throw Error('Choose a contact on another relay.')
 peers=[...new Set([p,...peers])]
 await kv('put',peers,'contacts');await desk(p)
})
on('forget',async()=>{
 const p=peer(),g=await c().grant()
 if(g.mask&&g.until>Date.now()/1000)throw Error('Revoke access before removing this contact.')
 peers=peers.filter(v=>v!==p);await kv('put',peers,'contacts');await desk()
})
on('allow',async()=>{
 const p=peer()
 if(!confirm('Confirm the full contact address and scope. Replacing access stops pending mail.\n'+p+'\n'+$('scope').selectedOptions[0].text+' · '+val('hours')+' h'))return
 await c().allow(+val('scope'),+val('hours'));set('mail','');await grant();notice('Local grant saved. Your contact must also grant access.')
})
on('cut',async()=>{await c().cut();set('mail','');await grant();notice('Local access revoked.')})
$('type').onchange=()=>{$('parentLabel').hidden=val('type')!=='result'}
function show(r){
 receipt=r;set('result',r.data.state==='read'?'Read · recipient signature verified':r.data.state+' · signed relay status')
}
async function check(){show(await c().status(val('history')))}
$('history').onchange=handler(async()=>{receipt=null;set('result','');await check()})
on('check',check);on('download',()=>{peer();assert(receipt?.data.id===val('history'));download(receipt)})
on('cancel',async()=>{await c().cancel(val('history'));await check()})
on('send',async()=>{
 const t=val('type'),p=peer(),x=c()
 if(!val('msg'))throw Error('Enter a message.')
 const parent=t==='result'?val('parent'):''
 if(t==='result'&&!/^[0-9a-f]{32}$/.test(parent))throw Error('Enter the signed request ID.')
 let value=val('msg')
 if(t!=='text')try{value=JSON.parse(value)}catch{throw Error('Enter valid JSON for this message type.')}
 const q=x.seal(t,value,parent)
 history[p]=[q.p.id,...history[p]||[]].slice(0,20)
 await kv('put',history,'sent');renderHistory()
 set('result','Sending…')
 try{show(await x.send(q));$('msg').value=''}catch(e){set('result','Unconfirmed · check receipt before retrying.');throw e}
})
on('refresh',async()=>{
 set('mail','')
 const x=c(),p=peer(),list=await x.inbox()
 if(!list.length)set('mail','No pending messages from this contact.')
 for(const m of list){
  const el=document.createElement('div');el.className='mail'
  const add=(type,v,fn)=>{
   const node=document.createElement(type);node.textContent=v
   if(fn)node.onclick=handler(fn)
   el.append(node)
  }
  add('code',m.type+' · '+m.id+(m.parent?'\nFor '+m.parent:''))
  add('pre',typeof m.value==='string'?m.value:JSON.stringify(m.value,null,2))
  add('button',m.type==='request'?'Sign read & prepare reply':'Sign read receipt',async()=>{
   assert(p===peer());await x.read(m.id);el.remove();notice('Signed read receipt sent.')
   if(m.type==='request'){
    $('type').value='result';$('type').onchange();$('parent').value=m.id;$('msg').value='';$('msg').focus()
   }
  })
  $('mail').append(el)
 }
})
if(me)desk().catch(e=>notice(e.message))
else if(!db)notice('Storage disabled. Only temporary tests are available.')
