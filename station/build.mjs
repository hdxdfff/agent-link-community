import {copyFileSync,mkdirSync,cpSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const path=f=>fileURLToPath(new URL(f,import.meta.url))
mkdirSync(path('./dist'),{recursive:true})
cpSync(path('./web'),path('./dist'),{recursive:true})
for(const [from,to] of [['vendor/nacl-fast.cjs','nacl.js'],['vendor/LICENSE','license.txt'],['peers.json','pins.json']])copyFileSync(path('../mesh/'+from),path('./dist/'+to))
