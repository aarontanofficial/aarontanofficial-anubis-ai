import { useEffect, useRef } from 'react';

type Point = { x:number; y:number; z:number };
type Results = { multiHandLandmarks?: Point[][] };
type HandsInstance = {
  setOptions(options:Record<string,unknown>):void;
  onResults(callback:(results:Results)=>void):void;
  send(input:{image:HTMLVideoElement}):Promise<void>;
  close():void;
};
declare global { interface Window { Hands?: new (options:{locateFile:(file:string)=>string})=>HandsInstance } }

const CDN='https://cdn.jsdelivr.net/npm/@mediapipe/hands';

function loadHands():Promise<void>{
  if(window.Hands)return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const existing=document.querySelector<HTMLScriptElement>('script[data-anubis-mediapipe-hands]');
    if(existing){existing.addEventListener('load',()=>resolve(),{once:true});existing.addEventListener('error',()=>reject(new Error('Hand tracking library could not load.')),{once:true});return;}
    const script=document.createElement('script');
    script.src=CDN+'/hands.js';script.async=true;script.crossOrigin='anonymous';script.dataset.anubisMediapipeHands='true';
    script.onload=()=>window.Hands?resolve():reject(new Error('Hand tracking library loaded without its runtime.'));
    script.onerror=()=>reject(new Error('Could not load the free hand-tracking runtime. Check your internet connection.'));
    document.head.appendChild(script);
  });
}

const bones:Array<[number,number]>=[
 [0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
 [9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]
];

export default function HandTrackingOverlay({videoRef,active,onGesture,onStatus}:{videoRef:{current:HTMLVideoElement|null};active:boolean;onGesture:(gesture:string)=>void;onStatus:(status:string)=>void}){
 const canvasRef=useRef<HTMLCanvasElement>(null);
 const gestureRef=useRef(onGesture);gestureRef.current=onGesture;
 const statusRef=useRef(onStatus);statusRef.current=onStatus;
 useEffect(()=>{
  if(!active)return;
  const video=videoRef.current;if(!video)return;
  let stopped=false,raf=0,sending=false,lastGestureAt=0,lastPinch=false,lastX:number|null=null,lastMoveAt=0;
  let hands:HandsInstance|null=null;
  const canvas=canvasRef.current;
  const ctx=canvas?.getContext('2d');
  const setStatus=(value:string)=>statusRef.current(value);
  const draw=(landmarks:Point[])=>{
   if(!canvas||!ctx)return;
   const w=canvas.clientWidth||640,h=canvas.clientHeight||360,dpr=Math.min(window.devicePixelRatio||1,1.5);
   if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
   ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
   const pts=landmarks.map(p=>({x:(1-p.x)*w,y:p.y*h}));
   ctx.save();ctx.lineCap='round';ctx.lineJoin='round';
   ctx.shadowBlur=13;ctx.shadowColor='#24dfff';ctx.strokeStyle='rgba(61,226,255,.9)';ctx.lineWidth=2.1;
   for(const [a,b] of bones){const p=pts[a],q=pts[b];ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);ctx.stroke();}
   for(let i=0;i<pts.length;i++){const p=pts[i],r=i===0||[4,8,12,16,20].includes(i)?4.2:2.6;ctx.beginPath();ctx.arc(p.x,p.y,r,0,Math.PI*2);ctx.fillStyle=i===4||i===8?'#fff2bd':'#8af5ff';ctx.fill();ctx.strokeStyle='#20cfff';ctx.lineWidth=1;ctx.stroke();}
   ctx.restore();
  };
  const clear=()=>{if(canvas&&ctx)ctx.clearRect(0,0,canvas.width,canvas.height);};
  const start=async()=>{
   try{
    setStatus('LOADING LOCAL HAND TRACKER');
    await loadHands();if(stopped||!window.Hands)return;
    hands=new window.Hands({locateFile:file=>CDN+'/'+file});
    hands.setOptions({maxNumHands:1,modelComplexity:1,minDetectionConfidence:.68,minTrackingConfidence:.62,selfieMode:false});
    hands.onResults(results=>{
     if(stopped)return;
     const hand=results.multiHandLandmarks?.[0];
     if(!hand){clear();lastPinch=false;lastX=null;setStatus('SHOW ONE HAND TO CAMERA');return;}
     draw(hand);setStatus('HAND LOCKED · LOCAL TRACKING');
     const thumb=hand[4],index=hand[8];
     const pinch=Math.hypot(thumb.x-index.x,thumb.y-index.y)<.052;
     const now=performance.now();
     if(pinch&&!lastPinch&&now-lastGestureAt>850){lastGestureAt=now;gestureRef.current('PINCH');}
     lastPinch=pinch;
     const wrist=hand[0].x;
     if(lastX!==null&&now-lastMoveAt>180&&Math.abs(wrist-lastX)>.16){
      lastMoveAt=now;lastGestureAt=now;gestureRef.current(wrist<lastX?'SWIPE LEFT':'SWIPE RIGHT');
     }
     lastX=wrist;
    });
    setStatus('SHOW ONE HAND TO CAMERA');
    const tick=async()=>{
     if(stopped)return;
     raf=requestAnimationFrame(()=>{void tick();});
     if(!sending&&video.readyState>=2&&video.videoWidth>0){sending=true;try{await hands?.send({image:video});}catch{setStatus('HAND TRACKING PAUSED · CHECK CAMERA');}finally{sending=false;}}
    };
    void tick();
   }catch(error){setStatus(error instanceof Error?error.message:'Hand tracking is unavailable.');}
  };
  void start();
  return()=>{stopped=true;if(raf)cancelAnimationFrame(raf);clear();if(hands){void hands.close();hands=null;}};
 },[active,videoRef]);
 return <canvas ref={canvasRef} className="anubis-hand-tracking-layer" aria-label="Local holographic hand tracking overlay"/>;
}
