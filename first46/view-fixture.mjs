// Test-only. Synthetic keys and local interceptions are never served as assets.
import {keypair,now} from '../federation/wire.mjs'
import {signedView} from './view.mjs'

export function viewFixture(){
 const identity=keypair()
 return {
  module:{body:'export const issuer='+JSON.stringify(identity.key),contentType:'text/javascript'},
  async packet(path,data,at=now()){
   const res=signedView(identity,path,data,at)
   return {headers:Object.fromEntries(res.headers),body:await res.text()}
  }
 }
}
