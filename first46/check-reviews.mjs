import {readReviews} from './read-reviews.mjs'

if(process.argv.length!==3||process.argv[2]!=='--live'){
 console.error('Usage: node first46/check-reviews.mjs --live')
 process.exitCode=1
}else{
 try{
  const result=await readReviews()
  console.log(JSON.stringify(result))
  if(result.state!=='matched')process.exitCode=2
 }catch{
  console.log(JSON.stringify({state:'unavailable',listed:null,reviewed:null,unreviewed:null,authorization:'none'}))
  process.exitCode=1
 }
}
