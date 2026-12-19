import {useCallback,useEffect,useRef,useState} from 'react';
import MapView from './components/MapView';
import type {State,Loc,Level,Guardian,SyncOp,Incident,Journey as JourneyT} from './lib/types';
import {uid,validIndianPhone,haversineM,alertMessage,smsHref,waHref,mapsLink,levelName,fmtTime,normalizePhone} from './lib/utils';
import {speak,listenOnce,recognitionSupported} from './lib/speech';
import {
  type Session, loadSession, saveSession, sessionFromHash, fetchUser, refreshSession, signOut,
  signInWithEmail, signUpWithEmail, sendPhoneOtp, verifyPhoneOtp, googleAuthUrl, rest,
  incidentStatusForLevel, triggerTypeFor,
} from './lib/supabase';

const KEY='safenet-v1';
const initial:State={profile:{name:'',phone:'',city:'',onboarded:false},guardians:[],zones:[],incidents:[],journey:null,audit:[],evidence:[],queue:[],supportQueries:[],
 settings:{triggerPhrase:'safenet madad',safeWord:'main theek hoon',duressPin:'0000',standDownPin:'1234',lang:'hi',largeText:false,highContrast:false,silenceSeconds:20}};
function load():State{try{const s=localStorage.getItem(KEY);if(s){const p=JSON.parse(s);return{...initial,...p,settings:{...initial.settings,...(p.settings||{})},profile:{...initial.profile,...(p.profile||{})}}}}catch{}return initial}
type Tab='home'|'guardians'|'journey'|'places'|'vault'|'iris'|'settings';

