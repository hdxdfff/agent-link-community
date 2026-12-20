// Offline comparison of two relays' signed view of one answer, no model attestation.
import {address,check,exact,must,ref} from '../mesh/wire.mjs'
import {parseReview,reviewStatements} from './review-rules.mjs'
export function verifyLink(record,expected,profile){
 const {hop,finish}=reviewStatements(record,expected,profile,{must,exact,address,check})
 return finish(ref(record.query),ref(hop))
}
export function checkLinkText(text,expected,profile){
 return verifyLink(parseReview(text.endsWith('\n')?text.slice(0,-1):text),expected,profile)
}
