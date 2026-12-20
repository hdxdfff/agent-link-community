// Node.js 22.13+ with a locally owned mesh/agent.mjs identity.
import {createCard} from './card.mjs'
export {inspectCard,cardFingerprint,confirmCard} from './card.mjs'

export async function issueCard(identity){
 const secret=Buffer.from(identity.signing.secret,'base64url')
 try{
  const key=await crypto.subtle.importKey('pkcs8',secret,'Ed25519',false,['sign'])
  return await createCard(identity.address,key)
 }finally{secret.fill(0)}
}
