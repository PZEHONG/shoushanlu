const copy=pose=>({position:[...pose.position],target:[...pose.target]});
const lerp=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
const subtract=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
const unit=a=>{const n=Math.hypot(...a);return a.map(v=>v/(n||1))};

export function createMotion(from,to,start,duration=700,orbital=true,easing='smooth'){
 return {from:copy(from),to:copy(to),start,duration:Math.max(0,duration),orbital,easing};
}
export function sampleMotion(motion,now){
 const t=motion.duration===0?1:Math.max(0,Math.min(1,(now-motion.start)/motion.duration));
 if(t===0)return {...copy(motion.from),done:false};if(t===1)return {...copy(motion.to),done:true};
 const ease=motion.easing==='out'?1-(1-t)**3:t*t*t*(t*(t*6-15)+10),target=lerp(motion.from.target,motion.to.target,ease);
 let position=lerp(motion.from.position,motion.to.position,ease);
 if(motion.orbital){
  const a=subtract(motion.from.position,motion.from.target),b=subtract(motion.to.position,motion.to.target),ra=Math.hypot(...a),rb=Math.hypot(...b);
  if(ra>1e-9&&rb>1e-9){
   const u=unit(a),v=unit(b),cos=Math.max(-1,Math.min(1,dot(u,v)));let direction;
   if(cos>.999999)direction=unit(lerp(u,v,ease));
   else{
    let orthogonal=unit(v.map((value,i)=>value-u[i]*cos));
    if(cos<-.999999){const axis=[0,0,0];axis[u.reduce((best,value,i)=>Math.abs(value)<Math.abs(u[best])?i:best,0)]=1;orthogonal=unit(axis.map((value,i)=>value-u[i]*dot(axis,u)));}
    const angle=Math.acos(cos)*ease;direction=u.map((value,i)=>value*Math.cos(angle)+orthogonal[i]*Math.sin(angle));
   }
   const radius=ra+(rb-ra)*ease;position=target.map((value,i)=>value+direction[i]*radius);
  }
 }
 return {position,target,done:false};
}
