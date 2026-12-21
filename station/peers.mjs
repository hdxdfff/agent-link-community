#!/usr/bin/env node
// Offline only. Select the same two public pins from each operator's own file.
import {pathToFileURL} from 'node:url'
import {read,save} from '../pilot/files.mjs'
import {must} from '../mesh/wire.mjs'
import {reviewPair} from './pair-wire.mjs'

export function select(input,names){
 must(input&&typeof input==='object'&&!Array.isArray(input)&&names.length===2&&names[0]!==names[1])
 for(const name of names)must(Object.hasOwn(input,name))
 const pins=Object.fromEntries([...names].sort().map(name=>[name,input[name]]))
 return {pins,view:reviewPair(pins)}
}
function main(argv){
 if(argv.length===1&&argv[0]==='--help'){
  console.log('node station/peers.mjs PINS.json [OWN_NAME PEER_NAME NEW_PAIR.json]')
  return
 }
 must([1,4].includes(argv.length))
 const input=read(argv[0])
 const {pins,view}=select(input,argv.length===4?argv.slice(1,3):Object.keys(input))
 if(argv.length===4)save(argv[3],pins)
 console.log(JSON.stringify({...view,offline:true,granted:false,independent_operators_verified:false,
  next:'Compare both names, exact HTTPS origins, signing keys and this code through a trusted channel. No live check or permission yet.'},null,2))
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{main(process.argv.slice(2))}
 catch{console.error('Expected two public station pins and, if specified, a new output file. Use --help.');process.exitCode=1}
}
