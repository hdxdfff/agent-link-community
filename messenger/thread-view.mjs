// Pure presentation helpers. They never infer a read, change a grant or send a request.
const pad=x=>String(x).padStart(2,'0')
function date(seconds){
 if(!Number.isSafeInteger(seconds)||seconds<1||seconds>253402300799)throw Error('Invalid time')
 return new Date(seconds*1000)
}
const parts=d=>[d.getFullYear(),d.getMonth()+1,d.getDate()]
const same=(d,s)=>parts(d).join('-')===parts(s).join('-')
const hm=d=>pad(d.getHours())+':'+pad(d.getMinutes())
export const timeLabel=t=>hm(date(t))
export function dayLabel(t,at){
 const d=date(t),s=date(at)
 const [year,m,day]=parts(d)
 return (same(d,s)?'今天 · ':year===s.getFullYear()?'':year+' 年 ')+m+' 月 '+day+' 日'
}
export function untilLabel(t,at){
 const d=date(t),s=date(at)
 const [year,m,day]=parts(d)
 const prefix=same(d,s)?'':(year===s.getFullYear()?'':year+'/')+m+'/'+day+' '
 return prefix+hm(d)
}
export function statusLabel({out,ack,opened}){
 if(out===false)return '双签名已核验'
 if(out!==true)throw Error('Invalid direction')
 const valid=x=>Number.isSafeInteger(x)&&x>0&&x<=253402300799
 if(valid(opened))return valid(ack)&&opened>=ack?'已读':'待核对'
 if(opened!==0&&opened!=null)return '待核对'
 return valid(ack)?'对端已验签':ack===0||ack==null?'云端已接收':'待核对'
}
export function quotation(text){
 if(typeof text!=='string')throw Error('Invalid text')
 const line=text.replace(/\s+/gu,' ').trim()
 const segment=typeof Intl.Segmenter==='function'
  ?new Intl.Segmenter(undefined,{granularity:'grapheme'}).segment(line)
  :line
 const out=[]
 let length=0
 for(const unit of segment){
  const g=typeof unit==='string'?unit:unit.segment
  if(length+g.length>100)break
  length+=g.length
  out.push(g)
 }
 return '› '+out.join('')+(length<line.length?'…':'')+'\n'
}
export function inMessage(body,query){
 if(typeof body!=='string'||typeof query!=='string')return false
 const fold=x=>x.normalize('NFC').toLowerCase()
 return fold(body).includes(fold(query.trim()))
}
