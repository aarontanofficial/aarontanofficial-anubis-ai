import { useEffect, useRef } from 'react';
import * as THREE from 'three';

export type OfficeAgentVisual = { id:string; name:string; role:string; description:string };
export type OfficeProjectVisual = { id:string; name:string; description?:string|null; repository_url?:string|null; status:string; source_type:string };
type WeatherVisual = { label:string; temperature:number|null; code:number|null; location:string; loading:boolean; refresh:()=>void };
const TOWN_PALETTE=['#d6a06b','#7baecb','#83b996','#b49ad0','#d58c87'];
type Props = {
 agents: OfficeAgentVisual[]; projects: OfficeProjectVisual[]; weather: WeatherVisual;
 selectedProject:string; setSelectedProject:(id:string)=>void; selected:string; onSelect:(id:any)=>void;
 busy:boolean; request:string; setRequest:(value:string)=>void; source:string; setSource:(value:string)=>void;
 run:()=>void; note:string; result:string;
};

export default function OfficeAgents3D({agents,projects,weather,selected,selectedProject,setSelectedProject,onSelect,busy,request,setRequest,source,setSource,run,note,result}:Props){
 const mount=useRef<HTMLDivElement>(null), selectedRef=useRef(selected), onSelectRef=useRef(onSelect);
 useEffect(()=>{selectedRef.current=selected;},[selected]);
 useEffect(()=>{onSelectRef.current=onSelect;},[onSelect]);
 useEffect(()=>{
  const host=mount.current;if(!host)return;
  const scene=new THREE.Scene();
  const hour=new Date().getHours(),night=hour<6||hour>=19;
  scene.background=new THREE.Color(night?'#253b54':'#b9d8e5');
  scene.fog=new THREE.Fog(night?'#253b54':'#b9d8e5',19,34);
  const camera=new THREE.OrthographicCamera(-9,9,6.2,-6.2,.1,100);
  camera.position.set(11,13,15);camera.lookAt(0,1,0);
  const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.25));
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.setSize(host.clientWidth,host.clientHeight);host.appendChild(renderer.domElement);
  scene.add(new THREE.HemisphereLight('#eaf6ff','#65766c',2.0));
  const sun=new THREE.DirectionalLight(night?'#b9d7ff':'#fff0d2',night?1.4:2.4);sun.position.set(-7,13,8);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);scene.add(sun);
  const fill=new THREE.PointLight('#8bd7ff',night?35:18,24);fill.position.set(5,7,2);scene.add(fill);
  const mat=(c:string,r=.8,m=0)=>new THREE.MeshStandardMaterial({color:c,roughness:r,metalness:m});
  const box=(parent:THREE.Object3D,w:number,h:number,d:number,c:string,x:number,y:number,z:number,material?:THREE.Material)=>{
   const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material||mat(c));mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
  };
  const ground=box(scene,28,.35,22,'#829879',0,-.3,0);ground.receiveShadow=true;
  // A little town square and roads connect every specialist building.
  box(scene,24,.035,3.0,'#59646a',0,-.105,.2);box(scene,3.0,.04,18,'#59646a',0,-.095,.2);
  for(let x=-10.5;x<=10.5;x+=2.1)box(scene,.9,.012,.055,'#f3d995',x,-.075,.2);
  for(let z=-7.5;z<=7.5;z+=2.1)box(scene,.055,.012,.9,'#f3d995',0,-.065,z);
  box(scene,24,.12,1.1,'#c9bda5',0,-.02,2.25);box(scene,24,.12,1.1,'#c9bda5',0,-.02,-1.85);
  // Park islands, trees and street lamps make the view read as an outdoor town.
  const tree=(x:number,z:number)=>{
   const g=new THREE.Group();g.position.set(x,0,z);scene.add(g);
   const trunk=mat('#79543b'),leaf=mat('#477d5a'),leaf2=mat('#65966a');
   const t=new THREE.Mesh(new THREE.CylinderGeometry(.11,.16,.9,7),trunk);t.position.y=.43;t.castShadow=true;g.add(t);
   for(let i=0;i<3;i++){const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(.48-i*.045,1),i%2?leaf:leaf2);crown.position.set((i-1)*.22,1.12+(i%2)*.18,0);crown.castShadow=true;g.add(crown);}
  };
  [[-8,-5],[-6,5],[7,-5],[8,5],[-9,1],[9,1]].forEach(([x,z])=>tree(x,z));
  for(const x of [-10,10]){const pole=box(scene,.07,2.5,.07,'#53606a',x,1.15,0);box(scene,.5,.1,.35,'#f5dca0',x,2.42,0, new THREE.MeshStandardMaterial({color:'#f7e4b5',emissive:'#e6b45d',emissiveIntensity:night?2:.25}));}
  const positions:[number,number][]=[[-5.3,-4.6],[0,-4.6],[5.3,-4.6],[-5.3,0],[0,0],[5.3,0],[-5.3,4.6],[0,4.6],[5.3,4.6]];
  const buildings:THREE.Group[]=[],workers:THREE.Group[]=[],desks:THREE.Group[]=[];
  const clickable:THREE.Object3D[]=[];
  const makeWorker=(parent:THREE.Object3D,i:number)=>{
   const worker=new THREE.Group();parent.add(worker);
   const suit=mat(TOWN_PALETTE[i%TOWN_PALETTE.length],.58),skin=mat('#e6b894'),hair=mat('#303943'),shoe=mat('#35414a');
   const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.2,.38,4,8),suit);torso.position.y=.8;torso.castShadow=true;worker.add(torso);
   const head=new THREE.Mesh(new THREE.SphereGeometry(.18,12,10),skin);head.position.y=1.32;head.castShadow=true;worker.add(head);
   const cap=new THREE.Mesh(new THREE.SphereGeometry(.185,12,8,0,Math.PI*2,0,Math.PI*.48),hair);cap.position.set(0,1.37,-.01);worker.add(cap);
   const armMat=suit;
   for(const side of [-1,1]){
    const arm=new THREE.Mesh(new THREE.CapsuleGeometry(.065,.32,3,6),armMat);arm.position.set(side*.25,.83,-.02);arm.rotation.z=side*.25;worker.add(arm);
    const foot=new THREE.Mesh(new THREE.BoxGeometry(.13,.12,.2),shoe);foot.position.set(side*.12,.08,.03);worker.add(foot);
   }
   worker.userData.agentId=agents[i]?.id;
   worker.traverse(o=>{if((o as THREE.Mesh).isMesh){o.userData.agentId=agents[i]?.id;clickable.push(o);}});
   return worker;
  };
  const makeSign=(parent:THREE.Object3D,label:string)=>{
   const canvas=document.createElement('canvas');canvas.width=512;canvas.height=128;const ctx=canvas.getContext('2d')!;
   ctx.fillStyle='#fff7e8';ctx.fillRect(0,0,512,128);ctx.fillStyle='#355568';ctx.font='bold 42px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label.toUpperCase().slice(0,22),256,64);
   const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;
   const sign=new THREE.Mesh(new THREE.PlaneGeometry(2.35,.58),new THREE.MeshBasicMaterial({map:tex}));sign.position.set(0,2.45,1.52);parent.add(sign);
  };
  agents.slice(0,9).forEach((agent,i)=>{
   const [x,z]=positions[i],building=new THREE.Group();building.position.set(x,0,z);scene.add(building);buildings.push(building);
   const wall=mat(['#e9d7bc','#d6e4e4','#e5d8c8','#ddd3e9','#efd5cc'][i],.88),roof=mat(['#a76552','#4f7481','#718b64','#796b91','#9a655e'][i],.7),trim=mat('#fff3df');
   // Open-front, cutaway architecture keeps the tiny people and desks visible from outside.
   box(building,3.5,.18,3.25,'#b8a68b',0,.08,0);
   box(building,3.5,2.9,.16,'#ffffff',0,1.52,-1.58,wall);
   box(building,.16,2.9,3.25,'#ffffff',-1.67,1.52,0,wall);
   box(building,.16,2.9,3.25,'#ffffff',1.67,1.52,0,wall);
   box(building,3.7,.22,3.45,'#ffffff',0,3.02,0,roof);
   // front columns and broad windows on the side walls
   for(const sx of [-1.65,1.65])box(building,.16,2.85,.18,'#ffffff',sx,1.52,1.58,trim);
   box(building,1.15,1.45,.045,'#ffffff',-1.03,1.72,-1.48,new THREE.MeshStandardMaterial({color:'#9ed5e8',transparent:true,opacity:.55,roughness:.2}));
   box(building,1.15,1.45,.045,'#ffffff',1.03,1.72,-1.48,new THREE.MeshStandardMaterial({color:'#9ed5e8',transparent:true,opacity:.55,roughness:.2}));
   makeSign(building,agent.name);
   // Workstations are clearly visible through the open facade.
   const desk=new THREE.Group();desk.position.set(0,0,-.5);building.add(desk);desks.push(desk);
   box(desk,1.45,.12,.68,'#b98b61',0,.83,0);for(const dx of [-.6,.6])for(const dz of [-.25,.25])box(desk,.07,.78,.07,'#465461',dx,.4,dz);
   box(desk,.68,.42,.06,'#25384a',0,1.12,-.2);box(desk,.59,.32,.025,'#1e6b91',0,1.12,-.16,new THREE.MeshStandardMaterial({color:'#1c7097',emissive:'#155c7c',emissiveIntensity:.6}));
   box(desk,.58,.1,.58,'#657b8b',0,.48,1.05);box(desk,.58,.6,.1,'#657b8b',0,.78,1.3);
   const worker=makeWorker(building,i);worker.position.set(-.45,0,.65);workers.push(worker);
   // Interior lamp gives each room a lived-in glow after dark.
   const lamp=new THREE.PointLight('#ffe1a8',night?9:2.5,4);lamp.position.set(0,2.25,.5);building.add(lamp);
  });
  // Community square centrepiece.
  const fountain=new THREE.Group();fountain.position.set(0,0,8.3);scene.add(fountain);
  const water=mat('#76bdd0',.25,.25);const basin=new THREE.Mesh(new THREE.CylinderGeometry(.75,.82,.22,24),mat('#d7d1c4'));basin.position.y=.1;fountain.add(basin);
  const pool=new THREE.Mesh(new THREE.CylinderGeometry(.63,.63,.04,24),water);pool.position.y=.23;fountain.add(pool);
  const conversations:{pair:number[];until:number;bubble:THREE.Sprite|null;line:number;lastLine:number;tick:number}={pair:[0,1],until:0,bubble:null,line:0,lastLine:0,tick:0};
  const talkPairs:[number,number,string[]][]=[
   [0,1,['Good morning! How is the project going?','I found a few things worth checking.','Great catch. I will add that to the brief.']],
   [1,2,['Can you review these numbers?','I am checking the figures now.','I will send you the summary shortly.']],
   [2,3,['We have a team meeting soon.','I will prepare the notes and action list.','Perfect. Let us sync after lunch.']],
   [3,4,['The latest update is ready.','I will prepare a clear announcement.','Let us double-check the details.']],
   [4,0,['Anything urgent on the board?','Just two priorities for today.','I will keep an eye on them.']],
   [5,6,['The campaign brief is ready for review.','I am shaping the visual direction now.','Let us keep the brand consistent.']],
   [6,7,['The creative concept is ready for drafting.','I am preparing platform-specific content.','I will keep the copy aligned with the brief.']],
   [7,8,['The content plan is ready to measure.','I will define the reporting metrics.','We will review the results after launch.']],
   [8,0,['Marketing results are ready for review.','I will include the key findings in the brief.','Keep the recommendations measurable.']]
  ];
  const createBubble=(speaker:string,message:string)=>{
   const canvas=document.createElement('canvas');canvas.width=768;canvas.height=256;const ctx=canvas.getContext('2d')!;
   ctx.fillStyle='rgba(255,252,244,.98)';ctx.strokeStyle='#547a87';ctx.lineWidth=7;ctx.beginPath();ctx.roundRect(8,8,752,224,30);ctx.fill();ctx.stroke();
   ctx.fillStyle='#39836f';ctx.font='bold 30px system-ui';ctx.textAlign='left';ctx.fillText(speaker.toUpperCase(),36,58);
   ctx.fillStyle='#263d4b';ctx.font='bold 38px system-ui';const words=message.split(' ');let line='',y=116;
   for(const word of words){const test=line?line+' '+word:word;if(ctx.measureText(test).width>690){ctx.fillText(line,36,y);line=word;y+=48;}else line=test;}
   ctx.fillText(line,36,y);
   const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
   const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false,depthWrite:false}));
   sprite.scale.set(5.0,1.67,1);return sprite;
  };
  const clearBubble=()=>{if(conversations.bubble){scene.remove(conversations.bubble);const m=conversations.bubble.material as THREE.SpriteMaterial;m.map?.dispose();m.dispose();conversations.bubble=null;}};
  const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();let hovered:string|null=null;
  const onMove=(e:PointerEvent)=>{const r=renderer.domElement.getBoundingClientRect();pointer.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);raycaster.setFromCamera(pointer,camera);const hit=raycaster.intersectObjects(clickable,false)[0];hovered=hit?.object.userData.agentId||null;renderer.domElement.style.cursor=hovered?'pointer':'grab';};
  const onClick=()=>{if(hovered)onSelectRef.current(hovered);};
  renderer.domElement.addEventListener('pointermove',onMove);renderer.domElement.addEventListener('click',onClick);
  let frame=0,raf=0,lastAmbient=0;
  const animate=()=>{
   raf=requestAnimationFrame(animate);frame+=.012;const now=performance.now();
   if(now-lastAmbient>10500){lastAmbient=now;const next=talkPairs[conversations.tick%talkPairs.length];conversations.tick++;conversations.pair=[next[0],next[1]];conversations.until=now+7600;conversations.line=0;conversations.lastLine=now;clearBubble();conversations.bubble=createBubble(agents[next[0]]?.name||'Office team',next[2][0]);scene.add(conversations.bubble);}
   else if(now<conversations.until&&now-conversations.lastLine>2450){conversations.lastLine=now;const pair=talkPairs[(conversations.tick-1)%talkPairs.length];conversations.line=(conversations.line+1)%pair[2].length;clearBubble();conversations.bubble=createBubble(agents[conversations.pair[0]]?.name||'Office team',pair[2][conversations.line]);scene.add(conversations.bubble);}
   const active=now<conversations.until;
   workers.forEach((worker,i)=>{
    const [bx,bz]=positions[i],isPair=active&&(i===conversations.pair[0]||i===conversations.pair[1]);
    const target=isPair?{x:(i===conversations.pair[0]?-.75:.75),z:1.12}:{x:-.45,z:.65};
    worker.position.x+=(target.x-worker.position.x)*.055;worker.position.z+=(target.z-worker.position.z)*.055;
    worker.rotation.y=isPair?(i===conversations.pair[0]?-.55: .55):0;
    worker.position.y=Math.abs(Math.sin(frame*2+i))*.018;
   });
   if(conversations.bubble&&active){const a=workers[conversations.pair[0]],b=workers[conversations.pair[1]];const pa=new THREE.Vector3(),pb=new THREE.Vector3();a.getWorldPosition(pa);b.getWorldPosition(pb);conversations.bubble.position.set((pa.x+pb.x)/2,3.55,(pa.z+pb.z)/2);}
   else if(conversations.bubble)conversations.bubble.visible=false;
   fountain.rotation.y+=.002;
   renderer.render(scene,camera);
  };
  animate();
  const resize=()=>{const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight),aspect=w/h,halfHeight=Math.max(6.5,8.7/Math.max(.58,aspect)),halfWidth=halfHeight*aspect;camera.left=-halfWidth;camera.right=halfWidth;camera.top=halfHeight;camera.bottom=-halfHeight;camera.updateProjectionMatrix();renderer.setSize(w,h);};
  const observer=new ResizeObserver(resize);observer.observe(host);resize();
  const onVisibility=()=>{if(document.hidden)cancelAnimationFrame(raf);else animate();};document.addEventListener('visibilitychange',onVisibility);
  return ()=>{
   cancelAnimationFrame(raf);document.removeEventListener('visibilitychange',onVisibility);observer.disconnect();
   renderer.domElement.removeEventListener('pointermove',onMove);renderer.domElement.removeEventListener('click',onClick);
   renderer.dispose();scene.traverse(o=>{const m=o as THREE.Mesh;if(m.geometry)m.geometry.dispose();if(m.material){const ms=Array.isArray(m.material)?m.material:[m.material];ms.forEach(x=>{if(x instanceof THREE.SpriteMaterial)x.map?.dispose();x.dispose();});}});
   if(renderer.domElement.parentNode===host)host.removeChild(renderer.domElement);
  };
 },[projects,weather.code,agents]);
 const current=agents.find(a=>a.id===selected)||agents[0];
 return <div className="office3d-world">
  <div className="office3d-worldbar"><div><b>ANUBIS MINIATURE TOWN</b><span>{weather.location} · {weather.loading?'CHECKING WEATHER':weather.temperature!==null?weather.label+' · '+Math.round(weather.temperature)+'°C':'WEATHER UNAVAILABLE'}</span></div><div className="office3d-worldbar-actions"><span>{new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})}</span><button onClick={weather.refresh} disabled={weather.loading}>Refresh weather</button></div></div>
  <div className="office3d-layout"><section className="office3d-scene-panel">
   <div className="office3d-topline"><span>ANUBIS · TOWN VIEW</span><b><i/> LIVE WORKSPACE</b></div>
   <div className="office3d-canvas" ref={mount}/>
   <div className="office3d-floor-label">MINIATURE OFFICE TOWN · {projects.length} PROJECTS · {agents.length-1} SPECIALISTS · 1 MANAGER</div>
   <div className="office3d-agent-strip">{agents.map((a,i)=><button key={a.id} className={selected===a.id?'active':''} onClick={()=>onSelect(a.id)}><span style={{background:TOWN_PALETTE[i%TOWN_PALETTE.length]}}/>{a.name}</button>)}</div>
   <div className="office3d-project-shelf"><b>CONNECTED GITHUB PROJECTS · {projects.length}</b>{projects.length?projects.map(p=><a key={p.id} href={p.repository_url||undefined} target={p.repository_url?'_blank':undefined} rel="noreferrer" onClick={e=>{e.preventDefault();setSelectedProject(p.id);}} className={selectedProject===p.id?'selected':''}><i/><span>{p.name}</span><small>{p.status||'connected'}</small></a>):<small>No repositories connected. Add them in Projects first.</small>}</div>
  </section>
  <aside className="office3d-chat"><header><div><small>OFFICE TOWN / #{current.id}</small><h3>{current.name}</h3></div><span className={busy?'working':'online'}>{busy?'WORKING':'READY'}</span></header>
   <div className="office3d-chat-log"><div className="office3d-message system"><b>WORLD STATUS</b><p>{agents.length} specialist offices surround a shared town square. Characters meet in the open-front buildings; speech bubbles show the current exchange. {projects.length} connected GitHub repositories are available in the project shelf.</p></div>
    <div className="office3d-message agent"><b>{current.name}</b><p>{current.description}</p></div>
    {busy&&<div className="office3d-message system"><b>ANUBIS</b><p>Preparing the specialist request…</p></div>}
    {result&&<div className="office3d-message result"><b>{current.name} · COMPLETED</b><p>{result.slice(0,2200)}{result.length>2200?'…':''}</p></div>}
    {!result&&!busy&&<div className="office3d-message system"><b>ANUBIS</b><p>Select a specialist, describe the work, then assign the task. Results remain drafts until you approve any external action.</p></div>}
   </div>
   <div className="office3d-compose"><label>PROJECT CONTEXT</label><select value={selectedProject} onChange={e=>setSelectedProject(e.target.value)}><option value="">General office task</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select><label>ASSIGN A TASK</label><textarea value={request} onChange={e=>setRequest(e.target.value)} placeholder={'What should '+current.name+' work on?'} rows={3}/><label>SOURCE MATERIAL</label><textarea className="source" value={source} onChange={e=>setSource(e.target.value)} placeholder="Paste notes, text or CSV data…" rows={3}/><button onClick={run} disabled={busy||(!request.trim()&&!source.trim())}>{busy?'WORKING…':'ASSIGN TASK  ↗'}</button><small>{note}</small></div>
  </aside></div></div>;
}
