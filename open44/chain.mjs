import {run} from '../interop43/chain.mjs'
import {chat} from './chat.mjs'
if(process.argv[2]!=='--live'||process.argv.length!==4)throw Error('Expected --live NEW_OUTPUT_FILE')
console.log(await run(process.argv[3],chat))
