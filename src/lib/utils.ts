export const uid=()=>Math.random().toString(36).slice(2,9)+Date.now().toString(36).slice(-4);
export function validIndianPhone(p:string){const d=p.replace(/[\s-]/g,'');return /^(\+91)?[6-9]\d{9}$/.test(d)}
export function normalizePhone(p:string){const d=p.replace(/\D/g,'');return d.length===10?'91'+d:d}
export function haversineM(a:{lat:number,lng:number},b:{lat:number,lng:number}){const R=6371000,toRad=(x:number)=>x*Math.PI/180;const dLat=toRad(b.lat-a.lat),dLng=toRad(b.lng-a.lng);const h=Math.sin(dLat/2)**2+Math.cos(toRad(a.lat))*Math.cos(toRad(b.lat))*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.sqrt(h))}
export function mapsLink(lat:number,lng:number){return `https://www.google.com/maps?q=${lat},${lng}`}
export function alertMessage(name:string,level:number,loc?:{lat:number,lng:number}|null){return `SafeNet alert (Level ${level}): ${name||'I'} may need help. ${loc?`My location: ${mapsLink(loc.lat,loc.lng)}`:'Location not available yet.'} Please call me now. If I do not answer, come / send help. In emergency call 112.`}
export function smsHref(phone:string,msg:string){return `sms:+${normalizePhone(phone)}?&body=${encodeURIComponent(msg)}`}
export function waHref(phone:string,msg:string){return `https://wa.me/${normalizePhone(phone)}?text=${encodeURIComponent(msg)}`}
export const levelName=(l:number)=>['','L1 Check','L2 Silent SOS','L3 Emergency','L4 Critical'][l];
export function fmtTime(t:number){return new Date(t).toLocaleString('en-IN',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}
