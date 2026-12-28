// No operator folder is required. Both rounds and every negative case use
// temporary offline test identities, never a saved user profile.
import {spawnSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {isDeepStrictEqual as equal} from 'node:util'
import {must,now} from '../../mesh/wire.mjs'
import {read} from '../read.mjs'
import {verifyReview} from '../operator-review.mjs'
import {closeExample} from './review-demo.mjs'
import {reviewCommand} from '../review-session.mjs'
import {localPair} from './local.mjs'

const py=process.argv[2]??(process.platform==='win32'?'python':'python3')
const verifier=fileURLToPath(new URL('./verify_review.py',import.meta.url))
function check(data,code,ok,root){
 const docs=['record.in','review.in'].map(n=>join(root,n))
 for(const [i,file] of docs.entries())writeFileSync(file,JSON.stringify(data[i]),{mode:0o600})
 const child=spawnSync(py,['-IB',verifier,...docs],{input:code+'\n',encoding:'utf8',maxBuffer:4096,
  timeout:12000,windowsHide:true})
 const run=()=>verifyReview(data[0],code,data[1])
 if(ok){
  must(child.status===0&&equal(run(),JSON.parse(child.stdout)))
 }else{
  must(child.status===1&&!child.stdout&&child.stderr.startsWith('Review not confirmed.'))
  let rejected=false
  try{run()}catch{rejected=true}
  must(rejected)
 }
}
const flip=s=>s.slice(0,21)+(s[21]==='P'?'Q':'P')+s.slice(22)
async function round(p,name,reverse){
 const {a,b,code}=closeExample(p,name,reverse)
 const before=p.hops().length
 await reviewCommand('start',a,code,{reviewed:true})
 const first=(await reviewCommand('show',a,code)).line
 await reviewCommand('reply',b,code,{reviewed:true,incoming:first})
 const reply=(await reviewCommand('show',b,code)).line
 await reviewCommand('finish',a,code,{incoming:reply})
 const doc=read(join(a,'receipt.json')),pair=read(join(b,'review-pair.json'))
 must(p.hops().length===before&&equal(pair,read(join(a,'review-pair.json'))))
 must(verifyReview(doc,code,pair,now()).independentOperatorConfirmed===false)
 return {code,doc,pair}
}
async function test(){
 must(process.argv.length<=3&&py&&!py.startsWith('-'))
 const p=localPair(true)
 let denied=0
 try{
  const a=await round(p,'one',false),b=await round(p,'two',true)
  for(const [x,y] of [[a,b],[b,a]]){
   const {doc,pair,code}=x
   check([doc,pair],code,true,p.root)
   const changed=structuredClone(doc)
   changed.closures[1].p.state='cancelled'
   for(const [d,f,c] of [
    [doc,pair,y.code],[doc,y.pair,code],[changed,pair,code],
    [{...doc,closures:doc.closures.slice(1)},pair,code],
    [doc,{...pair,first:y.pair.first},code],[doc,{...pair,reply:y.pair.reply},code],
    [doc,{...pair,first:flip(pair.first)},code],[doc,{...pair,reply:flip(pair.reply)},code],
    [doc,{...pair,first:pair.reply,reply:pair.first},code],
    [doc,{...pair,independentOperatorConfirmed:true},code],
    [doc,{...pair,reply:pair.reply+'='},code],[doc,{format:pair.format,first:pair.first},code]
   ]){
    check([d,f],c,false,p.root)
    denied++
   }
  }
  must(p.count()===4&&denied===24)
  console.log(JSON.stringify({mode:'offline',rounds:2,matched:2,deniedPerReader:denied,readers:['node','python'],
   simulatedChecks:4,networkRequests:0,independentOperatorConfirmed:false,workAuthorized:false}))
 }finally{p.dispose()}
}
test().catch(()=>{console.error('Cross-check failed. Check Node.js, Python, PyNaCl and the kit.');process.exitCode=1})
