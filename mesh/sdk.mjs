// CLI defaults. Server-side users must pass an explicit pinned profile to agent.mjs.
import {readFileSync} from 'node:fs'
import * as base from './agent.mjs'
export const pins=typeof AGENTLINK_PINNED==='string'?JSON.parse(AGENTLINK_PINNED):JSON.parse(readFileSync(process.env.AL38_PEERS||new URL('./peers.json',import.meta.url)))
export const identity=base.identity
export const client=(me,transport=fetch,profile=pins)=>base.client(me,transport,profile)
export const verifyNotice=(data,src,dst,profile=pins)=>base.verifyNotice(data,src,dst,profile)
export const verifyStatus=(snapshot,profile=pins)=>base.verifyStatus(snapshot,profile)
