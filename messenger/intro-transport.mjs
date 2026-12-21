// Fixed same-origin path. ALM1 never goes in an address, referer or log.
const failure=kind=>Object.assign(Error('Introduction request incomplete'),{kind})
export async function sendIntroduction(home,body){
 if(!['link','summit'].includes(home)||typeof body!=='string'||body.length>1100)throw failure('untrusted')
 const timeout=new AbortController(),timer=setTimeout(()=>timeout.abort(),12500)
 let stream
 try{
  const res=await fetch('/v1/web-meet',{method:'POST',headers:{'Content-Type':'application/json',
   'X-Agent-Link-Relay':home},body,signal:timeout.signal,credentials:'omit',redirect:'error',
   cache:'no-store',referrer:'',mode:'cors'})
  if(!res.ok){
   const map={404:'gone',409:'conflict',429:'quota',403:'refused',400:'refused'}
   throw failure(map[res.status]||'transport')
  }
  if(res.status!==200||res.redirected||!res.headers.get('content-type')?.startsWith('application/json'))
   throw failure('untrusted')
  stream=res.body.getReader()
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
  let result='',n=0
  for(;;){
   const {done,value}=await stream.read()
   if(done)return result+text.decode()
   if((n+=value.byteLength)>7000)throw failure('untrusted')
   result+=text.decode(value,{stream:true})
  }
 }catch(e){
  if(e?.kind)throw e
  throw failure('transport')
 }finally{
  clearTimeout(timer)
  if(stream)await stream.cancel().catch(()=>{})
 }
}
