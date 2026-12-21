// Individual signatures and an independent comparison have separate states.
// Only the two-observer branch with a supplied code may return 'matched'.
import {verifyArchive,need,bounds} from '../pair/check.mjs'
import {matchArchives} from '../pair/match.mjs'

export async function inspectDownloads(files,pins,expected=null){
 need(Array.isArray(files)&&files.length>=1&&files.length<=2,'count')
 const selected=files.slice()
 const supplied=expected!==null
 need(!supplied||typeof expected==='string'&&/^[a-f0-9]{64}$/.test(expected),'code')
 const views=[]
 for(const text of selected){
  need(typeof text==='string'&&text.length>0&&text.length<=bounds.archive,'size')
  let v
  try{v=await verifyArchive(text,pins)}catch{need(false,'invalid')}
  need(!views.some(k=>k.observer===v.observer),'observer')
  views.push(v)
 }
 const [a,b]=views
 if(b)need(a.code===b.code&&a.scope===b.scope&&a.report.digest===b.report.digest,'different')
 if(supplied)need(expected===a.code,'code')
 const matched=!!b&&supplied
 if(matched)await matchArchives(selected[0],selected[1],pins,expected)
 const state=matched?'matched':b?'awaiting':supplied?'one-code':'one'
 return {state,expectedCompared:supplied,matched,observers:views.map(v=>({side:v.observer,at:v.at,checks:v.signatures})),
  digest:a.report.digest,code:a.code,receipts:a.report.entries.length,reads:a.report.matched,
  accounts:a.report.accounts,transfers:a.report.transfers,cuts:a.report.cuts,
  offline:true,operatorsVerified:false,executionConfirmed:false,liveGrantChecked:false}
}

export async function readDownloads(files){
 need(Array.isArray(files)&&files.length>=1&&files.length<=2,'count')
 const selected=files.slice()
 for(const f of selected)need(Number.isSafeInteger(f.size)&&f.size>0&&f.size<=bounds.archive,'size')
 const out=[]
 for(const f of selected){
  let data
  try{data=await f.arrayBuffer()}catch{need(false,'read')}
  need(data.byteLength===f.size,'read')
  try{out.push(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data))}
  catch{need(false,'invalid')}
 }
 return out
}
