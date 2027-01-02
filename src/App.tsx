import { useEffect, useRef, useState } from 'react';
import { Inbox, ArrowUp, Camera, CameraOff, AudioLines, BrainCircuit, CalendarClock, Check, ChevronDown, CircleHelp, Command, ExternalLink, FileText, Fingerprint, Github, Globe, LayoutDashboard, ListTodo, LockKeyhole, Menu, MessageSquare, Mic, MicOff, Monitor, Plus, Radio, RefreshCw, Search, Settings2, ShieldCheck, SlidersHorizontal, Sparkles, Volume2, X, VolumeX, Zap } from 'lucide-react';
import { supabase, isConfigured, hasMagicLinkCallback } from './lib/supabase';
import * as THREE from 'three';
import MorningBrief from './MorningBrief';
import OfficeAgents from './OfficeAgents';
import WebsiteAccess from './WebsiteAccess';
import HandTrackingOverlay from './HandTrackingOverlay';
import RelayInbox from './RelayInbox';

type Message={role:'user'|'assistant';text:string};

async function readableFunctionError(error: unknown): Promise<string> {
 const fallback=error instanceof Error?error.message:'Unexpected error';
 const context=(error as any)?.context;
 if(context && typeof context.clone==='function'){
  try{
   const payload=await context.clone().json();
   if(payload?.code==='GROQ_RATE_LIMITED'){
    const seconds=Number(payload.retry_after_seconds);
    return seconds>0
     ?'Groq is temporarily rate-limiting ANUBIS. Your request is still in this chat; please try again in about '+seconds+' seconds.'
     :'Groq is temporarily rate-limiting ANUBIS. Your request is still in this chat; please try again in a little while.';
   }
   if(typeof payload?.error==='string')return payload.error;
  }catch{/* Use the SDK error if the response body is unavailable. */}
 }
 return fallback;
}

// iPhone Safari can capture very quiet speech at a low input level. Convert the
// recording to mono 16 kHz WAV and apply bounded RMS gain before Whisper upload.
// If Web Audio decoding is unavailable, preserve the original recording.
async function prepareQuietVoiceUpload(blob:Blob):Promise<File>{
 const fallback=()=>new File([blob],'anubis-voice-command.'+(blob.type.includes('mp4')?'m4a':blob.type.includes('ogg')?'ogg':'webm'),{type:blob.type||'audio/mp4'});
 let context:AudioContext|undefined;
 try{
  const AudioContextCtor=window.AudioContext||(window as any).webkitAudioContext;
  if(!AudioContextCtor)return fallback();
  context=new AudioContextCtor();
  const decoded=await context.decodeAudioData(await blob.arrayBuffer());
  const sourceLength=decoded.length;
  const mono=new Float32Array(sourceLength);
  for(let channel=0;channel<decoded.numberOfChannels;channel++){
   const samples=decoded.getChannelData(channel);
   for(let i=0;i<sourceLength;i++)mono[i]+=samples[i]/decoded.numberOfChannels;
  }
  let sumSquares=0,peak=0;
  for(let i=0;i<mono.length;i++){const v=mono[i];sumSquares+=v*v;peak=Math.max(peak,Math.abs(v));}
  const rms=Math.sqrt(sumSquares/Math.max(1,mono.length));
  // Do not amplify near-silence; cap gain to avoid turning background noise
  // into a dominant signal. Peak limiting prevents clipping.
  let gain=rms>0.0008?Math.min(8,0.055/rms):1;
  if(peak>0)gain=Math.min(gain,0.95/peak);
  const targetRate=16000;
  const outputLength=Math.max(1,Math.floor(sourceLength*targetRate/decoded.sampleRate));
  const pcm=new Int16Array(outputLength);
  for(let i=0;i<outputLength;i++){
   const position=i*decoded.sampleRate/targetRate;
   const left=Math.min(sourceLength-1,Math.floor(position));
   const right=Math.min(sourceLength-1,left+1);
   const fraction=position-left;
   const sample=(mono[left]*(1-fraction)+mono[right]*fraction)*gain;
   const limited=Math.max(-1,Math.min(1,sample));
   pcm[i]=limited<0?Math.round(limited*32768):Math.round(limited*32767);
  }
  const wav=new ArrayBuffer(44+pcm.length*2);
  const view=new DataView(wav);
  const write=(offset:number,value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i));};
  write(0,'RIFF');view.setUint32(4,36+pcm.length*2,true);write(8,'WAVE');
  write(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);
  view.setUint16(22,1,true);view.setUint32(24,targetRate,true);
  view.setUint32(28,targetRate*2,true);view.setUint16(32,2,true);
  view.setUint16(34,16,true);write(36,'data');view.setUint32(40,pcm.length*2,true);
  for(let i=0;i<pcm.length;i++)view.setInt16(44+i*2,pcm[i],true);
  return new File([wav],'anubis-voice-command.wav',{type:'audio/wav'});
 }catch{
  return fallback();
 }finally{
  if(context&&context.state!=='closed')try{await context.close();}catch{/* iOS may already have closed it. */}
 }
}


// Reject recordings that contain only silence or extremely low-level room noise.
// This runs on the original capture BEFORE quiet-voice gain is applied, so
// silence cannot be amplified into a hallucinated Whisper transcript.
async function hasSpeechActivity(blob:Blob):Promise<boolean>{
 let context:AudioContext|undefined;
 try{
  const AudioContextCtor=window.AudioContext||(window as any).webkitAudioContext;
  if(!AudioContextCtor)return true; // Preserve compatibility when decoding is unavailable.
  context=new AudioContextCtor();
  const audio=await context.decodeAudioData(await blob.arrayBuffer());
  if(audio.duration<0.75)return false;
  const mono=new Float32Array(audio.length);
  for(let channel=0;channel<audio.numberOfChannels;channel++){
   const samples=audio.getChannelData(channel);
   for(let i=0;i<audio.length;i++)mono[i]+=samples[i]/audio.numberOfChannels;
  }
  const frameSize=Math.max(1,Math.floor(audio.sampleRate*0.02));
  const levels:number[]=[];let total=0,peak=0;
  for(let start=0;start<mono.length;start+=frameSize){
   const end=Math.min(mono.length,start+frameSize);let sum=0;
   for(let i=start;i<end;i++){const v=mono[i];sum+=v*v;peak=Math.max(peak,Math.abs(v));}
   const level=Math.sqrt(sum/Math.max(1,end-start));levels.push(level);total+=sum;
  }
  const overall=Math.sqrt(total/Math.max(1,mono.length));
  const sorted=[...levels].sort((a,b)=>a-b);
  const noiseFloor=sorted[Math.floor(sorted.length*0.35)]||0;
  const threshold=Math.max(0.0035,noiseFloor*2.2);
  const activeFrames=levels.filter(level=>level>threshold).length;
  // Require sustained energy, not a single click or microphone activation pop.
  return overall>0.0022&&peak>0.012&&activeFrames>=4;
 }catch{
  return true; // A decoder limitation must not disable otherwise-working microphones.
 }finally{
  if(context&&context.state!=='closed')try{await context.close();}catch{/* Ignore browser cleanup errors. */}
 }
}

type Project={id:string;name:string;description?:string|null;repository_url?:string|null;status:string;source_type:string};
type Reminder={id:string;title:string;due_at?:string|null;status:string;recurrence:string};
type ActionRequest={id:string;summary:string;status:string;risk_level:string;created_at:string};
type RemoteDevice={id:string;device_name:string;created_at:string;last_seen_at?:string|null;revoked_at?:string|null};
type RemoteCommand={id:string;device_id:string;command:{type:string;app?:string;site?:string;query?:string};status:string;result?:{message?:string}|null;created_at:string};
type AhbaTallyReport={report_date:string;last_activity_at:string|null;last_activity_by:string|null;imported_rows:number;manual_corrections:number;leonardo_updated:boolean;checked_at:string};
function parseRemoteCommands(text:string){
 const q=text.toLowerCase();
 const folderMatch=text.match(/\b(organize|organise|clean up|scan|inspect|list|show|find duplicates)\s+(?:the\s+)?(?:files\s+in\s+)?(?:in\s+)?(?:my\s+)?(downloads|documents|desktop|pictures|videos|music)\b/i);
 if(folderMatch){
  const action=folderMatch[1].toLowerCase();
  const type=action==='organize'||action==='organise'?'file_organize':action==='list'||action==='show'?'file_list':'file_scan';
  return [{type,app:folderMatch[2]}] as Array<Record<string,string>>;
 }

 if(!/\b(open|launch|start|visit|go to|check|search|look\s*up|find)\b/.test(q))return [] as Array<Record<string,string>>;
 const commands:Array<Record<string,string>>=[];
 const add=(type:string,key:string,value:string,extra?:Record<string,string>)=>{
  if(!commands.some(x=>x.type===type&&x[key]===value&&x.query===(extra?.query??'')))commands.push({type,[key]:value,...extra});
 };
 const youtubePatterns=[
  // Explicit destination-first voice commands: "open YouTube and search for ..."
  /\\b(?:open|launch|start|visit|go\\s+to)\\s+youtube(?:\\s+(?:and|then))?\\s+(?:search|look\\s*up|find)\\s+(?:for\\s+)?(.+)$/i,
  // Search-first commands: "search for ... on YouTube"
  /\\b(?:search|look\\s*up|find)\\s+(?:for\\s+)?(.+?)\\s+(?:on|in)\\s+youtube\\b/i,
  // Destination-first shorthand: "YouTube, search for ..." or "search YouTube for ..."
  /\\byoutube\\b.*?\\b(?:search|look\\s*up|find)\\s+(?:for\\s+)?(.+)$/i,
  /\\b(?:search|look\\s*up|find)\\s+youtube\\s+(?:for\\s+)?(.+)$/i
 ];
 let youtubeQuery='';
 for(const pattern of youtubePatterns){
  const match=text.match(pattern);
  if(match?.[1]){youtubeQuery=match[1].trim().replace(/[.!?]+$/,'').replace(/^[\\s"'“”‘’]+|[\\s"'“”‘’]+$/g,'').trim();if(youtubeQuery)break;}
 }
 if(youtubeQuery){
  if(youtubeQuery.length>200)youtubeQuery=youtubeQuery.slice(0,200);
  add('open_site','site','youtube',{query:youtubeQuery});
  return commands;
 }
 if(/\b(edge|microsoft edge)\b/.test(q))add('launch_app','app','edge');
 if(/\b(chrome|google chrome)\b/.test(q))add('launch_app','app','chrome');
 if(/\b(spotify)\b/.test(q))add('launch_app','app','spotify');
 if(/\b(notepad)\b/.test(q))add('launch_app','app','notepad');
 if(/\b(calculator|calc)\b/.test(q))add('launch_app','app','calculator');
 if(/\b(file explorer|explorer)\b/.test(q))add('launch_app','app','explorer');
 if(/\b(vs code|visual studio code)\b/.test(q))add('launch_app','app','vscode');
 if(/(content tracking\s*:\s*posting|facebook post workspace|skytrufiber posting chat|sky.*posting.*chat|facebook.*post.*chat|posting.*chat|this chatgpt conversation)/i.test(q))add('open_site','site','sky_posting_chat');
 else if(/\b(chatgpt|chat gpt)\b/.test(q))add('open_site','site','chatgpt');
 if(/\b(facebook|fb)\b/.test(q))add('open_site','site','facebook');
 if(/\b(content tracker|content operations tracker)\b/.test(q))add('open_site','site','content_tracker');
 if(/\byoutube\b/.test(q))add('open_site','site','youtube');
 if(/\b(google)\b/.test(q))add('open_site','site','google');
 return commands;
}
const starter:Message[]=[{role:'assistant',text:"Good day. I'm ANUBIS, your personal AI operator. Groq is online. Discover your GitHub repositories or ask me to inspect a project. I can research, report, and prepare changes while keeping sensitive operations behind your approval."}];

function renderInline(text:string){
 const parts=text.split(/(\*\*.*?\*\*)/g);
 return parts.map((part,i)=>part.startsWith('**')&&part.endsWith('**')?<strong key={i}>{part.slice(2,-2)}</strong>:part);
}
function cleanSpeechText(value:string){
 return value.replace(/\r/g,'').split('\n').map(line=>{
  const t=line.trim();
  if(!t)return '';
  if(/^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(t))return '';
  if(t.includes('|')){
   const cells=t.replace(/^\|/,'').replace(/\|$/,'').split('|').map(x=>x.trim()).filter(Boolean);
   return cells.length?cells.join('. ')+'.':'';
  }
  return t.replace(/^#{1,6}\s*/,'').replace(/^[-*•–]\s+/,'').replace(/^\d+[.)]\s+/,'').replace(/\*\*(.*?)\*\*/g,'$1').replace(/[*_~`]/g,'').replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ');
 }).filter(Boolean).join('. ').replace(/\s+/g,' ').replace(/\.\s*\./g,'.').trim();
}
function MessageContent({text}:{text:string}){
 const lines=text.replace(/\r/g,'').split('\n');
 const blocks:any[]=[];let paragraph:string[]=[];let items:string[]=[];let listType:'ul'|'ol'|null=null;
 const flushParagraph=()=>{if(paragraph.length){blocks.push(<p key={'p'+blocks.length}>{paragraph.map((line,i)=><span key={i}>{i>0&&<br/>}{renderInline(line)}</span>)}</p>);paragraph=[];}};
 const flushList=()=>{if(items.length&&listType){const Tag=listType==='ol'?'ol':'ul';blocks.push(<Tag key={'l'+blocks.length}>{items.map((item,i)=><li key={i}>{renderInline(item)}</li>)}</Tag>);}items=[];listType=null;};
 const flushTable=(rows:string[][])=>{if(rows.length){blocks.push(<div className="message-table-wrap" key={'t'+blocks.length}><table className="message-table"><thead><tr>{rows[0].map((cell,i)=><th key={i}>{renderInline(cell)}</th>)}</tr></thead><tbody>{rows.slice(1).map((row,i)=><tr key={i}>{rows[0].map((_,j)=><td key={j}>{renderInline(row[j]||'—')}</td>)}</tr>)}</tbody></table></div>);}};
 for(let i=0;i<lines.length;i++){const raw=lines[i],line=raw.trim();
  if(line.includes('|')){
   flushParagraph();flushList();const rows:string[][]=[];
   while(i<lines.length&&lines[i].trim().includes('|')){
    const cells=lines[i].trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(x=>x.trim());
    if(!/^:?-{3,}:?$/.test(cells[0]||''))rows.push(cells);
    i++;
   }
   i--;flushTable(rows);continue;
  }
  if(!line||/^[-*_]{3,}$/.test(line)){flushParagraph();flushList();continue;}
  const bullet=line.match(/^[-*•–]\s+(.+)$/);const numbered=line.match(/^\d+[.)]\s+(.+)$/);
  if(bullet||numbered){flushParagraph();const nextType=numbered?'ol':'ul';if(listType&&listType!==nextType)flushList();listType=nextType;items.push((bullet||numbered)![1]);continue;}
  flushList();const heading=line.match(/^#{1,3}\s+(.+)$/);if(heading){flushParagraph();blocks.push(<h4 key={'h'+blocks.length}>{renderInline(heading[1])}</h4>);}else paragraph.push(line);
 }
 flushParagraph();flushList();return <div className="message-content">{blocks}</div>;
}



function AnubisHologram({onActivate,speaking=false,listening=false,thinking=false,compact=false}:{onActivate:()=>void;speaking?:boolean;listening?:boolean;thinking?:boolean;compact?:boolean}){
 const mount=useRef<HTMLDivElement>(null);
 const speakingRef=useRef(speaking);
 const listeningRef=useRef(listening);
 const thinkingRef=useRef(thinking);
 useEffect(()=>{speakingRef.current=speaking;},[speaking]);
 useEffect(()=>{listeningRef.current=listening;},[listening]);
 useEffect(()=>{thinkingRef.current=thinking;},[thinking]);
 useEffect(()=>{
  const host=mount.current;if(!host)return;
  const desktopSkin=document.documentElement.classList.contains('anubis-desktop-app');
  let renderer:THREE.WebGLRenderer;
  try{renderer=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'});}catch{return;}
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,desktopSkin?1.45:1.7));
  renderer.setSize(host.clientWidth||360,host.clientHeight||300);
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000,0);
  host.appendChild(renderer.domElement);
  const scene=new THREE.Scene();
  const camera=new THREE.PerspectiveCamera(desktopSkin?29:34,(host.clientWidth||360)/(host.clientHeight||300),.1,100);
  camera.position.set(0,desktopSkin?.78:.15,7.8);
  if(desktopSkin)camera.lookAt(0,.78,0);
  scene.add(new THREE.HemisphereLight(desktopSkin?0xdff7ff:0xffb0b8,desktopSkin?0x17100a:0x061324,desktopSkin?1.8:2.1));
  const key=new THREE.PointLight(desktopSkin?0x72e7ff:0x20bfff,desktopSkin?42:34,14);key.position.set(3,3,4);scene.add(key);
  const rim=new THREE.PointLight(desktopSkin?0x397dff:0x1b5ca0,desktopSkin?36:25,12);rim.position.set(-3,1,-2);scene.add(rim);
  const gold=new THREE.MeshStandardMaterial({color:desktopSkin?0xa9c7d5:0x10233b,metalness:.96,roughness:.17});
  const dark=new THREE.MeshStandardMaterial({color:desktopSkin?0x080d13:0x050d18,metalness:.92,roughness:.19});
  const blue=new THREE.MeshStandardMaterial({color:desktopSkin?0x123f63:0x15538a,metalness:.94,roughness:.16});
  const glow=new THREE.MeshStandardMaterial({color:desktopSkin?0x9cf7ff:0x9cecff,emissive:desktopSkin?0x00cfff:0x12bfff,emissiveIntensity:desktopSkin?5.2:4.2,metalness:.2,roughness:.12});
  const trim=new THREE.MeshStandardMaterial({color:desktopSkin?0x9ceeff:0xe8bd70,metalness:.96,roughness:.14,emissive:desktopSkin?0x087fa8:0x76501a,emissiveIntensity:desktopSkin?1.25:.85});
  const make=(geo:THREE.BufferGeometry,mat:THREE.Material,x:number,y:number,z:number,sx=1,sy=1,sz=1)=>{
   const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);return m;
  };
  const figure=new THREE.Group();scene.add(figure);
  const body=new THREE.Group();figure.add(body);
  body.add(make(new THREE.SphereGeometry(1,32,24),dark,0,-1.18,0,1.08,.67,.58));
  body.add(make(new THREE.CylinderGeometry(.48,.66,.82,32),gold,0,-.62,0,1,1,1));
  body.add(make(new THREE.SphereGeometry(1,32,24),blue,0,-1.03,.12,.91,.4,.52));
  for(const side of [-1,1]){
   const shoulder=make(new THREE.SphereGeometry(1,24,18),gold,side*.83,-.93,0,.5,.42,.48);body.add(shoulder);
   const pauldron=make(new THREE.SphereGeometry(1,24,18),blue,side*.92,-.78,.22,.34,.29,.28);body.add(pauldron);
   const stripe=make(new THREE.BoxGeometry(.07,.48,.07),trim,side*.89,-1.02,.49,1,1,1);stripe.rotation.z=side*-.22;body.add(stripe);
  }
  if(desktopSkin)body.visible=false;
  const head=new THREE.Group();head.position.y=.13;figure.add(head);
  head.add(make(new THREE.SphereGeometry(1,40,32),gold,0,.42,0,.67,.83,.52));
  if(desktopSkin){
   const crownBand=make(new THREE.CylinderGeometry(.64,.68,.16,40,1,true),trim,0,.3,0,1,1,1);head.add(crownBand);
   for(const side of [-1,1]){const headdress=make(new THREE.BoxGeometry(.2,.72,.16),gold,side*.56,-.08,.02,1,1,1);headdress.rotation.z=side*.08;head.add(headdress);}
  }
  head.add(make(new THREE.SphereGeometry(1,32,24),dark,0,.02,.38,.49,.32,.48));
  head.add(make(new THREE.SphereGeometry(1,24,18),blue,0,-.08,.65,.33,.2,.25));
  const snout=make(new THREE.ConeGeometry(.2,.5,6),blue,0,-.14,.83,.96,.9,1);snout.rotation.x=Math.PI/2;head.add(snout);
  head.add(make(new THREE.SphereGeometry(1,20,16),dark,0,-.1,1.075,.16,.105,.09));
  const mouth=make(new THREE.SphereGeometry(1,20,12),dark,0,-.205,.99,.235,.075,.075);head.add(mouth);
  const jaw=new THREE.Group();jaw.position.set(0,-.13,.68);head.add(jaw);
  jaw.add(make(new THREE.SphereGeometry(1,24,16),blue,0,-.19,.13,.29,.12,.19));
  jaw.add(make(new THREE.BoxGeometry(.34,.035,.07),trim,0,-.105,.27,1,1,1));
  for(const side of [-1,1]){
   const ear=make(new THREE.ConeGeometry(.25,1.28,5),gold,side*.43,1.35,-.02,.78,1, .72);ear.rotation.z=side*-.13;head.add(ear);
   const inner=make(new THREE.ConeGeometry(.105,.86,5),blue,side*.43,1.39,.15,.8,1,.65);inner.rotation.z=side*-.13;head.add(inner);
   const eye=make(new THREE.SphereGeometry(.09,20,16),glow,side*.34,.49,.46,1.2,.62,.5);head.add(eye);
   const brow=make(new THREE.BoxGeometry(.28,.075,.12),dark,side*.32,.63,.45,1,1,1);brow.rotation.z=side*-.17;head.add(brow);
   const cheek=make(new THREE.SphereGeometry(1,20,16),blue,side*.43,.04,.27,.22,.27,.2);head.add(cheek);
  }
  const crest=make(new THREE.BoxGeometry(.09,.48,.1),trim,0,1.08,.39,1,1,1);head.add(crest);
  const headWire=new THREE.Mesh(new THREE.SphereGeometry(1,18,12),new THREE.MeshBasicMaterial({color:desktopSkin?0x72d8ff:0xff6b78,wireframe:true,transparent:true,opacity:.13}));headWire.position.set(0,.42,0);headWire.scale.set(.684,.847,.534);head.add(headWire);
  const addAnkh=(parent:THREE.Object3D,x:number,y:number,z:number,size:number)=>{
   const mark=new THREE.Group();mark.position.set(x,y,z);
   const metal=desktopSkin?trim:glow;
   const loop=make(new THREE.TorusGeometry(.14*size,.035*size,8,28),metal,0,.12*size,0);mark.add(loop);
   mark.add(make(new THREE.BoxGeometry(.055*size,.27*size,.07*size),metal,0,-.045*size,0));
   mark.add(make(new THREE.BoxGeometry(.34*size,.055*size,.07*size),metal,0,.015*size,0));
   parent.add(mark);
  };
  if(desktopSkin){addAnkh(body,0,-.69,.61,.78);addAnkh(head,0,.91,.56,.48);}
  const halo=new THREE.Group();halo.position.y=desktopSkin?.62:-.2;figure.add(halo);
  for(let i=0;i<4;i++){
   const radius=1.28+i*.19;
   const ring=new THREE.Mesh(new THREE.TorusGeometry(radius,.009,6,120),new THREE.MeshBasicMaterial({color:desktopSkin?(i%2?0x00cfff:0x398dff):(i===1?0x28bfff:0xe6c17b),transparent:true,opacity:.58-i*.08}));
   ring.rotation.x=Math.PI/2+(i*.16);ring.rotation.y=i*.38;halo.add(ring);
   if(desktopSkin&&i>0){const arc=new THREE.Mesh(new THREE.TorusGeometry(radius+.055,.018,5,80,Math.PI*.56),new THREE.MeshBasicMaterial({color:i%2?0x00d9ff:0x6b9dff,transparent:true,opacity:.85}));arc.rotation.x=Math.PI/2+i*.16;arc.rotation.z=i*1.3;halo.add(arc);}
  }
  if(desktopSkin){
   const pyramid=new THREE.Mesh(new THREE.ConeGeometry(.19,.28,4),new THREE.MeshStandardMaterial({color:0x9ceeff,metalness:.9,roughness:.18,emissive:0x087fa8,emissiveIntensity:.8}));
   pyramid.position.set(0,2.0,-.08);pyramid.rotation.y=Math.PI/4;halo.add(pyramid);
   const pyramidWire=new THREE.Mesh(new THREE.ConeGeometry(.195,.285,4),new THREE.MeshBasicMaterial({color:0x8feeff,wireframe:true,transparent:true,opacity:.72}));
   pyramidWire.position.copy(pyramid.position);pyramidWire.rotation.copy(pyramid.rotation);halo.add(pyramidWire);
  }
  const particlesGeo=new THREE.BufferGeometry();const points:number[]=[];
  for(let i=0;i<95;i++){const a=Math.random()*Math.PI*2,r=1.45+Math.random()*.9;points.push(Math.cos(a)*r,(Math.random()-.5)*3.2,Math.sin(a)*r);}
  particlesGeo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  const particles=new THREE.Points(particlesGeo,new THREE.PointsMaterial({color:desktopSkin?0x48cfff:0xff6878,size:.025,transparent:true,opacity:.8}));scene.add(particles);
  const clock=new THREE.Clock();let frame=0;let disposed=false;
  const resize=()=>{if(!host)return;const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight);renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();};
  const observer=new ResizeObserver(resize);observer.observe(host);
  const animate=()=>{if(disposed)return;frame=requestAnimationFrame(animate);const t=clock.getElapsedTime();const talking=speakingRef.current;const slowBreath=Math.sin(t*.52);head.rotation.y=Math.sin(t*.24)*(listeningRef.current?.055:.085);head.rotation.x=Math.sin(t*.36)*.018;body.position.y=slowBreath*.026;figure.rotation.y=Math.sin(t*.14)*.055;halo.rotation.y=t*(thinkingRef.current?.16:.075);halo.rotation.z=Math.sin(t*.19)*.045;particles.rotation.y=-t*.018;const speechBeat=desktopSkin?7.2:4.2;const syllable=talking?Math.max(0,Math.sin(t*speechBeat))*(desktopSkin?.075:.052):0;jaw.position.y=-.13-(talking?(desktopSkin?.045:.025)+syllable:0);jaw.rotation.x=talking?Math.sin(t*speechBeat)*(desktopSkin?.12:.04):Math.sin(t*.8)*.008;mouth.scale.y=talking?(desktopSkin?.75:.075)+Math.max(0,Math.sin(t*speechBeat))*(desktopSkin?.9:0):desktopSkin?.45:.045;key.intensity=(talking?(desktopSkin?48:38)+Math.max(0,Math.sin(t*speechBeat))*(desktopSkin?18:0):listeningRef.current?(desktopSkin?39:35):thinkingRef.current?(desktopSkin?38:34):29)+Math.sin(t*.65)*2;renderer.render(scene,camera);};
  animate();
  return()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();scene.traverse(o=>{if(o instanceof THREE.Mesh||o instanceof THREE.Points){o.geometry.dispose();const mats=Array.isArray(o.material)?o.material:[o.material];mats.forEach(m=>m.dispose());}});renderer.dispose();renderer.domElement.remove();};
 },[]);
 return <button className={"anubis-stage "+(compact?"voice-stage ":"")+(speaking?"is-speaking ":listening?"is-listening ":thinking?"is-thinking ":"")} onClick={onActivate} aria-label="ANUBIS holographic assistant"><div className="anubis-canvas" ref={mount}/><span className="stage-scanline"/><span className="stage-label">ANUBIS <i>· {speaking?"SPEAKING":listening?"LISTENING":thinking?"PROCESSING":"ONLINE"}</i></span><b>{compact?(speaking?"SPEAKING":listening?"LISTENING":thinking?"THINKING":"READY"):"ACTIVATE"}</b>{!compact&&<small>Tap to speak</small>}</button>;
}


