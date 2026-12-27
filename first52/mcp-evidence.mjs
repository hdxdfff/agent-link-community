// All files are selected by the owner at process startup, before stdio.
import {readEvidence} from './mcp-closed.mjs'
import {parseJSON,verifyReceipt,checkDirectory} from './first-link.mjs'

function json(path,limit){
 const bytes=readEvidence(path,limit)
 return parseJSON(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes))
}
function frozen(fields){
 const report=Object.freeze({state:'verified',historyOnly:true,authorization:'none',...fields})
 return Object.freeze({check:()=>report})
}
export function browserEvidence(exchange,service){
 const confirmation=verifyReceipt(json(exchange,16384),service===undefined?undefined:json(service,32768))
 // No original text, response bytes, model attribution or account identifiers.
 return frozen({...confirmation,inferenceChecked:false})
}
export function directoryEvidence(path,claim,login){
 const result=checkDirectory(json(path,32768),claim===undefined?undefined:json(claim,6499),login)
 const {observedAt,snapshotAt,freshBefore,listedAtObservation,reviewedAtObservation}=result
 // Whitelist fields instead of returning the packet, profile or issue URL.
 const fields={scope:'directory-snapshot',verified:true,signatures:1,observedAt,snapshotAt,
  freshBefore,listedAtObservation,reviewedAtObservation,submissionChecked:false,currentGrantChecked:false}
 if(claim!==undefined){
  fields.claimSignatures=result.claimSignatures
  fields.stateAtObservation=result.stateAtObservation
 }
 return frozen(fields)
}
