import {useEffect,useRef} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type {Loc,Zone} from '../lib/types';

export interface SafePointMarker{name:string;type?:string;lat:number;lng:number}

export default function MapView({loc,trail,zones,safePoints=[]}:{loc:Loc|null;trail:Loc[];zones:Zone[];safePoints?:SafePointMarker[]}){
 const ref=useRef<HTMLDivElement>(null);const map=useRef<L.Map|null>(null);const layer=useRef<L.LayerGroup|null>(null);
 useEffect(()=>{if(!ref.current||map.current)return;
  map.current=L.map(ref.current).setView([28.6139,77.209],12);
  // Canonical tile host (no {s} subdomains) so requests match the offline
  // tile cache keys saved by "Download current area". Tiles are cached by
  // the service worker; trail/zones/markers below are drawn locally and
  // keep working offline.
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
   {attribution:'© OpenStreetMap contributors',maxZoom:18}).addTo(map.current);
  layer.current=L.layerGroup().addTo(map.current);
 },[]);
 useEffect(()=>{if(!map.current||!layer.current)return;layer.current.clearLayers();
  zones.forEach(z=>{
   L.circle([z.lat,z.lng],{radius:z.radiusM,color:'#0f766e'}).addTo(layer.current!).bindPopup(z.name);
   L.circleMarker([z.lat,z.lng],{radius:5,color:'#0f766e',fillOpacity:.9}).addTo(layer.current!).bindPopup(z.name);
  });
  safePoints.forEach(p=>L.circleMarker([p.lat,p.lng],{radius:7,color:'#1d4ed8',fillColor:'#93c5fd',fillOpacity:.9})
   .addTo(layer.current!).bindPopup(`${p.name}${p.type?' · '+p.type:''}`));
  if(trail.length>1)L.polyline(trail.map(p=>[p.lat,p.lng] as [number,number]),{color:'#b91c1c'}).addTo(layer.current);
  trail.forEach((p,i)=>{if(i===0||i===trail.length-1)
   L.circleMarker([p.lat,p.lng],{radius:4,color:'#b91c1c',fillOpacity:.9}).addTo(layer.current!)
    .bindPopup(i===0?'Trail start':'Latest point')});
  if(loc){L.circleMarker([loc.lat,loc.lng],{radius:9,color:'#b91c1c',fillOpacity:.8}).addTo(layer.current).bindPopup(`You · ±${Math.round(loc.accuracy)} m`);
   L.circle([loc.lat,loc.lng],{radius:loc.accuracy,color:'#b91c1c',weight:1}).addTo(layer.current);
   map.current.setView([loc.lat,loc.lng],Math.max(map.current.getZoom(),15));}
 },[loc,trail,zones,safePoints]);
 return <div ref={ref} className="map" aria-label="Map of your location"/>;
}
