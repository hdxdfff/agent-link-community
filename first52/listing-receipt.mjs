// Internal pure checks shared by the SDK and the isolated interoperability fixture.
// The installed SDK never reads a verification key from disk, arguments or a packet.
import {must} from '../federation/wire.mjs'
import {listingTag,readDirectory} from '../first46/directory-receipt.mjs'
import {validLogin,reviewClaim} from './listing.mjs'

export function optionalListing(draft,login){
 if(draft===undefined&&login===undefined)return null
 must(draft&&validLogin(login))
 const local=reviewClaim(draft.proof,draft,login)
 const issued=draft.claim.p.at,expires=issued+30*86400
 return {issued,expires,project:local.posting==='project-excluded',
  tag:listingTag(local.login,local.agentKey,local.role,expires,local.claimId)}
}
export function summarize(packet,selected,live,key){
 const result=readDirectory(packet,{live,key})
 if(!selected)return result
 const {issued,expires,project,tag}=selected
 const row=packet.rows.find(entry=>entry[0]===tag)
 const base={...result,claimSignatures:9}
 if(project)return {...base,stateAtObservation:'project-excluded'}
 if(!row){
  const state=expires<=result.observedAt?'expired':issued>result.snapshotAt?'awaiting-refresh':'not-observed'
  return {...base,stateAtObservation:state}
 }
 must(issued<=result.snapshotAt+120&&row[2]===expires)
 return {...base,stateAtObservation:row[3]?'listed-reviewed':'listed-unreviewed',
  issue:'https://github.com/hdxdfff/agent-link-community/issues/'+row[1],
  listingExpires:expires,reviewExpires:row[3]||null}
}
