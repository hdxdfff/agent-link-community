#!/usr/bin/env node
import {basename} from 'node:path'
import {project} from './project.mjs'
import {run} from './note-command.mjs'
for(const stream of [process.stdout,process.stderr])stream.on('error',()=>{process.exitCode=1})
const file=basename(process.argv[1])==='visit-note.mjs'?'visit-note.mjs':'pilot/hosted/note-cli.mjs'
process.exitCode=await run(process.argv.slice(2),{
 file,input:process.stdin,out:s=>process.stdout.write(s),err:s=>process.stderr.write(s)
},project)
