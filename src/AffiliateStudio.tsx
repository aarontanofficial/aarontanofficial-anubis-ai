import { useCallback, useEffect, useState } from 'react';
import { ArrowDownToLine, Check, Clapperboard, ExternalLink, Link2, LoaderCircle, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
import { supabase } from './lib/supabase';

type AffiliateDraft = {
 id:string; product_title:string; product_url:string; affiliate_url:string; price_text:string|null;
 image_urls:string[]; product_notes:string|null; script:string|null; caption:string|null;
 status:'draft'|'approved'|'rejected'; created_at:string;
};

const starterTitle='A.One Baggy Korean-Style Jeans';
const starterLink='https://s.shopee.ph/9V4AJ5Mp67';
const starterImage='https://down-ph.img.susercontent.com/file/ph-11134207-7ra0u-mc0jxuw5k1tnaa';

function downloadKit(item:AffiliateDraft){
 const payload={product:item.product_title,product_url:item.product_url,affiliate_url:item.affiliate_url,price:item.price_text,images:item.image_urls,script:item.script,caption:item.caption,disclosure:'Affiliate link: I may earn a commission from qualifying purchases.',status:item.status};
 const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
 const anchor=document.createElement('a');anchor.href=url;anchor.download=(item.product_title||'affiliate-content').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-content-kit.json';anchor.click();URL.revokeObjectURL(url);
}


async function renderAffiliateClip(item:AffiliateDraft):Promise<Blob>{
 if(typeof MediaRecorder==='undefined')throw new Error('This browser does not support local video recording. Open ANUBIS Desktop or a supported desktop browser.');
 const imageUrl=item.image_urls?.[0]||(item.product_title===starterTitle?starterImage:'');
 if(!imageUrl)throw new Error('Add at least one direct product image URL before rendering. ANUBIS will not substitute an unrelated product photo.');
 const photo=await new Promise<HTMLImageElement>((resolve,reject)=>{
  const image=new Image();image.crossOrigin='anonymous';image.onload=()=>resolve(image);image.onerror=()=>reject(new Error('The product image could not be loaded with export permission. Use a direct image URL whose host allows cross-origin access.'));image.src=imageUrl;
 });
 const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1920;
 const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Canvas video rendering is unavailable.');
 const stream=canvas.captureStream(30);
 const mimeTypes=['video/mp4;codecs=h264','video/mp4','video/webm;codecs=vp9','video/webm'];
 const mimeType=mimeTypes.find(type=>MediaRecorder.isTypeSupported(type));
 const recorder=mimeType?new MediaRecorder(stream,{mimeType,videoBitsPerSecond:6500000}):new MediaRecorder(stream);
 const chunks:BlobPart[]=[];
 const finished=new Promise<Blob>((resolve,reject)=>{
  recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
  recorder.onerror=()=>reject(new Error('The browser video recorder failed.'));
  recorder.onstop=()=>resolve(new Blob(chunks,{type:recorder.mimeType||'video/webm'}));
 });
 const scenes=[
  {headline:'NEED A CLEANER FIT?',sub:'A fresh look starts with the right pair.'},
  {headline:item.product_title.toUpperCase(),sub:'Take a closer look at this Shopee find.'},
  {headline:'CHECK THE OPTIONS',sub:'See available variants and details on the listing.'},
  {headline:'YOUR NEXT FIT?',sub:'Tap the link and check it out on Shopee.'}
 ];
 const draw=(index:number,progress:number)=>{
  const w=canvas.width,h=canvas.height;
  const bg=ctx.createLinearGradient(0,0,w,h);bg.addColorStop(0,'#07111f');bg.addColorStop(1,'#132e38');ctx.fillStyle=bg;ctx.fillRect(0,0,w,h);
  const scale=Math.max(w/photo.width,h/photo.height);const iw=photo.width*scale,ih=photo.height*scale;
  const zoom=1.02+progress*0.045;const dw=iw*zoom,dh=ih*zoom;
  ctx.save();ctx.globalAlpha=0.92;ctx.drawImage(photo,(w-dw)/2,(h-dh)/2,dw,dh);ctx.restore();
  const shade=ctx.createLinearGradient(0,h*0.28,0,h);shade.addColorStop(0,'rgba(3,8,15,0.08)');shade.addColorStop(0.48,'rgba(3,8,15,0.48)');shade.addColorStop(1,'rgba(3,8,15,0.96)');ctx.fillStyle=shade;ctx.fillRect(0,0,w,h);
  ctx.fillStyle='#9fd6d0';ctx.font='700 30px Arial';ctx.fillText('ANUBIS FINDS  /  SHOPEE AFFILIATE',72,112);
  ctx.fillStyle='#ffffff';ctx.font='900 76px Arial';ctx.textBaseline='top';
  const words=scenes[index].headline.split(' ');let line='',y=1230;for(const word of words){const test=line?line+' '+word:word;if(ctx.measureText(test).width>930){ctx.fillText(line,72,y);line=word;y+=94;}else line=test;}if(line)ctx.fillText(line,72,y);
  ctx.fillStyle='#e4efee';ctx.font='400 38px Arial';ctx.fillText(scenes[index].sub.slice(0,48),72,y+112);
  ctx.fillStyle='#ffffff';ctx.globalAlpha=0.8;ctx.font='600 27px Arial';ctx.fillText('Check the live listing for current price and variants.',72,1760);ctx.globalAlpha=1;
  ctx.fillStyle='#a8ded6';ctx.fillRect(72,1830,936,5);ctx.fillStyle='rgba(255,255,255,.45)';ctx.fillRect(72,1830,936*((index+progress)/4),5);
  ctx.fillStyle='#ffffff';ctx.font='600 24px Arial';ctx.fillText('Affiliate link · I may earn from qualifying purchases.',72,1880);
 };
 recorder.start(1000);
 const started=performance.now();
 await new Promise<void>((resolve,reject)=>{
  const frame=(now:number)=>{const elapsed=now-started;const scene=Math.min(3,Math.floor(elapsed/5000));draw(scene,(elapsed%5000)/5000);if(elapsed>=20000){resolve();return;}requestAnimationFrame(frame);};
  requestAnimationFrame(frame);
 });
 recorder.stop();
 const blob=await finished;stream.getTracks().forEach(track=>track.stop());
 if(blob.size<10000)throw new Error('The rendered video was unexpectedly small. Try again in a desktop browser.');
 return blob;
}

export default function AffiliateStudio(){
 const [items,setItems]=useState<AffiliateDraft[]>([]);
 const [title,setTitle]=useState(starterTitle);
 const [productUrl,setProductUrl]=useState(starterLink);
 const [affiliateUrl,setAffiliateUrl]=useState(starterLink);
 const [price,setPrice]=useState('');
 const [images,setImages]=useState(starterImage);
 const [notes,setNotes]=useState('');
 const [busy,setBusy]=useState(false);
 const [generating,setGenerating]=useState<string|null>(null);
 const [note,setNote]=useState('Add a product listing to start your affiliate content queue.');
 const [filter,setFilter]=useState<'all'|'draft'|'approved'>('all');
 const [rendering,setRendering]=useState<string|null>(null);
 const [videos,setVideos]=useState<Record<string,{url:string;type:string;name:string}>>({});

 const load=useCallback(async()=>{
  if(!supabase)return;
  const {data,error}=await supabase.from('affiliate_content').select('*').order('created_at',{ascending:false}).limit(50);
  if(error){setNote(error.message);return;}
  setItems((data||[]) as AffiliateDraft[]);
 },[]);
 useEffect(()=>{void load();},[load]);

 const addProduct=async()=>{
  if(!supabase||!title.trim()||!productUrl.trim()||!affiliateUrl.trim())return;
  setBusy(true);setNote('');
  const imageUrls=images.split(/\n|,/).map(v=>v.trim()).filter(v=>/^https:\/\//i.test(v)).slice(0,8);
  const {data,error}=await supabase.from('affiliate_content').insert({product_title:title.trim(),product_url:productUrl.trim(),affiliate_url:affiliateUrl.trim(),price_text:price.trim()||null,image_urls:imageUrls,product_notes:notes.trim()||null}).select().single();
  if(error)setNote(error.message);else{setItems(current=>[data as AffiliateDraft,...current]);setTitle('');setProductUrl('');setAffiliateUrl('');setPrice('');setImages('');setNotes('');setNote('Product added. Generate its first content package.');}
  setBusy(false);
 };

 const generate=async(item:AffiliateDraft)=>{
  if(!supabase||generating)return;
  setGenerating(item.id);setNote('Groq is preparing a product-specific video script and caption…');
  try{
   const {data,error}=await supabase.functions.invoke('anubis-agent',{body:{action:'generate_affiliate_content',product:{title:item.product_title,product_url:item.product_url,affiliate_url:item.affiliate_url,price_text:item.price_text,product_notes:item.product_notes,image_urls:item.image_urls?.length?item.image_urls:(item.product_title===starterTitle?[starterImage]:[])}}});
   if(error)throw error;if(data?.error)throw new Error(data.error);if(!data?.reply)throw new Error('Groq did not return a content package.');
   const reply=String(data.reply);
   const captionMatch=reply.match(/CAPTION\s*\n([\s\S]*?)(?=\n(?:HASHTAGS|ACCURACY_NOTES)\s*\n|$)/i);
   const caption=captionMatch?.[1]?.trim()||reply;
   const {data:updated,error:updateError}=await supabase.from('affiliate_content').update({script:reply,caption,status:'draft'}).eq('id',item.id).select().single();
   if(updateError)throw updateError;
   setItems(current=>current.map(row=>row.id===item.id?updated as AffiliateDraft:row));
   setNote('Content package generated with Groq. Review it before approval.');
  }catch(e){setNote(e instanceof Error?e.message:'Could not generate the content package.');}
  finally{setGenerating(null);}
 };

 const renderVideo=async(item:AffiliateDraft)=>{
  if(rendering)return;setRendering(item.id);setNote('Rendering a 20-second vertical video locally in this browser…');
  try{
   const blob=await renderAffiliateClip(item);const url=URL.createObjectURL(blob);const ext=blob.type.includes('mp4')?'mp4':'webm';
   const name=(item.product_title||'affiliate-video').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-20s.'+ext;
   setVideos(current=>{if(current[item.id])URL.revokeObjectURL(current[item.id].url);return {...current,[item.id]:{url,type:blob.type,name}};});
   setNote('Video rendered locally. Preview it below and save the file when ready.');
  }catch(e){setNote(e instanceof Error?e.message:'Video rendering failed.');}
  finally{setRendering(null);}
 };
 const setStatus=async(item:AffiliateDraft,status:'approved'|'rejected')=>{
  if(!supabase)return;
  const {data,error}=await supabase.from('affiliate_content').update({status}).eq('id',item.id).select().single();
  if(error){setNote(error.message);return;}
  setItems(current=>current.map(row=>row.id===item.id?data as AffiliateDraft:row));
  setNote(status==='approved'?'Approved for manual publishing. ANUBIS has not published anything.':'Draft returned for revision.');
 };
 const remove=async(item:AffiliateDraft)=>{
  if(!supabase||!window.confirm('Delete this affiliate draft?'))return;
  const {error}=await supabase.from('affiliate_content').delete().eq('id',item.id);
  if(error){setNote(error.message);return;}
  setItems(current=>current.filter(row=>row.id!==item.id));
 };

 const visible=items.filter(item=>filter==='all'||item.status===filter);
 return <section className="affiliate-page">
  <div className="affiliate-intro"><div><span className="eyebrow">ANUBIS · CREATOR WORKSPACE</span><h2>Affiliate <em>studio.</em></h2><p>Groq writes the creative; this device renders a vertical product clip. You review and publish manually.</p></div><div className="affiliate-target"><b>7</b><span>DAILY TARGET</span><small>Capacity target · not yet benchmarked</small></div></div>
  <div className="affiliate-stats"><div><small>PRODUCTS IN QUEUE</small><b>{items.length}</b></div><div><small>NEED REVIEW</small><b>{items.filter(x=>x.status==='draft').length}</b></div><div><small>APPROVED</small><b>{items.filter(x=>x.status==='approved').length}</b></div><div><small>RENDER ENGINE</small><b>Local render</b></div></div>
  <div className="affiliate-grid">
   <div className="card affiliate-form-card"><div className="cardhead"><b><Plus size={15}/> ADD PRODUCT</b><Link2 size={17}/></div>
    <label>Product title<input className="compactinput" value={title} onChange={e=>setTitle(e.target.value)} placeholder="Product name"/></label>
    <label>Shopee product URL<input className="compactinput" value={productUrl} onChange={e=>setProductUrl(e.target.value)} placeholder="https://shopee.ph/..."/></label>
    <label>Your affiliate URL<input className="compactinput" value={affiliateUrl} onChange={e=>setAffiliateUrl(e.target.value)} placeholder="https://s.shopee.ph/..."/></label>
    <label>Verified price / range<input className="compactinput" value={price} onChange={e=>setPrice(e.target.value)} placeholder="Optional · e.g. ₱159–₱329"/></label>
    <label>Product image URLs<textarea className="compactinput affiliate-textarea" value={images} onChange={e=>setImages(e.target.value)} placeholder="Paste direct HTTPS image URLs, one per line"/></label>
    <label>Verified product details<textarea className="compactinput affiliate-textarea" value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Only details confirmed on the listing"/></label>
    <button className="wideaction affiliate-primary" onClick={()=>void addProduct()} disabled={busy||!title.trim()||!productUrl.trim()||!affiliateUrl.trim()}>{busy?<LoaderCircle size={15} className="affiliate-spin"/>:<Plus size={15}/>} {busy?'Saving product…':'Add to production queue'}</button>
    <small className="affiliate-note">No Shopee scraping. Add listing details and image links from sources you are allowed to use. Product facts and prices are not assumed.</small>
   </div>
   <div className="card affiliate-queue-card"><div className="cardhead"><b><Clapperboard size={15}/> PRODUCTION QUEUE</b><button className="textaction" onClick={()=>void load()}><RefreshCw size={13}/> Refresh</button></div>
    <div className="affiliate-filters">{(['all','draft','approved'] as const).map(value=><button key={value} className={filter===value?'selected':''} onClick={()=>setFilter(value)}>{value==='all'?'All':value==='draft'?'Needs review':'Approved'}</button>)}</div>
    {visible.length?visible.map(item=><article className="affiliate-item" key={item.id}>
      <div className="affiliate-item-top"><div><span className={'affiliate-status '+item.status}>{item.status==='approved'?'APPROVED':item.status==='rejected'?'REVISION':'DRAFT'}</span><h3>{item.product_title}</h3><small>{item.price_text||'Price not supplied'} · {new Date(item.created_at).toLocaleDateString()}</small></div><button className="affiliate-icon-button" onClick={()=>void remove(item)} title="Delete draft"><Trash2 size={15}/></button></div>
      <div className="affiliate-links"><a href={item.product_url} target="_blank" rel="noreferrer">Listing <ExternalLink size={12}/></a><a href={item.affiliate_url} target="_blank" rel="noreferrer">Affiliate link <ExternalLink size={12}/></a></div>
      {item.script?<details className="affiliate-script" open><summary>Video script and creative direction</summary><pre>{item.script}</pre>{item.caption&&<div className="affiliate-caption"><b>CAPTION</b><p>{item.caption}</p></div>}</details>:<p className="affiliate-empty">No script yet. Generate a product-specific creative package with Groq.</p>}
      {videos[item.id]&&<div className="affiliate-video-result"><video controls playsInline src={videos[item.id].url}/><a className="affiliate-export" href={videos[item.id].url} download={videos[item.id].name}><ArrowDownToLine size={14}/> Save {videos[item.id].name}</a><small>20-second silent MP4/WebM · rendered on this device</small></div>}
      <div className="affiliate-item-actions"><button className="affiliate-generate" onClick={()=>void generate(item)} disabled={!!generating}>{generating===item.id?<LoaderCircle size={14} className="affiliate-spin"/>:<Sparkles size={14}/>} {item.script?'Regenerate with Groq':'Generate with Groq'}</button>{item.script&&<button className="affiliate-export" onClick={()=>void renderVideo(item)} disabled={!!rendering}>{rendering===item.id?<LoaderCircle size={14} className="affiliate-spin"/>:<Clapperboard size={14}/>} {rendering===item.id?'Rendering…':'Render video'}</button>}{item.script&&<button className="affiliate-export" onClick={()=>downloadKit(item)}><ArrowDownToLine size={14}/> Export kit</button>}{item.status!=='approved'&&item.script&&<button className="affiliate-approve" onClick={()=>void setStatus(item,'approved')}><Check size={14}/> Approve</button>}</div>
    </article>):<div className="affiliate-empty-state"><Clapperboard size={30}/><b>Your production queue is ready.</b><span>Add a Shopee product on the left, then let Groq write its first video package.</span></div>}
   </div>
  </div>
  <div className="affiliate-footer-note">{note}</div>
  <div className="affiliate-roadmap"><b>Production stages</b><span className="done">01 · Product intake</span><span className="done">02 · Groq script + caption</span><span className="done">03 · Review + approval</span><span className="done">04 · Local 20s MP4/WebM renderer</span><span>05 · iPhone review + manual publishing</span></div>
 </section>;
}
