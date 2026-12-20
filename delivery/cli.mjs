import {checkFile} from './node.mjs'
const [f,...rest]=process.argv.slice(2)
if(!f||rest.length){
 console.error('Usage: node delivery/cli.mjs RECEIPT.json')
 process.exitCode=2
}else{
 try{console.log(JSON.stringify(await checkFile(f),null,2))}
 catch{console.error('Unverified. Use the original delivery receipt and trusted relay keys.');process.exitCode=1}
}
