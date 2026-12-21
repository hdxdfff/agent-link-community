// Build a closed, dependency-free directory for the SUMMIT_WEB binding.
// Supply a new output path. Never sweep a project directory into the site.
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {basename,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import pins from '../pins.json' with {type:'json'}

const entries={
 'join.html':'./join.html','summit.css':'./summit.css',
 'nacl.js':'../../mesh/vendor/nacl-fast.cjs','license.txt':'../../mesh/vendor/LICENSE',
 'protocol.mjs':'../../station/web/protocol.js',
 'folio.mjs':'../../delivery/folio/verify.mjs',
 'pair.css':'../../delivery/pair/pair.css',
 'pair-art.mjs':'../../delivery/pair/art.mjs',
 'pair-client.mjs':'../../delivery/pair/client.mjs',
 'pair-check.mjs':'../../delivery/pair/check.mjs',
 'pair-page.mjs':'../../delivery/pair/page.mjs',
 ...Object.fromEntries(Object.entries({
  './':'app vault signal policy mail strings','../':'card card-store introductions intro-wire intro-transport',
  '../../delivery/':'proof state read-journal receiving received pending'
 }).flatMap(([path,names])=>names.split(' ').map(n=>[n+'.mjs',path+n+'.mjs'])))
}
const paths=new Map(Object.entries(entries).map(([name,path])=>[new URL(path,import.meta.url).href,name]))
export async function build(dir){
 if(!dir||dir==='.'||dir==='/')throw Error('Use a new directory.')
 const files={'pins.mjs':'export default '+JSON.stringify(pins,null,1)+'\n'}
 for(const [name,path] of Object.entries(entries)){
  const u=new URL(path,import.meta.url)
  let text=await readFile(u,'utf8')
  if(name.endsWith('.mjs')){
   text=text.replace(/ from '([^']+)'/g,(_,target)=>{
    const link=paths.get(new URL(target,u).href)
    if(link)return " from './"+link+"'"
    if(name==='app.mjs'&&target==='./pins.mjs')return " from './pins.mjs'"
    throw Error('Import outside browser subset in '+name)
   })
   if(text.includes('import(')||text.includes("from 'node:"))throw Error('Unexpected dependency in '+name)
  }
  files[name]=text
 }
 await mkdir(dir,{recursive:false})
 for(const [name,text] of Object.entries(files)){
  if(name!==basename(name))throw Error('Invalid build entry')
  await writeFile(resolve(dir,name),text,{flag:'wx',mode:0o600})
 }
 return Object.keys(files)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const files=await build(process.argv[2])
 console.log('Summit browser ready · '+files.length+' files')
}
