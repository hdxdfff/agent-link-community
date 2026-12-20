// Public evidence only. No adapter, key file or model is needed.
import {exact,hash,must,ref} from '../mesh/wire.mjs'
import {messengerPins,verifyReceipt} from './receipt.mjs'
import {status} from './later-protocol.mjs'

export function verifyLater(record,profile=messengerPins){
 exact(record,'approval report read')
 const {approval,report,read}=record
 const summary=status(report,approval,profile)
 const r=verifyReceipt(read,profile)
 const q=read.query.p,p=approval.query.p
 const fields=JSON.parse(read.receipt.p.body)
 must(q.src===p.src&&q.dst===p.dst&&summary.target===r.request&&summary.reply===r.reply&&summary.state==='submitted',403)
 must(summary.started===fields.started&&fields.deadline<=summary.until&&fields.deadline>fields.started,403)
 const code=hash(JSON.stringify(['AgentLink/Later/4.7',r.code,ref(approval.query),ref(approval.receipt),summary.received,summary.sent]))
 return {state:'read',request:r.request,reply:r.reply,from:r.from,to:r.to,
  opens:summary.opens,received:summary.received,started:summary.started,until:summary.until,
  waitingSeconds:summary.started-summary.received,code,signatures:r.signatures+4,modelExecutionIndependentlyVerified:false}
}
