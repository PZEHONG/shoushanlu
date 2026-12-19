import {normalizeRoute} from './geo.mjs';
export const MAX_GPX_BYTES=8*1024*1024;
const children=(node,name)=>Array.from(node.children).filter(n=>n.localName===name);
const text=(node,name)=>children(node,name)[0]?.textContent.trim();
export function parseGPX(xml,filename='导入轨迹.gpx'){
 if(typeof xml!=='string'||new TextEncoder().encode(xml).length>MAX_GPX_BYTES)throw Error('GPX 文件不能超过 8 MB');
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error('不支持包含实体声明的 GPX');
 const doc=new DOMParser().parseFromString(xml,'application/xml');
 if(doc.getElementsByTagName('parsererror').length||doc.documentElement.localName!=='gpx')throw Error('无法解析 GPX，请检查 XML 文件');
 const root=doc.documentElement,segments=[];
 function read(nodes){return nodes.map(p=>{
  const lon=p.getAttribute('lon'),lat=p.getAttribute('lat'),ele=text(p,'ele'),time=text(p,'time');
  if(lon===null||lat===null||!lon.trim()||!lat.trim())throw Error('GPX 轨迹点缺少经纬度');
  if(ele!==undefined&&(!ele||!Number.isFinite(Number(ele))||Number(ele)< -12000||Number(ele)>10000))throw Error('GPX 海拔无效');
  return [Number(lon),Number(lat),ele===undefined?null:Number(ele),time&&Number.isFinite(Date.parse(time))?Date.parse(time):null];
 })}
 const tracks=children(root,'trk');
 for(const trk of tracks)for(const seg of children(trk,'trkseg')){const p=read(children(seg,'trkpt'));if(p.length)segments.push(p)}
 if(!segments.length)for(const rte of children(root,'rte')){const p=read(children(rte,'rtept'));if(p.length)segments.push(p)}
 const name=text(tracks[0]||children(root,'rte')[0]||root,'name')||filename.replace(/\.gpx$/i,'');
 return normalizeRoute(segments,{name:name.slice(0,120),source:'本地 GPX · '+filename.slice(0,150),imported:true});
}
