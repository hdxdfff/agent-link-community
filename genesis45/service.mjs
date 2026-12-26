import {run} from '../interop43/chain.mjs'
import {adapters} from './models.mjs'
const [action,api,file]=process.argv.slice(2)
if(action!=='--live'||!Object.hasOwn(adapters,api)||!file||process.argv.length!==5)throw Error('Use --live ollama|messages|chat NEW_RESULT.json')
console.log(await run(file,adapters[api]))