export default function App(){
 const [st,setSt]=useState<State>(load);const [tab,setTab]=useState<Tab>('home');
 const [session,setSession]=useState<Session|null>(()=>loadSession());
 const [authSkipped,setAuthSkipped]=useState(()=>localStorage.getItem('safenet-auth-skipped')==='1');
 const [splash,setSplash]=useState(true);
 const [loc,setLoc]=useState<Loc|null>(null);const [locErr,setLocErr]=useState('');
 const [online,setOnline]=useState(navigator.onLine);const [decoy,setDecoy]=useState(false);
 const [guardianCall,setGuardianCall]=useState(false);const [heard,setHeard]=useState('');
 const [listeningTrigger,setListeningTrigger]=useState(false);const [now,setNow]=useState(Date.now());
 const [safePoints,setSafePoints]=useState<any[]>([]);const [spMsg,setSpMsg]=useState('');
 const [syncMsg,setSyncMsg]=useState('Local data on this device');
 const [installPrompt,setInstallPrompt]=useState<any>(null);
 const silenceTimer=useRef<any>(null);
 const stRef=useRef(st);stRef.current=st;
 const sessionRef=useRef(session);sessionRef.current=session;
 const syncingRef=useRef(false);
 const lastLocSyncRef=useRef(0);
 const active=st.incidents.find(i=>i.status==='active');
 const sortedGuardians=[...st.guardians].sort((a,b)=>a.priority-b.priority);
 const pendingOps=st.queue.filter(q=>q.op).length;

 useEffect(()=>{const t=setTimeout(()=>setSplash(false),1900);return()=>clearTimeout(t)},[]);
 useEffect(()=>{localStorage.setItem(KEY,JSON.stringify(st))},[st]);
 useEffect(()=>{const f=()=>setOnline(navigator.onLine);window.addEventListener('online',f);window.addEventListener('offline',f);
  const t=setInterval(()=>setNow(Date.now()),1000);return()=>{window.removeEventListener('online',f);window.removeEventListener('offline',f);clearInterval(t)}},[]);
 useEffect(()=>{document.documentElement.classList.toggle('large',st.settings.largeText);document.documentElement.classList.toggle('contrast',st.settings.highContrast)},[st.settings.largeText,st.settings.highContrast]);
 useEffect(()=>{const h=(e:any)=>{e.preventDefault();setInstallPrompt(e)};window.addEventListener('beforeinstallprompt',h);return()=>window.removeEventListener('beforeinstallprompt',h)},[]);

 // ---- session bootstrap: OAuth return, refresh, expiry ----
 useEffect(()=>{(async()=>{
   const fromHash=sessionFromHash(window.location.hash);
   if(fromHash){
     history.replaceState(null,'',window.location.pathname+window.location.search);
     try{
       const user=await fetchUser(fromHash.access_token);
       const s:Session={...fromHash,user};saveSession(s);setSession(s);
       setSyncMsg('Signed in with Google — syncing…');
     }catch{setSyncMsg('Google sign-in could not be completed. Try email sign-in.')}
     return;
   }
   const s=loadSession();
   if(s&&s.expires_at*1000<Date.now()+60000){
     try{const r=await refreshSession(s);saveSession(r);setSession(r)}
     catch{saveSession(null);setSession(null);setSyncMsg('Session expired — please sign in again. Local data is safe.')}
   }
 })()},[]);

 const enqueue=useCallback((text:string,op?:SyncOp)=>{
   setSt(s=>({...s,queue:[...s.queue,{id:uid(),at:Date.now(),text,op}]}));
 },[]);

 const audit=useCallback((text:string,action='app_event')=>{
   setSt(s=>({...s,audit:[{at:Date.now(),text},...s.audit].slice(0,200)}));
   const sess=sessionRef.current;
   if(sess)enqueue('Audit: '+text,{table:'audit_logs',method:'POST',body:{
     subject_user_id:sess.user.id,actor_user_id:sess.user.id,actor_role:'user',
     action,resource_type:'app',reason:text}});
 },[enqueue]);

 // ---- sync engine: push queued ops, map remote ids back ----
 const processQueue=useCallback(async()=>{
   const sess=sessionRef.current;
   if(!sess||!navigator.onLine||syncingRef.current)return;
   const ops=stRef.current.queue.filter(q=>q.op);
   if(ops.length===0)return;
   syncingRef.current=true;setSyncMsg(`Syncing ${ops.length} item(s)…`);
   let done=0;let failed='';
   for(const item of ops){
     const op=item.op!;
     try{
       const body:Record<string,unknown>={...(op.body||{})};
       if(op.incidentLocalId){
         const inc=stRef.current.incidents.find(i=>i.id===op.incidentLocalId);
         if(!inc?.remoteId)continue; // wait until incident itself has synced
         body.incident_id=inc.remoteId;
       }
       if(op.journeyLocalId){
         const j=stRef.current.journey;
         if(!j||j.id!==op.journeyLocalId||!j.remoteId)continue;
         body.journey_id=j.remoteId;
       }
       const result=await rest<any[]>(sess,op.table,op.method,{query:op.query,body:op.method==='DELETE'?undefined:body});
       const remoteId=Array.isArray(result)&&result[0]?.id?String(result[0].id):undefined;
       if(remoteId&&op.kind&&op.localId){
         setSt(s=>{
           if(op.kind==='guardian')return{...s,guardians:s.guardians.map(g=>g.id===op.localId?{...g,remoteId}:g)};
           if(op.kind==='zone')return{...s,zones:s.zones.map(z=>z.id===op.localId?{...z,remoteId}:z)};
           if(op.kind==='incident')return{...s,incidents:s.incidents.map(i=>i.id===op.localId?{...i,remoteId}:i)};
           if(op.kind==='journey'&&s.journey&&s.journey.id===op.localId)return{...s,journey:{...s.journey,remoteId}};
           return s;
         });
         // give state a tick so dependent ops can resolve remote ids
         await new Promise(r=>setTimeout(r,30));
       }
       setSt(s=>({...s,queue:s.queue.filter(q=>q.id!==item.id)}));
       done++;
     }catch(e:any){failed=e?.message||'Sync failed';break}
   }
   syncingRef.current=false;
   if(failed)setSyncMsg('Sync paused: '+failed+' — will retry when online.');
   else if(done>0)setSyncMsg('Synced with SafeNet cloud · '+fmtTime(Date.now()));
 },[]);

 useEffect(()=>{if(session&&online)processQueue()},[session,online,st.queue.length,processQueue]);

 // ---- pull cloud data after sign-in ----
 const pullCloud=useCallback(async(sess:Session)=>{
   try{
     setSyncMsg('Syncing with SafeNet cloud…');
     const profiles=await rest<any[]>(sess,'profiles','GET',{query:`id=eq.${sess.user.id}&select=*`});
     const metaName=String((sess.user.user_metadata as any)?.full_name||(sess.user.user_metadata as any)?.name||'');
     if(!profiles||profiles.length===0){
       await rest(sess,'profiles','POST',{body:{id:sess.user.id,full_name:stRef.current.profile.name||metaName,
         phone:stRef.current.profile.phone||sess.user.phone||null,language:stRef.current.settings.lang,
         trigger_phrase:stRef.current.settings.triggerPhrase}});
     }else{
       const p=profiles[0];
       setSt(s=>({...s,profile:{...s.profile,name:s.profile.name||p.full_name||metaName,
         phone:s.profile.phone||p.phone||'',onboarded:s.profile.onboarded||!!(p.full_name||metaName)},
         settings:{...s.settings,triggerPhrase:p.trigger_phrase||s.settings.triggerPhrase,
           lang:(p.language==='en'||p.language==='hi')?p.language:s.settings.lang}}));
     }
     const [guardians,zones,journeys,incidents,queries]=await Promise.all([
       rest<any[]>(sess,'guardian_links','GET',{query:`user_id=eq.${sess.user.id}&select=*&order=priority.asc`}),
       rest<any[]>(sess,'safety_zones','GET',{query:`user_id=eq.${sess.user.id}&select=*`}),
       rest<any[]>(sess,'journeys','GET',{query:`user_id=eq.${sess.user.id}&select=*&order=started_at.desc&limit=5`}),
       rest<any[]>(sess,'incidents','GET',{query:`user_id=eq.${sess.user.id}&select=*&order=started_at.desc&limit=20`}),
       rest<any[]>(sess,'support_queries','GET',{query:`user_id=eq.${sess.user.id}&select=*&order=created_at.desc&limit=20`}),
     ]);
     setSt(s=>{
       const mergedGuardians=[...s.guardians];
       for(const g of guardians||[]){
         const phone=String(g.guardian_phone).replace(/\D/g,'').slice(-10);
         const ex=mergedGuardians.find(x=>x.remoteId===g.id||x.phone.replace(/\D/g,'').slice(-10)===phone);
         const mapped:Guardian={id:ex?.id||uid(),remoteId:g.id,name:g.guardian_name,relation:g.relation,
           phone,priority:g.priority,sharing:g.can_view_location&&g.status!=='revoked',status:g.status};
         if(ex)Object.assign(ex,mapped);else mergedGuardians.push(mapped);
       }
       const mergedZones=[...s.zones];
       for(const z of zones||[]){
         if(!mergedZones.some(x=>x.remoteId===z.id))
           mergedZones.push({id:uid(),remoteId:z.id,name:z.name,lat:z.latitude,lng:z.longitude,radiusM:z.radius_meters});
       }
       const remoteActiveJourney=(journeys||[]).find((j:any)=>['active','overdue','escalated'].includes(j.status));
       const journey:JourneyT|null=s.journey&&s.journey.status!=='arrived'?s.journey
         :remoteActiveJourney?{id:uid(),remoteId:remoteActiveJourney.id,destination:remoteActiveJourney.destination_label,
            minutes:remoteActiveJourney.expected_minutes,startedAt:Date.parse(remoteActiveJourney.started_at),
            dueAt:Date.parse(remoteActiveJourney.expected_arrival_at),status:remoteActiveJourney.status}:s.journey;
       const mergedIncidents=[...s.incidents];
       for(const i of incidents||[]){
         if(!mergedIncidents.some(x=>x.remoteId===i.id))
           mergedIncidents.push({id:uid(),remoteId:i.id,startedAt:Date.parse(i.started_at),
             endedAt:i.closed_at?Date.parse(i.closed_at):undefined,level:i.level as Level,
             status:['stood_down','closed'].includes(i.status)?'stood-down':'active',
             trigger:i.trigger_type,timeline:[{at:Date.parse(i.started_at),text:'Incident recorded in SafeNet cloud'}],
             trail:[],standDownReason:i.stand_down_reason||undefined});
       }
       mergedIncidents.sort((a,b)=>b.startedAt-a.startedAt);
       const supportQueries=(queries||[]).map((q:any)=>({id:uid(),remoteId:q.id,subject:q.subject,message:q.message,
         status:q.status,irisReply:q.iris_reply||undefined,at:Date.parse(q.created_at)}));
       return{...s,guardians:mergedGuardians,zones:mergedZones,journey,incidents:mergedIncidents.slice(0,50),
         supportQueries:supportQueries.length?supportQueries:s.supportQueries};
     });
     // register this device (battery if available)
     try{
       const nav:any=navigator;let battery:number|undefined;
       if(nav.getBattery){const b=await nav.getBattery();battery=Math.round(b.level*100)}
       await rest(sess,'devices','POST',{body:{user_id:sess.user.id,device_name:'SafeNet PWA',platform:'pwa',
         battery_percent:battery??null,last_seen_at:new Date().toISOString()}});
     }catch{/* device registration is best-effort */}
     setSyncMsg('Synced with SafeNet cloud · '+fmtTime(Date.now()));
     processQueue();
   }catch(e:any){setSyncMsg('Cloud sync paused: '+(e?.message||'network error')+' — local data is safe and queued.')}
 },[processQueue]);

 const pulledForRef=useRef('');
 useEffect(()=>{
   if(session&&online&&pulledForRef.current!==session.user.id){
     pulledForRef.current=session.user.id;pullCloud(session);
   }
 },[session,online,pullCloud]);

 const onSignedIn=(s:Session)=>{saveSession(s);setSession(s);setAuthSkipped(false);localStorage.removeItem('safenet-auth-skipped');
   audit('Signed in to SafeNet','sign_in');};
 const doSignOut=async()=>{await signOut(session);setSession(null);pulledForRef.current='';
   setSyncMsg('Signed out. Local data stays on this device.');};

 // ---- location ----
 function getLocation(watch=false){
  if(!navigator.geolocation){setLocErr('Geolocation not supported on this device/browser.');return}
  const ok=(p:GeolocationPosition)=>{
   const l={lat:p.coords.latitude,lng:p.coords.longitude,accuracy:p.coords.accuracy,at:Date.now()};
   setLoc(l);setLocErr('');
   setSt(s=>({...s,incidents:s.incidents.map(i=>i.status==='active'?{...i,trail:[...i.trail,l].slice(-200)}:i)}));
   // sync location point (throttled) when a journey/incident is active
   const sess=sessionRef.current;const cur=stRef.current;
   const inc=cur.incidents.find(i=>i.status==='active');
   const j=cur.journey&&['active','overdue','escalated'].includes(cur.journey.status)?cur.journey:null;
   if(sess&&(inc||j)&&Date.now()-lastLocSyncRef.current>30000){
     lastLocSyncRef.current=Date.now();
     enqueue('Location point',{table:'location_points',method:'POST',
       incidentLocalId:inc?.id,journeyLocalId:!inc&&j?j.id:undefined,
       body:{user_id:sess.user.id,latitude:l.lat,longitude:l.lng,accuracy_meters:l.accuracy,
         recorded_at:new Date(l.at).toISOString()}});
   }
  };
  const err=(e:GeolocationPositionError)=>setLocErr('Location denied/unavailable: '+e.message+'. You can still call 112 and message guardians.');
  if(watch)navigator.geolocation.watchPosition(ok,err,{enableHighAccuracy:true,maximumAge:10000});
  else navigator.geolocation.getCurrentPosition(ok,err,{enableHighAccuracy:true,timeout:15000});
 }
 useEffect(()=>{if(active||(st.journey&&st.journey.status==='active'))getLocation(true)},[!!active,st.journey?.status]);

 // ---- incidents ----
 function startIncident(level:Level,trigger:string){
  const sess=sessionRef.current;
  const existing=stRef.current.incidents.find(i=>i.status==='active');
  if(existing){
    const newLevel=Math.max(existing.level,level) as Level;
    setSt(s=>({...s,incidents:s.incidents.map(i=>i.id===existing.id?{...i,level:newLevel,
      timeline:[...i.timeline,{at:Date.now(),text:`Escalated to ${levelName(newLevel)} (${trigger})`}]}:i)}));
    if(sess&&existing.remoteId)enqueue('Incident escalation',{table:'incidents',method:'PATCH',
      query:`id=eq.${existing.remoteId}`,body:{level:newLevel,status:incidentStatusForLevel(newLevel),
      updated_at:new Date().toISOString()}});
    if(sess)enqueue('Incident event',{table:'incident_events',method:'POST',incidentLocalId:existing.id,
      body:{actor_user_id:sess.user.id,event_type:'escalated',message:`Escalated to ${levelName(newLevel)} (${trigger})`}});
  }else{
    const inc:Incident={id:uid(),startedAt:Date.now(),level,status:'active',trigger,
      timeline:[{at:Date.now(),text:`Incident started: ${levelName(level)} via ${trigger}`}],trail:loc?[loc]:[]};
    setSt(s=>({...s,incidents:[inc,...s.incidents]}));
    if(sess){
      enqueue('Incident created',{table:'incidents',method:'POST',kind:'incident',localId:inc.id,body:{
        user_id:sess.user.id,level,status:incidentStatusForLevel(level),trigger_type:triggerTypeFor(trigger),
        journey_id:stRef.current.journey?.remoteId||null,started_at:new Date(inc.startedAt).toISOString()}});
      enqueue('Incident event',{table:'incident_events',method:'POST',incidentLocalId:inc.id,body:{
        actor_user_id:sess.user.id,event_type:'started',message:`${levelName(level)} via ${trigger}`}});
      if(loc)enqueue('Location point',{table:'location_points',method:'POST',incidentLocalId:inc.id,body:{
        user_id:sess.user.id,latitude:loc.lat,longitude:loc.lng,accuracy_meters:loc.accuracy,
        recorded_at:new Date(loc.at).toISOString()}});
    }else if(!online){
      enqueue('Alert queued (offline) — share when back online');
    }
  }
  getLocation(true);audit(`Incident started (${trigger})`,'incident_started');
 }
 function standDown(reason:string){clearTimeout(silenceTimer.current);setGuardianCall(false);
  const inc=stRef.current.incidents.find(i=>i.status==='active');
  setSt(s=>({...s,incidents:s.incidents.map(i=>i.status==='active'?{...i,status:'stood-down',endedAt:Date.now(),
    standDownReason:reason,timeline:[...i.timeline,{at:Date.now(),text:`Stood down: ${reason}`}]}:i)}));
  const sess=sessionRef.current;
  if(sess&&inc){
    if(inc.remoteId)enqueue('Incident stood down',{table:'incidents',method:'PATCH',query:`id=eq.${inc.remoteId}`,
      body:{status:'stood_down',stand_down_reason:reason,closed_at:new Date().toISOString(),updated_at:new Date().toISOString()}});
    enqueue('Incident event',{table:'incident_events',method:'POST',incidentLocalId:inc.id,body:{
      actor_user_id:sess.user.id,event_type:'stood_down',message:reason}});
  }
  audit('Incident stood down: '+reason,'incident_stood_down');}
 function startGuardianCall(){
  setGuardianCall(true);setHeard('');startIncident(1,'Guardian Call check');
  const hi=st.settings.lang==='hi';
  speak(hi?'Main yahin hoon, behan, aa raha hoon tujhe lene. Kya tumhe madad chahiye? Madad bolo, ya main theek hoon bolo.':'I am here, I am coming to get you. Do you need help? Say help, or say I am safe.',st.settings.lang);
  clearTimeout(silenceTimer.current);
  silenceTimer.current=setTimeout(()=>{startIncident(3,'No reply to Guardian Call (silence)');setGuardianCall(false);
   speak(hi?'Koi jawab nahi mila. Guardians ko alert kar rahe hain.':'No reply. Alerting your guardians.',st.settings.lang);},st.settings.silenceSeconds*1000);
  if(recognitionSupported())listenOnce(st.settings.lang,t=>{setHeard(t);
   if(t.includes('madad')||t.includes('help')||t.includes('bachao')){clearTimeout(silenceTimer.current);startIncident(3,'Said madad/help');setGuardianCall(false)}
   else if(t.includes(st.settings.safeWord.toLowerCase())||t.includes('theek')||t.includes('safe'))standDown('Safe word spoken: '+t);},()=>{});
 }
 function listenForTrigger(){
  if(!recognitionSupported()){alert('Voice recognition not supported in this browser. Use tap triggers. Chrome on Android works best.');return}
  setListeningTrigger(true);audit('Listen-for-trigger ON (mic only while listening, this tab only)','voice_trigger_listen');
  listenOnce(st.settings.lang,t=>{setHeard(t);if(t.includes(st.settings.triggerPhrase.toLowerCase())){setListeningTrigger(false);startGuardianCall()}},()=>setListeningTrigger(false));
 }
 useEffect(()=>{const j=st.journey;if(j&&j.status==='active'&&now>j.dueAt){
  setSt(s=>({...s,journey:s.journey?{...s.journey,status:'overdue'}:null}));
  const sess=sessionRef.current;
  if(sess&&j.remoteId)enqueue('Journey overdue',{table:'journeys',method:'PATCH',query:`id=eq.${j.remoteId}`,body:{status:'overdue'}});
  audit('Safe Journey overdue: '+j.destination,'journey_overdue');
  speak(st.settings.lang==='hi'?'Journey ka samay ho gaya. Kya tum pahunch gayi ho?':'Journey time is over. Have you arrived?',st.settings.lang);}},[now]);

 // refresh acknowledgements for the active incident
 const refreshAcks=useCallback(async()=>{
   const sess=sessionRef.current;const inc=stRef.current.incidents.find(i=>i.status==='active');
   if(!sess||!inc?.remoteId)return;
   try{
     const acks=await rest<any[]>(sess,'acknowledgements','GET',
       {query:`incident_id=eq.${inc.remoteId}&select=*,guardian_links(guardian_name)&order=created_at.asc`});
     const mapped=(acks||[]).map((a:any)=>({guardianName:a.guardian_links?.guardian_name||'Guardian',
       status:a.status,note:a.note||undefined,at:Date.parse(a.created_at)}));
     const coming=mapped.find(a=>a.status==='coming'||a.status==='reached');
     setSt(s=>({...s,incidents:s.incidents.map(i=>i.id===inc.id?{...i,acknowledgements:mapped,
       owner:coming?.guardianName||i.owner,ackBy:coming?.guardianName||i.ackBy}:i)}));
   }catch{/* acks refresh is best-effort */}
 },[]);
 useEffect(()=>{if(active?.remoteId&&online){refreshAcks();const t=setInterval(refreshAcks,30000);return()=>clearInterval(t)}},[active?.remoteId,online,refreshAcks]);

 async function findSafePoints(){
  if(!loc){setSpMsg('Get your location first (Home tab).');return}
  setSpMsg('Searching OpenStreetMap: police, hospital, pharmacy, fuel…');
  const q=`[out:json][timeout:15];(node["amenity"~"police|hospital|pharmacy|fuel"](around:3000,${loc.lat},${loc.lng}););out body 20;`;
  try{const r=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',body:'data='+encodeURIComponent(q)});
   const j=await r.json();const pts=(j.elements||[]).map((e:any)=>({name:e.tags?.name||e.tags?.amenity||'Safe point',type:e.tags?.amenity,lat:e.lat,lng:e.lon,dist:Math.round(haversineM(loc,{lat:e.lat,lng:e.lon}))})).sort((a:any,b:any)=>a.dist-b.dist);
   setSafePoints(pts);setSpMsg(pts.length?`${pts.length} places within 3 km (OpenStreetMap — verify before relying).`:'No mapped safe points within 3 km. Go to nearest police station, hospital, petrol pump or crowded shop; call 112.');
  }catch{setSafePoints([]);setSpMsg('Could not reach OpenStreetMap (offline?). Go to nearest police station, hospital, petrol pump or crowded shop; call 112.')}
 }
 const exportJSON=(name:string,data:any)=>{const b=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=name;a.click()};

 if(splash)return <div className="splash" role="status" aria-label="SafeNet loading">
   <div className="splashRing"><img src="/safenet-logo.svg" alt="SafeNet logo"/></div>
   <h1>SafeNet</h1><p>Your voice. Your safety. Help on the way.</p></div>;
 if(decoy)return <div className="decoy"><h1>Notes</h1><p>Shopping: milk, bread, vegetables.</p><p>Revise chapter 4.</p>
  <button className="ghost" onClick={()=>{const p=prompt('PIN');if(p===st.settings.standDownPin)setDecoy(false)}}>•••</button></div>;
 if(!session&&!authSkipped&&!st.profile.onboarded)
   return <AuthScreen onSignedIn={onSignedIn} onSkip={()=>{setAuthSkipped(true);localStorage.setItem('safenet-auth-skipped','1')}}/>;
 if(!st.profile.onboarded)return <Onboarding setSt={setSt} session={session} enqueue={enqueue}/>;

 const msg=alertMessage(st.profile.name,active?.level||3,loc);
 return <div className="app">
  <header>
   <div className="brand"><img src="/safenet-logo.svg" alt=""/><div><strong>SafeNet</strong>
    <span className="muted small block">Your voice. Your safety. Help on the way.</span></div></div>
   <span className={online?'pill ok':'pill warn'}>{online?'Online':'Offline — queueing'}</span></header>
  <div className="syncBar"><span>{session?syncMsg:'Using this device only — sign in to sync your circle'}
    {pendingOps>0?` · ${pendingOps} waiting to sync`:''}</span>
   {session?<button className="linkBtn" onClick={()=>{pullCloud(session);processQueue()}}>Sync now</button>
    :<button className="linkBtn" onClick={()=>setTab('settings')}>Sign in</button>}</div>
  {installPrompt&&<div className="installBar"><span>Install SafeNet on this phone for one-tap opening.</span>
   <button className="primaryBtn" onClick={async()=>{installPrompt.prompt();await installPrompt.userChoice;setInstallPrompt(null)}}>Install app</button></div>}
  <div className="disclaimer">SafeNet is <b>not</b> a replacement for <b>112</b>. Automatic SMS/voice/push alerts need the provider phase — until then you confirm each message/call. <a href="tel:112"><b>Call 112</b></a></div>
  {active&&<div className="incidentBar"><b>{levelName(active.level)} active</b> since {fmtTime(active.startedAt)} · {active.trigger}
   {active.owner?<> · <b>{active.owner} is coming / owns response</b></>:<> · No guardian acknowledgement yet</>}
   <div className="row"><button onClick={()=>startIncident(Math.min(4,active.level+1) as Level,'Manual escalation')}>Escalate level</button>
   <button onClick={()=>{const p=prompt('Stand-down PIN or safe word');if(p===st.settings.standDownPin||p?.toLowerCase()===st.settings.safeWord.toLowerCase())standDown('PIN/safe word');else alert('Wrong PIN/safe word. Incident stays active.')}}>Stand down (PIN)</button></div></div>}
  {guardianCall&&<div className="callCard"><h2>Guardian Call</h2>
   <p>{st.settings.lang==='hi'?'“Main yahin hoon, behan, aa raha hoon tujhe lene. Kya tumhe madad chahiye?”':'“I am here, I am coming to get you. Do you need help?”'}</p>
   <p className="muted">Silence for {st.settings.silenceSeconds}s alerts guardians. {heard&&<>Heard: “{heard}”</>}</p>
   <div className="row"><button className="danger" onClick={()=>{clearTimeout(silenceTimer.current);startIncident(3,'Tapped Madad');setGuardianCall(false)}}>Madad / Help</button>
   <button className="okBtn" onClick={()=>standDown('Tapped Main theek hoon')}>Main theek hoon / I am safe</button></div></div>}
  <main>
  {tab==='home'&&<section><h1>Namaste{st.profile.name?', '+st.profile.name:''}</h1>
   <p className="muted">Other apps send an alert. SafeNet coordinates response until you are safe.</p>
   <div className="grid">
    <button className="cardBtn primary" onClick={startGuardianCall}>Guardian Call check<small>Hands-free voice check. Silence alerts guardians.</small></button>
    <button className="cardBtn" onClick={()=>startIncident(2,'Discreet tap trigger')}>Silent SOS (L2)<small>Discreet trigger.</small></button>
    <button className="cardBtn dangerCard" onClick={()=>startIncident(3,'Emergency trigger')}>Emergency (L3)<small>Incident + location for guardians.</small></button>
    <a className="cardBtn linkCard" href="tel:112">Call 112<small>India emergency. First in real danger.</small></a></div>
   <div className="card"><h2>Voice trigger</h2><p>Phrase: <b>“{st.settings.triggerPhrase}”</b>. Mic only while listening in this tab — browsers cannot listen in the background; the Android app and pendant cover that.</p>
    <button onClick={listenForTrigger} disabled={listeningTrigger}>{listeningTrigger?'Listening… say your phrase':'Listen for trigger phrase'}</button>
    {!recognitionSupported()&&<p className="muted">Voice recognition unsupported here — tap triggers work.</p>}{heard&&<p className="muted">Last heard: “{heard}”</p>}</div>
   <div className="card"><h2>Your location</h2>
    {loc?<p>{loc.lat.toFixed(5)}, {loc.lng.toFixed(5)} · ±{Math.round(loc.accuracy)} m · {fmtTime(loc.at)} · <a target="_blank" rel="noreferrer" href={mapsLink(loc.lat,loc.lng)}>Google Maps</a></p>
    :<p className="muted">Used only with your permission, for incidents/journeys/safe points.</p>}
    {locErr&&<p className="err">{locErr}</p>}
    <div className="row"><button onClick={()=>getLocation(false)}>Get my location</button>
    <button onClick={()=>{audit('Location link copied by user','location_shared');navigator.clipboard?.writeText(loc?mapsLink(loc.lat,loc.lng):'');alert(loc?'Location link copied.':'Get location first.')}}>Copy location link</button></div>
    <MapView loc={loc} trail={active?.trail||[]} zones={st.zones}/>
    {st.zones.length>0&&<ul>{st.zones.map(z=><li key={z.id}>{z.name}: {loc?(haversineM(loc,z)<=z.radiusM?'Inside':'Outside ('+Math.round(haversineM(loc,z))+' m)'):'unknown'}</li>)}</ul>}</div>
   {active&&<div className="card"><h2>Alert guardians now</h2>
    <p className="muted">Tap each guardian — the message with your live location is ready, you press send. Automatic SMS/voice/push starts with the provider phase; the incident and location trail already sync to SafeNet cloud when you are signed in.</p>
    <p className="preview">{msg}</p>{sortedGuardians.length===0&&<p className="err">No guardians yet — add in Guardians tab.</p>}
    {sortedGuardians.map(g=><div key={g.id} className="row between"><span><b>{g.name}</b> ({g.relation})</span><span className="row">
     <a className="btn" href={waHref(g.phone,msg)} target="_blank" rel="noreferrer" onClick={()=>audit('WhatsApp alert opened for '+g.name,'alert_opened')}>WhatsApp</a>
     <a className="btn" href={smsHref(g.phone,msg)} onClick={()=>audit('SMS alert opened for '+g.name,'alert_opened')}>SMS</a>
     <a className="btn" href={`tel:+${normalizePhone(g.phone)}`}>Call</a></span></div>)}
    <h3>Guardian acknowledgements</h3>
    {active.acknowledgements&&active.acknowledgements.length>0
      ?<ul>{active.acknowledgements.map((a,i)=><li key={i}>{fmtTime(a.at)} — <b>{a.guardianName}</b>: {a.status.replace('_',' ')}{a.note?' · '+a.note:''}</li>)}</ul>
      :<p className="muted">No acknowledgement yet. Accepted guardians acknowledge from their signed-in SafeNet; status appears here automatically.</p>}
    <button onClick={refreshAcks}>Refresh acknowledgements</button>
    <h3>Response timeline</h3><ul>{active.timeline.map((t,i)=><li key={i}>{fmtTime(t.at)} — {t.text}</li>)}</ul></div>}
   {st.queue.length>0&&<div className="card"><h2>Sync queue ({st.queue.length})</h2>
    <ul>{st.queue.slice(0,10).map(q=><li key={q.id}>{fmtTime(q.at)} — {q.text}</li>)}</ul>
    {session
      ?<button disabled={!online} onClick={processQueue}>{online?'Sync now':'Waiting for internet…'}</button>
      :<button onClick={()=>setSt(s=>({...s,queue:s.queue.filter(q=>q.op)}))}>Clear local notes</button>}</div>}
  </section>}
  {tab==='guardians'&&<Guardians st={st} setSt={setSt} msg={msg} audit={audit} session={session} enqueue={enqueue}/>}
  {tab==='journey'&&<Journey st={st} setSt={setSt} now={now} startIncident={startIncident} session={session} enqueue={enqueue} audit={audit}/>}
  {tab==='places'&&<section><h1>Safe points & zones</h1>
   <div className="card"><h2>Nearby safe-type places</h2><p className="muted">Police/hospital/pharmacy/fuel from OpenStreetMap. Institution-verified safe points are the next phase; map data — verify yourself.</p>
   <button onClick={findSafePoints}>Find near me</button>{spMsg&&<p>{spMsg}</p>}
   <ul>{safePoints.map((p,i)=><li key={i}><b>{p.name}</b> ({p.type}) · {p.dist} m · <a target="_blank" rel="noreferrer" href={`https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`}>Directions</a></li>)}</ul></div>
   <Zones st={st} setSt={setSt} loc={loc} session={session} enqueue={enqueue}/></section>}
  {tab==='vault'&&<Vault st={st} setSt={setSt} loc={loc} exportJSON={exportJSON}/>}
  {tab==='iris'&&<IrisPanel st={st} active={active} online={online} session={session} enqueue={enqueue} setSt={setSt}/>}
  {tab==='settings'&&<SettingsTab st={st} setSt={setSt} setDecoy={setDecoy} audit={audit}
     session={session} onSignedIn={onSignedIn} onSignOut={doSignOut} syncMsg={syncMsg} enqueue={enqueue}/>}
  </main>
  <nav>{([['home','Home'],['guardians','Guardians'],['journey','Journey'],['places','Places'],['vault','Vault'],['iris','Iris'],['settings','Settings']] as [Tab,string][]).map(([t,l])=>
   <button key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{l}</button>)}</nav>
 </div>;
}

