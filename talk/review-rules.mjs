// Shared by the offline reader and the browser. The crypto implementations differ,
// but the four signed statements, the two signed references and the clock bounds do not.
// This internal reader yields a binding only after both digests have been recomputed.
const positive=x=>Number.isSafeInteger(x)&&x>0
const time=x=>positive(x)&&x<8640000000000
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)
const id=x=>typeof x==='string'&&/^[a-f0-9]{32}$/.test(x)
export function parseReview(s){
 if(typeof s!=='string'||s.length>=8000)throw Error('Expected compact evidence')
 const v=JSON.parse(s)
 if(JSON.stringify(v)!==s)throw Error('Expected compact evidence')
 return v
}
export function reviewStatements(record,expected,pins,{must,exact,address,check}){
 exact(expected,'booking target reply')
 exact(record,'query receipt')
 const {query,receipt}=record
 const [,from,sender,a]=address(query.p.src),[,to,owner,b]=address(query.p.dst)
 must(from!==to&&sender!==owner&&a!==b&&Object.hasOwn(pins,from)&&Object.hasOwn(pins,to))
 const local=pins[from].key,remote=pins[to].key
 must(local!==remote)
 const p=check(query,sender,'talk.review','id at src dst rev other booking until target reply')
 must(time(p.at)&&time(p.until)&&positive(p.rev)&&positive(p.other)&&id(p.id)&&digest(p.booking))
 must(p.booking===expected.booking&&id(p.target)&&id(p.reply)&&p.target!==p.reply&&
  p.target===expected.target&&p.reply===expected.reply,403)
 const r=check(receipt,local,'proof','for at body')
 const result=parseReview(r.body)
 exact(result,'hop witness')
 const {hop,witness}=result
 const h=check(hop,local,'hop','op from to at nonce tag version claim')
 must(h.op==='review'&&time(h.at)&&h.from===from&&h.to===to&&id(h.nonce)&&
  h.tag===r.for&&h.version===p.other&&h.claim==='',403)
 const w=check(witness,remote,'proof','for at body')
 const m=parseReview(w.body)
 exact(m,'state tag answerTag code')
 const checked=r.at,seen=w.at
 must(time(checked)&&time(seen)&&h.at<=checked&&checked<p.until&&seen<p.until&&Math.abs(seen-checked)<60&&
  Math.max(...[h.at,checked,seen].map(t=>Math.abs(t-p.at)))<60&&Math.abs(h.at-seen)<=95)
 must(m.state==='linked'&&digest(m.tag)&&digest(m.answerTag)&&m.tag!==m.answerTag&&
  (m.code===''||digest(m.code)),403)
 return {hop,finish(queryTag,hopTag,current){
  must(digest(queryTag)&&digest(hopTag)&&queryTag===r.for&&hopTag===w.for,403)
  if(current!==undefined)must(time(current)&&current<p.until&&
    [p.at,h.at,checked,seen].every(t=>Math.abs(current-t)<60),410)
  return {booking:p.booking,request:p.target,answer:p.reply,questionTag:m.tag,answerTag:m.answerTag,
    readCode:m.code,checkedAt:checked,signatures:4,modelVerified:false}
 }}
}
