// No network requests. The pins are public values agreed on by the two maintainers.
// A verified signature is evidence of a key, not proof of legal identity.
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {check,me,peer,requireTrue,returnGrant,run,verifySignature} from './protocol.mjs'

export const agreed=Object.freeze({
  run,
  local:'rua4nGvobH7da6ggyBRnkAF26mTlAT7G5Q35HqmCfwg',
  localURL:'https://agent-link-probe50.agentlink-lab.workers.dev/a2a',
  CONTROL:'MnyI4lwjtNbmci4TNz_34uJx4HEEvSmlTm3pBUaGlV8',
  PEER:'DYK9Rxxi2ZXMGWcksXO62vhjBfej26Qs907kJW1JHx8',
  URL:'https://ipvx-receipt-probe-2406.vercel.app/a2a',
  START:String(Date.parse('2026-12-26T18:00:00Z')/1000),
  END:String(Date.parse('2026-12-26T18:30:00Z')/1000)
})
export function auditRecord(record,pins=agreed){
 const {local,PEER,CONTROL,START,END}=pins
 requireTrue(pins.run===run&&Number(END)-Number(START)===1800&&new Set([local,PEER,CONTROL]).size===3)
 const {incoming,approval,outgoing}=record
 const checkTime=t=>requireTrue(Number.isSafeInteger(t)&&t>=Number(START)&&t<Number(END))
 const inspect=(direction,row,from,to,sender)=>{
  checkTime(row.at)
  const id=row.request.id
  check(row.request,from,sender,id)
  check(row.response,to,sender,id,true)
  return {direction,id,at:row.at,digest:row.response.result.message.parts[0].data.digest}
 }
 const rows=[inspect('ipvx-to-agent-link',incoming,PEER,local,peer)]
 if(approval){
  checkTime(approval.at)
  requireTrue(approval.at>=incoming.at&&approval.at+16<Number(END))
  requireTrue(approval.signal.observedAt<=approval.at+5&&approval.at-approval.signal.observedAt<=30)
  verifySignature(CONTROL,returnGrant(pins,local,incoming,approval.reference,approval.signal),approval.signature)
 }
 if(outgoing){
  requireTrue(approval&&approval.at<=outgoing.at&&outgoing.request.id!==incoming.request.id)
  rows.push(inspect('agent-link-to-ipvx',outgoing,local,PEER,me))
 }
 return {run,directions:rows.length,wireSignatures:rows.length*2,localReturnApproval:!!approval,reference:approval?.reference??null,rows}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const result=auditRecord(JSON.parse(readFileSync(process.argv[2],'utf8')))
  console.log(JSON.stringify(result,null,2))
  if(result.directions!==2)process.exitCode=2
 }catch{console.error('No matching evidence. Supply an unmodified record and check the agreed pins.');process.exitCode=1}
}
