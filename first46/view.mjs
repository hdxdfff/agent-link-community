// Bind the two public projections to the exact route and UTF-8 response body.
// This is a read-only observation. Directory membership carries no grant.
import {hash,must,now,stamp} from '../federation/wire.mjs'

export function signedView(identity,path,data,at=now()){
 must(path==='/api/agents'||path==='/api/applications')
 const body=JSON.stringify(data)
 must(new TextEncoder().encode(body).length<=65536)
 const seal=stamp(identity,'directory.view.1',{at,path,digest:hash(body)})
 return new Response(body,{headers:{
  'content-type':'application/json; charset=utf-8',
  'cache-control':'no-store','x-content-type-options':'nosniff',
  'x-agent-link-view':JSON.stringify(seal)
 }})
}
