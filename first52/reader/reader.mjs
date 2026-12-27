import {limit,inspectBytes,compareReceipts} from './core.mjs'
import {copy} from './words.mjs'
import example from '../example.json' with {type:'json'}

const by=id=>document.getElementById(id)
const home=by('home'),result=by('result'),files=by('files'),trail=by('trail'),help=by('help')
let zh=navigator.language?.startsWith('zh')||false
let serial=0,current=null,previous=null,error='',slot=0,busy=false,exampleMode=false
const t=k=>copy[k][zh?1:0]
function write(id,text){by(id).textContent=text}
function el(tag,value,cls){
 const node=document.createElement(tag)
 if(value)node.textContent=value
 if(cls)node.className=cls
 return node
}
const utc=at=>new Date(at*1000).toISOString().replace('T',' ').replace('.000Z',' UTC')
function card(r){
 const row=el('article',null,'slip'+(r.service?' serviceRow':''))
 const title=el('header')
 title.append(el('h3',t(r.service?'service':'exchange')),el('strong',t(r.service?'all10':'only8')))
 const detail=el('p',t(r.service||'history'),'detail')
 detail.append(el('span',utc(r.answered||r.at),'clock'))
 const stamp=el('div',null,'stamp')
 stamp.append(el('span',t('ref')),el('code',r.exchange,'exchangeId'))
 const more=el('details')
 more.append(el('summary',t('more')),el('span',t('chainId')),el('code',r.chain,'chainId'))
 if(r.service)more.append(el('span',t('serviceId')),el('code',r.serviceReceipt,'serviceId'))
 stamp.append(more)
 row.append(title,detail,stamp)
 return row
}
function paint(focus=false){
 const active=Boolean(busy||error||current)
 home.hidden=active
 result.hidden=!active
 by('demo').disabled=busy
 trail.replaceChildren()
 if(!active){
  if(focus)by('pick').focus()
  return
 }
 const pair=current?.scope
 const sample=exampleMode||current?.rows.some(r=>r.chain===__SAMPLE_CHAIN__)
 const incomplete=Boolean(error)||pair==='mismatch'
 const single=pair==='service'||pair==='exchange'
 result.dataset.tone=incomplete?'stop':sample?'demo':'normal'
 result.dataset.scope=busy?'checking':error?'error':pair
 const count=current?.signatures
 const tag=sample?t('sampleTag'):error?t('stop'):busy?t('step'):
  count?count+' '+t('ok'):t('step')
 write('tag',tag)
 const headlines={paired:'paired',service:'serviceTitle',exchange:'exchangeTitle',mismatch:'mismatch'}
 const sentences={paired:'matchText',service:'serviceText',exchange:'exchangeText',mismatch:'mismatchText'}
 const heading=error==='duplicate'||error==='quantity'?'selection':'bad'
 write('status',t(busy?'checking':error?heading:headlines[pair]))
 const detail=error?(slot?t('slot')+' '+slot+' · ':'')+t(error):busy?'':t(sentences[pair])
 write('description',detail)
 if(current)trail.append(...current.rows.map(card))
 trail.hidden=!current
 by('bounds').hidden=!current
 write('bounds',(sample?t('sampleNote')+' ':'')+t('bounds'))
 const mismatch=pair==='mismatch'
 by('next').hidden=busy||(!error&&!single&&!mismatch)
 write('next',t(mismatch?'replaceService':error?(previous?'replace':'retry'):pair==='service'?'otherExchange':'otherService'))
 by('back').hidden=!mismatch
 write('back',t('replaceExchange'))
 write('clear',t(busy?'cancel':'clear'))
 by('clear').className=by('next').hidden?'primary':'reset'
 if(focus)by('status').focus()
}
function localize(){
 const root=document.documentElement
 root.lang=zh?'zh-CN':'en'
 root.classList.toggle('zh',zh)
 document.title=t('title')
 for(const node of document.querySelectorAll('[data-word]'))node.textContent=t(node.dataset.word)
 by('lang').lang=zh?'en':'zh-CN'
 write('lang',zh?'English':'中文')
 by('pictures').setAttribute('aria-label',t('pick'))
 paint()
}
function reset(){
 serial++
 previous=current=keepOnPick=null
 exampleMode=busy=false
 error='';slot=0
 files.value=''
 paint(true)
}
async function load(items,demo=false){
 const run=++serial
 const prior=!demo&&!exampleMode&&(current?.rows.length===1?current:previous)
 previous=prior||null
 current=null
 busy=true;error='';slot=0;exampleMode=demo
 paint(true)
 let index=0
 try{
  const rows=prior?[...prior.rows]:[]
  if(!items.length||items.length+rows.length>2)throw Error('quantity')
  for(const item of items){
   index=rows.length+1
   if(!item.size||item.size>limit)throw Error('size')
   const bytes=new Uint8Array(await item.arrayBuffer())
   if(run!==serial)return
   const checked=await inspectBytes(bytes)
   if(run!==serial)return
   rows.push(checked)
  }
  index=0
  current=compareReceipts(rows)
  previous=null
 }catch(e){
  if(run!==serial)return
  error=['size','quantity','format','proof','result','duplicate','browser'].includes(e?.message)?e.message:'unreadable'
  slot=index
 }
 if(run!==serial)return
 busy=false
 paint(true)
}
let keepOnPick=null
function pick(event){
 keepOnPick=null
 if(current?.scope==='mismatch'){
  keepOnPick=current.rows[event.currentTarget.id==='back'?1:0]
 }
 files.value=''
 files.click()
}
for(const id of ['pick','next','pictures','back'])by(id).onclick=pick
files.onchange=()=>{
 const chosen=Array.from(files.files)
 files.value=''
 if(chosen.length===1&&keepOnPick&&current?.scope==='mismatch'){
  current=compareReceipts([keepOnPick])
 }
 keepOnPick=null
 if(chosen.length)load(chosen)
}
by('lang').onclick=()=>{zh=!zh;localize()}
by('demo').onclick=()=>load([example.input.proof,example].map(o=>new Blob([JSON.stringify(o)])),true)
by('clear').onclick=reset
by('about').onclick=()=>help.showModal()
by('close').onclick=()=>help.close()
const overlay=by('drop')
for(const type of ['dragenter','dragover'])document.addEventListener(type,e=>{
 e.preventDefault()
 if(help.open||!e.dataTransfer.types.includes('Files'))return
 overlay.hidden=false
 e.dataTransfer.dropEffect='copy'
})
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)overlay.hidden=true})
window.addEventListener('blur',()=>{overlay.hidden=true})
document.addEventListener('drop',e=>{
 e.preventDefault()
 overlay.hidden=true
 if(!help.open){keepOnPick=null;load(Array.from(e.dataTransfer.files))}
})
if(window===window.top&&location.protocol==='file:'){
 localize()
 by('page').hidden=false
 by('fallback').hidden=true
}
