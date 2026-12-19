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
