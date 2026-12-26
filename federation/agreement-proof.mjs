import {approved} from './agreement.mjs'
import {must} from './wire.mjs'
import {verifyBoth} from "./sdk.mjs"
export function evidence(bundle,expected,left,right){
 const ready=approved(bundle,expected)
 const {left:a,right:b,mode,link,until}=bundle.plan
 const result=verifyBoth({a:a.relay,b:b.relay,from:a.node,to:b.node,link},left,right)
 must(result.service===mode)
 for(const [side,s] of [['left',left],['right',right]]){
  const t=JSON.parse(s.p.data).proof
  must(t.q.p.at>=ready&&t.done.p.at>=ready&&t.q.p.at<until&&t.done.p.at<until)
  if(mode==='incident')must(t.q.p.input===(side==='left'?'retry':'replay'))
 }
 return {...result,agreement:expected,operatorIdentities:'unreviewed'}
}
