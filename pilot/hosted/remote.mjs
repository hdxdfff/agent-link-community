// The service name and both public identities ship with the release. A live
// descriptor can demonstrate possession but cannot replace either identity.
import {check,exact,must,now,ref} from '../../mesh/wire.mjs'
import {url,policy,pins,schedule,verifyReply} from './policy.mjs'
import {notePath,readNoteResponse} from './note.mjs'

export function checkInfo(data,expected){
 exact(data,'pin policy info controller')
 const pin=pins(data.pin)
 if(expected){
  pins(expected)
  must(pin.key===expected.key&&pin.owner===expected.owner,403)
 }
 must(JSON.stringify(data.policy)===JSON.stringify(schedule),403)
 const p=check(data.info,pin.key,'trial.desk.info','at service url policy open')
 const owner=check(data.controller,pin.owner,'trial.desk.policy','info')
 must(owner.info===ref(data.info)&&p.url===url&&p.service===pin.owner&&p.policy===policy,403)
 must(Number.isSafeInteger(p.at)&&Math.abs(now()-p.at)<=45,408)
 must(p.open===1||p.open===0,403)
 return {pin,open:p.open===1,at:p.at}
}
async function receive(path,options,transport){
 const r=await transport(url+path,{...options,cache:'no-store',redirect:'error',credentials:'omit',
  signal:AbortSignal.timeout(12000)})
 if(r.status!==200){
  await r.body?.cancel()
  must(false,[400,403,404,408,409,410,413,429,503].includes(r.status)?r.status:502)
 }
 must(!r.redirected&&r.body&&r.headers.get('content-type')?.split(';')[0].trim()==='application/json',502)
 const decoder=new TextDecoder('utf8',{fatal:true,ignoreBOM:true})
 let bytes=0,text=''
 for await(const part of r.body){
  bytes+=part.byteLength
  must(bytes<=8500,413)
  text+=decoder.decode(part,{stream:true})
 }
 text+=decoder.decode()
 const data=JSON.parse(text)
 must(JSON.stringify(data)===text,403)
 return data
}
export async function readInfo(expected,transport=fetch){
 pins(expected)
 return checkInfo(await receive('/v1/visit/info',{method:'GET'},transport),expected)
}
export async function sendIntent(q,expected,transport=fetch){
 pins(expected)
 const value=await receive('/v1/visit',{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify(q)},transport)
 return {value,view:verifyReply(q,value,expected)}
}
export async function requestNote(q,expected,transport=fetch){
 pins(expected)
 const result=await receive(notePath,{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify(q)},transport)
 return readNoteResponse(q,expected,result)
}
