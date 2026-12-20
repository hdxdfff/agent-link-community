import {must} from '../mesh/wire.mjs'
import {policyFor} from './later.mjs'
import {installedModel,ollama} from './ollama.mjs'
import {digest} from './later-protocol.mjs'

// The daemon, local tags and keys belong to the operator. No environment-supplied URLs.
export async function localPolicy(model,salt,invoke){
 const item=await installedModel(model,invoke)
 must(digest(item.digest),403)
 return policyFor('ollama/loopback/2048/192/0',model+'@'+item.digest,salt)
}
export function boundOllama({model,salt,policy},invoke){
 const verify=async signal=>{
  signal.throwIfAborted()
  must(await localPolicy(model,salt,invoke)===policy,403)
  signal.throwIfAborted()
 }
 return async(question,signal)=>{
  const answer=await ollama(model,invoke)
  await verify(signal)
  const result=await answer(question,signal)
  await verify(signal)
  return result
 }
}