function AuthScreen({onSignedIn,onSkip}:{onSignedIn:(s:Session)=>void;onSkip?:()=>void}){
 const [mode,setMode]=useState<'google'|'phone'|'email'>('google');
 const [email,setEmail]=useState('');const [password,setPassword]=useState('');const [name,setName]=useState('');
 const [phone,setPhone]=useState('');const [otp,setOtp]=useState('');const [otpSent,setOtpSent]=useState(false);
 const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [info,setInfo]=useState('');
 const run=async(fn:()=>Promise<void>)=>{setBusy(true);setError('');setInfo('');
   try{await fn()}catch(e:any){setError(e?.message||'Something went wrong. Try again.')}finally{setBusy(false)}};
 return <div className="app narrow">
  <div className="authHead"><img src="/safenet-logo.svg" alt="SafeNet logo"/>
   <h1>SafeNet</h1><p className="muted">Your voice. Your safety. Help on the way.</p></div>
  <a className="call112" href="tel:112">Call 112 — emergency, no sign-in needed</a>
  <div className="card">
   <div className="row authTabs">
    <button className={mode==='google'?'activeTab':''} onClick={()=>setMode('google')}>Google</button>
    <button className={mode==='phone'?'activeTab':''} onClick={()=>setMode('phone')}>Phone OTP</button>
    <button className={mode==='email'?'activeTab':''} onClick={()=>setMode('email')}>Email</button>
   </div>
   {mode==='google'&&<div>
     <p className="muted">Sign in with your Google account. Your guardian circle, journeys and incidents sync to SafeNet cloud.</p>
     <button className="primaryBtn wide" onClick={()=>{window.location.href=googleAuthUrl(window.location.origin+'/')}}>Continue with Google</button>
   </div>}
   {mode==='phone'&&<div>
     <label>Mobile number<input value={phone} onChange={e=>setPhone(e.target.value)} inputMode="tel" placeholder="10-digit mobile"/></label>
     {!otpSent
       ?<button className="primaryBtn wide" disabled={busy} onClick={()=>run(async()=>{
          if(!validIndianPhone(phone))throw new Error('Enter a valid 10-digit Indian mobile number.');
          await sendPhoneOtp(phone);setOtpSent(true);setInfo('OTP sent. Enter the 6-digit code.');})}>Send OTP</button>
       :<><label>OTP code<input value={otp} onChange={e=>setOtp(e.target.value)} inputMode="numeric" placeholder="6-digit code"/></label>
         <button className="primaryBtn wide" disabled={busy} onClick={()=>run(async()=>{onSignedIn(await verifyPhoneOtp(phone,otp))})}>Verify & sign in</button></>}
     <p className="muted small">Phone OTP goes live when the SMS provider (MSG91/DLT) is enabled. Until then Google/email sign-in works fully.</p>
   </div>}
   {mode==='email'&&<div>
     <label>Your name (new account)<input value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Priya"/></label>
     <label>Email<input value={email} onChange={e=>setEmail(e.target.value)} inputMode="email" placeholder="you@example.com"/></label>
     <label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 6 characters"/></label>
     <div className="row">
      <button className="primaryBtn" disabled={busy} onClick={()=>run(async()=>{onSignedIn(await signInWithEmail(email,password))})}>Sign in</button>
      <button disabled={busy} onClick={()=>run(async()=>{
        const s=await signUpWithEmail(email,password,name);
        if(s)onSignedIn(s);else setInfo('Account created. Confirm your email from your inbox, then sign in.');})}>Create account</button>
     </div>
   </div>}
   {error&&<p className="err">{error}</p>}{info&&<p className="okText">{info}</p>}
   <p className="muted small">Free for the girl. No subscription, no ads, location never sold. SafeNet complements 112 — it never replaces it.</p>
   {onSkip&&<button className="linkBtn" onClick={onSkip}>Use on this device without an account</button>}
  </div></div>;
}

