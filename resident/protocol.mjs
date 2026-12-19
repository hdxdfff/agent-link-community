// Versioned, one-use delegation. No mesh mail is accepted as a cloud command.
import {address,home,check,ref,exact,hash,must,hex} from '../mesh/wire.mjs'
import {validators} from './verify.mjs'
export {model,engines,digest} from './verify.mjs'
export const {command,bind,take,live,validateAnswer,received,inspect}=validators({address,home,check,ref,exact,hash,must,hex})
