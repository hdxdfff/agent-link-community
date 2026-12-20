// Emit static files for a site that prohibits inline code. Always derive
// them from the checked standalone artifact built from the same sources.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const [input,dest]=process.argv.slice(2)
assert(input&&dest&&process.argv.length===4,'Provide the standalone HTML and a new output folder.')
const read=path=>readFileSync(path,'utf8')
const sri=s=>'sha256-'+createHash('sha256').update(s).digest('base64')
const source=read(input)
const base='exchange-reader-5.17'
const data={}
for(const tag of ['script','style']){
 const found=[...source.matchAll(new RegExp('<'+tag+'>([\\s\\S]*?)</'+tag+'>','g'))]
 assert.equal(found.length,1)
 const content=found[0][1]
 const pin=sri(content)
 assert(source.includes(tag+"-src '"+pin+"'"))
 data[tag]={content,pin,block:found[0][0]}
}
const {script,style}=data
const page=source
 .replace(style.block,()=>'<link rel="stylesheet" href="/'+base+'.css" integrity="'+style.pin+'">')
 .replace(script.block,()=>'<script src="/'+base+'.js" integrity="'+script.pin+'"></script>')
 .replace("style-src '"+style.pin+"'","style-src 'self'")
assert(page.includes("connect-src 'none'"))
assert(page.includes("script-src '"+script.pin+"'"))
assert.doesNotMatch(page,/<style>|<script>|https?:\/\/(?!www\.w3\.org\/2000\/svg)/i)
mkdirSync(dest,{recursive:true})
const outputs={'check-exchange.html':page,[base+'.js']:script.content,[base+'.css']:style.content,
 'exchange-5.17.bin':source}
for(const [file,text] of Object.entries(outputs)){
 writeFileSync(join(dest,file),text,{flag:'wx'})
 console.log(file,Buffer.byteLength(text),sri(text))
}