function Onboarding({setSt,session,enqueue}:any){
 const [name,setName]=useState('');const [phone,setPhone]=useState('');const [city,setCity]=useState('');
 const [gName,setGName]=useState('');const [gPhone,setGPhone]=useState('');const [rel,setRel]=useState('Mother');
 return <div className="app narrow"><div className="authHead"><img src="/safenet-logo.svg" alt="SafeNet logo"/>
  <h1>SafeNet</h1><p className="muted">Your voice. Your safety. Help on the way.</p></div>
  <a className="call112" href="tel:112">Call 112 — emergency</a>
  <div className="card"><h2>Your profile</h2>
  <label>Your name<input value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Priya"/></label>
  <label>Your mobile<input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="10-digit mobile"/></label>
  <label>City<input value={city} onChange={e=>setCity(e.target.value)} placeholder="e.g. Lucknow"/></label>
  <h2>First guardian</h2>
  <label>Guardian name<input value={gName} onChange={e=>setGName(e.target.value)} placeholder="e.g. Mummy"/></label>
  <label>Relation<select value={rel} onChange={e=>setRel(e.target.value)}>{['Mother','Father','Brother','Sister','Friend','Roommate','Teacher','Other'].map(r=><option key={r}>{r}</option>)}</select></label>
  <label>Guardian mobile<input value={gPhone} onChange={e=>setGPhone(e.target.value)} placeholder="10-digit mobile"/></label>
  <button className="primaryBtn wide" onClick={()=>{if(!name.trim())return alert('Enter your name');if(gPhone&&!validIndianPhone(gPhone))return alert('Guardian phone invalid — 10-digit Indian mobile.');
   const guardian:Guardian|null=gName&&gPhone?{id:uid(),name:gName,relation:rel,phone:gPhone,priority:1,sharing:true,status:'invited'}:null;
   setSt((s:State)=>({...s,profile:{name,phone,city,onboarded:true},guardians:guardian?[guardian]:[]}));
   if(session){
     enqueue('Profile sync',{table:'profiles',method:'POST',body:{id:session.user.id,full_name:name,
       phone:phone?normalizePhone(phone):null}});
     if(guardian)enqueue('Guardian added',{table:'guardian_links',method:'POST',kind:'guardian',localId:guardian.id,
       body:{user_id:session.user.id,guardian_name:gName,guardian_phone:normalizePhone(gPhone),relation:rel,priority:1,status:'invited',can_view_location:true}});
   }}}>Start SafeNet</button>
  <p className="muted small">{session?'Your profile and guardian circle sync to SafeNet cloud with row-level security.':'Data stays on this device until you sign in. Nothing is uploaded without an account.'}</p></div></div>;
}

