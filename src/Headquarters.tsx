import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArrowLeft, Building2, CircleDot, ShieldCheck, Sparkles, Users, ZoomIn, ZoomOut } from 'lucide-react';
import './headquarters.css';

type Department={id:string;name:string;role:string;status:string;outfit:string;accent:string;icon:'research'|'engineering'|'operations'|'records'|'security'|'chief';position:[number,number,number]};
const departments:Department[]=[
 {id:'chief',name:'ANUBIS',role:'Chief Intelligence',status:'COORDINATING',outfit:'Pearl shirt · tailored black suit',accent:'#c7a878',icon:'chief',position:[0,0,1.25]},
 {id:'research',name:'Research',role:'Research Division',status:'STANDBY',outfit:'Champagne blazer · ivory blouse',accent:'#c9aa7b',icon:'research',position:[-4.05,0,-1.45]},
 {id:'engineering',name:'Engineering',role:'Engineering Division',status:'STANDBY',outfit:'Matte-black smart casual · graphite',accent:'#8ea4b4',icon:'engineering',position:[-1.55,0,-1.55]},
 {id:'operations',name:'Operations',role:'Operations Division',status:'STANDBY',outfit:'Forest-green tailored suit',accent:'#668b70',icon:'operations',position:[1.55,0,-1.55]},
 {id:'records',name:'Records',role:'Records Division',status:'STANDBY',outfit:'Pearl-grey suit · dark accents',accent:'#9da9b1',icon:'records',position:[4.05,0,-1.45]},
];
const colors={floor:0xe7e3dc,wall:0xf5f2ec,black:0x202326,wood:0x9b7958,glass:0x9eb8bc,metal:0x555b5e,green:0x627b68,gold:0xb99b70};
function HeadquartersScene({selected,zoom,onSelect}:{selected:string;zoom:number;onSelect:(id:string)=>void}){
 const host=useRef<HTMLDivElement>(null);
 const selectedRef=useRef(selected);
 const zoomRef=useRef(zoom);
 useEffect(()=>{selectedRef.current=selected;},[selected]);
 useEffect(()=>{zoomRef.current=zoom;},[zoom]);
 useEffect(()=>{
  const el=host.current;if(!el)return;
  let renderer:THREE.WebGLRenderer;
  try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'low-power'});}catch{return;}
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.35));
  renderer.setSize(el.clientWidth||900,el.clientHeight||560);
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;
  el.appendChild(renderer.domElement);
  const scene=new THREE.Scene();scene.background=new THREE.Color(0xe9e5df);scene.fog=new THREE.Fog(0xe9e5df,18,32);
  const camera=new THREE.PerspectiveCamera(34,(el.clientWidth||900)/(el.clientHeight||560),.1,100);
  let target=new THREE.Vector3(0,.2,0),radius=17,azimuth=.68,polar=1.05;
  const placeCamera=()=>{camera.position.set(target.x+radius*Math.sin(polar)*Math.sin(azimuth),target.y+radius*Math.cos(polar),target.z+radius*Math.sin(polar)*Math.cos(azimuth));camera.lookAt(target);};
  placeCamera();
  scene.add(new THREE.HemisphereLight(0xfff9ed,0x667078,2.1));
  const sun=new THREE.DirectionalLight(0xfff0d8,3.2);sun.position.set(-7,12,8);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);scene.add(sun);
  const fill=new THREE.DirectionalLight(0xc9dce2,1.15);fill.position.set(8,6,-7);scene.add(fill);
  const warm=new THREE.PointLight(0xffd8a4,18,13);warm.position.set(0,4,1);scene.add(warm);
  const mat=(color:number,roughness=.72,metalness=0,transparent=false,opacity=1)=>new THREE.MeshStandardMaterial({color,roughness,metalness,transparent,opacity});
  const floorMat=mat(colors.floor),wallMat=mat(colors.wall),woodMat=mat(colors.wood),darkMat=mat(colors.black,.46),metalMat=mat(colors.metal,.35,.7),glassMat=mat(colors.glass,.18,.12,true,.22);
  const addBox=(parent:THREE.Object3D,w:number,h:number,d:number,x:number,y:number,z:number,m:THREE.Material,cast=true)=>{const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.castShadow=cast;o.receiveShadow=true;parent.add(o);return o;};
  const addCylinder=(parent:THREE.Object3D,r1:number,r2:number,h:number,x:number,y:number,z:number,m:THREE.Material,segments=16)=>{const o=new THREE.Mesh(new THREE.CylinderGeometry(r1,r2,h,segments),m);o.position.set(x,y,z);o.castShadow=true;parent.add(o);return o;};
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(200,200),mat(0xd5d0c8));ground.rotation.x=-Math.PI/2;ground.position.y=-.48;ground.receiveShadow=true;scene.add(ground);
  const building=new THREE.Group();scene.add(building);
  addBox(building,11.8,.34,8.2,0,-.12,0,mat(0xaaa39a));
  addBox(building,11.45,.12,7.85,0,.1,0,floorMat);
  // Warm architectural walls, with an open front for the miniature cutaway view.
  addBox(building,11.5,3.15,.16,0,1.65,-3.93,wallMat);
  addBox(building,.16,3.15,7.8,-5.7,1.65,0,wallMat);
  addBox(building,.16,3.15,7.8,5.7,1.65,0,wallMat);
  addBox(building,11.5,.12,.16,0,3.23,-3.93,mat(0xd7d0c5));
  // Glass meeting-room partitions and black metal frames.
  [-2.85,0,2.85].forEach(x=>{addBox(building,.045,1.8,3.05,x,1.02,-2.25,glassMat,false);addBox(building,.055,1.88,.06,x,1.02,-.72,metalMat,false);});
  addBox(building,8.5,.045,.06,0,1.92,-2.25,metalMat,false);
  // Window mullions and tall windows.
  for(let x=-4.75;x<=4.8;x+=1.15){addBox(building,.035,2.1,.05,x,1.65,-3.82,metalMat,false);}
  // Ceiling beams and warm pendants.
  for(let x=-4.3;x<=4.3;x+=2.15){addCylinder(building,.035,.035,.5,x,2.8,-1.5,metalMat);const lamp=new THREE.Mesh(new THREE.SphereGeometry(.12,12,8),mat(0xffe1ad,.25,0,true,.9));lamp.position.set(x,2.53,-1.5);building.add(lamp);}
  // Executive desk, guest seating and a subtle brass ANUBIS insignia.
  addBox(building,2.05,.14,.9,0,.88,1.35,woodMat);
  for(const x of [-.82,.82])addBox(building,.09,.78,.1,x,.45,1.35,metalMat);
  addBox(building,1.15,.035,.08,0,.98,.88,mat(colors.gold,.35,.55));
  addBox(building,.92,.55,.08,0,1.25,.78,darkMat);
  addBox(building,.82,.44,.025,0,1.26,.72,mat(0x182a30,.28,.25));
  // Department desks, monitors, keyboards and ergonomic chairs.
  const deskXs=[-4.05,-1.55,1.55,4.05];
  deskXs.forEach((x,i)=>{
   addBox(building,1.55,.12,.76,x,.78,-1.4,woodMat);
   for(const dx of [-.58,.58])addBox(building,.065,.7,.07,x+dx,.39,-1.4,metalMat);
   addBox(building,.72,.46,.055,x,.99,-1.57,darkMat);
   addBox(building,.64,.36,.025,x,1.0,-1.535,mat(i===0?0x344a4a:i===1?0x34495c:i===2?0x3d5548:0x4c4b50,.32));
   addBox(building,.48,.025,.28,x,.86,-.94,mat(0x3b4144,.4));
   addBox(building,.52,.08,.52,x,.43,-.35,mat(0x55595a));
   addCylinder(building,.3,.3,.08,x,.68,-.35,mat(0x44484a));
  });
  // Planters, low cabinets, books and office details.
  for(const x of [-5.1,5.1]){addCylinder(building,.28,.32,.48,x,.37,-3.05,mat(0x8b7967));for(let i=0;i<7;i++){const leaf=new THREE.Mesh(new THREE.ConeGeometry(.11,.72,7),mat(0x53745d));leaf.position.set(x+Math.cos(i)*.22,.95,-3.05+Math.sin(i)*.2);leaf.rotation.z=Math.cos(i)*.5;building.add(leaf);}}
  for(let i=0;i<7;i++){addBox(building,.08,.28,.52,-5.35,.4,-1.9+i*.65,mat(i%2?0x9b7958:0x7c8585));}
  // Miniature professional staff: tailored jackets, shirts, heads, hair and limbs.
  const agents:THREE.Group[]=[];
  const skin=mat(0xc99d7d),hair=mat(0x342a25),shirt=mat(0xf1eee7),suitMats=[mat(0x25292b),mat(0xc6b18e),mat(0x25292b),mat(0x526b59),mat(0x8b9294)];
  const makeAgent=(index:number,x:number,z:number)=>{
   const g=new THREE.Group();g.position.set(x,.18,z);building.add(g);
   const suit=suitMats[index];const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.23,.48,4,8),suit);torso.position.y=.83;torso.castShadow=true;g.add(torso);
   const collar=new THREE.Mesh(new THREE.CylinderGeometry(.105,.12,.16,10),shirt);collar.position.y=1.12;g.add(collar);
   const neck=addCylinder(g,.075,.08,.16,0,1.17,0,skin,12);
   const head=new THREE.Mesh(new THREE.SphereGeometry(.19,18,14),skin);head.position.set(0,1.43,.015);head.castShadow=true;g.add(head);
   const hairCap=new THREE.Mesh(new THREE.SphereGeometry(.195,16,10,0,Math.PI*2,0,Math.PI*.55),hair);hairCap.position.copy(head.position);g.add(hairCap);
   const legMat=mat(index===1?0x9b8b76:0x303437);
   for(const side of [-1,1]){const leg=addCylinder(g,.075,.085,.48,side*.105,.32,0,legMat,10);leg.rotation.x=-.08;const arm=addCylinder(g,.065,.075,.52,side*.28,.86,.02,suit,10);arm.rotation.z=side*-.25;const hand=new THREE.Mesh(new THREE.SphereGeometry(.075,10,8),skin);hand.position.set(side*.34,.57,.04);g.add(hand);}
   const tie=new THREE.Mesh(new THREE.ConeGeometry(.045,.28,4),mat(index===0?colors.gold:0x3d4b51));tie.position.set(0,.91,.2);g.add(tie);
   return g;
  };
  departments.forEach((d,i)=>agents.push(makeAgent(i,d.position[0],d.position[2])));
  // Little floor markers identify each team zone without clutter.
  departments.forEach((d,i)=>{const ring=new THREE.Mesh(new THREE.TorusGeometry(i===0?.72:.55,.018,6,48),mat(i===0?0xb99b70:0x9aa6a3,.35,.2));ring.rotation.x=Math.PI/2;ring.position.set(d.position[0],.13,d.position[2]);building.add(ring);});
  // Glass entrance doors at the front corners.
  addBox(building,.08,2.3,.06,-5.15,1.28,1.65,glassMat,false);addBox(building,.08,2.3,.06,5.15,1.28,1.65,glassMat,false);
  // Small gold edge trims and a front fascia.
  addBox(building,11.85,.09,.09,0,-.05,4.08,mat(colors.gold,.3,.5),false);
  const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();let down=false,lastX=0,lastY=0;
  const onDown=(e:PointerEvent)=>{down=true;lastX=e.clientX;lastY=e.clientY;};
  const onMove=(e:PointerEvent)=>{if(!down)return;const dx=e.clientX-lastX,dy=e.clientY-lastY;lastX=e.clientX;lastY=e.clientY;azimuth-=dx*.006;polar=Math.max(.48,Math.min(1.34,polar+dy*.004));placeCamera();};
  const onUp=()=>{down=false;};
  const onClick=(e:PointerEvent)=>{if(down)return;const rect=renderer.domElement.getBoundingClientRect();pointer.set(((e.clientX-rect.left)/rect.width)*2-1,-((e.clientY-rect.top)/rect.height)*2+1);raycaster.setFromCamera(pointer,camera);const hits=raycaster.intersectObjects(agents,true);if(hits.length){let obj:THREE.Object3D=hits[0].object;while(obj.parent&&!agents.includes(obj as THREE.Group))obj=obj.parent;const index=agents.indexOf(obj as THREE.Group);if(index>=0)onSelect(departments[index].id);}};
  let moved=false;
  const pointerMove=(e:PointerEvent)=>{if(down){moved=true;onMove(e);}};
  const pointerUp=(e:PointerEvent)=>{if(!moved)onClick(e);moved=false;onUp();};
  const wheel=(e:WheelEvent)=>{radius=Math.max(11,Math.min(23,radius+e.deltaY*.012));placeCamera();};
  const canvas=renderer.domElement;canvas.style.cursor='grab';canvas.addEventListener('pointerdown',onDown);canvas.addEventListener('pointermove',pointerMove);canvas.addEventListener('pointerup',pointerUp);canvas.addEventListener('pointercancel',onUp);canvas.addEventListener('wheel',wheel,{passive:true});
  const resize=()=>{const w=Math.max(1,el.clientWidth),h=Math.max(1,el.clientHeight);renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();};const observer=new ResizeObserver(resize);observer.observe(el);
  const clock=new THREE.Clock();let frame=0,disposed=false;
  const animate=()=>{if(disposed)return;frame=requestAnimationFrame(animate);const t=clock.getElapsedTime();const desiredRadius=17-zoomRef.current*2.3;radius+=(desiredRadius-radius)*.06;placeCamera();warm.intensity=selectedRef.current==='chief'?19:15;agents.forEach((a,i)=>{a.rotation.y=Math.sin(t*.35+i)*.035;a.position.y=.18+Math.sin(t*.7+i*.8)*.012;});renderer.render(scene,camera);};animate();
  return()=>{disposed=true;cancelAnimationFrame(frame);observer.disconnect();canvas.removeEventListener('pointerdown',onDown);canvas.removeEventListener('pointermove',pointerMove);canvas.removeEventListener('pointerup',pointerUp);canvas.removeEventListener('pointercancel',onUp);canvas.removeEventListener('wheel',wheel);scene.traverse(o=>{if(o instanceof THREE.Mesh){o.geometry.dispose();const ms=Array.isArray(o.material)?o.material:[o.material];ms.forEach(m=>m.dispose());}});renderer.dispose();canvas.remove();};
 },[onSelect]);
 return <div className="hq-scene" ref={host} aria-label="Interactive miniature ANUBIS office. Drag to rotate, scroll to zoom, click an agent to inspect."/>;
}
export default function Headquarters(){
 const [selected,setSelected]=useState('chief');
 const [zoom,setZoom]=useState(0);
 const active=departments.find(d=>d.id===selected)||departments[0];
 return <div className="hq-shell">
  <header className="hq-topbar"><div className="hq-brand"><span className="hq-mark"><Sparkles size={18}/></span><div><b>ANUBIS</b><small>VIRTUAL HEADQUARTERS</small></div></div><div className="hq-live"><i/> OFFICE SYSTEM READY <span>·</span> 5 DEPARTMENTS</div><a className="hq-back" href={import.meta.env.BASE_URL}> <ArrowLeft size={15}/> Return to ANUBIS</a></header>
  <main className="hq-main">
   <div className="hq-heading"><div><span className="hq-kicker">PRIVATE OPERATIONS FLOOR</span><h1>Welcome to the <em>Headquarters.</em></h1><p>A living view of your ANUBIS team. Select an agent to inspect its department.</p></div><div className="hq-controls"><button onClick={()=>setZoom(v=>Math.max(-1,v-1))} aria-label="Zoom out"><ZoomOut size={16}/></button><button onClick={()=>setZoom(v=>Math.min(1,v+1))} aria-label="Zoom in"><ZoomIn size={16}/></button></div></div>
   <section className="hq-layout"><div className="hq-scene-wrap"><HeadquartersScene selected={selected} zoom={zoom} onSelect={setSelected}/><div className="hq-scene-caption"><span><CircleDot size={12}/> MINIATURE OFFICE · INTERACTIVE 3D</span><span>DRAG TO ROTATE · SCROLL TO ZOOM · SELECT AN AGENT</span></div></div>
    <aside className="hq-panel"><div className="hq-panel-head"><span className="hq-panel-icon"><Building2 size={17}/></span><div><small>SELECTED DEPARTMENT</small><h2>{active.name}</h2></div><span className="hq-status">{active.status}</span></div><p className="hq-role">{active.role}</p><div className="hq-agent-card"><div className={'hq-avatar '+active.id}><Users size={24}/></div><div><b>{active.id==='chief'?'Chief Operator':active.name+' Specialist'}</b><small>{active.outfit}</small></div></div><div className="hq-section-label">DEPARTMENT WORKSPACE</div><div className="hq-detail-row"><span>Current assignment</span><b>{active.id==='chief'?'Orchestrating requests':'Awaiting assignment'}</b></div><div className="hq-detail-row"><span>Execution state</span><b className="hq-idle">Idle · no task running</b></div><div className="hq-detail-row"><span>Permissions</span><b>Scoped access only</b></div><div className="hq-section-label">TEAM DIRECTORY</div><div className="hq-team-list">{departments.map(d=><button key={d.id} className={d.id===selected?'selected':''} onClick={()=>setSelected(d.id)}><span className={'hq-team-dot '+(d.id==='chief'?'chief':'')}/><span><b>{d.name}</b><small>{d.role}</small></span><span className="hq-team-state">{d.status}</span></button>)}</div><div className="hq-footnote"><ShieldCheck size={14}/> Activity indicators are truthful placeholders until real agent task routing is connected. No background work is simulated.</div></aside>
   </section>
   <div className="hq-bottom"><div><Sparkles size={15}/><span><b>Designed for real work.</b> Future task routing will make these workstations reflect actual ANUBIS jobs.</span></div><span>PEARL · MATTE BLACK · CHAMPAGNE</span></div>
  </main>
 </div>;
}
