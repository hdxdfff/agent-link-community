export function draw(el,i){
 const g=el.getContext('2d'),w=el.width=960,h=el.height=410
 const color=['#6affe0','#ba98ff','#ffb07a'][i]
 const glow=g.createRadialGradient(490,218,0,490,218,455)
 glow.addColorStop(0,color+'36');glow.addColorStop(1,color+'00')
 g.fillStyle=glow;g.fillRect(0,0,w,h)
 g.translate(480,197);g.globalCompositeOperation='lighter'
 for(let j=0;j<105;j++){
  const a=j/104,v=a*2*Math.PI
  g.beginPath()
  for(let k=0;k<=200;k++){
   const t=k/200,r=t*2*Math.PI
   let x,y
   if(i===0){
    x=(t-.5)*890
    y=75*a+Math.sin(t*11+v*.7)*24-180*Math.exp(-Math.pow((t-.39-.24*a)*13,2))+55*Math.sin(3*r+v)*Math.sin(t*Math.PI)
   }else if(i===1){
    x=(t-.5)*848
    const fade=1/(1+Math.exp(13*(t-.57)))
    y=(100*(Math.floor(j/35)-1)+55*Math.sin(r*1.6+v*.28)+26*Math.cos(2*r+v))*fade+30*Math.sin(r+v*.14)
   }else{
    x=(t-.5)*855+40*Math.cos(v)
    y=94*Math.sin(v)+24*Math.sin(t*90+v*.9)-70*Math.cos(4*r)*Math.sin(3*r+v*.6)
   }
   g.lineTo(x,y)
  }
  g.lineWidth=j%13===0?2:1.1;g.strokeStyle=color+(j%13===0?'d9':'55');g.stroke()
 }
}