function Guardians({st,setSt,msg,audit,session,enqueue}:any){
 const [name,setName]=useState('');const [phone,setPhone]=useState('');const [rel,setRel]=useState('Mother');
 const sorted=[...st.guardians].sort((a:Guardian,b:Guardian)=>a.priority-b.priority);
 const syncGuardian=(g:Guardian,patch:Record<string,unknown>)=>{
   if(session&&g.remoteId)enqueue('Guardian updated',{table:'guardian_links',method:'PATCH',query:`id=eq.${g.remoteId}`,body:patch});};
 return <section><h1>Guardians</h1><p className="muted">Priority 1 is alerted first in escalation. Alert message:</p><p className="preview">{msg}</p>
  <div className="card"><h2>Add guardian</h2>
  <label>Name<input value={name} onChange={e=>setName(e.target.value)}/></label>
  <label>Relation<select value={rel} onChange={e=>setRel(e.target.value)}>{['Mother','Father','Brother','Sister','Friend','Roommate','Teacher','College security','Other'].map(r=><option key={r}>{r}</option>)}</select></label>
  <label>Mobile<input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="10-digit mobile"/></label>
  <button className="primaryBtn" onClick={()=>{if(!name.trim()||!validIndianPhone(phone))return alert('Enter name + valid 10-digit Indian mobile.');
   const g:Guardian={id:uid(),name,relation:rel,phone,priority:st.guardians.length+1,sharing:true,status:'invited'};
   setSt((s:State)=>({...s,guardians:[...s.guardians,g]}));setName('');setPhone('');
   if(session)enqueue('Guardian added',{table:'guardian_links',method:'POST',kind:'guardian',localId:g.id,
     body:{user_id:session.user.id,guardian_name:name,guardian_phone:normalizePhone(phone),relation:rel,priority:g.priority,status:'invited',can_view_location:true}});
   audit('Guardian added: '+name,'guardian_added')}}>Add guardian</button>
  <p className="muted small">Guardians get an invite status in SafeNet cloud. When they sign in with the same phone, they can accept and acknowledge incidents.</p></div>
  {sorted.map((g:Guardian,i:number)=><div key={g.id} className="card row between"><div><b>#{g.priority} {g.name}</b> · {g.relation}<br/>
   <span className="muted">{g.phone} · sharing {g.sharing?'ON':'OFF (revoked)'}{g.status?' · '+g.status:''}{g.remoteId?' · synced':session?' · sync pending':' · on this device'}</span></div>
   <div className="row"><button disabled={i===0} onClick={()=>{
     setSt((s:State)=>({...s,guardians:s.guardians.map(x=>x.id===g.id?{...x,priority:x.priority-1}:x.priority===g.priority-1?{...x,priority:x.priority+1}:x)}));
     syncGuardian(g,{priority:g.priority-1});}}>↑</button>
   <button onClick={()=>{setSt((s:State)=>({...s,guardians:s.guardians.map(x=>x.id===g.id?{...x,sharing:!x.sharing}:x)}));
     syncGuardian(g,{can_view_location:!g.sharing,status:!g.sharing?'invited':'revoked'});
     audit(`Sharing ${g.sharing?'revoked for':'restored for'} ${g.name}`,'sharing_changed')}}>{g.sharing?'Revoke sharing':'Restore'}</button>
   <a className="btn" target="_blank" rel="noreferrer" href={waHref(g.phone,'SafeNet test alert — please confirm you received this. '+msg)} onClick={()=>audit('Test alert opened for '+g.name,'alert_opened')}>Test WhatsApp</a>
   <button onClick={()=>{if(confirm('Remove '+g.name+'?')){
     setSt((s:State)=>({...s,guardians:s.guardians.filter(x=>x.id!==g.id)}));
     if(session&&g.remoteId)enqueue('Guardian removed',{table:'guardian_links',method:'DELETE',query:`id=eq.${g.remoteId}`});
     audit('Guardian removed: '+g.name,'guardian_removed')}}}>Remove</button></div></div>)}
 </section>;
}

