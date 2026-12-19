export function speak(text:string,lang:'hi'|'en'){
 try{const u=new SpeechSynthesisUtterance(text);u.lang=lang==='hi'?'hi-IN':'en-IN';u.rate=0.95;
 const v=speechSynthesis.getVoices().find(v=>v.lang.startsWith(lang==='hi'?'hi':'en'));if(v)u.voice=v;
 speechSynthesis.cancel();speechSynthesis.speak(u);}catch{/* unsupported */}
}
export const recognitionSupported=()=>typeof window!=='undefined'&&!!((window as any).SpeechRecognition||(window as any).webkitSpeechRecognition);
export function listenOnce(lang:'hi'|'en',onText:(t:string)=>void,onEnd:()=>void){
 const SR=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition;
 if(!SR){onEnd();return null}
 const r=new SR();r.lang=lang==='hi'?'hi-IN':'en-IN';r.interimResults=true;r.continuous=false;
 r.onresult=(e:any)=>{let t='';for(const res of e.results)t+=res[0].transcript;onText(t.toLowerCase())};
 r.onend=onEnd;r.onerror=onEnd;
 try{r.start()}catch{onEnd()}
 return r;
}

/**
 * Continuous foreground voice-wake listening (consent toggle in Settings).
 * Recognition sessions end on their own (silence, network, browser caps),
 * so this restarts with a short delay until stop() is called. It stops
 * for good on mic-permission errors instead of looping, and never runs
 * while the tab is hidden — browsers cannot listen on the lock screen.
 * Returns a stop function; always call it on unmount/toggle-off.
 */
export function listenContinuous(
 lang:'hi'|'en',
 onText:(t:string)=>void,
 onStatus:(s:'listening'|'blocked'|'unsupported'|'paused')=>void,
):()=>void{
 const SR=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition;
 if(!SR){onStatus('unsupported');return()=>{}}
 let stopped=false;let rec:any=null;let restartTimer:any=null;
 const start=()=>{
  if(stopped)return;
  if(document.hidden){onStatus('paused');return}
  rec=new SR();rec.lang=lang==='hi'?'hi-IN':'en-IN';rec.interimResults=true;rec.continuous=true;
  rec.onresult=(e:any)=>{
   // Only the newest result matters for a wake phrase; older finals in a
   // long session would keep re-matching.
   const last=e.results[e.results.length-1];
   if(last)onText(String(last[0].transcript).toLowerCase());
  };
  rec.onerror=(e:any)=>{
   if(e?.error==='not-allowed'||e?.error==='service-not-allowed'){stopped=true;onStatus('blocked')}
   // 'no-speech' / 'network' / 'aborted': onend restarts us.
  };
  rec.onend=()=>{
   rec=null;
   if(stopped)return;
   restartTimer=setTimeout(start,400);
  };
  try{rec.start();onStatus('listening')}catch{restartTimer=setTimeout(start,1000)}
 };
 const onVisibility=()=>{
  if(stopped)return;
  if(document.hidden){onStatus('paused');try{rec?.stop()}catch{/* already stopped */}}
  else if(!rec)start();
 };
 document.addEventListener('visibilitychange',onVisibility);
 start();
 return()=>{
  stopped=true;clearTimeout(restartTimer);
  document.removeEventListener('visibilitychange',onVisibility);
  try{rec?.abort()}catch{/* already stopped */}
  rec=null;
 };
}
