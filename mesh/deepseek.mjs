import {must,hex} from './wire.mjs'
// Explicit single-request adapter. It accepts only two small integers.
export async function answerSum(c,peer,requestId,{model,key,transport=fetch}){
 must(hex(requestId)&&typeof key==='string'&&key.length>0&&typeof model==='string'&&/^[a-z0-9._-]{1,60}$/.test(model))
 const row=(await c.inbox(peer)).find(x=>x.id===requestId&&x.type==='request')
 must(row?.value?.task==='sum')
 const n=row.value.numbers
 must(Array.isArray(n)&&n.length===2&&n.every(x=>Number.isInteger(x)&&Math.abs(x)<10000))
 await c.read(peer,requestId)
 const r=await transport('https://api.deepseek.com/chat/completions',{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify({model,messages:[{role:'user',content:'Return only the integer sum of '+JSON.stringify(n)}],max_tokens:96,stream:false})
 })
 must(r.ok)
 const text=(await r.json()).choices[0].message.content.trim()
 must(/^-?[0-9]{1,6}$/.test(text)&&Number(text)===n[0]+n[1],422)
 return (await c.submit(c.prepare(peer,'result',{sum:Number(text)},requestId))).data
}