function Journey({st,setSt,now,startIncident,session,enqueue,audit}:any){
 const [dest,setDest]=useState('');const [mins,setMins]=useState(30);const j=st.journey;
 const remain=j?Math.max(0,Math.ceil((j.dueAt-now)/1000)):0;
 const patchJourney=(status:string,extra:Record<string,unknown>={})=>{
   if(session&&j?.remoteId)enqueue('Journey '+status,{table:'journeys',method:'PATCH',query:`id=eq.${j.remoteId}`,body:{status,...extra}});};
 return <section><h1>Safe Journey</h1><p className="muted">Where + by when. No check-in → voice prompt → escalate to guardians.</p>
  {!j||j.status==='arrived'||j.status==='cancelled'?<div className="card"><label>Destination<input value={dest} onChange={e=>setDest(e.target.value)} placeholder="Hostel / Home / College"/></label>
   <label>Expected minutes<input type="number" min={1} value={mins} onChange={e=>setMins(+e.target.value)}/></label>
   <button className="primaryBtn" onClick={()=>{if(!dest.trim())return alert('Enter destination');
    const journey:JourneyT={id:uid(),destination:dest,minutes:mins,startedAt:Date.now(),dueAt:Date.now()+mins*60000,status:'active'};
    setSt((s:State)=>({...s,journey}));
    if(session)enqueue('Journey started',{table:'journeys',method:'POST',kind:'journey',localId:journey.id,body:{
      user_id:session.user.id,destination_label:dest,expected_minutes:mins,status:'active',
      started_at:new Date(journey.startedAt).toISOString(),expected_arrival_at:new Date(journey.dueAt).toISOString()}});
    audit('Safe Journey started: '+dest,'journey_started')}}>Start journey</button>
   <p className="muted small">Keep SafeNet open during the journey — browsers pause location in the background. The Android app keeps a visible foreground service.</p></div>
  :<div className="card"><h2>To: {j.destination}</h2><p>Status: <b>{j.status}</b> · Due {fmtTime(j.dueAt)}{j.status==='active'&&<> · {Math.floor(remain/60)}m {remain%60}s left</>}</p>
   {j.status==='overdue'&&<p className="err">Overdue — arrived safely? If there is no response, escalate.</p>}
   <div className="row"><button className="okBtn" onClick={()=>{setSt((s:State)=>({...s,journey:{...j,status:'arrived'}}));
     patchJourney('arrived',{arrived_at:new Date().toISOString()});audit('Safe Journey arrived: '+j.destination,'journey_arrived')}}>I have arrived</button>
   <button onClick={()=>{const dueAt=Date.now()+10*60000;setSt((s:State)=>({...s,journey:{...j,dueAt,status:'active'}}));
     patchJourney('active',{expected_arrival_at:new Date(dueAt).toISOString()})}}>+10 min</button>
   <button className="danger" onClick={()=>{startIncident(3,'Safe Journey overdue');
     setSt((s:State)=>({...s,journey:{...j,status:'escalated'}}));patchJourney('escalated')}}>Escalate to incident</button>
   <button onClick={()=>{setSt((s:State)=>({...s,journey:{...j,status:'cancelled'}}));patchJourney('cancelled')}}>Cancel journey</button></div></div>}
 </section>;
}