function MeetingAssistant(){
 const [stream,setStream]=useState<MediaStream|null>(null);
 const [recording,setRecording]=useState(false);
 const [seconds,setSeconds]=useState(0);
 const [transcript,setTranscript]=useState('');
 const [summary,setSummary]=useState('');
 const [note,setNote]=useState('Ready · select your Google Meet tab to begin');
 const [busy,setBusy]=useState(false);
 const [audioFile,setAudioFile]=useState<File|null>(null);
 const [transcribing,setTranscribing]=useState(false);
 const [transcriptionNote,setTranscriptionNote]=useState('After capture, transcribe the saved audio or upload a Meet recording.');
 const recorder=useRef<MediaRecorder|null>(null);
 const activeStream=useRef<MediaStream|null>(null);
 const chunks=useRef<Blob[]>([]);
 const timer=useRef<number|undefined>(undefined);
 useEffect(()=>()=>{if(timer.current)window.clearInterval(timer.current);activeStream.current?.getTracks().forEach(t=>t.stop());},[]);
 const start=async()=>{
  try{
   if(!navigator.mediaDevices?.getDisplayMedia)throw new Error('Tab audio capture is not supported in this browser.');
   const display=await navigator.mediaDevices.getDisplayMedia({video:true,audio:true});
   const audio=display.getAudioTracks();
   if(!audio.length){display.getTracks().forEach(t=>t.stop());throw new Error('No tab audio was shared. Select the Google Meet tab and enable “Share tab audio” in the browser picker.');}
   activeStream.current=display;const audioStream=new MediaStream(audio);
   const mr=new MediaRecorder(audioStream,{mimeType:MediaRecorder.isTypeSupported('audio/webm;codecs=opus')?'audio/webm;codecs=opus':'audio/webm'});
   chunks.current=[];mr.ondataavailable=e=>{if(e.data.size)chunks.current.push(e.data);};
   mr.onstop=()=>{const blob=new Blob(chunks.current,{type:mr.mimeType||'audio/webm'});const file=new File([blob],'ANUBIS-Meeting-Audio-'+new Date().toISOString().replace(/[:.]/g,'-')+'.webm',{type:blob.type||'audio/webm'});setAudioFile(file);const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=file.name;a.click();window.setTimeout(()=>URL.revokeObjectURL(url),30000);setNote('Audio saved to Downloads and ready for transcription.');setTranscriptionNote('Capture complete · select Transcribe meeting audio to generate the transcript.');};
   mr.start(1000);recorder.current=mr;setStream(display);setRecording(true);setSeconds(0);setNote('Capturing shared tab audio · keep this tab open');
   timer.current=window.setInterval(()=>setSeconds(v=>v+1),1000);
   display.getVideoTracks().forEach(t=>t.addEventListener('ended',()=>{if(mr.state!=='inactive')mr.stop();setRecording(false);if(timer.current)window.clearInterval(timer.current);}));
  }catch(e){setNote(e instanceof Error?e.message:'Could not start tab audio capture.');}
 };
 const stop=()=>{if(recorder.current&&recorder.current.state!=='inactive')recorder.current.stop();activeStream.current?.getTracks().forEach(t=>t.stop());activeStream.current=null;setStream(null);setRecording(false);if(timer.current)window.clearInterval(timer.current);};
 const transcribeAudio=async()=>{
  if(!audioFile||transcribing)return;
  if(audioFile.size>20*1024*1024){setTranscriptionNote('This file is larger than 20 MB. Please use a shorter recording or compress it first.');return;}
  setTranscribing(true);setTranscriptionNote('Uploading audio securely to ANUBIS · transcription in progress…');
  try{
   if(!supabase)throw new Error('ANUBIS cloud service is not configured.');
   const {data:{session}}=await supabase.auth.getSession();if(!session)throw new Error('Sign in to ANUBIS first.');
   const form=new FormData();
   form.append('file',audioFile,audioFile.name);
   form.append('prompt','This is a Philippines-based meeting. Speakers may use English with a Filipino accent, Filipino/Tagalog, or Taglish. Preserve code-switching, names, technical terms, and the original language. Do not translate or misclassify speech as Spanish.');
   const {data,error}=await supabase.functions.invoke('anubis-transcribe',{body:form});
   if(error)throw error;if(data?.error)throw new Error(data.error);
   const text=String(data?.text??'').trim();
   if(!text)throw new Error('No speech was detected in this audio.');
   setTranscript(text);
   setTranscriptionNote('Transcription complete · '+(data?.duration?Math.round(data.duration/60)+' min processed':'audio processed')+' · review the transcript before generating minutes.');
  }catch(e){setTranscriptionNote('Transcription failed: '+(e instanceof Error?e.message:'Unknown error'));}
  finally{setTranscribing(false);}
 };
 const makeMinutes=async()=>{
  if(!transcript.trim()||busy)return;setBusy(true);setSummary('');
  try{
   if(!supabase)throw new Error('ANUBIS cloud service is not configured.');
   const {data:{session}}=await supabase.auth.getSession();if(!session)throw new Error('Sign in to ANUBIS first.');
   const prompt='Create accurate meeting minutes from this transcript. Do not invent attendees, decisions, owners or deadlines. Mark uncertain details as unclear. Return: meeting summary, discussion by topic, decisions, action items (task/owner/deadline), open questions, and follow-up agenda. Transcript:\\n'+transcript.trim();
   const {data,error}=await supabase.functions.invoke('anubis-agent',{body:{message:prompt,history:[]}});if(error)throw error;if(data?.error)throw new Error(data.error);setSummary(data?.reply||'No minutes returned.');
  }catch(e){setSummary('Could not generate minutes: '+(e instanceof Error?e.message:'Unknown error'));}
  finally{setBusy(false);}
 };
 const time=(seconds:number)=>Math.floor(seconds/60).toString().padStart(2,'0')+':'+(seconds%60).toString().padStart(2,'0');
 return <section className="meeting-workspace">
  <div className="meeting-banner"><div><div className="eyebrow">GOOGLE MEET · DESKTOP EDGE / CHROME</div><h2>ANUBIS <em>Meeting Assistant</em></h2><p>Capture the audio from the Meet tab you explicitly share, then generate structured minutes from a transcript.</p></div><span className={'meeting-state '+(recording?'live':'')}>{recording?'CAPTURING':'STANDBY'}</span></div>
  <div className="meeting-grid">
   <div className="card meeting-capture"><div className="cardhead"><b>MEETING AUDIO CAPTURE</b><AudioLines size={17}/></div><p className="hint">Start this while your Google Meet is open in another tab. In the browser picker, choose the Meet tab and turn on <b>Share tab audio</b>.</p><div className="meeting-clock">{time(seconds)}</div><div className="meeting-controls">{!recording?<button className="wideaction" onClick={()=>void start()}><Radio size={15}/> Share Meet tab & start capture</button>:<button className="meeting-stop" onClick={stop}><MicOff size={15}/> Stop & save audio</button>}</div><small className="formnote">{note}</small><div className="meeting-warning"><ShieldCheck size={16}/> Get participant consent and follow your organization's recording policy. Audio is recorded locally in this browser and downloaded when you stop; it is not sent to ANUBIS automatically.</div><div className="meeting-transcribe"><label className="formnote" htmlFor="meeting-audio-file">Transcribe a saved meeting recording</label><input id="meeting-audio-file" type="file" accept="audio/*,video/webm,video/mp4,.webm,.m4a,.mp3,.wav,.ogg" onChange={e=>{const file=e.target.files?.[0]??null;setAudioFile(file);if(file)setTranscriptionNote(file.name+' · '+(file.size/1024/1024).toFixed(1)+' MB selected');}}/><button className="wideaction" disabled={!audioFile||transcribing||recording} onClick={()=>void transcribeAudio()}><AudioLines size={15}/>{transcribing?'Transcribing audio…':'Transcribe meeting audio'}</button><small className="formnote">{transcriptionNote}</small><small className="formnote">Audio is sent to Groq through the authenticated ANUBIS server for transcription. Maximum file size: 20 MB.</small></div></div>
   <div className="card"><div className="cardhead"><b>TRANSCRIPT & NOTES</b><FileText size={17}/></div><p className="hint">Paste Google Meet captions or an existing transcript here. ANUBIS will turn it into meeting minutes, decisions and action items.</p><textarea className="meeting-transcript" value={transcript} onChange={e=>setTranscript(e.target.value)} placeholder="Paste meeting transcript or captions here…"/><button className="wideaction" disabled={busy||!transcript.trim()} onClick={()=>void makeMinutes()}><Sparkles size={15}/>{busy?'Preparing minutes…':'Generate meeting minutes'}</button></div>
  </div>
  {summary&&<div className="card meeting-summary"><div className="cardhead"><b>ANUBIS MEETING MINUTES</b><FileText size={17}/></div><pre>{summary}</pre><button className="wideaction" onClick={()=>{const blob=new Blob([summary],{type:'text/markdown'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='ANUBIS-Meeting-Minutes.md';a.click();URL.revokeObjectURL(url);}}>Download minutes</button></div>}
  <div className="meeting-limit">Transcription uses Groq Whisper Large V3 Turbo after the recording is stopped or uploaded; it is not a live streaming transcript. English, Filipino and Taglish may be transcribed, but accuracy varies. Speaker identities are not automatically verified.</div>
 </section>;
}

export default function App(){
 const desktopMode=typeof document!=='undefined'&&document.documentElement.classList.contains('anubis-desktop-app');
 const [desktopTelemetry,setDesktopTelemetry]=useState<any>(null);
 const [desktopClock,setDesktopClock]=useState(()=>new Date());
 useEffect(()=>{
  if(!desktopMode)return;
  let active=true;
  const bridge=(window as any).anubisDesktop;
  const poll=async()=>{
   if(!bridge?.getSystemTelemetry)return;
   try{const data=await bridge.getSystemTelemetry();if(active)setDesktopTelemetry(data);}
   catch(error){if(active)setDesktopTelemetry((current:any)=>current||{telemetryError:error instanceof Error?error.message:'Telemetry unavailable'});}
  };
  void poll();
  const telemetryTimer=window.setInterval(()=>void poll(),2500);
  const clockTimer=window.setInterval(()=>setDesktopClock(new Date()),1000);
  return()=>{active=false;window.clearInterval(telemetryTimer);window.clearInterval(clockTimer);};
 },[desktopMode]);

 const [messages,setMessages]=useState<Message[]>(starter);
 const [visualAnswer,setVisualAnswer]=useState('');
 const [visualAnswerOpen,setVisualAnswerOpen]=useState(false);
 const [input,setInput]=useState('');
 const [listening,setListening]=useState(false);
 const [speaking,setSpeaking]=useState(false);
 const [voiceOpen,setVoiceOpen]=useState(false);
 const [voiceTranscript,setVoiceTranscript]=useState('');
 const [voiceRecording,setVoiceRecording]=useState(false);
 const [voiceTranscribing,setVoiceTranscribing]=useState(false);
 const voiceRecorder=useRef<MediaRecorder|null>(null);
 const voiceStream=useRef<MediaStream|null>(null);
 const voiceChunks=useRef<Blob[]>([]);
 const [busy,setBusy]=useState(false);
 const [voice,setVoice]=useState(true);
 const [speechVoices,setSpeechVoices]=useState<SpeechSynthesisVoice[]>([]);
 const neuralAudioRef=useRef<HTMLAudioElement|null>(null);
 const neuralAudioUrlRef=useRef<string|null>(null);
 const [voiceUsage,setVoiceUsage]=useState<{used:number;limit:number}|null>(null);
 const [neuralVoiceStatus,setNeuralVoiceStatus]=useState('Local Pocket TTS companion · Paul primary');
 const [localVoiceConnection,setLocalVoiceConnection]=useState('Not checked');
 const [selectedSpeechVoice,setSelectedSpeechVoice]=useState(()=>localStorage.getItem('anubis-speech-voice')||'');
 const [voiceNote,setVoiceNote]=useState('Web voice test: keep ANUBIS Desktop and Pocket TTS running on the same Windows PC. Paul is primary; Charles is backup. No automatic ElevenLabs usage or device-native fallback.');
 const [autonomy]=useState('Balanced');
 const [status,setStatus]=useState(isConfigured?'Checking workspace…':'Setup required');
 const [email,setEmail]=useState('');
 const [magicLinkSent,setMagicLinkSent]=useState(false);
 const [magicLinkCallback,setMagicLinkCallback]=useState(()=>hasMagicLinkCallback);
 const [magicLinkPasskeyReady,setMagicLinkPasskeyReady]=useState(false);
 const [authUser,setAuthUser]=useState<any>(null);
 const [authBusy,setAuthBusy]=useState(false);
 const [authNote,setAuthNote]=useState('');
 const [passkeyBusy,setPasskeyBusy]=useState(false);
 const [passkeyNote,setPasskeyNote]=useState('Passkey not registered on this account yet.');
 const [projects,setProjects]=useState<Project[]>([]);
 const [reminders,setReminders]=useState<Reminder[]>([]);
 const [actions,setActions]=useState<ActionRequest[]>([]);
 const [actionSummary,setActionSummary]=useState('');
 const [actionRisk,setActionRisk]=useState('sensitive');
 const [actionBusy,setActionBusy]=useState(false);
 const [actionNote,setActionNote]=useState('');
 const [repoUrl,setRepoUrl]=useState('');
 const [projectBusy,setProjectBusy]=useState(false);
 const [discovering,setDiscovering]=useState(false);
 const [discoveryNote,setDiscoveryNote]=useState('');
 const [projectNote,setProjectNote]=useState('');
 const [agentToken,setAgentToken]=useState('');
 const [agentNote,setAgentNote]=useState('Agent not paired');
 const [agentBusy,setAgentBusy]=useState(false);
 const [remoteDevices,setRemoteDevices]=useState<RemoteDevice[]>([]);
 const [remoteCommands,setRemoteCommands]=useState<RemoteCommand[]>([]);
 const [ahbaReports,setAhbaReports]=useState<AhbaTallyReport[]>([]);
 const [ahbaLoading,setAhbaLoading]=useState(false);
 const [ahbaNote,setAhbaNote]=useState('Report connection not checked yet.');
 const [remoteCode,setRemoteCode]=useState('');
 const [remoteNote,setRemoteNote]=useState('No remote PC paired yet');
 const [previewEnabled,setPreviewEnabled]=useState(false);
 const [previewFrame,setPreviewFrame]=useState('');
 const [previewUpdatedAt,setPreviewUpdatedAt]=useState('');
 const [previewNote,setPreviewNote]=useState('Preview is off');
 const [previewExpanded,setPreviewExpanded]=useState(true);
 const [remoteBusy,setRemoteBusy]=useState(false);
 const [remoteConfirmation,setRemoteConfirmation]=useState<{command:{type:string;app?:string;site?:string;query?:string};label:string}|null>(null);
 const [filePath,setFilePath]=useState('Downloads');
 const [fileDestination,setFileDestination]=useState('');
 const [fileNewName,setFileNewName]=useState('');
 const [reminderTitle,setReminderTitle]=useState('');
 const [reminderDue,setReminderDue]=useState('');
 const [reminderBusy,setReminderBusy]=useState(false);
 const [reminderNote,setReminderNote]=useState('');
 const [activePanel,setActivePanel]=useState('overview');
 const [researchQuery,setResearchQuery]=useState('');
 const [researchUrl,setResearchUrl]=useState('');
 const [researchTabs,setResearchTabs]=useState<Array<{id:string;title:string;url:string}>>(()=>{try{return JSON.parse(localStorage.getItem('anubis-research-tabs-v1')||'[]');}catch{return [];}});
 const [researchNote,setResearchNote]=useState('Add a website or ask ANUBIS to investigate a topic.');
 const [sidebarOpen,setSidebarOpen]=useState(false);
  const [desktopArchOpen,setDesktopArchOpen]=useState(false);
  const [desktopArchPinned,setDesktopArchPinned]=useState(false);
 const [wakeEnabled,setWakeEnabled]=useState(()=>localStorage.getItem('anubis-voice-permission-v1')==='granted'&&localStorage.getItem('anubis-wake-enabled')==='true');
 const [continuousVoice,setContinuousVoice]=useState(()=>localStorage.getItem('anubis-voice-permission-v1')==='granted'&&localStorage.getItem('anubis-continuous-voice')==='true');
 const [browserStatus,setBrowserStatus]=useState('Checking browser capabilities…');
 const continuousVoiceRef=useRef(continuousVoice);
 useEffect(()=>{continuousVoiceRef.current=continuousVoice;},[continuousVoice]);
 const [wakeNote,setWakeNote]=useState('Off · say “Hey, ANUBIS” or “Wake up, ANUBIS. Daddy’s home.”');
 const wakeRecognition=useRef<any>(null);
 const [permissionPrompt,setPermissionPrompt]=useState<''|'wake'|'continuous'|'snap'>('');
 const [permissionBusy,setPermissionBusy]=useState(false);
 const [permissionError,setPermissionError]=useState('');
 const [snapWakeEnabled,setSnapWakeEnabled]=useState(()=>localStorage.getItem('anubis-snap-wake')==='true');
 const [snapWakeNote,setSnapWakeNote]=useState('Off · enable once to allow local finger-snap detection');
 const snapWakeStream=useRef<MediaStream|null>(null);
 const snapWakeContext=useRef<AudioContext|null>(null);
 const messagesContainer=useRef<HTMLDivElement>(null);
 const stickToLatest=useRef(true);
 const recognition=useRef<any>(null);
 const [cameraOpen,setCameraOpen]=useState(false);
 const [cameraBusy,setCameraBusy]=useState(false);
 const [cameraError,setCameraError]=useState('');
 const [visionFrameStatus,setVisionFrameStatus]=useState('');
 const [handTrackingStatus,setHandTrackingStatus]=useState('WAITING FOR CAMERA');
 const [cameraStream,setCameraStream]=useState<MediaStream|null>(null);
 const cameraVideo=useRef<HTMLVideoElement|null>(null);
 useEffect(()=>{if(cameraVideo.current)cameraVideo.current.srcObject=cameraStream;},[cameraStream]);
 useEffect(()=>()=>{cameraStream?.getTracks().forEach(track=>track.stop());},[cameraStream]);
 const captureVisionFrame=()=>{
  const video=cameraVideo.current;
  if(!video||!video.videoWidth||!video.videoHeight){setVisionFrameStatus('Camera feed is not ready yet.');return;}
  const frame=document.createElement('canvas');
  frame.width=video.videoWidth;frame.height=video.videoHeight;
  const context=frame.getContext('2d');
  if(!context){setVisionFrameStatus('Could not capture the current frame.');return;}
  context.drawImage(video,0,0,frame.width,frame.height);
  // Capture remains local in memory; this release does not upload it or claim AI recognition.
  const localFrame=frame.toDataURL('image/jpeg',.82);
  setVisionFrameStatus('Frame captured locally · '+frame.width+' × '+frame.height+' · AI object recognition is not connected yet.');
  void localFrame;
 };
 const closeCamera=()=>{
  cameraStream?.getTracks().forEach(track=>track.stop());
  setCameraStream(null);setCameraOpen(false);setCameraBusy(false);setCameraError('');
 };
 const openCamera=async()=>{
  if(cameraStream){setCameraOpen(true);return;}
  setCameraError('');setVisionFrameStatus('');
  if(!window.isSecureContext){setCameraError('Camera access requires the secure HTTPS ANUBIS website or ANUBIS Desktop.');setCameraOpen(true);return;}
  if(!navigator.mediaDevices?.getUserMedia){setCameraError('This browser does not provide camera access. Try the latest Safari, Edge or Chrome.');setCameraOpen(true);return;}
  setCameraOpen(true);setCameraBusy(true);
  try{
   const stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720}},audio:false});
   setCameraStream(stream);
   setCameraError('');
  }catch(error){
   setCameraError(error instanceof Error?error.message:'Camera permission was not granted. Check your browser or Windows camera privacy settings.');
  }finally{setCameraBusy(false);}
 };


 const loadAhbaReport=async()=>{
  if(!supabase)return null;
  setAhbaLoading(true);setAhbaNote('');
  try{
   const {data,error}=await supabase.functions.invoke('ahba-tally-report',{body:{}});
   if(error)throw error;if(data?.error)throw new Error(data.error);
   const rows=(Array.isArray(data?.reports)?data.reports:[]) as AhbaTallyReport[];
   setAhbaReports(rows);
   setAhbaNote(rows.length?'Connected · daily 6:00 PM Manila report':'Connected · first report will appear after the 6:00 PM check.');
   return rows;
  }catch(e){
   const message=e instanceof Error?e.message:'Could not load the AHBA report.';
   setAhbaNote(message);
   return null;
  }finally{setAhbaLoading(false);}
 };
 const loadRemote=async()=>{
  const client=supabase;if(!client)return;
  const {data:{session}}=await client.auth.getSession();if(!session)return;
  const {data,error}=await client.functions.invoke('anubis-remote',{body:{action:'list'}});
  if(error||data?.error){setRemoteNote(data?.error||'Remote status unavailable.');return;}
  const devices=(data?.devices??[]) as RemoteDevice[];
  setRemoteDevices(devices);
  setRemoteCommands((data?.commands??[]) as RemoteCommand[]);
  const activeDevice=devices.find(d=>!d.revoked_at);
  if(activeDevice){
   const {data:preview,error:previewError}=await client.functions.invoke('anubis-remote-preview',{body:{action:'get',device_id:activeDevice.id}});
   if(!previewError&&!preview?.error){setPreviewEnabled(Boolean(preview.enabled));setPreviewFrame(preview.enabled?String(preview.frame??''):'');setPreviewUpdatedAt(preview.enabled?String(preview.updated_at??''):'');setPreviewNote(preview.enabled?'Waiting for the Windows desktop frame…':'Preview is off');}
  }else{setPreviewEnabled(false);setPreviewFrame('');setPreviewUpdatedAt('');setPreviewNote('Pair a Windows PC to use preview');}
  if(devices.some(d=>!d.revoked_at))setRemoteNote('Remote relay ready · '+devices.filter(d=>!d.revoked_at).length+' paired device(s)');
  else setRemoteNote('No remote PC paired yet');
 };
 const controlRemotePreview=async(enabled:boolean)=>{
  if(!supabase||remoteBusy)return;
  const device=remoteDevices.find(d=>!d.revoked_at);
  if(!device){setPreviewNote('Pair your Windows PC first.');return;}
  setRemoteBusy(true);
  try{
   const {data,error}=await supabase.functions.invoke('anubis-remote-preview',{body:{action:enabled?'start':'stop',device_id:device.id}});
   if(error)throw error;if(data?.error)throw new Error(data.error);
   setPreviewEnabled(enabled);setPreviewFrame('');setPreviewUpdatedAt('');setPreviewExpanded(true);
   setPreviewNote(enabled?'Preview enabled · waiting for ANUBIS Desktop…':'Preview stopped.');
  }catch(e){setPreviewNote(e instanceof Error?e.message:'Could not change preview state.');}
  finally{setRemoteBusy(false);}
 };
 useEffect(()=>{
  if(!previewEnabled)return;
  const client=supabase;if(!client)return;
  let active=true,requestBusy=false;
  const refresh=async()=>{
   if(requestBusy)return;
   const device=remoteDevices.find(d=>!d.revoked_at);
   if(!device)return;
   requestBusy=true;
   try{
    const {data,error}=await client.functions.invoke('anubis-remote-preview',{body:{action:'get',device_id:device.id}});
    if(active&&!error&&!data?.error){
     if(!data.enabled){setPreviewEnabled(false);setPreviewFrame('');setPreviewUpdatedAt('');setPreviewNote('Preview stopped.');}
     else if(data.frame&&data.updated_at!==previewUpdatedAt){
      setPreviewFrame(String(data.frame));setPreviewUpdatedAt(String(data.updated_at));
      const age=Date.now()-new Date(data.updated_at).getTime();
      setPreviewNote(age>10000?'Desktop preview is delayed. Check ANUBIS Desktop.':'Live · view-only');
     }else if(!data.frame){setPreviewNote('Waiting for ANUBIS Desktop to send the first frame…');}
    }
   }catch{if(active)setPreviewNote('Preview connection interrupted. Reconnecting…');}
   finally{requestBusy=false;}
  };
  void refresh();
  const timer=window.setInterval(()=>{void refresh();},2200);
  return()=>{active=false;window.clearInterval(timer);};
 },[previewEnabled,remoteDevices,previewUpdatedAt]);
 const generateRemotePairing=async()=>{
  if(!supabase||remoteBusy)return;
  setRemoteBusy(true);setRemoteNote('');
  try{
   const {data,error}=await supabase.functions.invoke('anubis-remote',{body:{action:'create_pairing_code'}});
   if(error)throw error;if(data?.error)throw new Error(data.error);
   setRemoteCode(String(data.code??''));
   setRemoteNote('One-time pairing code created. It expires in 10 minutes.');
  }catch(e){setRemoteNote(e instanceof Error?e.message:'Could not create a pairing code.');}
  finally{setRemoteBusy(false);}
 };
 const queueRemote=(command:{type:string;app?:string;site?:string;query?:string},label:string)=>{
  if(!supabase||remoteBusy)return;
  const device=remoteDevices.find(d=>!d.revoked_at);
  if(!device){setRemoteNote('Pair your Windows PC first.');return;}
  setRemoteConfirmation({command,label});
 };
 const queueFileCommand=(type:'file_list'|'file_scan'|'file_organize'|'file_mkdir'|'file_move'|'file_rename'|'file_delete')=>{
  if(type==='file_list'){const p=filePath.trim();queueRemote(p?{type,app:p}:{type},p?'List folder '+p:'Inspect personal folders and detect connected drives');return;}
  const path=filePath.trim();
  if(!path){setRemoteNote('Enter a file or folder path first.');return;}
  if(type==='file_move'){
   if(!fileDestination.trim()){setRemoteNote('Enter the full destination path.');return;}
   queueRemote({type,app:path,site:fileDestination.trim()},'Move '+path+' to '+fileDestination.trim());
  }else if(type==='file_rename'){
   if(!fileNewName.trim()){setRemoteNote('Enter the new file or folder name.');return;}
   queueRemote({type,app:path,query:fileNewName.trim()},'Rename '+path+' to '+fileNewName.trim());
  }else{
   const label=type==='file_scan'?'Inspect storage and find exact duplicates in ':type==='file_organize'?'Organize files by type in ':type==='file_mkdir'?'Create folder ':'Move to Recycle Bin: ';
   queueRemote({type,app:path},label+path);
  }
 };
 const confirmRemoteAction=async()=>{
  if(!remoteConfirmation||!supabase||remoteBusy)return;
  const pending=remoteConfirmation;
  const device=remoteDevices.find(d=>!d.revoked_at);
  if(!device){setRemoteConfirmation(null);setRemoteNote('Your Windows PC is no longer paired.');return;}
  setRemoteBusy(true);setRemoteNote('');
  try{
   const {data,error}=await supabase.functions.invoke('anubis-remote',{body:{action:'enqueue',device_id:device.id,command:pending.command}});
   if(error)throw error;if(data?.error)throw new Error(data.error);
   setRemoteConfirmation(null);
   await loadRemote();
   setRemoteNote('Confirmed and queued for '+device.device_name+': '+pending.label+'. The PC must be awake and online.');
  }catch(e){setRemoteNote(e instanceof Error?e.message:'Could not queue the remote command.');}
  finally{setRemoteBusy(false);}
 };
 const revokeRemote=async(deviceId:string)=>{
  if(!supabase||remoteBusy)return;
  setRemoteBusy(true);
  try{
   const {data,error}=await supabase.functions.invoke('anubis-remote',{body:{action:'revoke_device',device_id:deviceId}});
   if(error)throw error;if(data?.error)throw new Error(data.error);
   setRemoteNote('Device access revoked. Pair it again to reconnect.');
   setRemoteCode('');await loadRemote();
  }catch(e){setRemoteNote(e instanceof Error?e.message:'Could not revoke device.');}
  finally{setRemoteBusy(false);}
 };
 const loadWorkspace=async()=>{
  if(!supabase)return;
  const {data:{session}}=await supabase.auth.getSession();
  if(!session){setStatus('Signed out');return;}
  setStatus('Workspace connected');
  const [p,r,a,m]=await Promise.all([
   supabase.from('projects').select('id,name,description,repository_url,status,source_type').order('updated_at',{ascending:false}),
   supabase.from('reminders').select('id,title,due_at,status,recurrence').eq('status','active').order('due_at',{ascending:true}).limit(20),
   supabase.from('action_requests').select('id,summary,status,risk_level,created_at').order('created_at',{ascending:false}).limit(10),
   supabase.from('conversation_messages').select('role,content').order('created_at',{ascending:false}).limit(50)
  ]);
  if(p.data)setProjects(p.data as Project[]);
  if(r.data)setReminders(r.data as Reminder[]);
  if(a.data)setActions(a.data as ActionRequest[]);
  if(m.data?.length)setMessages(m.data.reverse().map((x:any)=>({role:x.role,text:x.content})) as Message[]);
  await loadRemote();
  void loadAhbaReport();
 };
 useEffect(()=>{
  const el=messagesContainer.current;if(!el)return;
  const distance=el.scrollHeight-el.scrollTop-el.clientHeight;
  if(activePanel==='chat'||stickToLatest.current||distance<120){el.scrollTo({top:el.scrollHeight,behavior:'smooth'});stickToLatest.current=true;}
 },[messages,activePanel]);
 useEffect(()=>{
  if(!supabase)return;
  supabase.auth.getSession().then(({data})=>{setAuthUser(data.session?.user??null);if(data.session)loadWorkspace();else setStatus('Signed out');});
  const {data}=supabase.auth.onAuthStateChange((_e,s)=>{setAuthUser(s?.user??null);if(s){window.setTimeout(()=>{void loadWorkspace();},0);}else{setStatus('Signed out');setProjects([]);setReminders([]);setActions([]);setRemoteDevices([]);setRemoteCommands([]);setPreviewEnabled(false);setPreviewFrame('');setPreviewUpdatedAt('');setMessages(starter);}});
  const remoteTimer=window.setInterval(()=>{void loadRemote();},7000);
  return ()=>{data.subscription.unsubscribe();window.clearInterval(remoteTimer);};
 },[]);
 useEffect(()=>{
  const client=supabase;
  if(!authUser||!client)return;
  let active=true;
  const checkMorningBrief=async()=>{
   try{
    const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const {data:queued,error}=await client.from('morning_briefs').select('id,status,briefing_date').eq('briefing_date',day).maybeSingle();
    if(error||!active||!queued)return;
    if(queued.status==='queued'){
     const city=localStorage.getItem('anubis-morning-city')||'Quezon City, Philippines';
     const {data,error:invokeError}=await client.functions.invoke('morning-brief',{body:{city}});
     if(invokeError||data?.error||!active)return;
     const id=data?.brief?.id;
     if(id&&typeof Notification!=='undefined'&&Notification.permission==='granted'){
      const key='anubis-morning-notified-'+day;
      if(localStorage.getItem(key)!==id){
       void navigator.serviceWorker.ready.then(reg=>reg.showNotification('ANUBIS Morning Brief is ready',{body:'Your detailed briefing is ready. Open ANUBIS to listen.',icon:'/aarontanofficial-anubis-ai/anubis-icon.jpg',tag:'anubis-morning-'+day,data:{url:'/aarontanofficial-anubis-ai/?brief=1'}}));
       localStorage.setItem(key,id);
      }
     }
    }
   }catch{/* Morning brief can retry on the next foreground check. */}
  };
  void checkMorningBrief();
  const morningTimer=window.setInterval(()=>{void checkMorningBrief();},120000);
  return()=>{active=false;window.clearInterval(morningTimer);};
 },[authUser]);
 const sendMagicLink=async()=>{
  if(!supabase||!email.trim()||authBusy)return;
  setAuthBusy(true);setAuthNote('');
  try{
   const desktopApp=(window as Window & {anubisDesktop?:{isDesktop?:boolean}}).anubisDesktop?.isDesktop===true;
   const redirectTo=desktopApp?'anubis://auth/callback':new URL(import.meta.env.BASE_URL,window.location.origin).toString();
   const {error}=await supabase.auth.signInWithOtp({email:email.trim(),options:{shouldCreateUser:true,emailRedirectTo:redirectTo}});
   if(error)throw error;
   setMagicLinkSent(true);
   setAuthNote(desktopApp?'Magic link sent. Open it on this PC; the ANUBIS Desktop app will reopen automatically after confirmation.':'Magic link sent. Open it in Safari or the ANUBIS Home Screen app. After confirmation, choose Continue to ANUBIS; Face ID registration is optional.');
  }catch(e){setAuthNote(e instanceof Error?e.message:'Could not send the magic link.');}
  finally{setAuthBusy(false);}
 };
 const signInWithPasskey=async()=>{
  if(!supabase||passkeyBusy)return;
  setPasskeyBusy(true);setAuthNote('');
  try{
   const {error}=await supabase.auth.signInWithPasskey();
   if(error)throw error;
   setAuthNote('Passkey verified. Welcome back.');
  }catch(e){setAuthNote(e instanceof Error?e.message:'Passkey sign-in failed. Use email verification instead.');}
  finally{setPasskeyBusy(false);}
 };
 const registerPasskey=async()=>{
  if(!supabase||passkeyBusy)return;
  setPasskeyBusy(true);setPasskeyNote('');
  try{
   const {data,error}=await supabase.auth.registerPasskey();
   if(error)throw error;
   setPasskeyNote('Passkey registered successfully. You can now use Face ID to sign in from Safari or the ANUBIS Home Screen app, provided iCloud Keychain sync is enabled for this passkey.');
   if(magicLinkCallback)setMagicLinkPasskeyReady(true);
  }catch(e){setPasskeyNote(e instanceof Error?e.message:'Could not register a passkey. Check that Passkeys are enabled in Supabase and retry.');}
  finally{setPasskeyBusy(false);}
 };
 useEffect(()=>{const ua=navigator.userAgent;const browser=/Edg\//.test(ua)?'Microsoft Edge':/Chrome\//.test(ua)?'Google Chrome':/Safari\//.test(ua)?'Safari':'Other browser';const mobile=/Android|iPhone|iPad|iPod/i.test(ua);const speech=!!((window as any).SpeechRecognition||(window as any).webkitSpeechRecognition);setBrowserStatus(browser+' · '+(mobile?'mobile device':'desktop')+' · '+(speech?'speech recognition supported':'speech recognition unavailable')+'. '+(mobile?'Mobile background listening is restricted by the operating system.':'Keep this browser tab open for wake-word activation.'));},[]);
 const getButlerVoice=(voices:SpeechSynthesisVoice[])=>{
  if(selectedSpeechVoice){
   const selected=voices.find(v=>v.name===selectedSpeechVoice);
   if(selected)return selected;
  }
  const british=voices.filter(v=>/^en-GB/i.test(v.lang));
  const preferred=british.find(v=>/male|george|ryan|arthur|daniel|oliver|thomas|alfie|harry|james|andrew/i.test(v.name));
  return preferred||british.find(v=>/natural|neural/i.test(v.name))||british[0]||voices.find(v=>/^en/i.test(v.lang))||null;
 };
 useEffect(()=>{
  if(!('speechSynthesis'in window))return;
  const loadVoices=()=>setSpeechVoices(window.speechSynthesis.getVoices());
  loadVoices();window.speechSynthesis.addEventListener('voiceschanged',loadVoices);
  return()=>window.speechSynthesis.removeEventListener('voiceschanged',loadVoices);
 },[]);
 const stopSpeech=()=>{
  if(neuralAudioRef.current){neuralAudioRef.current.pause();neuralAudioRef.current.src='';neuralAudioRef.current=null;}
  if(neuralAudioUrlRef.current){URL.revokeObjectURL(neuralAudioUrlRef.current);neuralAudioUrlRef.current=null;}
  if('speechSynthesis'in window)window.speechSynthesis.cancel();
  setSpeaking(false);
 };
 const speak=async(text:string)=>{
  if(!voice)return;
  const spoken=cleanSpeechText(text);if(!spoken)return;
  stopSpeech();
  const finish=()=>{setSpeaking(false);if(continuousVoiceRef.current&&voiceOpen){window.setTimeout(()=>{if(continuousVoiceRef.current)startVoice();},650);}};
  const playLocal=async(blob:Blob,voiceName:string)=>{
   const url=URL.createObjectURL(blob);neuralAudioUrlRef.current=url;
   const audio=new Audio(url);neuralAudioRef.current=audio;
   audio.onplay=()=>{setSpeaking(true);setNeuralVoiceStatus('Speaking locally · Pocket TTS · '+(voiceName==='charles'?'Charles':'Paul'));};
   audio.onended=()=>{URL.revokeObjectURL(url);neuralAudioUrlRef.current=null;neuralAudioRef.current=null;setNeuralVoiceStatus('Ready · Pocket TTS · '+(voiceName==='charles'?'Charles':'Paul'));finish();};
   audio.onerror=()=>{URL.revokeObjectURL(url);neuralAudioUrlRef.current=null;neuralAudioRef.current=null;setNeuralVoiceStatus('Local speech playback failed · text remains available');finish();};
   await audio.play();
  };
  const desktop=(window as any).anubisDesktop;
  if(desktop?.synthesizeSpeech){
   try{
    let active='paul';setNeuralVoiceStatus('Generating locally · Pocket TTS · Paul');
    let result:any;
    try{result=await desktop.synthesizeSpeech(spoken,'paul');}
    catch{active='charles';setNeuralVoiceStatus('Paul unavailable · trying backup voice Charles');result=await desktop.synthesizeSpeech(spoken,'charles');}
    if(!result?.audioBase64)throw new Error('Pocket TTS returned no audio.');
    const binary=atob(result.audioBase64);const bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    await playLocal(new Blob([bytes],{type:result.mimeType||'audio/wav'}),active);return;
   }catch(error){
    setNeuralVoiceStatus('Pocket TTS unavailable · text remains available');
    setVoiceNote(error instanceof Error?error.message:'Local Pocket TTS could not generate speech.');
    finish();return;
   }
  }
  setNeuralVoiceStatus('Checking local ANUBIS voice companion…');
  for(const candidate of ['paul','charles']){
   try{
    const response=await fetch('http://127.0.0.1:8765/tts',{
     method:'POST',headers:{'Content-Type':'application/json'},
     body:JSON.stringify({text:spoken,voice:candidate}),signal:AbortSignal.timeout(125000),cache:'no-store'
    });
    if(!response.ok){const detail=await response.json().catch(()=>({}));throw new Error(detail.error||'Local voice companion returned HTTP '+response.status+'.');}
    const audioBlob=await response.blob();
    if(!audioBlob.size)throw new Error('Pocket TTS returned an empty audio file.');
    await playLocal(audioBlob,candidate);return;
   }catch(error){
    if(candidate==='paul'){
     setNeuralVoiceStatus('Paul unavailable · trying backup voice Charles');
     continue;
    }
    setNeuralVoiceStatus('Local voice companion unavailable · no device voice or automatic cloud charge');
    setVoiceNote(error instanceof Error?error.message:'Start ANUBIS Desktop and Pocket TTS on this same PC, then retry.');
   }
  }
  finish();
 };
 const checkLocalVoiceCompanion=async()=>{
  setLocalVoiceConnection('Checking…');
  try{
   const response=await fetch('http://127.0.0.1:8765/health',{cache:'no-store',signal:AbortSignal.timeout(5000)});
   if(!response.ok)throw new Error('HTTP '+response.status);
   const data=await response.json();
   if(!data?.ok)throw new Error('Companion did not confirm readiness.');
   if(!data?.engine_ready)throw new Error('ANUBIS Desktop is ready, but Pocket TTS is still starting or unavailable.');
   setLocalVoiceConnection('Connected · Pocket TTS · Paul primary');
   setVoiceNote(data?.managed_by_desktop?'Connected · Desktop launched Pocket TTS automatically.':'Connected · using an existing Pocket TTS server.');
  }catch(error){
   setLocalVoiceConnection('Not connected · start ANUBIS Desktop');
   setVoiceNote(error instanceof Error?error.message:'Local voice companion is unavailable.');
  }
 };
 const getSpeechVoiceLabel=()=>neuralVoiceStatus;
 const previewButlerVoice=()=>{
  const chosen=getButlerVoice(speechVoices);
  setVoiceNote('Previewing ANUBIS neural masculine voice.');
  speak("Good evening. I am ANUBIS, your personal operator. How may I be of service?");
 };
 const launchLocalApp=async(app:string)=>{
  if(!agentToken.trim())throw new Error('Enter the one-session token shown by ANUBIS-Agent.exe first.');
  const response=await fetch('http://127.0.0.1:17840/api/launch',{method:'POST',headers:{'Content-Type':'application/json','X-ANUBIS-Token':agentToken.trim()},body:JSON.stringify({app})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Could not reach the ANUBIS desktop agent. Make sure it is running on this PC.');
  setAgentNote('Connected · launched '+app);
  return data;
 };
 const persistLocalTurn=async(userText:string,assistantText:string)=>{
  if(!supabase)return;
  try{
   const {data:{session}}=await supabase.auth.getSession();
   if(!session)return;
   await supabase.from('conversation_messages').insert([
    {owner_id:session.user.id,role:'user',content:userText},
    {owner_id:session.user.id,role:'assistant',content:assistantText}
   ]);
  }catch(error){console.warn('ANUBIS could not persist this local conversation turn.',error);}
 };
 const send=async(text=input)=>{
  const q=text.trim();if(!q||busy)return;
  const cameraStart=/\b(?:open|activate|turn on|start)\s+(?:the\s+)?(?:camera|vision)(?:\s+now)?\b/i.test(q)||/\blook at this\b/i.test(q);
  const cameraStop=/\b(?:close|stop|turn off|deactivate)\s+(?:the\s+)?(?:camera|vision)\b/i.test(q);
  if(cameraStart){setInput('');setMessages(m=>[...m,{role:'user',text:q},{role:'assistant',text:'Opening the camera now. Your video stays on this device; it is not being uploaded.'}]);void openCamera();return;}
  if(cameraStop){setInput('');closeCamera();setMessages(m=>[...m,{role:'user',text:q},{role:'assistant',text:'Camera closed. Video capture has stopped.'}]);return;}
  if(document.documentElement.classList.contains('anubis-desktop-app')&&cameraStream&&/\\b(?:analyze this|scan this|capture a frame|capture frame)\\b/i.test(q)){setInput('');captureVisionFrame();setMessages(m=>[...m,{role:'user',text:q},{role:'assistant',text:'I captured the current camera frame locally. The holographic HUD is active, but object recognition is not connected in this build.'}]);return;}
  setInput('');setMessages(m=>[...m,{role:'user',text:q}]);setBusy(true);
  try{
   const remoteIntents=parseRemoteCommands(q);   if(/\b(?:check|show|report|status|summari[sz]e)\b.*\b(?:ahba|installation tally|tally)\b/i.test(q)){
    const reports=await loadAhbaReport();
    const latest=reports?.[0];
    const reply=reports===null
     ?'I could not retrieve the AHBA report. The report connection may need its Workspace service key configured in Supabase.'
     :!latest
      ?'The AHBA report connection is ready, but the first daily report has not been generated yet. The first scheduled check is at 6:00 PM Manila time.'
     :('AHBA Installation Tally report for '+latest.report_date+': '+(latest.leonardo_updated?'Leonardo updated the tally today.':'No qualifying update by Leonardo was detected today.')+' Imported work-order rows: '+latest.imported_rows+'. Manual corrections: '+latest.manual_corrections+'. '+(latest.last_activity_at?'Latest activity: '+new Date(latest.last_activity_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})+' by '+(latest.last_activity_by||'unknown account')+'.':'No tally activity was recorded today.')+' Checked at '+new Date(latest.checked_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})+'.');
    await persistLocalTurn(q,reply);setMessages(m=>[...m,{role:'assistant',text:reply}]);setVisualAnswer(reply);setVisualAnswerOpen(true);speak(reply);return;
   }

   if(remoteIntents.length){
    const fileIntent=remoteIntents.find((command:any)=>String(command.type||'').startsWith('file_'));
    if(fileIntent){
     const device=remoteDevices.find(d=>!d.revoked_at);
     if(!device)throw new Error('No Windows PC is paired yet. Open Settings > Remote Desktop and pair your laptop first.');
     const folder=String((fileIntent as any).app||'your personal folders and connected drives');
     const label=fileIntent.type==='file_organize'?'Organize files by type in '+folder:fileIntent.type==='file_list'?'List files in '+folder:'Inspect storage in '+folder;
     setRemoteConfirmation({command:fileIntent as any,label});
     const reply='I have prepared the File Commander request for '+folder+'. Please review and approve the exact action before I run it on your Windows PC.';
     await persistLocalTurn(q,reply);setMessages(m=>[...m,{role:'assistant',text:reply}]);setVisualAnswer(reply);setVisualAnswerOpen(true);speak(reply);return;
    }
    const device=remoteDevices.find(d=>!d.revoked_at);
    if(!device)throw new Error('No Windows PC is paired yet. Open Settings > Remote Desktop and pair your laptop first.');
    const labels:string[]=[];
    for(const command of remoteIntents){
     const {data,error}=await supabase!.functions.invoke('anubis-remote',{body:{action:'enqueue',device_id:device.id,command}});
     if(error)throw error;if(data?.error)throw new Error(data.error);
     labels.push(command.app??command.site??command.type);
    }
    const youtubeSearch=remoteIntents.find((c:any)=>c.site==='youtube'&&c.query)?.query;
    const reply=youtubeSearch?'Certainly, Sir. I have sent your YouTube search for “'+youtubeSearch+'” to '+device.device_name+'. Edge will open the matching YouTube results when the PC checks in.':('Remote request queued for '+device.device_name+': '+labels.join(', ')+'. Your laptop must be awake, online, and running ANUBIS-Agent.exe.');
    await persistLocalTurn(q,reply);setMessages(m=>[...m,{role:'assistant',text:reply}]);setVisualAnswer(reply);setVisualAnswerOpen(true);speak(reply);await loadRemote();return;
   }
   const localMatch=q.match(/^(?:anubis[, ]*)?(?:please\s+)?open\s+(spotify|chrome|edge|youtube|notepad|calculator|file explorer|explorer|vscode|visual studio code)$/i);
   if(localMatch){
    const raw=localMatch[1].toLowerCase();
    const app=raw==='file explorer'?'explorer':raw==='visual studio code'?'vscode':raw;
    await launchLocalApp(app);
    const reply='Certainly. I sent the launch request for '+app+'.';
    await persistLocalTurn(q,reply);setMessages(m=>[...m,{role:'assistant',text:reply}]);setVisualAnswer(reply);setVisualAnswerOpen(true);speak(reply);return;
   }
   if(!supabase)throw new Error('Supabase is not configured.');
   const {data:{session}}=await supabase.auth.getSession();
   if(!session)throw new Error('Sign in to use ANUBIS.');
   const {data,error}=await supabase.functions.invoke('anubis-agent',{body:{message:q,history:messages.slice(-24)}});
   if(error)throw error;
   if(data?.error)throw new Error(data.error);
   if(!data?.reply)throw new Error('ANUBIS returned an empty response.');
   setMessages(m=>[...m,{role:'assistant',text:data.reply}]);speak(data.reply);
  }catch(e){
   const msg=await readableFunctionError(e);
   setMessages(m=>[...m,{role:'assistant',text:'I could not complete that request: '+msg}]);
  }finally{setBusy(false);}
 };
 const addProject=async()=>{
  if(!repoUrl.trim()||!supabase||projectBusy)return;
  setProjectBusy(true);setProjectNote('');
  try{
   const {data,error}=await supabase.functions.invoke('anubis-agent',{body:{action:'add_project',repository_url:repoUrl.trim()}});
   if(error)throw error;if(data?.error)throw new Error(data.error);
   setProjectNote('Repository connected: '+data.project.name);setRepoUrl('');await loadWorkspace();
  }catch(e){setProjectNote(e instanceof Error?e.message:'Could not connect repository.');}
  finally{setProjectBusy(false);}
 };
 const removeProject=async(project:Project)=>{
  if(!supabase||projectBusy)return;
  const confirmed=window.confirm('Remove '+project.name+' from your ANUBIS project list? This only disconnects the repository from ANUBIS. It will NOT delete the GitHub repository or its files.');
  if(!confirmed)return;
  setProjectBusy(true);setProjectNote('');
  try{
   const {error}=await supabase.from('projects').delete().eq('id',project.id);
   if(error)throw error;
   setProjectNote('Disconnected '+project.name+' from ANUBIS. The GitHub repository was not changed.');
   await loadWorkspace();
  }catch(e){setProjectNote(e instanceof Error?e.message:'Could not remove this project.');}
  finally{setProjectBusy(false);}
 };
 const discoverRepositories=async()=>{
  if(!supabase||discovering)return;
  setDiscovering(true);setDiscoveryNote('');
  try{
   const {data:{session}}=await supabase.auth.getSession();
   if(!session)throw new Error('Sign in before discovering repositories.');
   const {data,error}=await supabase.functions.invoke('anubis-agent',{body:{action:'github_repos'}});
   if(error)throw error;if(data?.error)throw new Error(data.error);
   const repos=Array.isArray(data?.repositories)?data.repositories:[];
   if(!repos.length){setDiscoveryNote('No accessible repositories were returned. Check GITHUB_TOKEN permissions.');return;}
   const records=repos.map((r:any)=>({owner_id:session.user.id,name:r.full_name,description:r.description??null,source_type:'github',external_id:String(r.id),repository_url:r.html_url,status:r.archived?'archived':'active'}));
   const {error:saveError}=await supabase.from('projects').upsert(records,{onConflict:'owner_id,external_id'});
   if(saveError)throw saveError;
   setDiscoveryNote(data?.complete===false?'Registered the first '+repos.length+' repositories. GitHub returned the discovery safety limit; run discovery again later or narrow the list.':'Discovered and registered '+repos.length+' repositories.');
   await loadWorkspace();
  }catch(e){setDiscoveryNote(e instanceof Error?e.message:'Repository discovery failed.');}
  finally{setDiscovering(false);}
 };
 const addReminder=async()=>{
  if(!reminderTitle.trim()||!supabase||reminderBusy)return;
  setReminderBusy(true);setReminderNote('');
  try{
   const due=reminderDue?new Date(reminderDue).toISOString():null;
   const {data,error}=await supabase.functions.invoke('anubis-agent',{body:{action:'create_reminder',title:reminderTitle.trim(),due_at:due}});
   if(error)throw error;if(data?.error)throw new Error(data.error);
   setReminderTitle('');setReminderDue('');setReminderNote('Reminder saved.');await loadWorkspace();
  }catch(e){setReminderNote(e instanceof Error?e.message:'Could not save reminder.');}
  finally{setReminderBusy(false);}
 };
 const finishVoiceRecording=()=>{
  const recorder=voiceRecorder.current;
  if(recorder&&recorder.state!=='inactive')recorder.stop();
 };
 const startVoiceRecording=async()=>{
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){
   setVoiceTranscript('Voice recording is not supported here. Please use the text chat or try the latest iOS Safari.');
   return;
  }
  try{
   const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
   voiceStream.current=stream;
   // Let the browser settle the input device before opening the recorder.
   await new Promise(resolve=>window.setTimeout(resolve,250));
   const candidates=['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'];
   const mimeType=candidates.find(type=>MediaRecorder.isTypeSupported(type));
   const recorder=mimeType?new MediaRecorder(stream,{mimeType}):new MediaRecorder(stream);
   voiceRecorder.current=recorder;voiceChunks.current=[];
   recorder.ondataavailable=e=>{if(e.data.size)voiceChunks.current.push(e.data);};
   recorder.onerror=()=>{setVoiceRecording(false);setVoiceTranscript('The microphone recording failed. Please try again.');stream.getTracks().forEach(t=>t.stop());};
   recorder.onstop=async()=>{
    stream.getTracks().forEach(t=>t.stop());voiceStream.current=null;setVoiceRecording(false);
    const type=recorder.mimeType||'audio/mp4';
    const blob=new Blob(voiceChunks.current,{type});
    if(!blob.size){setVoiceTranscript('I did not receive any audio. Please try again.');return;}
    setVoiceTranscript('Checking microphone audio…');
    if(!(await hasSpeechActivity(blob))){
     setVoiceTranscript('I did not detect clear speech. ANUBIS has ignored this recording instead of guessing. Please speak after the microphone is ready, then try again.');
     return;
    }
    setVoiceTranscribing(true);
    const ext=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm';
    const originalFile=new File([blob],'anubis-voice-command.'+ext,{type});
    setVoiceTranscript('Enhancing quiet audio · preparing transcription…');
    const file=await prepareQuietVoiceUpload(originalFile);
    setVoiceTranscript('Processing your voice command…');
    try{
     if(!supabase)throw new Error('ANUBIS cloud service is not configured.');
     const {data:{session}}=await supabase.auth.getSession();
     if(!session)throw new Error('Please sign in to ANUBIS first.');
     const form=new FormData();form.append('file',file,file.name);
     form.append('prompt','The speaker is Filipino and may speak English with a Filipino accent, Filipino/Tagalog, or naturally mixed Taglish. Transcribe the words in the original language. Preserve code-switching, names, and English technical terms. Do not translate. Do not output Spanish unless Spanish is clearly spoken.');
     const {data,error}=await supabase.functions.invoke('anubis-transcribe',{body:form});
     if(error)throw error;if(data?.error)throw new Error(data.error);
     const spoken=String(data?.text??'').trim();
     if(!spoken)throw new Error('I could not detect speech. Please try again.');
     const detectedLanguage=String(data?.language??'').trim().toLowerCase();
     const supportedLanguage=/^(en|english|tl|tagalog|filipino|fil)$/i.test(detectedLanguage);
     if(detectedLanguage&&!supportedLanguage){
      setVoiceTranscript('I may have misheard that, Sir. Please speak a little closer to the microphone and try again. I will not send an unreliable transcription.');
      return;
     }
     setVoiceTranscript((detectedLanguage?'Detected language: '+detectedLanguage+' · ':'')+spoken);
     await send(spoken);
    }catch(e){setVoiceTranscript('Voice transcription failed: '+(e instanceof Error?e.message:'Please try again.'));}
    finally{setVoiceTranscribing(false);}
   };
   recorder.start();setVoiceRecording(true);setVoiceTranscript('Listening · tap Stop when you have finished speaking.');
  }catch(e){setVoiceRecording(false);const detail=e instanceof Error?e.message:'Unknown microphone error';setVoiceTranscript('Microphone unavailable: '+detail+'. Check Windows Settings > Privacy & security > Microphone, and make sure ANUBIS AI is allowed to access it.');}
 };
 const startVoice=()=>{
  stopSpeech();
  if(!window.isSecureContext){setVoiceTranscript('Voice features require HTTPS. Open the secure ANUBIS website.');setVoiceOpen(true);return;}
  const isIOS=/iPhone|iPad|iPod/i.test(navigator.userAgent);
  const SR=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition;
  if(desktopMode||isIOS||!SR){setVoiceOpen(true);void startVoiceRecording();return;}
  try{
   const r=new SR();recognition.current=r;r.lang='en-PH';r.interimResults=false;r.continuous=false;
   r.onresult=(e:any)=>{
    const spoken=(e.results?.[0]?.[0]?.transcript??'').trim();
    const normalized=spoken.toLowerCase().replace(/[^a-z\\s]/g,' ').replace(/\\s+/g,' ').trim();
    const sleepCommand=/\\b(?:okay|ok|alright)?\\s*(?:hey|hoy)?\\s*anub(?:is|us)\\s*(?:please\\s*)?(?:go\\s+back\\s+to\\s+sleep|go\\s+to\\s+sleep|back\\s+to\\s+sleep|go\\s+sleep|sleep)\\b/.test(normalized)||/\\b(?:go\\s+back\\s+to\\s+sleep|go\\s+to\\s+sleep)\\b/.test(normalized);
    setListening(false);
    if(sleepCommand){continuousVoiceRef.current=false;setContinuousVoice(false);localStorage.setItem('anubis-continuous-voice','false');setVoiceTranscript('Sleep command detected · continuous conversation stopped.');setVoiceOpen(false);try{r.stop();}catch{}return;}
    setVoiceTranscript(spoken);if(spoken)void send(spoken);
   };
   r.onerror=(e:any)=>{setListening(false);setVoiceTranscript(e?.error==='not-allowed'?'Microphone permission was denied. Check your device and app microphone privacy settings.':'Speech recognition error: '+String(e?.error||'unknown')+'. Try the recording-based microphone again.');};
   r.onend=()=>setListening(false);r.start();setListening(true);setVoiceTranscript('');
  }catch{setListening(false);setVoiceTranscript('Microphone could not start. Check Safari microphone permission or try again.');}
 };
 useEffect(()=>{localStorage.setItem('anubis-research-tabs-v1',JSON.stringify(researchTabs.slice(0,12)));},[researchTabs]);
 const addResearchTab=async(rawUrl:string)=>{
  let target:URL;try{target=new URL(/^https?:\/\//i.test(rawUrl)?rawUrl:'https://'+rawUrl);}catch{setResearchNote('Enter a valid website address.');return;}
  if(target.protocol!=='https:'||target.username||target.password){setResearchNote('Only secure HTTPS research pages can be opened.');return;}
  const url=target.toString();const id=target.origin+target.pathname;
  setResearchTabs(tabs=>tabs.some(t=>t.id===id)?tabs:[...tabs,{id,title:target.hostname.replace(/^www\./,''),url}].slice(-12));
  setResearchUrl('');setResearchNote('Opening '+target.hostname+' in a secure ANUBIS browser session…');
  try{const result=await (window as any).anubisDesktop?.openWebsiteSession?.(url);setResearchNote(result?.opened?'Browser session opened. Sign in yourself if the website requires it.':'This action is available in ANUBIS Desktop only.');}
  catch(e){setResearchNote(e instanceof Error?e.message:'Could not open this website session.');}
 };
 const runResearch=()=>{const q=researchQuery.trim();if(!q||busy)return;setResearchNote('ANUBIS is preparing your research request…');void send('Research this topic thoroughly: '+q+'. Provide a concise answer, distinguish verified facts from uncertainty, and include source URLs and publication dates where available. Do not invent sources.');};
 useEffect(()=>{
  const desktop=(window as any).anubisDesktop;
  if(!desktop?.onVoiceShortcut)return;
  return desktop.onVoiceShortcut(()=>{
   if(voiceRecording){finishVoiceRecording();return;}
   if(listening){recognition.current?.stop();return;}
   setVoiceOpen(true);startVoice();
  });
 },[voiceRecording,listening]);
 const toggleWakeActivation=()=>{if(wakeEnabled){setWakeEnabled(false);localStorage.setItem('anubis-wake-enabled','false');setWakeNote('Off · wake-word listener stopped');return;}const SR=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition;if(!SR){setWakeNote(/iPhone|iPad|iPod/i.test(navigator.userAgent)?'This iPhone browser does not expose continuous speech recognition. Use finger-snap wake or tap-to-talk.':'Speech recognition is unavailable in this browser. Try the latest Safari, Edge or Chrome.');return;}setPermissionError('');setPermissionPrompt('wake');};
 const toggleContinuousConversation=()=>{if(continuousVoice){setContinuousVoice(false);localStorage.setItem('anubis-continuous-voice','false');return;}setPermissionError('');setPermissionPrompt('continuous');};
 const toggleSnapWake=()=>{
  if(snapWakeEnabled){setSnapWakeEnabled(false);localStorage.setItem('anubis-snap-wake','false');setSnapWakeNote('Off · finger-snap detector stopped');return;}
  setPermissionError('');setPermissionPrompt('snap');
 };
 const confirmVoicePermission=async()=>{
  if(permissionBusy||!permissionPrompt)return;
  setPermissionBusy(true);setPermissionError('');
  try{
   if(!window.isSecureContext)throw new Error('Microphone access requires the secure HTTPS ANUBIS website.');
   if(!navigator.mediaDevices?.getUserMedia)throw new Error('This browser does not provide microphone access. Try the latest Safari, Edge or Chrome.');
   if(permissionPrompt==='wake'&&!((window as any).SpeechRecognition||(window as any).webkitSpeechRecognition))throw new Error(/iPhone|iPad|iPod/i.test(navigator.userAgent)?'This version of iOS Safari does not expose continuous speech recognition to web apps. Use finger-snap wake or tap-to-talk on this iPhone.':'This browser does not expose continuous speech recognition. Try the latest supported browser.');
   const stream=await navigator.mediaDevices.getUserMedia({audio:permissionPrompt==='snap'?{echoCancellation:false,noiseSuppression:false,autoGainControl:false}:true});
   stream.getTracks().forEach(track=>track.stop());
   localStorage.setItem('anubis-voice-permission-v1','granted');
   const feature=permissionPrompt;setPermissionPrompt('');
   if(feature==='wake'){
    setWakeEnabled(true);localStorage.setItem('anubis-wake-enabled','true');
    setWakeNote('Microphone permission granted · starting Hey, ANUBIS listener…');
   }else if(feature==='snap'){
    setSnapWakeEnabled(true);localStorage.setItem('anubis-snap-wake','true');
    setSnapWakeNote('Starting local finger-snap detector…');
   }else{
    setContinuousVoice(true);localStorage.setItem('anubis-continuous-voice','true');
   }
  }catch(e){setPermissionError(e instanceof Error?e.message:'Microphone permission was not granted. You can enable it later in browser settings.');}
  finally{setPermissionBusy(false);}
 };
 useEffect(()=>{
  if(!snapWakeEnabled||voiceOpen||busy||!authUser)return;
  let cancelled=false,frame=0,lastSnapAt=0,noiseFloor=.012,previousRms=0;
  let audioContext:AudioContext|null=null,stream:MediaStream|null=null;
  let analyser:AnalyserNode|null=null;
  const stop=()=>{
   if(frame)cancelAnimationFrame(frame);
   stream?.getTracks().forEach(track=>track.stop());
   if(audioContext&&audioContext.state!=='closed')void audioContext.close();
   if(snapWakeStream.current===stream)snapWakeStream.current=null;
   if(snapWakeContext.current===audioContext)snapWakeContext.current=null;
  };
  const begin=async()=>{
   try{
    if(!navigator.mediaDevices?.getUserMedia)throw new Error('Microphone capture is unavailable. Open ANUBIS over HTTPS in Safari.');
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1}});
    if(cancelled){stream.getTracks().forEach(t=>t.stop());return;}
    snapWakeStream.current=stream;
    const AudioContextCtor=window.AudioContext||(window as any).webkitAudioContext;
    if(!AudioContextCtor)throw new Error('Web Audio is unavailable in this browser.');
    audioContext=new AudioContextCtor();snapWakeContext.current=audioContext;
    if(audioContext.state==='suspended')await audioContext.resume();
    if(audioContext.state!=='running')throw new Error('iPhone suspended microphone audio. Keep ANUBIS open and the screen awake.');
    const source=audioContext.createMediaStreamSource(stream);
    analyser=audioContext.createAnalyser();analyser.fftSize=2048;analyser.smoothingTimeConstant=0;source.connect(analyser);
    const timeData=new Float32Array(analyser.fftSize),freqData=new Float32Array(analyser.frequencyBinCount);
    setSnapWakeNote('Microphone active · listening for one finger snap');
    const detect=()=>{
     if(cancelled||!analyser||!audioContext)return;
     analyser.getFloatTimeDomainData(timeData);analyser.getFloatFrequencyData(freqData);
     let sum=0,peak=0;
     for(let i=0;i<timeData.length;i++){const v=timeData[i];sum+=v*v;peak=Math.max(peak,Math.abs(v));}
     const rms=Math.sqrt(sum/timeData.length);
     let high=0,total=0;
     const binHz=audioContext.sampleRate/analyser.fftSize;
     for(let i=1;i<freqData.length;i++){
      const db=freqData[i];if(!Number.isFinite(db))continue;
      const power=Math.pow(10,db/10);total+=power;
      const hz=i*binHz;if(hz>=1500&&hz<=11000)high+=power;
     }
     const highRatio=total?high/total:0;
     const now=performance.now();
     const transient=rms>Math.max(.009,noiseFloor*2.8)&&peak>Math.max(.055,rms*2.5)&&rms>previousRms*1.35&&highRatio>.24;
     previousRms=rms;
     if(!transient)noiseFloor=Math.max(.003,Math.min(.06,noiseFloor*.985+rms*.015));
     if(transient&&now-lastSnapAt>1100){
      lastSnapAt=now;cancelled=true;stop();
      setSnapWakeNote('Finger snap detected · opening ANUBIS Talk');
      ((window as any).anubisDesktop?.wakeWindow?.());
      setVoiceOpen(true);
      window.setTimeout(()=>{void startVoiceRecording();},350);
      return;
     }
     frame=requestAnimationFrame(detect);
    };
    frame=requestAnimationFrame(detect);
   }catch(e){
    setSnapWakeNote('Snap wake stopped: '+(e instanceof Error?e.message:'microphone unavailable'));
    setSnapWakeEnabled(false);localStorage.setItem('anubis-snap-wake','false');stop();
   }
  };
  void begin();
  return()=>{cancelled=true;stop();};
 },[snapWakeEnabled,authUser,voiceOpen,busy]);
 useEffect(()=>{
  if(!wakeEnabled||voiceOpen||listening||speaking||busy)return;
  const SR=(window as any).SpeechRecognition||(window as any).webkitSpeechRecognition;
  if(!SR){setWakeNote('Not supported in this browser · use Edge or Chrome');return;}
  let stopped=false;let retry:number|undefined;
  const begin=()=>{
   if(stopped)return;
   try{
    const r=new SR();wakeRecognition.current=r;r.lang='en-GB';r.continuous=true;r.interimResults=true;
    r.onstart=()=>setWakeNote('Listening for “Hey, ANUBIS” or “Wake up, ANUBIS. Daddy’s home.” · keep this tab open');
    r.onresult=(e:any)=>{
     let heard='';
     for(let i=e.resultIndex;i<e.results.length;i++)heard+=' '+(e.results[i]?.[0]?.transcript||'');
     const normalized=heard.toLowerCase().replace(/[’']/g,'').replace(/[^a-z\s]/g,' ').replace(/\s+/g,' ').trim();
     const classicWake=/\b(?:hey|hello)\s*(?:anubis|anubus)\b/.test(normalized);
     const daddyWake=/\bwake\s+up\s+anub(?:is|us)\s+daddys\s+home\b/.test(normalized);
     if(classicWake||daddyWake){
      stopped=true;setWakeNote('Wake word detected · opening voice interface');try{r.stop();}catch{}
      ((window as any).anubisDesktop?.wakeWindow?.());
      setVoiceOpen(true);
      window.setTimeout(()=>{if(!listening)startVoice();},650);
     }
    };
    r.onerror=(e:any)=>{if(e?.error==='not-allowed')setWakeNote('Microphone blocked · allow microphone access in browser settings');else if(e?.error!=='no-speech')setWakeNote('Wake listener interrupted · attempting to reconnect');};
    r.onend=()=>{if(!stopped)retry=window.setTimeout(begin,900);};
    r.start();
   }catch{retry=window.setTimeout(begin,1800);}
  };
  begin();
  return()=>{stopped=true;if(retry)window.clearTimeout(retry);try{wakeRecognition.current?.stop();}catch{}wakeRecognition.current=null;};
 },[wakeEnabled,voiceOpen,listening,speaking,busy]);

 ;

   useEffect(()=>{localStorage.removeItem('anubis-clap-enabled');localStorage.removeItem('anubis-screen-flick-enabled');},[]);
const addActionRequest=async()=>{
  if(!actionSummary.trim()||!supabase||actionBusy)return;
  setActionBusy(true);setActionNote('');
  try{
   const {data,error}=await supabase.functions.invoke('anubis-agent',{body:{action:'request_action',summary:actionSummary.trim(),risk_level:actionRisk,action_type:'user_requested_change',payload:{requested_from:'ANUBIS dashboard'}}});
   if(error)throw error;if(data?.error)throw new Error(data.error);
   setActionSummary('');setActionNote('Request added to the audit queue. It has not been executed.');await loadWorkspace();
  }catch(e){setActionNote(e instanceof Error?e.message:'Could not queue request.');}
  finally{setActionBusy(false);}
 };
 const requestReport=()=>send('Prepare a current report across all my registered projects. Include project status, recent GitHub activity where connected, open issues, reminders and any access limitations.');
 const formatRate=(value:number|null|undefined)=>{
  if(value===null||value===undefined||!Number.isFinite(value))return 'Sampling';
  if(value<1024)return Math.round(value)+' B/s';
  if(value<1024*1024)return (value/1024).toFixed(1)+' KB/s';
  return (value/1024/1024).toFixed(1)+' MB/s';
 };
 const desktopCommandState=voiceRecording||listening?'LISTENING...':busy?'PROCESSING YOUR REQUEST...':speaking?'ANUBIS SPEAKING...':'AWAITING YOUR COMMAND';

 return <>{isConfigured&&status==='Signed out'&&<div className="authveil"><div className="authcard"><div className="brandmark authmark"><AudioLines size={24}/></div><div className="eyebrow">SECURE WORKSPACE ACCESS</div><h2>Welcome back to <em>ANUBIS</em></h2><p>Sign in with Face ID if you have already registered a passkey. Otherwise, use your email magic link to get started.</p><button className="authpasskey" onClick={signInWithPasskey} disabled={passkeyBusy}>{passkeyBusy?'Waiting for Face ID…':<><Fingerprint size={19}/> Sign in with Passkey / Face ID</>}</button><div className="authdivider"><span>OR USE EMAIL MAGIC LINK</span></div><input type="email" value={email} onChange={e=>{setEmail(e.target.value);setMagicLinkSent(false);}} placeholder="you@example.com" autoComplete="email"/><button className="authsubmit" onClick={sendMagicLink} disabled={authBusy||!email.trim()}>{authBusy?'Sending link…':magicLinkSent?'Send another magic link':'Send magic link'}</button>{authNote&&<small className="authnote">{authNote}</small>}<small className="authfoot">First sign in with the email link, then register a passkey. Face ID stays on your iPhone; ANUBIS never receives your biometric data.</small></div></div>}{authUser&&magicLinkCallback&&<div className="authveil"><div className="authcard"><div className="brandmark authmark"><Fingerprint size={24}/></div><div className="eyebrow">EMAIL CONFIRMED</div><h2>Welcome to <em>ANUBIS</em></h2><p>Your email has been verified and this browser is signed in. You can continue using ANUBIS in Safari now. Registering a passkey is optional; the same iCloud-synced passkey can be used in Safari and the Home Screen app.</p><button className="authsubmit" onClick={()=>setMagicLinkCallback(false)}>Continue to ANUBIS</button><button className="authpasskey" onClick={registerPasskey} disabled={passkeyBusy}>{passkeyBusy?'Waiting for Face ID…':<><Fingerprint size={18}/> {magicLinkPasskeyReady?'Passkey registered':'Enable Face ID (optional)'}</>}</button>{passkeyNote&&<small className="authnote">{passkeyNote}</small>}</div></div>}

  {remoteConfirmation&&<div className="permissionveil" role="dialog" aria-modal="true" aria-label="Confirm remote action">
   <div className="permissiondialog">
    <div className="permissionmark"><ShieldCheck size={22}/></div>
    <div className="eyebrow">ANUBIS · ACTION CONFIRMATION</div>
    <h2>May I proceed, Sir?</h2>
    <p>ANUBIS is asking permission to perform this exact action on your paired Windows PC:</p>
    <div className="permissionnotice"><Command size={16}/><span><b>{remoteConfirmation.label}</b><br/>This command will be sent to your paired PC and run by its allowlisted companion. Your PC must be awake and online.</span></div>
    <p className="permissionnotice-copy">{remoteConfirmation.command.type==='file_delete'?'The selected item will be sent to the Windows Recycle Bin, not permanently erased.':remoteConfirmation.command.type==='file_organize'?'Files directly inside the selected folder will be sorted into type-based subfolders. Existing folders are left in place; existing destination files will not be overwritten.':remoteConfirmation.command.type==='file_move'?'The destination will not be overwritten. Cross-drive moves place the original in the Recycle Bin after copying.':remoteConfirmation.command.type==='file_scan'?'Read-only inspection: folder sizes, largest files and exact duplicate hashes. File contents are not uploaded.':remoteConfirmation.command.type==='file_list'?'Read-only folder listing and drive discovery.':'Only this approved action will run. ANUBIS will not execute arbitrary shell commands or make unrelated changes.'}</p>
    <div className="permissionactions">
     <button className="permissioncancel" onClick={()=>setRemoteConfirmation(null)} disabled={remoteBusy}>Cancel</button>
     <button className="authsubmit" onClick={()=>void confirmRemoteAction()} disabled={remoteBusy}>{remoteBusy?'Sending approval…':'Approve this action'}</button>
    </div>
   </div>
  </div>}
  {permissionPrompt&&<div className="permissionveil"><div className="permissiondialog"><div className="permissionmark"><ShieldCheck size={22}/></div><div className="eyebrow">ANUBIS · PERMISSION REQUEST</div><h2>{permissionPrompt==='wake'?'Enable “Hey, ANUBIS”?':permissionPrompt==='snap'?'Enable finger-snap wake?':'Enable continuous conversation?'}</h2><p>{permissionPrompt==='wake'?'ANUBIS will keep speech recognition active while this PWA is open and your device is awake, listening for the wake phrase “Hey, ANUBIS”. Your browser may process recognition audio using its speech service.':permissionPrompt==='snap'?'ANUBIS will continuously analyse microphone sound locally for one finger snap. It will not record, store or upload this audio. Listening works only while the PWA remains open and iOS allows microphone capture.':'ANUBIS will listen again after each spoken reply. The microphone is used during those listening sessions, and you can say “Okay, ANUBIS, go back to sleep” to stop.'}</p><div className="permissionnotice"><Mic size={16}/><span>Next, your browser will ask whether ANUBIS may use this device’s microphone. You can deny access or revoke it later in browser settings.</span></div>{permissionError&&<small className="permissionerror">{permissionError}</small>}<div className="permissionactions"><button className="permissioncancel" onClick={()=>{setPermissionPrompt('');setPermissionError('');}} disabled={permissionBusy}>Not now</button><button className="authsubmit" onClick={confirmVoicePermission} disabled={permissionBusy}>{permissionBusy?'Waiting for permission…':'Continue & allow microphone'}</button></div></div></div>}
  {voiceOpen&&!desktopMode&&<div className="voiceveil"><div className="voice-screen"><button className="voice-close" onClick={()=>{recognition.current?.stop();finishVoiceRecording();stopSpeech();setListening(false);setSpeaking(false);setVoiceOpen(false);}}>×</button><div className="eyebrow">ANUBIS · VOICE INTERFACE</div><AnubisHologram compact speaking={speaking} listening={listening} thinking={busy} onActivate={()=>listening?recognition.current?.stop():startVoice()}/><h2>{listening?'I’m listening':busy?'Thinking through your request':'Ready when you are'}</h2><p className="voice-state">{listening?'Speak naturally. I’m listening to your command.':busy?'ANUBIS is processing your request…':'Tap the orb to start speaking'}</p>{voiceTranscript&&<div className="voice-transcript"><small>YOU SAID</small><p>{voiceTranscript}</p></div>}{messages.filter(m=>m.role==='assistant').slice(-1).map((m,i)=><div className="voice-response" key={i}><small>ANUBIS</small><p>{m.text}</p></div>)}<button className="voice-start" onClick={()=>voiceRecording?finishVoiceRecording():listening?recognition.current?.stop():startVoice()} disabled={busy||voiceTranscribing}>{voiceRecording?<><MicOff size={17}/> Stop recording</>:listening?<><MicOff size={17}/> Stop listening</>:voiceTranscribing?<><AudioLines size={17}/> Processing voice…</>:<><Mic size={17}/> {voiceTranscript?'Speak again':'Start talking'}</>}</button><small className="voice-privacy">On iPhone, tap Start talking, speak, then tap Stop recording. ANUBIS transcribes the recording securely and processes your command. Keep this screen open.</small></div></div>}
 <div className="shell">{desktopMode&&<header className="desktop-global-bar">
  <div className="desktop-global-brand"><span className="desktop-global-mark"><AudioLines size={21}/></span><span><b>ANUBIS</b><small>PERSONAL AI OPERATOR</small></span></div>
  <div className="desktop-global-status"><i/> {busy?'PROCESSING':listening?'LISTENING':speaking?'SPEAKING':'ONLINE'}<small>{desktopClock.toLocaleTimeString('en-PH',{hour:'2-digit',minute:'2-digit',hour12:true})}</small></div>
 </header>}{desktopMode&&<aside className={`desktop-arch-nav ${desktopArchOpen||desktopArchPinned?'is-open':''} ${desktopArchPinned?'is-pinned':''}`} onMouseEnter={()=>setDesktopArchOpen(true)} onMouseLeave={()=>setDesktopArchOpen(false)} aria-label="ANUBIS navigation">
  <button className="desktop-arch-grip" onClick={()=>setDesktopArchOpen(v=>!v)} aria-label="Toggle navigation" title="Reveal navigation"><span/></button>
  <div className="desktop-arch-track">
   <button className={`desktop-arch-item ${activePanel==='overview'?'active':''}`} title="Overview" onClick={()=>setActivePanel('overview')}><LayoutDashboard size={18}/><span>Overview</span></button>
   <button className={`desktop-arch-item ${activePanel==='morning'?'active':''}`} title="Morning Brief" onClick={()=>setActivePanel('morning')}><CalendarClock size={18}/><span>Morning Brief</span></button>
   <button className={`desktop-arch-item ${activePanel==='chat'?'active':''}`} title="AI Assistant" onClick={()=>setActivePanel('chat')}><MessageSquare size={18}/><span>AI Assistant</span></button>
   <button className={`desktop-arch-item ${activePanel==='research'?'active':''}`} title="Research browser" onClick={()=>setActivePanel('research')}><Search size={18}/><span>Research</span></button>
   <button className={`desktop-arch-item ${activePanel==='projects'?'active':''}`} title="Projects" onClick={()=>setActivePanel('projects')}><BrainCircuit size={18}/><span>Projects</span></button>
    <button className={`desktop-arch-item ${activePanel==='relay'?'active':''}`} title="AI-to-AI Relay" onClick={()=>setActivePanel('relay')}><Inbox size={18}/><span>Relay Inbox</span></button>
   <button className={`desktop-arch-item ${activePanel==='reports'?'active':''}`} title="Reports" onClick={()=>{setActivePanel('reports');requestReport();}}><FileText size={18}/><span>Reports</span></button>
   <button className={`desktop-arch-item ${activePanel==='meetings'?'active':''}`} title="Meetings" onClick={()=>setActivePanel('meetings')}><AudioLines size={18}/><span>Meetings</span></button>
   <button className={`desktop-arch-item ${activePanel==='office'?'active':''}`} title="Office Agents" onClick={()=>setActivePanel('office')}><BrainCircuit size={18}/><span>Office Agents</span></button>
   <button className={`desktop-arch-item ${activePanel==='tasks'?'active':''}`} title="Tasks and reminders" onClick={()=>setActivePanel('tasks')}><ListTodo size={18}/><span>Tasks</span></button>
   <button className={`desktop-arch-item ${activePanel==='actions'?'active':''}`} title="Action center" onClick={()=>setActivePanel('actions')}><Command size={18}/><span>Action Center</span></button>
   <button className={`desktop-arch-item ${activePanel==='settings'?'active':''}`} title="Settings" onClick={()=>setActivePanel('settings')}><SlidersHorizontal size={18}/><span>Settings</span></button>
  </div>
  <button className="desktop-arch-pin" onClick={()=>setDesktopArchPinned(v=>!v)} title={desktopArchPinned?'Unpin navigation':'Keep navigation open'}>{desktopArchPinned?'◆':'◇'}</button>
 </aside>}{desktopMode&&activePanel!=='overview'&&<div className="desktop-core-backdrop" aria-label="ANUBIS core remains active">
  <div className="anubis-core-orbit orbit-one"></div><div className="anubis-core-orbit orbit-two"></div><div className="anubis-core-orbit orbit-three"></div>
  <div className="desktop-backdrop-hologram"><AnubisHologram onActivate={()=>{if(listening){recognition.current?.stop();return;}if(voiceRecording){finishVoiceRecording();return;}startVoice();}} speaking={speaking} listening={listening||voiceRecording} thinking={busy}/></div>
  <div className="desktop-backdrop-caption">{busy?'PROCESSING':listening||voiceRecording?'LISTENING':speaking?'SPEAKING':'ANUBIS · ONLINE'}</div>
 </div>}{!desktopMode&&<><div className={"sidebar-scrim "+(sidebarOpen?"visible":"")} onClick={()=>setSidebarOpen(false)} /><aside className={"sidebar "+(sidebarOpen?"sidebar-open":"")}><div className="brand"><div className="brandmark"><AudioLines size={23}/></div><div><b>ANUBIS</b><small>PERSONAL INTELLIGENCE</small></div></div>
 <div className="navlabel">WORKSPACE</div>
 <button className={'nav '+(activePanel==='overview'?'active':'')} onClick={()=>{setActivePanel('overview');setSidebarOpen(false);}}><LayoutDashboard size={17}/> Overview</button>
 <button className={'nav '+(activePanel==='morning'?'active':'')} onClick={()=>{setActivePanel('morning');setSidebarOpen(false);}}><CalendarClock size={17}/> Morning Brief</button>
 <button className={'nav '+((activePanel as string)==='chat'?'active':'')} onClick={()=>{setActivePanel('chat');setSidebarOpen(false);}}><MessageSquare size={17}/> AI Assistant</button>
 <button className={'nav '+((activePanel as string)==='research'?'active':'')} onClick={()=>{setActivePanel('research');setSidebarOpen(false);}}><Search size={17}/> Research browser</button>
 <button className={'nav '+((activePanel as string)==='projects'?'active':'')} onClick={()=>{setActivePanel('projects');setSidebarOpen(false);}}><BrainCircuit size={17}/> Projects</button>
  <button className={'nav '+(activePanel==='relay'?'active':'')} onClick={()=>{setActivePanel('relay');setSidebarOpen(false);}}><Inbox size={17}/> Relay Inbox</button>
 <button className={'nav '+(activePanel==='reports'?'active':'')} onClick={()=>{setActivePanel('reports');setSidebarOpen(false);requestReport();}}><FileText size={17}/> Reports</button>
 <button className={'nav '+(activePanel==='meetings'?'active':'')} onClick={()=>{setActivePanel('meetings');setSidebarOpen(false);}}><AudioLines size={17}/> Meetings</button>
 <button className={'nav '+(activePanel==='office'?'active':'')} onClick={()=>{setActivePanel('office');setSidebarOpen(false);}}><BrainCircuit size={17}/> Office Agents</button>
 <button className={'nav '+(activePanel==='tasks'?'active':'')} onClick={()=>{setActivePanel('tasks');setSidebarOpen(false);}}><ListTodo size={17}/> Tasks & reminders</button>
 <button className={'nav '+((activePanel as string)==='actions'?'active':'')} onClick={()=>{setActivePanel('actions');setSidebarOpen(false);}}><Command size={17}/> Action center</button>
 <button className={'nav '+((activePanel as string)==='settings'?'active':'')} onClick={()=>{setActivePanel('settings');setSidebarOpen(false);}}><SlidersHorizontal size={17}/> Settings</button>
 <div className="navlabel spaced">CONNECTED SOURCES</div><div className="source"><Github size={17}/><span>GitHub</span><i>{projects.some(p=>p.source_type==='github')?'Connected':'Not connected'}</i></div><div className="source"><Zap size={17}/><span>Supabase</span><i>{isConfigured?'Connected':'Pending'}</i></div>
 <div className="sidebarbottom"><div className="security"><ShieldCheck size={17}/><div><b>Balanced autonomy</b><small>Approval for sensitive actions</small></div></div><button className="nav" onClick={()=>setVoice(v=>!v)}>{voice?<Volume2 size={17}/>:<VolumeX size={17}/>} Voice {voice?'on':'off'}</button><button className="nav" onClick={()=>{void supabase?.auth.signOut();}}><Settings2 size={17}/> Sign out</button><div className="profile"><div className="avatar">A</div><div><b>ANUBIS Operator</b><small>{status}</small></div><ChevronDown size={15}/></div></div></aside></>}
 <main className={`main page-${activePanel}`}>{desktopMode&&activePanel!=='overview'&&<div className="desktop-floating-titlebar"><span><i/>{({chat:'CHAT',research:'RESEARCH',projects:'PROJECTS',relay:'AI-TO-AI RELAY',actions:'ACTION CENTER',settings:'SYSTEM',tasks:'TASKS & REMINDERS',reports:'REPORTS',morning:'MORNING BRIEF',meetings:'MEETINGS',office:'OFFICE AGENTS'} as Record<string,string>)[activePanel]||'WORKSPACE'}</span><button onClick={()=>setActivePanel('overview')} aria-label="Close window"><X size={18}/></button></div>}{!desktopMode&&<header><button className="mobile-menu" onClick={()=>setSidebarOpen(true)} aria-label="Open navigation"><Menu size={21}/></button><div><div className="eyebrow"><span className="pulse"/> SYSTEM ONLINE <span className="sep">/</span> GROQ PERSONAL AI</div><h1>{({overview:<>Good day. <em>Welcome back.</em></>,morning:<>Your <em>morning brief.</em></>,chat:<>Your personal <em>AI assistant.</em></>,projects:<>Project <em>intelligence.</em></>,reports:<>Your <em>reports.</em></>,tasks:<>Tasks & <em>reminders.</em></>,actions:<>Action <em>center.</em></>,settings:<>Operator <em>settings.</em></>,meetings:<>Meeting <em>assistant.</em></>,office:<>Office <em>agents.</em></>,research:<>Research <em>workspace.</em></>,relay:<>Message <em>relay.</em></>} as any)[activePanel]}</h1></div><div className="headeractions"><span className="autonomy"><ShieldCheck size={14}/> {autonomy} autonomy</span><button className="iconbtn" title="Refresh workspace" onClick={()=>void loadWorkspace()}><RefreshCw size={18}/></button><button className="iconbtn" title="Help"><CircleHelp size={18}/></button></div></header>}
 {activePanel==='research'?<section className="research-page">
  <div className="settings-intro"><span className="eyebrow">ANUBIS · RESEARCH DESK</span><h2>Research <em>workspace</em></h2><p>Ask ANUBIS to investigate a subject, then open source pages in separate, persistent browser sessions. Website sign-in and sensitive actions remain under your control.</p></div>
  <div className="research-layout">
   <div className="research-main card">
    <div className="cardhead"><b><Search size={15}/> RESEARCH ASSISTANT</b><span className="research-status">{busy?'ANUBIS WORKING':'READY'}</span></div>
    <form className="research-search" onSubmit={e=>{e.preventDefault();runResearch();}}><input value={researchQuery} onChange={e=>setResearchQuery(e.target.value)} placeholder="What should ANUBIS research?" aria-label="Research topic"/><button type="submit" disabled={!researchQuery.trim()||busy}><Search size={16}/> Research</button></form>
    <p className="settings-note">Research requests use your existing ANUBIS AI service. Ask for source URLs and dates; verify important findings against the original sources.</p>
    <div className="research-answer"><div className="cardhead"><b><BrainCircuit size={15}/> LATEST FINDINGS</b><button className="textaction" onClick={()=>setActivePanel('chat')}>Open full conversation</button></div>{messages.filter(m=>m.role==='assistant').slice(-2).map((m,i)=><div className="research-message" key={i}><MessageContent text={m.text}/></div>)}{!messages.some(m=>m.role==='assistant')&&<p className="command-empty">Your research findings will appear here after your first request.</p>}</div>
   </div>
   <aside className="research-browser card">
    <div className="cardhead"><b><Globe size={15}/> SOURCE BROWSER</b><span>{researchTabs.length} SAVED</span></div>
    <form className="research-url" onSubmit={e=>{e.preventDefault();void addResearchTab(researchUrl);}}><input value={researchUrl} onChange={e=>setResearchUrl(e.target.value)} placeholder="https://example.com" aria-label="Website URL"/><button type="submit" disabled={!researchUrl.trim()} title="Open website"><Plus size={17}/></button></form>
    <p className="settings-note">Open secure HTTPS pages in isolated ANUBIS browser sessions. Each saved source can be reopened. This panel does not yet embed website content inside the app.</p>
    <div className="research-tab-list">{researchTabs.map(tab=><div className="research-tab" key={tab.id}><span><Globe size={15}/></span><div><b>{tab.title}</b><small>{tab.url}</small></div><button onClick={()=>void addResearchTab(tab.url)} title="Reopen source"><ExternalLink size={15}/></button><button onClick={()=>setResearchTabs(tabs=>tabs.filter(t=>t.id!==tab.id))} title="Remove saved source"><X size={15}/></button></div>)}{!researchTabs.length&&<p className="command-empty">No source pages saved yet. Add a URL above or ask ANUBIS for research sources.</p>}</div>
    <small className="formnote">{researchNote}</small>
   </aside>
  </div>
 </section>:null}
 {activePanel==='relay'?<RelayInbox/>:null}
 {activePanel==='projects'?<section className="projects-page">
  <div className="settings-intro"><span className="eyebrow">GITHUB WORKSPACE</span><h2>Your <em>connected projects</em></h2><p>Repositories registered with ANUBIS for read-only project intelligence. Removing one here only disconnects it from ANUBIS; the GitHub repository remains untouched.</p></div>
  <div className="card" id="projects-management-card"><div className="cardhead"><b>PROJECT REGISTRY · {projects.length} CONNECTED</b><Github size={18}/></div>
   <input className="compactinput" value={repoUrl} onChange={e=>setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repo"/>
   <button className="wideaction" onClick={addProject} disabled={projectBusy||!repoUrl.trim()}><Plus size={14}/>{projectBusy?'Working…':'Connect repository'}</button>
   <button className="wideaction discoveraction" onClick={discoverRepositories} disabled={discovering}><RefreshCw size={14}/>{discovering?'Discovering…':'Discover all GitHub repositories'}</button>
   {discoveryNote&&<small className="formnote">{discoveryNote}</small>}{projectNote&&<small className="formnote">{projectNote}</small>}
   {projects.length?projects.map(p=><div className="projectitem project-manage-row" key={p.id}><div><b>{p.name}</b><small>{p.description||p.source_type+' project'} · {p.status||'connected'}</small></div><div className="project-manage-actions">{p.repository_url&&<a href={p.repository_url} target="_blank" rel="noreferrer" aria-label={'Open '+p.name}>Open GitHub</a>}<button className="textaction project-remove" onClick={()=>void removeProject(p)} disabled={projectBusy}>Remove</button></div></div>):<p className="hint">No GitHub repositories are connected. Use Discover all GitHub repositories or connect one manually.</p>}
  </div>
 </section>:activePanel==='morning'?<MorningBrief onSpeak={speak}/>:activePanel==='meetings'?<MeetingAssistant/>:activePanel==='office'?<OfficeAgents projects={projects}/>:activePanel==='settings'?<section className="settings-page">
  <div className="settings-intro"><span className="eyebrow">PERSONALISE YOUR OPERATOR</span><h2>ANUBIS <em>settings</em></h2><p>Manage wake controls, voice behaviour, and device compatibility. Each microphone feature is independent and can be switched off at any time.</p></div>
  <div className="settings-grid">
   <div className="card settings-card snap-settings-card" id="snap-wake-card"><div className="cardhead"><b>FINGER-SNAP WAKE</b><AudioLines size={18}/></div><span className="settings-kicker">IDLE DASHBOARD · ONE SNAP</span><h3>Wake ANUBIS with a finger snap</h3><p className="settings-description">Enable local microphone analysis to detect one sharp finger snap and open ANUBIS Talk. No camera, screen gesture, clap, audio recording, or audio upload is used.</p><div className="settings-status-row"><div><b>{snapWakeEnabled?'Finger-snap wake is enabled':'Finger-snap wake is off'}</b><small>{snapWakeNote}</small></div><span className={'settings-state '+(snapWakeEnabled?'is-on':'')}>{snapWakeEnabled?'ON':'OFF'}</span></div><button className="settings-primary" onClick={toggleSnapWake}><AudioLines size={16}/>{snapWakeEnabled?'Turn finger-snap wake off':'Enable finger-snap wake'}</button><div className="settings-instructions"><b>How to use</b><ol><li>Enable finger-snap wake and allow microphone access.</li><li>Keep ANUBIS open, with Talk closed and the screen awake.</li><li>Wait for “Microphone active · listening for one finger snap”.</li><li>Make one sharp thumb-and-middle-finger snap near the iPhone microphone.</li></ol></div><p className="settings-note">iPhone may suspend microphone analysis when the app is backgrounded or the screen locks. If the status says “Snap wake stopped”, the status message explains why.</p></div>
   <div className="card settings-card"><div className="cardhead"><b>CONTINUOUS CONVERSATION</b><AudioLines size={18}/></div><span className="settings-kicker">ACTIVE TALK SESSION</span><h3>Continue after ANUBIS replies</h3><p className="settings-description">This setting is separate from finger-snap wake. It attempts to listen again after ANUBIS speaks; it does not wake the dashboard from idle.</p><div className="settings-status-row"><div><b>{continuousVoice?'Continuous conversation enabled':'Continuous conversation disabled'}</b><small>{continuousVoice?'Listen again after each reply':'One command per activation'}</small></div><span className={'settings-state '+(continuousVoice?'is-on':'')}>{continuousVoice?'ON':'OFF'}</span></div><button className="settings-secondary" onClick={toggleContinuousConversation}>{continuousVoice?'Disable continuous conversation':'Enable continuous conversation'}</button><p className="settings-note">On iPhone, you may still need to tap Stop recording after each turn. It cannot guarantee background listening.</p></div>
   <div className="card settings-card"><div className="cardhead"><b>HANDS-FREE WAKE WORD</b><AudioLines size={18}/></div><span className="settings-kicker">“HELLO, ANUBIS”</span><h3>Wake phrase detection</h3><p className="settings-description">Experimental speech recognition for browsers that expose the required API. This is not available consistently in iPhone Safari.</p><div className="settings-status-row"><div><b>{wakeEnabled?'Wake word enabled':'Wake word disabled'}</b><small>{wakeNote}</small></div><span className={'settings-state '+(wakeEnabled?'is-on':'')}>{wakeEnabled?'ON':'OFF'}</span></div><button className="settings-secondary" onClick={toggleWakeActivation}>{wakeEnabled?'Disable wake word':'Enable wake word'}</button></div>
   <div className="card settings-card"><div className="cardhead"><b>VOICE & SPEECH</b><Volume2 size={18}/></div><span className="settings-kicker">LOCAL NEURAL OPERATOR</span><h3>ANUBIS speaking voice</h3><p className="settings-description">ANUBIS Desktop uses Pocket TTS locally: Paul is the primary voice and Charles is the backup. Local speech runs on this PC and does not consume ElevenLabs credits. The hosted PWA continues to use the optional ElevenLabs neural service.</p><div className="settings-status-row"><div><b>Current voice engine</b><small>{getSpeechVoiceLabel()}</small></div></div><div className="settings-status-row"><div><b>Local voice priority</b><small>Paul · primary / Charles · backup</small></div></div><div className="settings-status-row"><div><b>ElevenLabs allowance</b><small>{voiceUsage?voiceUsage.used.toLocaleString()+' / '+voiceUsage.limit.toLocaleString()+' characters used':'Up to 8,000 characters · server-enforced on hosted PWA'}</small></div></div><small className="formnote">Cost protection: no automatic paid fallback or top-up. If local speech is unavailable on Desktop, ANUBIS keeps the response in text instead of switching to device-native speech.</small><small className="formnote">{voiceNote}</small><button className="settings-secondary" onClick={previewButlerVoice} disabled={!voice}><Volume2 size={15}/> Preview ANUBIS voice</button></div>
   <div className="card settings-card"><div className="cardhead"><b>BROWSER & DEVICE</b><Settings2 size={18}/></div><span className="settings-kicker">COMPATIBILITY</span><h3>Microphone and speech support</h3><p className="settings-description">{browserStatus}</p><div className="settings-status-row"><div><b>Secure connection</b><small>{window.isSecureContext?'HTTPS / secure context available':'HTTPS required for microphone access'}</small></div></div><div className="settings-status-row"><div><b>Speech recognition</b><small>{((window as any).SpeechRecognition||(window as any).webkitSpeechRecognition)?'Available in this browser':'Not exposed by this browser'}</small></div></div><div className="settings-status-row"><div><b>Speech synthesis</b><small>{'speechSynthesis' in window?'Available':'Not available'}</small></div></div><p className="settings-note">On iPhone, finger-snap wake works only while ANUBIS remains open in the foreground with the screen awake. Always-on background wake is not supported by this PWA.</p></div>
   <div className="card settings-card"><div className="cardhead"><b>PASSKEY & FACE ID</b><Fingerprint size={18}/></div><span className="settings-kicker">ACCOUNT SECURITY</span><h3>Device passkey</h3><p className="settings-description">Register a device passkey for passwordless sign-in. Apple handles Face ID, Touch ID, or device-passcode verification; biometric data is never sent to ANUBIS.</p><div className="settings-status-row"><div><b>{authUser?.email||'Signed-in account'}</b><small>{authUser?'Passkey registration available for this verified account.':'Sign in first to register a passkey.'}</small></div></div><button className="settings-secondary" onClick={registerPasskey} disabled={!authUser||passkeyBusy}><Fingerprint size={15}/>{passkeyBusy?'Waiting for device verification…':'Register this device passkey'}</button>{passkeyNote&&<small className="formnote">{passkeyNote}</small>}</div>
   <WebsiteAccess />
   <div className="card settings-card" id="remote-desktop-pairing-settings">
    <div className="cardhead"><b>REMOTE DESKTOP PAIRING</b><Radio size={18}/></div>
    <span className="settings-kicker">WINDOWS COMPUTER CONNECTION</span>
    <h3>Connect your Windows PC to ANUBIS</h3>
    <p className="settings-description">Generate a one-time code here on your iPhone, then enter it in the ANUBIS Desktop first-run setup window on your Windows PC. The bundled computer bridge pairs automatically—no separate PowerShell setup is needed.</p>
    <small className="formnote">{remoteNote}</small>
    {remoteDevices.filter(d=>!d.revoked_at).map(d=><div className="settings-status-row" key={d.id}><div><b>{d.device_name}</b><small>{d.last_seen_at?'Last heartbeat '+new Date(d.last_seen_at).toLocaleString():'Paired · waiting for first connection'}</small></div><button className="textaction" onClick={()=>revokeRemote(d.id)} disabled={remoteBusy}>Revoke</button></div>)}
    {remoteCode&&<div className="paircode"><small>ONE-TIME PAIRING CODE · EXPIRES IN 10 MINUTES</small><code>{remoteCode}</code><button className="wideaction" onClick={()=>{void navigator.clipboard?.writeText(remoteCode);setRemoteNote('Pairing code copied. Enter it in the ANUBIS Desktop setup window on your Windows PC.');}}>Copy pairing code</button><p>Return to ANUBIS Desktop and enter this code in “Connect this computer”. Keep the code private; it can only be used once.</p></div>}
    <button className="settings-primary" onClick={generateRemotePairing} disabled={remoteBusy}><Radio size={16}/>{remoteBusy?'Generating secure code…':remoteDevices.some(d=>!d.revoked_at)?'Generate code for another Windows PC':'Generate one-time pairing code'}</button>
    <p className="settings-note">The code expires after 10 minutes. Pairing uses an outbound secure connection and does not enable unrestricted PowerShell, remote screen viewing, or administrator access.</p>
   </div>
  </div>
 </section>:<>
 {activePanel==='overview'?(desktopMode?<section className="anubis-standby" aria-label="ANUBIS command interface">
    <div className="anubis-standby-status"><span className={busy?'working':listening?'listening':speaking?'speaking':'ready'}></span>{busy?'PROCESSING YOUR REQUEST':listening?'LISTENING':speaking?'SPEAKING':'ANUBIS · STANDBY'}<small>{status.toUpperCase()}</small></div>
    <div className="anubis-core-stage">
     <div className="anubis-core-orbit orbit-one"></div><div className="anubis-core-orbit orbit-two"></div><div className="anubis-core-orbit orbit-three"></div>
     <div className="anubis-core-hologram"><AnubisHologram onActivate={()=>{if(listening){recognition.current?.stop();return;}if(voiceRecording){finishVoiceRecording();return;}setVoiceOpen(true);startVoice();}} speaking={speaking} listening={listening||voiceRecording} thinking={busy}/></div>
     <div className="anubis-core-caption"><b>{busy?'PROCESSING':listening||voiceRecording?'I AM LISTENING':speaking?'RESPONDING':'AT YOUR SERVICE'}</b><span>{listening||voiceRecording?'Speak naturally · your words will appear here':speaking?'ANUBIS is replying · stay in this interface':'Tap the orb or microphone to speak · no separate voice page'}</span></div>
     {(voiceTranscript||busy||speaking)&&<div className="desktop-live-exchange" aria-live="polite">{voiceTranscript&&<div><small>YOU</small><p>{voiceTranscript}</p></div>}{busy&&<div><small>ANUBIS</small><p>Processing your request…</p></div>}{speaking&&!busy&&<div><small>ANUBIS</small><p>{cleanSpeechText(messages.filter(m=>m.role==='assistant').slice(-1)[0]?.text||'')}</p></div>}</div>}
    </div>
    <div className="anubis-command-dock">
     <button className={'core-mic '+((listening||voiceRecording)?'active':'')} onClick={()=>{if(listening){recognition.current?.stop();return;}if(voiceRecording){finishVoiceRecording();return;}setVoiceOpen(true);startVoice();}} title={listening||voiceRecording?"Stop listening":"Talk to ANUBIS"}>{listening||voiceRecording?<MicOff size={20}/>:<Mic size={20}/>}</button>
     <input value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();send();}}} placeholder="Speak or type your instruction…" aria-label="Command input"/>
     <button className="core-send" onClick={()=>send()} disabled={!input.trim()||busy} title="Send command"><ArrowUp size={19}/></button>
    </div>
    <div className="anubis-standby-foot"><span>EGYPTIAN CYBERNETIC INTELLIGENCE</span><span>VOICE · CONTEXT · AUTHORIZED ACTIONS</span><span> {autonomy.toUpperCase()} AUTONOMY</span></div>
   </section>:<section className="command-overview">
  <div className="command-welcome">
   <div className="command-welcome-copy">
    <span className="command-kicker"><i/> ANUBIS PERSONAL COMMAND CENTER · ONLINE</span>
    <span className="command-date">{new Date().toLocaleDateString('en-PH',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</span>
    <h2>Good to have you back, <em>Sir.</em></h2>
    <p>Your workspace is ready. Here is what is connected, what needs attention, and where we can move next.</p>
    <div className="command-welcome-actions">
     <button className="command-primary-action" onClick={()=>setActivePanel('chat')}><MessageSquare size={16}/> Talk to ANUBIS <ArrowUp size={14}/></button>
     <button className="command-secondary-action" onClick={requestReport}><FileText size={15}/> Prepare a report</button>
    </div>
    <div className="command-presence"><span><i className="dot green"/> GROQ ONLINE</span><span><i className={'dot '+(remoteDevices.some(d=>!d.revoked_at&&d.last_seen_at&&Date.now()-new Date(d.last_seen_at).getTime()<35000)?'green':'')}/> {remoteDevices.some(d=>!d.revoked_at&&d.last_seen_at&&Date.now()-new Date(d.last_seen_at).getTime()<35000)?'WINDOWS PC CONNECTED':'WINDOWS PC STANDBY'}</span></div>
   </div>
   <div className="command-orb-wrap"><AnubisHologram compact onActivate={()=>{setVoiceOpen(true);startVoice();}}/></div>
  </div>
  <div className="command-status-strip">
   <div><span>AGENT STATUS</span><b><i className="dot green"/> Ready</b><small>Authenticated cloud assistant</small></div>
   <div><span>REGISTERED PROJECTS</span><b>{projects.length}</b><small>Connected repositories</small></div>
   <div><span>PENDING ACTIONS</span><b>{actions.filter(a=>a.status==='pending'||a.status==='awaiting_approval').length}</b><small>Approval required</small></div>
   <div><span>ACTIVE REMINDERS</span><b>{reminders.length}</b><small>Saved in your workspace</small></div>
  </div>
  <div className="command-dashboard-grid">
   <div className="command-main-column">
    <div className="command-section-heading"><div><span className="command-kicker">YOUR WORKSPACE</span><h3>What needs your attention?</h3></div><span className="command-live-label"><i/> LIVE WORKSPACE</span></div>
    <div className="command-launch-grid">
     <button onClick={()=>setActivePanel('morning')}><span className="command-launch-icon"><CalendarClock size={19}/></span><b>Morning Brief</b><small>Your daily intelligence, schedule and priorities</small><span className="command-link">Open brief <ArrowUp size={13}/></span></button>
     <button onClick={()=>setActivePanel('projects')}><span className="command-launch-icon"><Github size={19}/></span><b>Project Intelligence</b><small>{projects.length} connected repositories in your workspace</small><span className="command-link">Explore projects <ArrowUp size={13}/></span></button>
     <button onClick={()=>setActivePanel('relay')}><span className="command-launch-icon"><Inbox size={19}/></span><b>AI-to-AI Relay</b><small>Review campaign briefs from Company ChatGPT</small><span className="command-link">Open relay inbox <ArrowUp size={13}/></span></button>
     <button onClick={()=>setActivePanel('actions')}><span className="command-launch-icon"><ShieldCheck size={19}/></span><b>Approval Center</b><small>{actions.filter(a=>a.status==='pending'||a.status==='awaiting_approval').length} requests awaiting your decision</small><span className="command-link">Review approvals <ArrowUp size={13}/></span></button>
     <button onClick={()=>setActivePanel('tasks')}><span className="command-launch-icon"><ListTodo size={19}/></span><b>Tasks & reminders</b><small>{reminders.length} saved reminders to keep on track</small><span className="command-link">View schedule <ArrowUp size={13}/></span></button>
     <button onClick={()=>setActivePanel('reports')}><span className="command-launch-icon"><FileText size={19}/></span><b>Reports & insights</b><small>Workspace reports and operational summaries</small><span className="command-link">Open reports <ArrowUp size={13}/></span></button>
     <button onClick={()=>{setActivePanel('chat');window.setTimeout(()=>document.getElementById('remote-card')?.scrollIntoView({behavior:'smooth',block:'start'}),180);}}><span className="command-launch-icon"><Radio size={19}/></span><b>Remote PC Control</b><small>Open approved apps and manage your Windows PC with your confirmation.</small><span className="command-link">Open controls <ArrowUp size={13}/></span></button>
    </div>
    <div className="command-data-card">
     <div className="command-card-heading"><div><span className="command-kicker">CONNECTED REPOSITORIES</span><h3>Project intelligence</h3></div><button onClick={()=>setActivePanel('projects')}>View all <ArrowUp size={13}/></button></div>
     {projects.length?projects.slice(0,5).map(p=><div className="command-project-row" key={p.id}><span className="command-project-mark"><Github size={16}/></span><div><b>{p.name}</b><small>{p.description||p.source_type+' project'}</small></div><span className="command-project-state">{p.status||'CONNECTED'}</span>{p.repository_url&&<a href={p.repository_url} target="_blank" rel="noreferrer" aria-label={'Open '+p.name}><ExternalLink size={14}/></a>}</div>):<p className="command-empty">No repositories are connected yet. Open Projects to discover your GitHub repositories.</p>}
    </div>
   </div>
   <aside className="command-side-column">
    <div className="command-data-card command-ahba-card">
     <div className="command-card-heading"><div><span className="command-kicker">SHARED WORKSPACE · READ ONLY</span><h3>AHBA installation tally</h3></div><button onClick={()=>void loadAhbaReport()} disabled={ahbaLoading}><RefreshCw size={13}/>{ahbaLoading?'Checking':'Refresh'}</button></div>
     {ahbaReports.length?ahbaReports.slice(0,4).map(r=><div className="command-report-row" key={r.report_date}><div><b>{r.report_date}</b><small>{r.leonardo_updated?'Leonardo updated':'No Leonardo update detected'} · {r.imported_rows} imported rows · {r.manual_corrections} corrections</small></div><span className={r.leonardo_updated?'command-report-good':'command-report-warn'}>{r.leonardo_updated?'UPDATED':'NO UPDATE'}</span></div>):<p className="command-empty">No daily tally report is available yet.</p>}
     {ahbaNote&&<small className="command-note">{ahbaNote}</small>}
    </div>
    <button className="command-relay-card" onClick={()=>setActivePanel('relay')}>
     <span className="command-relay-mark"><Inbox size={18}/></span>
     <span className="command-relay-copy"><small>COMPANY CHATGPT · AI-TO-AI BRIDGE</small><b>Relay Inbox</b><em>Incoming briefs are held for your review. Nothing is published or approved automatically.</em></span>
     <span className="command-relay-open">Open <ArrowUp size={14}/></span>
    </button>
    <div className="command-system-card">
     <div className="command-card-heading"><div><span className="command-kicker">SYSTEM OVERVIEW</span><h3>All systems at a glance</h3></div><Radio size={17}/></div>
     <div className="command-system-row"><span>ANUBIS assistant</span><b><i className={'dot '+(!busy?'green':'')}/> {busy?'Processing':'Ready for your command'}</b></div>
     <div className="command-system-row"><span>GitHub workspace</span><b><i className={'dot '+(projects.some(p=>p.source_type==='github')?'green':'')}/> {projects.some(p=>p.source_type==='github')?'Repositories linked':'No repositories linked'}</b></div>
     <div className="command-system-row"><span>Supabase connection</span><b><i className={'dot '+(isConfigured?'green':'')}/> {isConfigured?'Configured':'Not configured'}</b></div>
     <div className="command-system-row"><span>Windows bridge</span><b><i className={'dot '+(remoteDevices.some(d=>!d.revoked_at&&d.last_seen_at&&Date.now()-new Date(d.last_seen_at).getTime()<35000)?'green':'')}/>{remoteDevices.some(d=>!d.revoked_at&&d.last_seen_at&&Date.now()-new Date(d.last_seen_at).getTime()<35000)?'Connected':remoteDevices.some(d=>!d.revoked_at)?'Paired · offline':'Not paired'}</b></div>
     <div className="command-autonomy"><ShieldCheck size={16}/><span><b>Balanced autonomy</b><small>Sensitive actions always require your approval.</small></span></div>
    </div>
   </aside>
  </div>
 </section>):<>
 <section className="metrics"><div className="metric"><span>AGENT STATUS</span><b><i className="dot green"/> Ready</b><small>Authenticated cloud assistant</small></div><div className="metric"><span>REGISTERED PROJECTS</span><b>{projects.length} projects</b><small>GitHub read-only intelligence</small></div><div className="metric"><span>PENDING ACTIONS</span><b>{actions.filter(a=>a.status==='pending'||a.status==='awaiting_approval').length}</b><small>Nothing executes without approval</small></div><div className="metric"><span>AI SERVICE</span><b>Groq</b><small>Server-side API key</small></div></section>
 <section className="anubis-hero"><div className="hero-copy"><div className="eyebrow">YOUR PERSONAL AI OPERATOR</div><h2>At your command. <em>Always ready.</em></h2><p>Talk naturally, ask for project intelligence, or send approved commands to your paired Windows PC.</p><div className="hero-meta"><span><i className="dot green"/> GROQ ONLINE</span><span><i className={'dot '+(remoteDevices.some(d=>!d.revoked_at&&d.last_seen_at&&Date.now()-new Date(d.last_seen_at).getTime()<35000)?'green':'')}/> {remoteDevices.some(d=>!d.revoked_at&&d.last_seen_at&&Date.now()-new Date(d.last_seen_at).getTime()<35000)?'LAPTOP CONNECTED':'LAPTOP STANDBY'}</span></div></div><AnubisHologram onActivate={()=>{setVoiceOpen(true);startVoice();}}/></section>
 <section className="overview-grid">
 <button className="overview-tile" onClick={()=>setActivePanel('projects')}><span className="tile-icon"><Github size={19}/></span><b>Manage projects</b><small>{projects.length} registered repositories in your workspace.</small><span className="tile-link">View projects <ArrowUp size={13}/></span></button>
 <button className="overview-tile" onClick={()=>setActivePanel('tasks')}><span className="tile-icon"><CalendarClock size={19}/></span><b>Tasks & reminders</b><small>{reminders.length} active reminders currently saved.</small><span className="tile-link">View reminders <ArrowUp size={13}/></span></button>
 <button className="overview-tile" onClick={()=>setActivePanel('actions')}><span className="tile-icon"><ShieldCheck size={19}/></span><b>Action center</b><small>Review requests and approval status.</small><span className="tile-link">Review actions <ArrowUp size={13}/></span></button>
 </section>{activePanel==='chat'&&<section className="welcome-home" aria-label="ANUBIS welcome"><div className="welcome-orbit" aria-hidden="true"><span/><span/><i/></div><div className="welcome-copy"><span className="welcome-kicker"><i/> PERSONAL SYSTEM · ONLINE</span><h2>Welcome home, <em>Sir.</em></h2><p>I've got things under control. What are we taking care of?</p></div><span className="welcome-status">ANUBIS <b>● READY</b></span></section>}<section className="workspace"><div className="chatpanel"><div className="panelhead"><div><div className="paneltitle"><span className="agenticon"><Sparkles size={17}/></span> ANUBIS CONVERSATION</div><small>Ask anything · Chat, voice and remote PC commands</small></div><button className="voice-mode-btn" onClick={()=>{setVoiceOpen(true);startVoice();}}><Mic size={14}/> Talk to ANUBIS</button></div><div className="messages" ref={messagesContainer} onScroll={e=>{const el=e.currentTarget;stickToLatest.current=el.scrollHeight-el.scrollTop-el.clientHeight<100;}}>{messages.map((m,i)=><div className={'message '+m.role} key={i}><div className="msgavatar">{m.role==='assistant'?<AudioLines size={16}/>: 'A'}</div><div className="bubble"><small>{m.role==='assistant'?'ANUBIS':'YOU'}</small><MessageContent text={m.text}/></div></div>)}{busy&&<div className="thinking"><span/><span/><span/> ANUBIS is thinking</div>}</div><div className="composer"><textarea value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send();}}} placeholder="Ask ANUBIS anything…" rows={2}/><div className="composerfoot"><span><LockKeyhole size={12}/> Workspace data is account-scoped</span><div><button className={'micbtn '+(listening?'recording':'')} onClick={()=>listening?recognition.current?.stop():startVoice()} title="Voice input">{listening?<MicOff size={17}/>:<Mic size={17}/>}</button><button className="sendbtn" onClick={()=>send()} disabled={!input.trim()||busy}><ArrowUp size={18}/></button></div></div></div></div>
 <div className="rightcol">
 <div className="card" id="ahba-watch-card"><div className="cardhead"><b>AHBA INSTALLATION TALLY</b><button className="textaction" onClick={()=>void loadAhbaReport()} disabled={ahbaLoading}>{ahbaLoading?'Checking…':'Refresh report'}</button></div><p className="hint">Read-only daily activity report from Shared Workspace. Leonardo receives an in-app reminder only if no tally update is recorded under his account by 6:00 PM Manila time.</p>{ahbaNote&&<small className="formnote">{ahbaNote}</small>}{ahbaReports.length>0?ahbaReports.slice(0,7).map(r=><div className="projectitem" key={r.report_date}><div><b>{r.report_date} · {r.leonardo_updated?'Leonardo updated':'No Leonardo update detected'}</b><small>{r.imported_rows} imported work-order rows · {r.manual_corrections} manual corrections{r.last_activity_at?' · Last activity '+new Date(r.last_activity_at).toLocaleString('en-PH',{timeZone:'Asia/Manila'})+' by '+(r.last_activity_by||'unknown'):''}</small></div><span className="pending">{r.leonardo_updated?'UPDATED':'NO UPDATE'}</span></div>):<p className="hint">No daily report yet. The first scheduled report will be created at 6:00 PM Manila time.</p>}</div>
 
 <div className="card" id="projects-card"><div className="cardhead"><b>PROJECT INTELLIGENCE</b><Github size={16}/></div><p className="hint">Discover repositories automatically or add one manually. Discovery uses your server-side GitHub token.</p><input className="compactinput" value={repoUrl} onChange={e=>setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repo"/><button className="wideaction" onClick={addProject} disabled={projectBusy||!repoUrl.trim()}><Plus size={14}/>{projectBusy?'Connecting…':'Connect repository'}</button><button className="wideaction discoveraction" onClick={discoverRepositories} disabled={discovering}><RefreshCw size={14}/>{discovering?'Discovering repositories…':'Discover all GitHub repositories'}</button>{discoveryNote&&<small className="formnote">{discoveryNote}</small>}{projectNote&&<small className="formnote">{projectNote}</small>}{projects.slice(0,5).map(p=><div className="projectitem" key={p.id}><div><b>{p.name}</b><small>{p.description||p.source_type+' project'}</small></div><div className="project-manage-actions">{p.repository_url&&<a href={p.repository_url} target="_blank" rel="noreferrer" aria-label="Open repository"><ExternalLink size={14}/></a>}<button className="textaction project-remove" onClick={()=>void removeProject(p)} disabled={projectBusy}>Remove</button></div></div>)}{projects.length>5&&<small className="hint">+{projects.length-5} more registered · manage all in Projects</small>}</div>
 <div className="card" id="passkey-card"><div className="cardhead"><b>PASSKEY & FACE ID</b><Fingerprint size={16}/></div><p className="hint">Register a device passkey for passwordless sign-in. On iPhone, iOS may verify with Face ID, Touch ID or the device passcode. Your biometric data stays with Apple and is never sent to ANUBIS.</p><div className="projectitem"><div><b>{authUser?.email||'Signed-in account'}</b><small>{authUser?'Passkey registration available for this verified account.':'Sign in first to register a passkey.'}</small></div></div><button className="wideaction" onClick={registerPasskey} disabled={!authUser||passkeyBusy}><Fingerprint size={14}/>{passkeyBusy?'Waiting for device verification…':'Register this device passkey'}</button>{passkeyNote&&<small className="formnote">{passkeyNote}</small>}<small className="hint">Passkey sign-in is experimental in Supabase and requires the relying-party domain and origin to be enabled in Authentication settings.</small></div><div className="card" id="remote-card"><div className="cardhead"><b>REMOTE DESKTOP CONTROL</b><Radio size={16}/></div>
 <p className="hint">Pair your Windows laptop once. Launch approved apps and sites, manage scoped personal files, or start a view-only live screen preview when you need to check what is happening. Screen capture remains off until you explicitly start it.</p>
 <small className="formnote">{remoteNote}</small>
 <button className="wideaction" onClick={()=>void controlRemotePreview(true)} disabled={remoteBusy||!remoteDevices.some(d=>!d.revoked_at)}><Radio size={14}/>{previewEnabled?'Restart live PC preview':'Start live PC preview'}</button>
 {desktopMode&&<button className="wideaction" onClick={()=>void (window as any).anubisDesktop?.openFloatingPreview?.()}><Monitor size={14}/>Open movable Windows preview</button>}
 <small className="hint">{previewEnabled?previewNote:'The preview appears in a small floating window while active. It is view-only.'}</small>
 <a className="wideaction" href="https://github.com/aarontanofficial/aarontanofficial-anubis-ai/actions/workflows/windows-agent.yml" target="_blank" rel="noreferrer">Get Windows agent build <ExternalLink size={14}/></a>
 {remoteDevices.filter(d=>!d.revoked_at).map(d=><div className="projectitem" key={d.id}><div><b>{d.device_name}</b><small>{d.last_seen_at?'Last heartbeat '+new Date(d.last_seen_at).toLocaleString():'Waiting for first connection'}{d.last_seen_at&&Date.now()-new Date(d.last_seen_at).getTime()>=35000?' · No heartbeat: shutdown, sleep, network loss or stopped agent are indistinguishable.':''}</small></div><span className="pending">{d.last_seen_at&&Date.now()-new Date(d.last_seen_at).getTime()<35000?'ONLINE':'OFFLINE'}</span><button className="textaction" onClick={()=>revokeRemote(d.id)} disabled={remoteBusy}>Revoke</button></div>)}
 {remoteCode&&<div className="paircode"><small>ONE-TIME PAIRING CODE · EXPIRES IN 10 MINUTES</small><code>{remoteCode}</code><button className="wideaction" onClick={()=>{void navigator.clipboard?.writeText(remoteCode);setRemoteNote('Pairing code copied. Run the pairing command on your Windows laptop.');}}>Copy pairing code</button><p>On the laptop, open the folder containing ANUBIS-Agent.exe and run:</p><code className="paircommand">.\ANUBIS-Agent.exe --pair {remoteCode}</code></div>}
 <button className="wideaction" onClick={generateRemotePairing} disabled={remoteBusy}>{remoteBusy?'Please wait…':remoteDevices.some(d=>!d.revoked_at)?'Pair another Windows PC':'Generate one-time pairing code'}</button>
 <div className="quickgrid remotequick">
  <button className="quick" onClick={()=>queueRemote({type:'launch_app',app:'edge'},'Microsoft Edge')} disabled={remoteBusy}>Open Edge <ExternalLink size={14}/></button>
  <button className="quick" onClick={()=>queueRemote({type:'open_site',site:'sky_posting_chat'},'SKY TruFiber Facebook-post chat in Edge')} disabled={remoteBusy}>Open SKY Posting Chat <ExternalLink size={14}/></button>
  <button className="quick" onClick={()=>queueRemote({type:'open_site',site:'chatgpt'},'ChatGPT in Edge')} disabled={remoteBusy}>Open ChatGPT <ExternalLink size={14}/></button>
  <button className="quick" onClick={()=>queueRemote({type:'open_site',site:'facebook'},'Facebook in Edge')} disabled={remoteBusy}>Open Facebook <ExternalLink size={14}/></button>
  <button className="quick" onClick={()=>queueRemote({type:'open_site',site:'content_tracker'},'Content Tracker in Edge')} disabled={remoteBusy}>Open Content Tracker <ExternalLink size={14}/></button>
 </div>
 <div className="card file-commander">
  <div className="cardhead"><b>FILE COMMANDER</b><FileText size={16}/></div>
  <p className="hint">Inspect your personal folders and connected drives, find exact duplicates and large files, then organize files with your approval. Protected Windows and application folders are blocked.</p>
  <button className="wideaction" onClick={()=>queueRemote({type:'file_list'},'Inspect personal folders and detect connected drives')} disabled={remoteBusy}><Search size={14}/> Inspect personal folders & drives</button>
  <input className="compactinput" value={filePath} onChange={e=>setFilePath(e.target.value)} placeholder="Folder or file path, e.g. Downloads or D:\\Archive"/>
  <div className="quickgrid remotequick">
   <button className="quick" onClick={()=>queueFileCommand('file_list')} disabled={remoteBusy}>List folder</button>
   <button className="quick" onClick={()=>queueFileCommand('file_scan')} disabled={remoteBusy}>Storage scan</button>
   <button className="quick" onClick={()=>queueFileCommand('file_organize')} disabled={remoteBusy}>Organize by type</button>
   <button className="quick" onClick={()=>queueFileCommand('file_mkdir')} disabled={remoteBusy}>Create folder</button>
   <button className="quick" onClick={()=>queueFileCommand('file_delete')} disabled={remoteBusy}>Move to Recycle Bin</button>
  </div>
  <input className="compactinput" value={fileDestination} onChange={e=>setFileDestination(e.target.value)} placeholder="Full destination path for moving a file"/>
  <button className="quick" onClick={()=>queueFileCommand('file_move')} disabled={remoteBusy}>Move selected file / folder</button>
  <input className="compactinput" value={fileNewName} onChange={e=>setFileNewName(e.target.value)} placeholder="New name for rename"/>
  <button className="quick" onClick={()=>queueFileCommand('file_rename')} disabled={remoteBusy}>Rename selected file / folder</button>
  <small className="hint">Use full paths for files on other drives, such as D:\\Projects\\report.pdf. Relative paths such as Downloads and Documents are supported. Delete uses the Windows Recycle Bin, not permanent deletion. Every queued action requires your approval.</small>
 </div>
 <div className="remotehistory">{remoteCommands.slice(0,5).map(cmd=><div className="projectitem" key={cmd.id}><div><b>{cmd.command.query?'YouTube · '+cmd.command.query:(cmd.command.app??cmd.command.site??cmd.command.type)}</b><small>{new Date(cmd.created_at).toLocaleString()}{cmd.result?.message?' · '+cmd.result.message:''}</small></div><span className="pending">{cmd.status.toUpperCase()}</span></div>)}</div>
 <small className="hint">The agent supports approved app/site launches plus scoped file inspection and management in personal folders and detected drives. It cannot run arbitrary PowerShell or access protected Windows/application folders. Live preview requires ANUBIS Desktop to remain open on Windows; it sends only the latest compressed frame while preview is enabled, and stopping preview clears that frame.</small>
 </div>
 <div className="card" id="reminders-card"><div className="cardhead"><b>REMINDERS</b><CalendarClock size={16}/></div><input className="compactinput" value={reminderTitle} onChange={e=>setReminderTitle(e.target.value)} placeholder="Reminder title"/><input className="compactinput" type="datetime-local" value={reminderDue} onChange={e=>setReminderDue(e.target.value)}/><button className="wideaction" onClick={addReminder} disabled={reminderBusy||!reminderTitle.trim()}><Plus size={14}/>{reminderBusy?'Saving…':'Save reminder'}</button>{reminderNote&&<small className="formnote">{reminderNote}</small>}{reminders.slice(0,4).map(r=><div className="projectitem" key={r.id}><div><b>{r.title}</b><small>{r.due_at?new Date(r.due_at).toLocaleString():'No due date'}</small></div><span className="pending">{r.recurrence}</span></div>)}{!reminders.length&&<p className="hint">No active reminders yet. Saved reminders are stored in your private workspace; scheduled push delivery is not enabled yet.</p>}</div>
 <div className="card" id="snap-wake-card"><div className="cardhead"><b>FINGER-SNAP WAKE</b><AudioLines size={16}/></div><p className="hint">Separate from Continuous Conversation. Enable this to wake ANUBIS from the idle dashboard with one sharp finger snap. Keep the PWA open, Talk closed, and the screen awake. Audio is analysed locally and is not uploaded or recorded.</p><div className="projectitem"><div><b>Single finger-snap wake</b><small>{snapWakeNote}</small></div><button className="textaction" onClick={toggleSnapWake}>{snapWakeEnabled?'Turn off':'Enable'}</button></div><small className="hint">Enable this separately from Continuous Conversation. Wait until the status says “Microphone active · listening for one finger snap”, then snap once while Talk is closed. If Talk is already open, use its microphone control instead. iPhone may suspend microphone analysis when locked or backgrounded.</small></div><div className="card" id="wake-card"><div className="cardhead"><b>HANDS-FREE WAKE WORD</b><AudioLines size={16}/></div><p className="hint">Experimental wake phrase for browsers that expose continuous speech recognition. Say “Hey, ANUBIS” to open voice input. iPhone Safari availability depends on iOS/browser support; if unavailable, use finger-snap wake or tap-to-talk.</p><div className="projectitem"><div><b>Wake word detection</b><small>{wakeNote}</small></div><button className="textaction" onClick={toggleWakeActivation}>{wakeEnabled?'Disable':'Enable'}</button></div><small className="hint">Requires the PWA to remain in the foreground with the screen awake. iOS may suspend microphone and speech recognition in the background or when locked; this is not an always-on Siri replacement.</small></div><div className="card" id="browser-card"><div className="cardhead"><b>BROWSER & DEVICE COMPATIBILITY</b><Settings2 size={16}/></div><p className="hint">{browserStatus}</p><div className="projectitem"><div><b>Secure context</b><small>{window.isSecureContext?'HTTPS / secure context available':'HTTPS required for microphone access'}</small></div></div><div className="projectitem"><div><b>Speech recognition</b><small>{((window as any).SpeechRecognition||(window as any).webkitSpeechRecognition)?'Available in this browser':'Not exposed by this browser'}</small></div></div><div className="projectitem"><div><b>Speech synthesis</b><small>{'speechSynthesis' in window?'Available':'Not available'}</small></div></div><small className="hint">On iPhone, finger-snap wake and tap-to-record are available while ANUBIS is open. Background wake-word listening is not reliable. Keep ANUBIS open and the screen awake.</small></div><div className="card" id="continuous-card"><div className="cardhead"><b>CONTINUOUS CONVERSATION</b><AudioLines size={16}/></div><p className="hint">Keeps an active Talk session going after ANUBIS replies. This does not detect finger snaps or wake ANUBIS from the dashboard. On iPhone, the next recording can start automatically, but you must tap Stop recording after each turn.</p><div className="projectitem"><div><b>Hands-free conversation</b><small>{continuousVoice?'Enabled · listen again after each reply':'Disabled · one command per activation'}</small></div><button className="textaction" onClick={toggleContinuousConversation}>{continuousVoice?'Disable':'Enable'}</button></div></div><div className="card" id="voice-card"><div className="cardhead"><b>ANUBIS VOICE · LOCAL NEURAL</b><Volume2 size={16}/></div><p className="hint">The ANUBIS website can use Pocket TTS running locally on this same PC through the ANUBIS Desktop companion. Paul is primary; Charles is backup. Local speech consumes no ElevenLabs credits. If the companion is unavailable, ANUBIS keeps the response in text instead of silently charging cloud voice usage or switching to device speech.</p><div className="projectitem"><div><b>Speech engine</b><small>{getSpeechVoiceLabel()}</small></div></div><div className="projectitem"><div><b>Web companion</b><small>{localVoiceConnection}</small></div><button className="textaction" onClick={checkLocalVoiceCompanion}>Check</button></div><small className="formnote">{voiceNote}</small><button className="wideaction" onClick={previewButlerVoice} disabled={!voice}><Volume2 size={14}/> Preview ANUBIS voice</button><small className="hint">No device-native speech fallback. If neural generation is unavailable, ANUBIS keeps the answer in text.</small></div> <div className="card" id="quick-card"><div className="cardhead"><b>QUICK COMMANDS</b><Zap size={16}/></div>{['Prepare a report across my projects','Show my latest GitHub activity','What tasks need my attention?','Summarize my current development work'].map((s,i)=><button className="quick" key={i} onClick={()=>send(s)}><span>{s}</span><ArrowUp size={14}/></button>)}</div>
 <div className="card autonomycard" id="permission-card"><div className="cardhead"><b>PERMISSION CONTROL</b><ShieldCheck size={16}/></div><div className="permission"><div className="permissionicon"><Check size={16}/></div><div><b>Routine operations</b><small>Read, report, draft and save reminders</small></div></div><div className="permission"><div className="permissionicon amber"><LockKeyhole size={16}/></div><div><b>Sensitive operations</b><small>Require explicit confirmation</small></div></div></div>
 <div className="footnote"><LockKeyhole size={12}/> Provider and connector secrets stay server-side.</div></div></section>
 </>}
 <section className="belowgrid"><div className="card" id="actions-card"><div className="cardhead"><b>ACTION CENTER</b><Command size={16}/></div><input className="compactinput" value={actionSummary} onChange={e=>setActionSummary(e.target.value)} placeholder="Describe a change to queue for review"/><select className="compactinput" value={actionRisk} onChange={e=>setActionRisk(e.target.value)}><option value="routine">Routine</option><option value="sensitive">Sensitive</option><option value="high_impact">High impact</option></select><button className="wideaction" onClick={addActionRequest} disabled={actionBusy||!actionSummary.trim()}><Plus size={14}/>{actionBusy?'Queueing…':'Queue for review'}</button>{actionNote&&<small className="formnote">{actionNote}</small>}{actions.length?actions.map(a=><div className="projectitem" key={a.id}><div><b>{a.summary}</b><small>{a.risk_level} · {new Date(a.created_at).toLocaleString()}</small></div><span className="pending">{a.status}</span></div>):<p className="hint">No queued actions. Requests are recorded for review only; this release does not execute write actions.</p>}</div><div className="card" id="roadmap-card"><div className="cardhead"><b>ROADMAP STATUS</b><Radio size={16}/></div><div className="roadmapline"><Check size={14}/> Core, authentication and Groq chat</div><div className="roadmapline"><Check size={14}/> Project registry and read-only GitHub integration layer</div><div className="roadmapline"><Check size={14}/> Persistent conversation and reminders storage</div><div className="roadmapline pendingline">In progress · Approval executor, voice polish and Windows agent</div></div></section>
 </>}
 </main></div>
 {previewEnabled&&<div className="anubis-remote-preview-float" role="region" aria-label="Live PC preview">
   <header><div><span>ANUBIS · REMOTE DESKTOP</span><b>LIVE PC PREVIEW</b></div><div className="anubis-remote-preview-actions"><button onClick={()=>setPreviewExpanded(v=>!v)} aria-label={previewExpanded?'Minimize preview':'Expand preview'}><ChevronDown size={16}/></button><button onClick={()=>void controlRemotePreview(false)} aria-label="Stop preview" disabled={remoteBusy}><X size={16}/></button></div></header>
   {previewExpanded&&<div className="anubis-remote-preview-screen">{previewFrame?<img src={'data:image/jpeg;base64,'+previewFrame} alt="Latest Windows desktop preview"/>:<div className="anubis-remote-preview-wait"><Radio size={24}/><b>Waiting for desktop…</b><span>{previewNote}</span></div>}</div>}
   <footer><span>{previewUpdatedAt?'Updated '+new Date(previewUpdatedAt).toLocaleTimeString():previewNote}</span><button onClick={()=>void controlRemotePreview(false)} disabled={remoteBusy}>Stop preview</button></footer>
  </div>}
  <button className="anubis-camera-launch" onClick={()=>void openCamera()} title="Open camera"><Camera size={17}/><span>VISION</span></button>
  {cameraOpen&&<div className="anubis-camera-overlay" role="dialog" aria-modal="true" aria-label="ANUBIS camera">
   <section className="anubis-camera-panel">
    <header><div><span className="anubis-camera-kicker"><i/> LOCAL CAMERA</span><h2>ANUBIS Vision</h2></div><button onClick={closeCamera} aria-label="Close camera"><X size={19}/></button></header>
    <div className="anubis-camera-preview anubis-vision-stage">
     {cameraStream?<video ref={cameraVideo} autoPlay playsInline muted/>:<div className="anubis-camera-placeholder"><Camera size={34}/><b>{cameraBusy?'Requesting camera permission…':'Camera is not active'}</b><span>{cameraError||'Allow camera access when your browser asks.'}</span>{!cameraBusy&&<button onClick={()=>void openCamera()}>Try again</button>}</div>}
     {cameraStream&&<span className="anubis-camera-live"><i/> LIVE OPTICAL FEED</span>}
     {cameraStream&&document.documentElement.classList.contains('anubis-desktop-app')&&<div className="anubis-vision-hud" aria-hidden="true">
      <div className="anubis-vision-grid"/>
      <div className="anubis-vision-reticle"><i/><b/><span/></div>
      <div className="anubis-vision-corners"><i/><i/><i/><i/></div>
      <div className="anubis-vision-readout anubis-vision-readout-left"><b>ANUBIS / VISION</b><span>OPTICAL INPUT · LOCAL</span><span>TRACKING: {handTrackingStatus}</span></div>
      <div className="anubis-vision-readout anubis-vision-readout-right"><b>HOLOGRAPHIC HUD</b><span>SCAN LAYER: ACTIVE</span><span>OBJECT AI: NOT CONNECTED</span></div>
      <div className="anubis-vision-scanline"/>
      <div className="anubis-vision-bottomline"><span>LIVE CAMERA</span><span>NO VIDEO UPLOAD</span><span>HUD DEMONSTRATION</span></div>
     </div>}
     {cameraStream&&document.documentElement.classList.contains('anubis-desktop-app')&&<HandTrackingOverlay videoRef={cameraVideo} active={cameraOpen&&!!cameraStream} onStatus={setHandTrackingStatus} onGesture={gesture=>{setHandTrackingStatus('GESTURE: '+gesture);if(gesture==='PINCH')captureVisionFrame();setVisionFrameStatus('LOCAL HAND GESTURE · '+gesture+(gesture==='PINCH'?' · FRAME CAPTURED':' · TRACKED'));}}/>}
    </div>
    <footer className="anubis-vision-footer"><span>{visionFrameStatus||(document.documentElement.classList.contains('anubis-desktop-app')?'Camera feed stays on this device · no video is uploaded':'Preview stays on this device · no video is being uploaded')}</span><div>{cameraStream&&document.documentElement.classList.contains('anubis-desktop-app')&&<button onClick={captureVisionFrame}><Sparkles size={15}/> Capture frame</button>}<button onClick={closeCamera}><CameraOff size={15}/> {document.documentElement.classList.contains('anubis-desktop-app')?'Close vision':'Close camera'}</button></div></footer>
    <p className="anubis-camera-disclaimer">{document.documentElement.classList.contains('anubis-desktop-app')?'Holographic scan graphics are visual overlays, not detected objects. A vision AI model must be connected before ANUBIS can identify or describe what the camera sees.':'Live preview is enabled. AI scene analysis is not connected yet; ANUBIS will not claim to understand this video until a vision model is integrated.'}</p>
   </section>
  </div>}
  {visualAnswerOpen&&visualAnswer&&<div className="anubis-visual-overlay" role="dialog" aria-modal="true" aria-label="ANUBIS visual answer">
  <div className="anubis-visual-card">
   <div className="anubis-visual-top"><div><span className="anubis-visual-kicker"><Sparkles size={13}/> ANUBIS · LIVE INTELLIGENCE</span><h2>Here is what I found.</h2></div><button className="anubis-visual-close" onClick={()=>setVisualAnswerOpen(false)} aria-label="Close visual answer"><X size={18}/></button></div>
   <div className="anubis-visual-content"><MessageContent text={visualAnswer}/></div>
   <div className="anubis-visual-actions"><button onClick={()=>{void navigator.clipboard?.writeText(visualAnswer);}}>Copy report</button><button onClick={()=>setVisualAnswerOpen(false)}>Return to conversation</button></div>
  </div>
 </div>}
 </>;
}