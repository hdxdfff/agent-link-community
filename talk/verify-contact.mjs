import pins from '../messenger/pins.json' with {type:'json'}
import {runContactCheck} from './contact-cli.mjs'
await runContactCheck(process.argv.slice(2),pins)
