import {useEffect,useRef} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type {Loc,Zone} from '../lib/types';
export default function MapView({loc,trail,zones}:{loc:Loc|null;trail:Loc[];zones:Zone[]}){
 const ref=useRef<HTMLDivElement>(null);const map=useRef<L.Map|null>(null);const layer=useRef<L.LayerGroup|null>(null);
 useEffect(()=>{if(!ref.current||map.current)return;
  map.current=L.map(ref.current).setView([28.6139,77.209],12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap contributors'}).addTo(map.current);
  layer.current=L.layerGroup().addTo(map.current);
 },[]);
 useEffect(()=>{if(!map.current||!layer.current)return;layer.current.clearLayers();
  zones.forEach(z=>L.circle([z.lat,z.lng],{radius:z.radiusM,color:'#0f766e'}).addTo(layer.current!).bindPopup(z.name));
  if(trail.length>1)L.polyline(trail.map(p=>[p.lat,p.lng] as [number,number]),{color:'#b91c1c'}).addTo(layer.current);
  if(loc){L.circleMarker([loc.lat,loc.lng],{radius:9,color:'#b91c1c',fillOpacity:.8}).addTo(layer.current).bindPopup(`You · ±${Math.round(loc.accuracy)} m`);
   L.circle([loc.lat,loc.lng],{radius:loc.accuracy,color:'#b91c1c',weight:1}).addTo(layer.current);
   map.current.setView([loc.lat,loc.lng],Math.max(map.current.getZoom(),15));}
 },[loc,trail,zones]);
 return <div ref={ref} className="map" aria-label="Map of your location"/>;
}
