import { useEffect, useRef } from 'react';
import * as THREE from 'three';

export type OfficeAgentVisual = { id:string; name:string; role:string; description:string };
export type OfficeProjectVisual = { id:string; name:string; description?:string|null; repository_url?:string|null; status:string; source_type:string };
type WeatherVisual = { label:string; temperature:number|null; code:number|null; location:string; loading:boolean; refresh:()=>void };
type Props = {
 agents: OfficeAgentVisual[];
 projects: OfficeProjectVisual[];
 weather: WeatherVisual;
 selectedProject: string;
 setSelectedProject: (id:string)=>void;
 selected: string;
 onSelect: (id:any)=>void;
 busy: boolean;
 request: string;
 setRequest: (value:string)=>void;
 source: string;
 setSource: (value:string)=>void;
 run: ()=>void;
 note: string;
 result: string;
};

export default function OfficeAgents3D({agents,projects,weather,selected,selectedProject,setSelectedProject,onSelect,busy,request,setRequest,source,setSource,run,note,result}:Props){
 const mount=useRef<HTMLDivElement>(null);
 const selectRef=useRef(selected);
 const onSelectRef=useRef(onSelect);
 useEffect(()=>{selectRef.current=selected;},[selected]);
 useEffect(()=>{onSelectRef.current=onSelect;},[onSelect]);

 useEffect(()=>{
  const host=mount.current;if(!host)return;
  const scene=new THREE.Scene();scene.background=new THREE.Color('#9fc9dc');
  const camera=new THREE.OrthographicCamera(-8.8,8.8,6.1,-6.1,.1,100);
  camera.position.set(10,12,10);camera.lookAt(0,.65,0);
  const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.5));
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.setSize(host.clientWidth,host.clientHeight);host.appendChild(renderer.domElement);
  scene.add(new THREE.HemisphereLight('#e8f5ff','#6b7480',2.15));
  const key=new THREE.DirectionalLight('#fff2d9',2.4);key.position.set(-5,11,7);key.castShadow=true;key.shadow.mapSize.set(2048,2048);scene.add(key);
  const fill=new THREE.PointLight('#68caff',65,18);fill.position.set(3,5,1);scene.add(fill);
  const mat=(color:string,roughness=.78,metalness=0)=>new THREE.MeshStandardMaterial({color,roughness,metalness});
  const floorMat=mat('#b98b61'), wallMat=new THREE.MeshStandardMaterial({color:'#f2e7d4',roughness:.92,transparent:true,opacity:.42,depthWrite:false}), trim=mat('#9a7655'), wood=mat('#bd9870'), dark=mat('#26384a'), screen= new THREE.MeshStandardMaterial({color:'#173b59',emissive:'#126ba0',emissiveIntensity:.65,roughness:.3}), glass=new THREE.MeshStandardMaterial({color:'#91d7f4',transparent:true,opacity:.36,roughness:.18,metalness:.15});
  const addBox=(w:number,h:number,d:number,material:THREE.Material,x:number,y:number,z:number,parent:THREE.Object3D=scene)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;};
  // Outdoor miniature world: sky, distant hills, garden and weather cues behind the apartment windows.
  const localHour=new Date().getHours(),isNight=localHour<6||localHour>=19;
  const skyMat=mat(isNight?'#243b59':weather.code!==null&&weather.code>=95?'#687d91':weather.code!==null&&weather.code>=51?'#8da9b8':'#9dcbe0');
  addBox(13,4.3,.08,skyMat,0,1.45,-4.55);
  const hillMats=[mat('#789b7a'),mat('#91ad80'),mat('#658a70')];
  for(let i=0;i<3;i++){const hill=new THREE.Mesh(new THREE.SphereGeometry(1,16,10),hillMats[i]);hill.scale.set(4.8,1.0,.18);hill.position.set(-3.8+i*3.7,.55+i*.12,-4.42);scene.add(hill);}
  const sun=new THREE.Mesh(new THREE.SphereGeometry(.38,16,12),new THREE.MeshBasicMaterial({color:isNight?'#dce9f6':weather.code!==null&&weather.code>=51?'#d6dce0':'#ffe4a1'}));sun.position.set(4.8,isNight?2.25:2.75,-4.38);scene.add(sun);
  const clouds:THREE.Group[]=[];for(let i=0;i<5;i++){const cloud=new THREE.Group();cloud.position.set(-4.8+i*2.25,2.55+(i%2)*.38,-4.35);for(let j=0;j<3;j++){const puff=new THREE.Mesh(new THREE.SphereGeometry(.25+j*.045,10,8),new THREE.MeshBasicMaterial({color:'#f5f4ed',transparent:true,opacity:.82}));puff.position.set((j-1)*.25,j===1?.08:0,0);cloud.add(puff);}scene.add(cloud);cloud.userData.drift=i*.2;clouds.push(cloud);}
  // Raised room platform and warm timber floor.
  addBox(12.5,.34,8.7,mat('#35495b'),0,-.32,0);
  addBox(12.15,.12,8.35,floorMat,0,-.08,0);
  const grout=mat('#b1a48f');for(let x=-5.5;x<=5.5;x+=1.5)addBox(.018,.008,8.1,grout,x,-.014,0);
  for(let z=-3.7;z<=3.7;z+=1.35)addBox(12,.008,.018,grout,0,-.013,z);
  // Two walls, with broad glass windows and architectural frames.
  addBox(12.2,3.2,.18,wallMat,0,1.52,-4.08);
  addBox(.18,3.2,8.25,wallMat,-6.08,1.52,0);
  for(let x=-4.9;x<=4.91;x+=2.45){addBox(2.18,1.95,.035,glass,x,1.85,-3.96);addBox(.075,2.1,.08,trim,x-1.13,1.85,-3.91);addBox(.075,2.1,.08,trim,x+1.13,1.85,-3.91);addBox(2.3,.07,.08,trim,x,2.9,-3.91);addBox(2.3,.07,.08,trim,x, .82,-3.91);}
  addBox(.07,2.1,7.8,trim,-5.94,1.85,0);
  // Apartment comforts: sofa, rug, coffee table, bookcase and kitchenette.
  addBox(2.0,.16,1.0,mat('#d5b9a0'),-3.8,.12,2.75);
  addBox(1.8,.5,.72,mat('#6f8e91'),-3.8,.48,2.7);addBox(1.8,.42,.18,mat('#7d9d9c'),-3.8,.82,3.03);
  addBox(.82,.12,.62,mat('#d6b88f'),-1.0,.28,3.05);addBox(.82,.26,.06,mat('#8b6446'),-1.0,.43,2.73);
  addBox(.75,1.55,.42,mat('#8e6749'),5.15,.78,-2.75);for(let y=.35;y<1.4;y+=.42)addBox(.7,.035,.38,mat('#d8c3a6'),5.15,y,-2.51);
  addBox(1.25,.8,.48,mat('#eee4d5'),-4.95,.4,-2.75);addBox(1.25,.08,.5,mat('#b68a5d'),-4.95,.83,-2.75);
  // Wall mounted notice board and display.
  addBox(1.8,1.1,.12,mat('#607b8b'),4.25,1.95,-3.92);
  addBox(1.65,.94,.035,mat('#f3eee0'),4.25,1.95,-3.83);
  for(let i=0;i<5;i++)addBox(.22,.025,.025,mat(['#ed9a5c','#5cadd5','#7bbf9b','#d27f82','#b49bd8'][i]),3.72+(i%3)*.42,2.18-Math.floor(i/3)*.28,-3.79);
  // Shared project wall: every connected repository gets a miniature glowing project tile.
  const projectBoard= new THREE.Group();projectBoard.position.set(0,2.55,-3.72);scene.add(projectBoard);
  const boardBack=new THREE.Mesh(new THREE.BoxGeometry(4.5,1.15,.08),mat('#5d6b70'));projectBoard.add(boardBack);
  const projectTiles:THREE.Mesh[]=[];const visibleProjects=projects.slice(0,18);
  visibleProjects.forEach((p,i)=>{const cols=6,row=Math.floor(i/cols),col=i%cols;const tile=new THREE.Mesh(new THREE.BoxGeometry(.57,.29,.045),new THREE.MeshStandardMaterial({color:['#77b8dc','#83b99a','#d9ad72','#b69ad9','#d68d8d'][i%5],emissive:['#23618a','#245f43','#765021','#593d78','#713b43'][i%5],emissiveIntensity:.32,roughness:.4}));tile.position.set(-1.72+col*.69,.32-row*.39,.08);tile.userData.projectId=p.id;projectBoard.add(tile);projectTiles.push(tile);});
  // Five specialist workstation islands and chairs.
  const deskPositions:[number,number][]=[[-3.8,-1.65],[-1.7,1.35],[.65,-1.65],[2.9,1.25],[4.05,-1.55]];
  const agentColors=['#e0a45e','#64a9db','#70c69a','#ba91df','#e58b8b'];
  const agentGroups:THREE.Group[]=[];
  const clickable:THREE.Object3D[]=[];
  const cylBetween=(a:THREE.Vector3,b:THREE.Vector3,r:number,material:THREE.Material,parent:THREE.Object3D)=>{const v=new THREE.Vector3().subVectors(b,a);const m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,v.length(),8),material);m.position.copy(a).add(b).multiplyScalar(.5);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());m.castShadow=true;parent.add(m);return m;};
  agents.forEach((agent,i)=>{
   const [x,z]=deskPositions[i];
   const desk=new THREE.Group();desk.position.set(x,0,z);scene.add(desk);
   addBox(1.65,.13,.86,wood,0,.86,0,desk);
   for(const dx of [-.68,.68])for(const dz of [-.31,.31])addBox(.08,.82,.08,dark,dx,.4,dz,desk);
   addBox(.76,.48,.07,dark,0,1.2,-.24,desk);
   addBox(.68,.39,.025,screen,0,1.2,-.195,desk);
   addBox(.34,.035,.23,mat('#d5dce0'),0,.96,.2,desk);
   // A small desk lamp and stationery.
   addBox(.08,.32,.08,mat('#9eabb4'),.61,1.06,.18,desk);
   addBox(.27,.05,.13,mat('#e7d4a5'),.45,1.24,.18,desk);
   // Chair.
   const chair=new THREE.Group();chair.position.set(x,0,z+.92);scene.add(chair);
   addBox(.62,.12,.62,mat('#52697b'),0,.53,0,chair);addBox(.62,.72,.12,mat('#52697b'),0,.91,-.25,chair);addBox(.1,.5,.1,dark,0,.25,0,chair);
   // Stylised low-poly office worker.
   const worker=new THREE.Group();worker.position.set(x-.05,0,z+.58);scene.add(worker);
   const suit=mat(agentColors[i],.55), skin=mat('#e7b996'), hair=mat('#29323a'), shoes=mat('#26323c');
   const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.22,.38,4,8),suit);torso.position.y=.93;torso.castShadow=true;worker.add(torso);
   const head=new THREE.Mesh(new THREE.SphereGeometry(.19,12,10),skin);head.position.set(0,1.48,0);head.castShadow=true;worker.add(head);
   const hairCap=new THREE.Mesh(new THREE.SphereGeometry(.195,12,7,0,Math.PI*2,0,Math.PI*.48),hair);hairCap.position.set(0,1.53,-.015);worker.add(hairCap);
   const leftShoulder=new THREE.Vector3(-.2,1.12,0),leftHand=new THREE.Vector3(-.34,.96,-.2),rightShoulder=new THREE.Vector3(.2,1.12,0),rightHand=new THREE.Vector3(.28,1.02,-.22);
   cylBetween(leftShoulder,leftHand,.065,suit,worker);cylBetween(rightShoulder,rightHand,.065,suit,worker);
   addBox(.13,.13,.16,shoes,-.12,.1,-.02,worker);addBox(.13,.13,.16,shoes,.12,.1,-.02,worker);
   worker.userData.agentId=agent.id;worker.traverse(o=>{if((o as THREE.Mesh).isMesh){o.userData.agentId=agent.id;clickable.push(o);}});
   const halo=new THREE.Mesh(new THREE.TorusGeometry(.39,.018,6,36),new THREE.MeshBasicMaterial({color:agentColors[i],transparent:true,opacity:.0}));halo.rotation.x=Math.PI/2;halo.position.y=.04;worker.add(halo);worker.userData.halo=halo;
   agentGroups.push(worker);
  });
  // Ambient coworker routines: agents leave desks, meet, face one another, chat and return.
  const talkPairs:[number,number,string[]][]=[
   [0,1,['Morning! How is the project looking?','I found a few things worth checking.','Good catch. Let us put that in the brief.']],
   [1,2,['Can you take a look at these numbers?','I will check the figures and report back.','Perfect, thanks!']],
   [2,3,['We have a meeting coming up.','I will prepare the notes and action list.','Great, I will bring the updates.']],
   [3,4,['The latest update is ready.','I will draft a clear announcement.','Let us make sure the details are right.']],
   [4,0,['Anything urgent on the board?','Just a couple of priorities for today.','All right, I will keep an eye on them.']]
  ];
  const talkBubble=(message:string)=>{const canvas=document.createElement('canvas');canvas.width=512;canvas.height=160;const ctx=canvas.getContext('2d')!;ctx.fillStyle='rgba(255,250,238,.97)';ctx.strokeStyle='#9c8467';ctx.lineWidth=5;ctx.beginPath();ctx.roundRect(8,8,496,132,24);ctx.fill();ctx.stroke();ctx.fillStyle='#34485a';ctx.font='bold 28px system-ui';ctx.textAlign='center';const words=message.split(' ');let line='',y=66;for(const word of words){const test=line?line+' '+word:word;if(ctx.measureText(test).width>450){ctx.fillText(line,256,y);line=word;y+=35;}else line=test;}ctx.fillText(line,256,y);const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false}));sprite.scale.set(1.75,.55,1);return sprite;};
  const conversations:{pair:number[];until:number;bubble:THREE.Sprite|null;line:number;lastLine:number}={pair:[0,1],until:0,bubble:null,line:0,lastLine:0};let ambientTick=0,lastAmbient=0;
  // Tiny project workers: one animated miniature avatar for every connected repository.
  const projectWorkers:THREE.Group[]=[];const projectPalette=['#73b9dc','#83bf9b','#e3b16d','#b69ad9','#dc9292','#77c4bb'];
  projects.forEach((project,i)=>{const worker=new THREE.Group();const color=projectPalette[i%projectPalette.length];const body=new THREE.Mesh(new THREE.CapsuleGeometry(.075,.13,3,6),mat(color,.62));body.position.y=.17;worker.add(body);const head=new THREE.Mesh(new THREE.SphereGeometry(.065,8,7),mat('#f0c8a7'));head.position.y=.34;worker.add(head);const badge=new THREE.Mesh(new THREE.SphereGeometry(.035,8,6),new THREE.MeshBasicMaterial({color:'#fff1b5'}));badge.position.set(.07,.25,0);worker.add(badge);worker.userData.orbit=i;worker.userData.projectId=project.id;scene.add(worker);projectWorkers.push(worker);});
  // Indoor plant at the corner.
  const pot=mat('#b47f5d');addBox(.42,.42,.42,pot,5.25,.2,3.2);
  const stem=mat('#477d61');for(let i=0;i<7;i++){const leaf=new THREE.Mesh(new THREE.ConeGeometry(.18,.9,5),stem);leaf.position.set(5.25+Math.sin(i*2.4)*.3,.85+(i%3)*.12,3.2+Math.cos(i*2.4)*.3);leaf.rotation.z=Math.sin(i*2.4)*.6;leaf.castShadow=true;scene.add(leaf);}
  // Low display counter and floor lights.
  addBox(1.1,.72,.5,mat('#d5dce0'),-5.15,.35,3.2);addBox(.86,.06,.035,screen,-5.15,.72,2.93);
  const rainDrops:THREE.Mesh[]=[];if(weather.code!==null&&(weather.code>=51&&weather.code<=82||weather.code>=95)){const rainMat=new THREE.MeshBasicMaterial({color:'#c4e6f5',transparent:true,opacity:.65});for(let i=0;i<65;i++){const drop=new THREE.Mesh(new THREE.BoxGeometry(.018,.22,.018),rainMat);drop.position.set(-5+Math.random()*10,1+Math.random()*3.2,-4.2-Math.random()*.25);scene.add(drop);rainDrops.push(drop);}}
  const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();let hovered:string|null=null;
  const onMove=(e:PointerEvent)=>{const r=renderer.domElement.getBoundingClientRect();pointer.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);raycaster.setFromCamera(pointer,camera);const hit=raycaster.intersectObjects(clickable,false)[0];hovered=hit?.object.userData.agentId||null;renderer.domElement.style.cursor=hovered?'pointer':'grab';};
  const onClick=()=>{if(hovered)onSelectRef.current(hovered);};
  renderer.domElement.addEventListener('pointermove',onMove);renderer.domElement.addEventListener('click',onClick);
  let frame=0,raf=0;const animate=()=>{raf=requestAnimationFrame(animate);frame+=.008;const now=performance.now();
   const talking=now<conversations.until;
   const pair=talkPairs[Math.max(0,(ambientTick-1)%talkPairs.length)];
   if(now-lastAmbient>14500){lastAmbient=now;ambientTick++;const nextPair=talkPairs[(ambientTick-1)%talkPairs.length];conversations.pair=[nextPair[0],nextPair[1]];conversations.until=now+8500;conversations.line=0;conversations.lastLine=now;if(conversations.bubble){scene.remove(conversations.bubble);const oldMat=conversations.bubble.material as THREE.SpriteMaterial;oldMat.map?.dispose();oldMat.dispose();}conversations.bubble=talkBubble(nextPair[2][0]);scene.add(conversations.bubble);}else if(talking&&now-conversations.lastLine>2600){conversations.lastLine=now;conversations.line=(conversations.line+1)%pair[2].length;if(conversations.bubble){scene.remove(conversations.bubble);const oldMat=conversations.bubble.material as THREE.SpriteMaterial;oldMat.map?.dispose();oldMat.dispose();}conversations.bubble=talkBubble(pair[2][conversations.line]);scene.add(conversations.bubble);}
   const isTalking=now<conversations.until;agents.forEach((agent,i)=>{const isPair=isTalking&&(i===conversations.pair[0]||i===conversations.pair[1]);const target=isPair?{x:i===conversations.pair[0]?-1.15:-.15,z:2.05}:{x:deskPositions[i][0]-.05,z:deskPositions[i][1]+.58};const g=agentGroups[i];g.position.x+=(target.x-g.position.x)*.035;g.position.z+=(target.z-g.position.z)*.035;if(isPair){const other=agentGroups[conversations.pair[1]===i?conversations.pair[0]:conversations.pair[1]];g.rotation.y=Math.atan2(other.position.x-g.position.x,other.position.z-g.position.z);}else{g.rotation.y+=(0-g.rotation.y)*.04;}g.position.y=isPair?Math.abs(Math.sin(frame*5+i))*.025:Math.abs(Math.sin(frame*2+i))*.008;});
   if(conversations.bubble&&isTalking){const g=agentGroups[conversations.pair[0]],other=agentGroups[conversations.pair[1]];conversations.bubble.visible=true;conversations.bubble.position.set((g.position.x+other.position.x)/2,2.35,(g.position.z+other.position.z)/2);}else if(conversations.bubble){conversations.bubble.visible=false;}
   projectWorkers.forEach((worker,i)=>{const angle=frame*.22+i*(Math.PI*2/Math.max(1,projectWorkers.length));worker.position.set(Math.cos(angle)*4.95,.02,Math.sin(angle)*3.05);worker.rotation.y=-angle;});clouds.forEach((c,i)=>{c.position.x+=.0015;if(c.position.x>6)c.position.x=-6;});projectTiles.forEach((tile,i)=>{const pulse=.2+(.12*Math.sin(frame*1.7+i));(tile.material as THREE.MeshStandardMaterial).emissiveIntensity=pulse;});rainDrops.forEach((drop,i)=>{drop.position.y-=.035;if(drop.position.y<.65)drop.position.y=4.1+(i%9)*.1;});agentGroups.forEach(g=>{const h=g.userData.halo as THREE.Mesh;const active=g.userData.agentId===selectRef.current;const haloMaterial=Array.isArray(h.material)?h.material[0]:h.material;if(haloMaterial instanceof THREE.MeshBasicMaterial)haloMaterial.opacity=active?.8:.0;h.scale.setScalar(active?1+Math.sin(frame*2)*.08:1);g.position.y=Math.sin(frame+iSeed(g.userData.agentId)*.3)*.012;});renderer.render(scene,camera);};
  function iSeed(id:string){return Math.max(0,agents.findIndex(a=>a.id===id));}
  animate();
  const resize=()=>{const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight),aspect=w/h;const halfWidth=8.0,halfHeight=halfWidth/Math.max(.55,aspect);camera.left=-halfWidth;camera.right=halfWidth;camera.top=halfHeight;camera.bottom=-halfHeight;camera.updateProjectionMatrix();renderer.setSize(w,h);};
  const observer=new ResizeObserver(resize);observer.observe(host);resize();
  return ()=>{cancelAnimationFrame(raf);observer.disconnect();renderer.domElement.removeEventListener('pointermove',onMove);renderer.domElement.removeEventListener('click',onClick);renderer.dispose();scene.traverse(o=>{const m=o as THREE.Mesh;if(m.geometry)m.geometry.dispose();if(m.material){const materials=Array.isArray(m.material)?m.material:[m.material];materials.forEach(x=>x.dispose());}});if(renderer.domElement.parentNode===host)host.removeChild(renderer.domElement);};
 },[projects,weather.code]);
 const current=agents.find(a=>a.id===selected)||agents[0];
 return <div className="office3d-world"><div className="office3d-worldbar"><div><b>ANUBIS MINIATURE WORLD</b><span>{weather.location} · {weather.loading?'CHECKING WEATHER':weather.temperature!==null?weather.label+' · '+Math.round(weather.temperature)+'°C':'WEATHER UNAVAILABLE'}</span></div><div className="office3d-worldbar-actions"><span>{new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</span><button onClick={weather.refresh} disabled={weather.loading}>Refresh weather</button></div></div><div className="office3d-layout">
  <section className="office3d-scene-panel">
   <div className="office3d-topline"><span>ANUBIS · OFFICE FLOOR</span><b><i/> LIVE WORKSPACE</b></div>
   <div className="office3d-canvas" ref={mount}/>
   <div className="office3d-floor-label">COZY APARTMENT OFFICE · {projects.length} PROJECTS · 05 SPECIALISTS</div>
   <div className="office3d-agent-strip">{agents.map((a,i)=><button key={a.id} className={selected===a.id?'active':''} onClick={()=>onSelect(a.id)}><span style={{background:['#e0a45e','#64a9db','#70c69a','#ba91df','#e58b8b'][i]}}/>{a.name}</button>)}</div>
   <div className="office3d-project-shelf"><b>CONNECTED GITHUB PROJECTS · {projects.length}</b>{projects.length?projects.map(p=><a key={p.id} href={p.repository_url||undefined} target={p.repository_url?'_blank':undefined} rel="noreferrer" onClick={e=>{e.preventDefault();setSelectedProject(p.id);}} className={selectedProject===p.id?'selected':''}><i/><span>{p.name}</span><small>{p.status||'connected'}</small></a>):<small>No repositories connected. Add them in Projects first.</small>}</div>
  </section>
  <aside className="office3d-chat">
   <header><div><small>OFFICE FLOOR / #{current.id}</small><h3>{current.name}</h3></div><span className={busy?'working':'online'}>{busy?'WORKING':'READY'}</span></header>
   <div className="office3d-chat-log"><div className="office3d-message system"><b>WORLD STATUS</b><p>{projects.length} connected GitHub repositories are displayed in the project shelf. The miniature project wall shows up to 18 repository markers. Weather is fetched directly from Open-Meteo after location permission; no ANUBIS account storage is used for coordinates.</p></div>
    <div className="office3d-message agent"><b>{current.name}</b><p>{current.description}</p></div>
    {busy&&<div className="office3d-message system"><b>ANUBIS</b><p>Preparing the specialist request…</p></div>}
    {result&&<div className="office3d-message result"><b>{current.name} · COMPLETED</b><p>{result.slice(0,2200)}{result.length>2200?'…':''}</p></div>}
    {!result&&!busy&&<div className="office3d-message system"><b>ANUBIS</b><p>Select a specialist in the 3D office, describe the work, then assign the task. Results remain drafts until you approve any external action.</p></div>}
   </div>
   <div className="office3d-compose"><label>PROJECT CONTEXT</label><select value={selectedProject} onChange={e=>setSelectedProject(e.target.value)}><option value="">General office task</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><label>ASSIGN A TASK</label><textarea value={request} onChange={e=>setRequest(e.target.value)} placeholder={'What should '+current.name+' work on?'} rows={3}/><label>SOURCE MATERIAL</label><textarea className="source" value={source} onChange={e=>setSource(e.target.value)} placeholder="Paste notes, text or CSV data…" rows={3}/><button onClick={run} disabled={busy||(!request.trim()&&!source.trim())}>{busy?'WORKING…':'ASSIGN TASK  ↗'}</button><small>{note}</small></div>
  </aside>
 </div></div>;
}