function Zones({st,setSt,loc,session,enqueue}:any){
 const [name,setName]=useState('');const [lat,setLat]=useState('');const [lng,setLng]=useState('');const [radius,setRadius]=useState(200);
 return <div className="card"><h2>Safety zones</h2><p className="muted">Home/college/hostel. Outside a zone is context you control, not an alarm by itself.</p>
  <label>Zone name<input value={name} onChange={e=>setName(e.target.value)} placeholder="Home"/></label>
  <button disabled={!loc} onClick={()=>{setLat(String(loc.lat));setLng(String(loc.lng))}}>Use my current location</button>
  <label>Latitude<input value={lat} onChange={e=>setLat(e.target.value)}/></label>
  <label>Longitude<input value={lng} onChange={e=>setLng(e.target.value)}/></label>
  <label>Radius (m)<input type="number" value={radius} onChange={e=>setRadius(+e.target.value)}/></label>
  <button className="primaryBtn" onClick={()=>{if(!name||isNaN(+lat)||isNaN(+lng))return alert('Enter name + valid lat/lng.');
   const zone={id:uid(),name,lat:+lat,lng:+lng,radiusM:Math.min(5000,Math.max(25,radius))};
   setSt((s:State)=>({...s,zones:[...s.zones,zone]}));setName('');
   if(session)enqueue('Safety zone added',{table:'safety_zones',method:'POST',kind:'zone',localId:zone.id,body:{
     user_id:session.user.id,name,latitude:+lat,longitude:+lng,radius_meters:zone.radiusM}})}}>Add zone</button>
  <ul>{st.zones.map((z:any)=><li key={z.id}><b>{z.name}</b> · {z.radiusM} m {loc?`· ${haversineM(loc,z)<=z.radiusM?'inside':'outside'}`:''} <button onClick={()=>{
    setSt((s:State)=>({...s,zones:s.zones.filter((x:any)=>x.id!==z.id)}));
    if(session&&z.remoteId)enqueue('Safety zone removed',{table:'safety_zones',method:'DELETE',query:`id=eq.${z.remoteId}`});
  }}>Remove</button></li>)}</ul></div>;
}

function Vault({st,setSt,loc,exportJSON}:any){
 const [note,setNote]=useState('');
 return <section><h1>Evidence Vault & history</h1>
  <div className="card"><p className="muted">Notes are stored on this device only and are <b>not encrypted yet</b> — client-side encryption comes before cloud upload, and SafeNet will not claim it before it is real. Export and keep the file safely.</p>
  <label>Timestamped note<textarea value={note} onChange={e=>setNote(e.target.value)} placeholder="What happened, who, where…"/></label>
  <button className="primaryBtn" onClick={()=>{if(!note.trim())return;setSt((s:State)=>({...s,evidence:[{id:uid(),at:Date.now(),note,loc:loc||undefined},...s.evidence]}));setNote('')}}>Save note{loc?' + location':''}</button>
  <ul>{st.evidence.map((e:any)=><li key={e.id}>{fmtTime(e.at)} — {e.note}{e.loc?` (${e.loc.lat.toFixed(4)},${e.loc.lng.toFixed(4)})`:''}</li>)}</ul>
  <div className="row"><button onClick={()=>exportJSON('safenet-evidence.json',st.evidence)}>Export evidence JSON</button>
  <button onClick={()=>exportJSON('safenet-incidents.json',st.incidents)}>Export incidents JSON</button></div></div>
  <div className="card"><h2>Incident history</h2>{st.incidents.length===0&&<p className="muted">No incidents yet. Practise a Guardian Call with your guardians.</p>}
  {st.incidents.map((i:any)=><details key={i.id}><summary>{levelName(i.level)} · {fmtTime(i.startedAt)} · {i.status} · {i.trigger}</summary>
   <ul>{i.timeline.map((t:any,k:number)=><li key={k}>{fmtTime(t.at)} — {t.text}</li>)}</ul>{i.standDownReason&&<p>Stood down: {i.standDownReason}</p>}</details>)}</div>
  <div className="card"><h2>Anti-stalking audit</h2><p className="muted">Location shares, sharing changes and safety events in this app. Revoke guardian sharing anytime in Guardians.</p>
  <ul>{st.audit.map((a:any,i:number)=><li key={i}>{fmtTime(a.at)} — {a.text}</li>)}</ul></div></section>;
}

