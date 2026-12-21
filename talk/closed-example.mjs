// A pinned test vector with disposable signing addresses. No external input.
import sample from '../python/agentlink_messenger/sample-contact-talk.json' with {type:'json'}
import {hash,must} from '../mesh/wire.mjs'
import {verifyContactConversation} from './closed.mjs'

const digest='3e3d03a7b0c7a110670553e99d0d35bb9163f976e1fa4e75525fbb3deeebb597'
const expected='65272b3cab5517858843de0d2992a9c998c6ca4a5822cfefb57cb4a2f88c6d8c'

export async function sampleContact(){
 const data=JSON.stringify(sample)+'\n'
 must(hash(data)===digest)
 const pins={link:{key:'2etKuANH7wIobn_Ga9Lb8F4Lpn0wJSjFJl2XUvwZsBQ'},
             summit:{key:'yfDF5QHgWss4_dhOjve1b3KV39mFkb4CjyvPQfzIan0'}}
 const {host,guest,owner,requester,first,second,codes}=JSON.parse(data)
 const result=await verifyContactConversation({meetings:[host,guest].map(x=>JSON.stringify(x)),
  owner:JSON.stringify(owner),requester:JSON.stringify(requester),
  revocations:[first,second].map(x=>JSON.stringify(x))},{pins,hostCode:codes.host_code,
  guestCode:codes.guest_code,conversationCode:codes.conversation_code})
 must(result.code===expected)
 return {...result,sample:true,offline:true,publicNetwork:false,modelUsed:false,grantsCreated:false,signedRevocations:2}
}
