import { useEffect, useRef } from 'react';
import * as THREE from 'three';

export type OfficeAgentVisual = { id:string; name:string; role:string; description:string };
type Props = {
 agents: OfficeAgentVisual[];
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

export default function OfficeAgents3D({agents,selected,onSelect,busy,request,setRequest,source,setSource,run,note,result}:Props){
 const mount=useRef<HTMLDivElement>(null);
 const selectRef=useRef(selected);
 const onSelectRef=useRef(onSelect);
 useEffect(()=>{selectRef.current=selected;},[selected]);
 useEffect(()=>{onSelectRef.current=onSelect;},[onSelect]);

 useEffect(()=>{
  const host=mount.current;if(!host)return;
  const scene=new THREE.Scene();scene.background=new THREE.Color('#0a1422');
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
  const floorMat=mat('#c9b99f'), wallMat=mat('#d8e4e9'), trim=mat('#718b9c'), wood=mat('#bd9870'), dark=mat('#26384a'), screen= new THREE.MeshStandardMaterial({color:'#173b59',emissive:'#126ba0',emissiveIntensity:.65,roughness:.3}), glass=new THREE.MeshStandardMaterial({color:'#91d7f4',transparent:true,opacity:.36,roughness:.18,metalness:.15});
  const addBox=(w:number,h:number,d:number,material:THREE.Material,x:number,y:number,z:number,parent:THREE.Object3D=scene)=>{const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;};
  // Raised room platform and tiled floor.
  addBox(12.5,.34,8.7,mat('#35495b'),0,-.32,0);
  addBox(12.15,.12,8.35,floorMat,0,-.08,0);
  const grout=mat('#b1a48f');for(let x=-5.5;x<=5.5;x+=1.5)addBox(.018,.008,8.1,grout,x,-.014,0);
  for(let z=-3.7;z<=3.7;z+=1.35)addBox(12,.008,.018,grout,0,-.013,z);
  // Two walls, with broad glass windows and architectural frames.
  addBox(12.2,3.2,.18,wallMat,0,1.52,-4.08);
  addBox(.18,3.2,8.25,wallMat,-6.08,1.52,0);
  for(let x=-4.9;x<=4.91;x+=2.45){addBox(2.18,1.95,.035,glass,x,1.85,-3.96);addBox(.075,2.1,.08,trim,x-1.13,1.85,-3.91);addBox(.075,2.1,.08,trim,x+1.13,1.85,-3.91);addBox(2.3,.07,.08,trim,x,2.9,-3.91);addBox(2.3,.07,.08,trim,x, .82,-3.91);}
  addBox(.07,2.1,7.8,trim,-5.94,1.85,0);
  // Wall mounted notice board and display.
  addBox(1.8,1.1,.12,mat('#607b8b'),4.25,1.95,-3.92);
  addBox(1.65,.94,.035,mat('#f3eee0'),4.25,1.95,-3.83);
  for(let i=0;i<5;i++)addBox(.22,.025,.025,mat(['#ed9a5c','#5cadd5','#7bbf9b','#d27f82','#b49bd8'][i]),3.72+(i%3)*.42,2.18-Math.floor(i/3)*.28,-3.79);
  // Five workstation islands and chairs.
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
  // Indoor plant at the corner.
  const pot=mat('#b47f5d');addBox(.42,.42,.42,pot,5.25,.2,3.2);
  const stem=mat('#477d61');for(let i=0;i<7;i++){const leaf=new THREE.Mesh(new THREE.ConeGeometry(.18,.9,5),stem);leaf.position.set(5.25+Math.sin(i*2.4)*.3,.85+(i%3)*.12,3.2+Math.cos(i*2.4)*.3);leaf.rotation.z=Math.sin(i*2.4)*.6;leaf.castShadow=true;scene.add(leaf);}
  // Low display counter and floor lights.
  addBox(1.1,.72,.5,mat('#d5dce0'),-5.15,.35,3.2);addBox(.86,.06,.035,screen,-5.15,.72,2.93);
  const raycaster=new THREE.Raycaster(),pointer=new THREE.Vector2();let hovered:string|null=null;
  const onMove=(e:PointerEvent)=>{const r=renderer.domElement.getBoundingClientRect();pointer.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);raycaster.setFromCamera(pointer,camera);const hit=raycaster.intersectObjects(clickable,false)[0];hovered=hit?.object.userData.agentId||null;renderer.domElement.style.cursor=hovered?'pointer':'grab';};
  const onClick=()=>{if(hovered)onSelectRef.current(hovered);};
  renderer.domElement.addEventListener('pointermove',onMove);renderer.domElement.addEventListener('click',onClick);
  let frame=0,raf=0;const animate=()=>{raf=requestAnimationFrame(animate);frame+=.008;agentGroups.forEach(g=>{const h=g.userData.halo as THREE.Mesh;const active=g.userData.agentId===selectRef.current;const haloMaterial=Array.isArray(h.material)?h.material[0]:h.material;if(haloMaterial instanceof THREE.MeshBasicMaterial)haloMaterial.opacity=active?.8:.0;h.scale.setScalar(active?1+Math.sin(frame*2)*.08:1);g.position.y=Math.sin(frame+iSeed(g.userData.agentId)*.3)*.012;});renderer.render(scene,camera);};
  function iSeed(id:string){return Math.max(0,agents.findIndex(a=>a.id===id));}
  animate();
  const resize=()=>{const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight),aspect=w/h;const halfWidth=8.0,halfHeight=halfWidth/Math.max(.55,aspect);camera.left=-halfWidth;camera.right=halfWidth;camera.top=halfHeight;camera.bottom=-halfHeight;camera.updateProjectionMatrix();renderer.setSize(w,h);};
  const observer=new ResizeObserver(resize);observer.observe(host);resize();
  return ()=>{cancelAnimationFrame(raf);observer.disconnect();renderer.domElement.removeEventListener('pointermove',onMove);renderer.domElement.removeEventListener('click',onClick);renderer.dispose();scene.traverse(o=>{const m=o as THREE.Mesh;if(m.geometry)m.geometry.dispose();if(m.material){const materials=Array.isArray(m.material)?m.material:[m.material];materials.forEach(x=>x.dispose());}});if(renderer.domElement.parentNode===host)host.removeChild(renderer.domElement);};
 },[]);
 const current=agents.find(a=>a.id===selected)||agents[0];
 return <div className="office3d-layout">
  <section className="office3d-scene-panel">
   <div className="office3d-topline"><span>ANUBIS · OFFICE FLOOR</span><b><i/> LIVE WORKSPACE</b></div>
   <div className="office3d-canvas" ref={mount}/>
   <div className="office3d-floor-label">SPECIALIST TEAM · 05 ACTIVE ROLES</div>
   <div className="office3d-agent-strip">{agents.map((a,i)=><button key={a.id} className={selected===a.id?'active':''} onClick={()=>onSelect(a.id)}><span style={{background:['#e0a45e','#64a9db','#70c69a','#ba91df','#e58b8b'][i]}}/>{a.name}</button>)}</div>
  </section>
  <aside className="office3d-chat">
   <header><div><small>OFFICE FLOOR / #{current.id}</small><h3>{current.name}</h3></div><span className={busy?'working':'online'}>{busy?'WORKING':'READY'}</span></header>
   <div className="office3d-chat-log">
    <div className="office3d-message agent"><b>{current.name}</b><p>{current.description}</p></div>
    {busy&&<div className="office3d-message system"><b>ANUBIS</b><p>Preparing the specialist request…</p></div>}
    {result&&<div className="office3d-message result"><b>{current.name} · COMPLETED</b><p>{result.slice(0,2200)}{result.length>2200?'…':''}</p></div>}
    {!result&&!busy&&<div className="office3d-message system"><b>ANUBIS</b><p>Select a specialist in the 3D office, describe the work, then assign the task. Results remain drafts until you approve any external action.</p></div>}
   </div>
   <div className="office3d-compose"><label>ASSIGN A TASK</label><textarea value={request} onChange={e=>setRequest(e.target.value)} placeholder={'What should '+current.name+' work on?'} rows={3}/><label>SOURCE MATERIAL</label><textarea className="source" value={source} onChange={e=>setSource(e.target.value)} placeholder="Paste notes, text or CSV data…" rows={3}/><button onClick={run} disabled={busy||(!request.trim()&&!source.trim())}>{busy?'WORKING…':'ASSIGN TASK  ↗'}</button><small>{note}</small></div>
  </aside>
 </div>;
}