function IrisPanel({st,active,online,session,enqueue,setSt}:any){
 const [subject,setSubject]=useState('');const [message,setMessage]=useState('');
 return <section><h1>Iris Control Panel</h1>
  <p className="muted">Iris is the head of the SafeNet control panel — the same iris, not a different AI. Iris manages the whole circle: guardians, responders, incidents and data safety.</p>
  <div className="card"><h2>Iris — Head of Control Panel</h2>
   <p>Status: <b>{online?'Online':'Offline — queueing'}</b> · Account: <b>{session?'Signed in, cloud sync on':'This device only'}</b> · Circle: <b>{st.guardians.length} guardian(s)</b> · Active incident: <b>{active?levelName(active.level):'None'}</b></p>
   <p className="muted">Iris connects through a secure backend with scoped permissions — never through owner passwords or master keys inside this app. Every iris action is logged; sensitive actions need owner/user approval; emergency actions follow pre-approved rules.</p></div>
  <div className="card"><h2>Who can see what</h2><ul>
   <li><b>Owner (Vaishnav):</b> full control + recovery key. Only the owner can approve break-glass access.</li>
   <li><b>Iris:</b> manages incidents and watches for leaks; short-lived, limited access only for an active task/incident.</li>
   <li><b>Employees/responders:</b> only the assigned incident, masked minimum data, limited time. No bulk export, no raw database.</li>
   <li><b>Guardians:</b> only their own girl's active incident/journey location while sharing is on.</li></ul>
   <p className="muted">Owner vault: <b>Locked</b> — keys live in an owner-controlled vault/KMS, never in app code. Database row-level security is already enforced in SafeNet cloud.</p></div>
  <div className="card"><h2>Iris Automated Control Center</h2>
   <p className="muted">Iris monitors incidents, tracking freshness, journeys, Guardian Call outcomes, escalation timers, guardian acknowledgements, device health, user queries, employee access and system health — so a large monitoring team is not needed. Owner + iris + few trained responders; humans handle critical incidents, sensitive access and legal/police matters. Iris is never the sole emergency responder — 112 and direct guardian alerts always remain.</p>
   <ul>
    <li>Active incidents: <b>{active?levelName(active.level):'0'}</b> · Unacknowledged: <b>{active&&!active.owner?'1':'0'}</b></li>
    <li>Guardians in circle: <b>{st.guardians.length}</b> · Journey: <b>{st.journey?st.journey.status:'none'}</b> · Sync queue: <b>{st.queue.length}</b></li>
    <li>Overdue journeys are marked automatically in SafeNet cloud every minute.</li>
    <li>Automation: auto-log/prioritise, remind/retry/escalate by approved rules, routine queries by template, drafts for human approval.</li>
   </ul>
   <p className="muted small">Backend phase: automatic SMS/voice/push dispatch and employee console enforcement arrive with the provider/Edge Function phase. Incident, journey, location and audit data already sync when signed in.</p></div>
  <div className="card"><h2>Iris Suspicious Activity Watch</h2>
   <p className="muted">Iris watches safety signals (route deviation, unexpected stop, overdue journey, duress PIN, silence, device offline in an incident) and insider signals (unusual login, bulk viewing, export attempts). Response: log → risk score → ask “Are you safe?” / alert owner → limit or revoke → escalate only by pre-approved rules. Iris only uses consented signals — no secret surveillance, and false alarms are checked first.</p>
   {(()=>{const feed=st.audit.filter((a:any)=>/duress|offline|silence|escalat|revoked|overdue|incident started/i.test(a.text)).slice(0,10);
    return feed.length===0?<p className="muted">No suspicious activity recorded yet. Severity, reason and action taken will appear here.</p>
    :<ul>{feed.map((a:any,i:number)=><li key={i}>{fmtTime(a.at)} — <b>{/duress/i.test(a.text)?'High':/silence|escalat/i.test(a.text)?'Medium':'Low'}</b> — {a.text} · Action: logged{/duress|silence/i.test(a.text)?' + escalated by rule':''}</li>)}</ul>})()}
  </div>
  <div className="card"><h2>Ask iris / support</h2>
   {session?<>
    <label>Subject<input value={subject} onChange={e=>setSubject(e.target.value)} placeholder="e.g. Guardian cannot accept invite"/></label>
    <label>Message<textarea value={message} onChange={e=>setMessage(e.target.value)} placeholder="How can iris help?"/></label>
    <button className="primaryBtn" onClick={()=>{if(!subject.trim()||!message.trim())return alert('Enter subject + message.');
      const q={id:uid(),subject,message,status:'open',at:Date.now()};
      setSt((s:State)=>({...s,supportQueries:[q,...s.supportQueries]}));
      enqueue('Support query',{table:'support_queries',method:'POST',body:{user_id:session.user.id,subject,message,status:'open'}});
      setSubject('');setMessage('')}}>Send to iris</button>
   </>:<p className="muted">Sign in to send a query to the iris control center.</p>}
   {st.supportQueries.length>0&&<ul>{st.supportQueries.map((q:any)=><li key={q.id}><b>{q.subject}</b> · {q.status} · {fmtTime(q.at)}
     {q.irisReply&&<><br/><span className="muted">Iris: {q.irisReply}</span></>}</li>)}</ul>}
  </div>
  <div className="card"><h2>Iris audit log</h2>
   {st.audit.length===0?<p className="muted">No activity yet.</p>:<ul>{st.audit.slice(0,20).map((a:any,i:number)=><li key={i}>{fmtTime(a.at)} — {a.text}</li>)}</ul>}
   <p className="muted small">No system can promise zero leaks; SafeNet's goal is that leaks are very hard, limited, and caught immediately.</p></div>
 </section>;
}

function SettingsTab({st,setSt,setDecoy,audit,session,onSignedIn,onSignOut,syncMsg,enqueue}:any){
 const s=st.settings;const upd=(p:any)=>setSt((x:State)=>({...x,settings:{...x.settings,...p}}));
 const [pinEntry,setPinEntry]=useState('');const [showAuth,setShowAuth]=useState(false);
 return <section><h1>Settings & privacy</h1>
  <div className="card"><h2>Account & sync</h2>
   {session?<><p>Signed in as <b>{session.user.email||session.user.phone||'SafeNet user'}</b></p>
     <p className="muted">{syncMsg}</p>
     <button onClick={onSignOut}>Sign out</button></>
    :showAuth?<AuthScreen onSignedIn={onSignedIn}/>
    :<><p className="muted">Sign in to sync guardians, journeys, incidents and location trail to SafeNet cloud, and to restore your circle on a new phone.</p>
      <button className="primaryBtn" onClick={()=>setShowAuth(true)}>Sign in / create account</button></>}
  </div>
  <div className="card">
  <label>Voice trigger phrase<input value={s.triggerPhrase} onChange={e=>{upd({triggerPhrase:e.target.value});
    if(session)enqueue('Profile sync',{table:'profiles',method:'PATCH',query:`id=eq.${session.user.id}`,body:{trigger_phrase:e.target.value}})}}/></label>
  <label>Safe word<input value={s.safeWord} onChange={e=>upd({safeWord:e.target.value})}/></label>
  <label>Stand-down PIN<input value={s.standDownPin} onChange={e=>upd({standDownPin:e.target.value})}/></label>
  <label>Duress PIN (decoy screen)<input value={s.duressPin} onChange={e=>upd({duressPin:e.target.value})}/></label>
  <label>Silence timeout (seconds)<input type="number" min={5} max={120} value={s.silenceSeconds} onChange={e=>upd({silenceSeconds:+e.target.value})}/></label>
  <label>Voice language<select value={s.lang} onChange={e=>{upd({lang:e.target.value});
    if(session)enqueue('Profile sync',{table:'profiles',method:'PATCH',query:`id=eq.${session.user.id}`,body:{language:e.target.value}})}}>
    <option value="hi">Hindi</option><option value="en">English</option></select></label>
  <label className="check"><input type="checkbox" checked={s.largeText} onChange={e=>upd({largeText:e.target.checked})}/> Large text</label>
  <label className="check"><input type="checkbox" checked={s.highContrast} onChange={e=>upd({highContrast:e.target.checked})}/> High contrast</label>
  <p className="muted">Location/mic only with your permission. Safe word and PINs stay on this device. No ads, no selling location, free for the girl.</p></div>
  <div className="card"><h2>Duress / decoy</h2><p className="muted">Forced to open the app? The duress PIN shows plain notes and logs the event for iris.</p>
  <label>Enter PIN<input value={pinEntry} onChange={e=>setPinEntry(e.target.value)} inputMode="numeric"/></label>
  <button onClick={()=>{if(pinEntry===s.duressPin){audit('Duress PIN used — decoy shown','duress_pin');setDecoy(true)}else alert('Not the duress PIN.')}}>Open</button></div>
  <div className="card"><h2>Profile</h2><p>{st.profile.name} · {st.profile.phone} · {st.profile.city}</p>
  <button onClick={()=>{if(confirm('Erase all SafeNet data from this device? Cloud data stays until deleted from your account.')){localStorage.removeItem(KEY);localStorage.removeItem('safenet-session');location.reload()}}}>Erase data from this device</button></div></section>;
}
