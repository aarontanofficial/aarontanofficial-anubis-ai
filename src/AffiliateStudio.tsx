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

function downloadKit(item:AffiliateDraft){
 const payload={product:item.product_title,product_url:item.product_url,affiliate_url:item.affiliate_url,price:item.price_text,images:item.image_urls,script:item.script,caption:item.caption,disclosure:'Affiliate link: I may earn a commission from qualifying purchases.',status:item.status};
 const url=URL.createObjectURL(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}));
 const anchor=document.createElement('a');anchor.href=url;anchor.download=(item.product_title||'affiliate-content').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-content-kit.json';anchor.click();URL.revokeObjectURL(url);
}

export default function AffiliateStudio(){
 const [items,setItems]=useState<AffiliateDraft[]>([]);
 const [title,setTitle]=useState(starterTitle);
 const [productUrl,setProductUrl]=useState(starterLink);
 const [affiliateUrl,setAffiliateUrl]=useState(starterLink);
 const [price,setPrice]=useState('');
 const [images,setImages]=useState('');
 const [notes,setNotes]=useState('');
 const [busy,setBusy]=useState(false);
 const [generating,setGenerating]=useState<string|null>(null);
 const [note,setNote]=useState('Add a product listing to start your affiliate content queue.');
 const [filter,setFilter]=useState<'all'|'draft'|'approved'>('all');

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
  const prompt=[
   'Create a truthful Shopee affiliate short-video content package for the product below.',
   'Return exactly these headings: HOOK, VOICEOVER, SCENES, CAPTION, HASHTAGS, ACCURACY_NOTES.',
   'Make a 20-second vertical 9:16 video storyboard with 4–5 scenes. SCENES must give visual direction, on-screen text and approximate seconds.',
   'Do not invent specifications, material, fit, quality, ratings, stock, shipping promises or customer experiences. If a detail is not supplied, omit it or say to verify it on the live listing.',
   'If price is supplied, state that it can change and variants may differ. Include a clear affiliate disclosure in the caption.',
   'Product: '+item.product_title,
   'Product listing: '+item.product_url,
   'Affiliate URL: '+item.affiliate_url,
   'Displayed price supplied by operator: '+(item.price_text||'Not supplied; do not invent'),
   'Operator notes: '+(item.product_notes||'None'),
   'Product image URLs supplied: '+(item.image_urls||[]).join(', '),
   'Keep it compelling, natural, concise, and suitable for TikTok, Facebook Reels and YouTube Shorts.'
  ].join('\n');
  try{
   const {data,error}=await supabase.functions.invoke('anubis-agent',{body:{message:prompt}});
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
  <div className="affiliate-intro"><div><span className="eyebrow">ANUBIS · CREATOR WORKSPACE</span><h2>Affiliate <em>studio.</em></h2><p>Turn product listings into reviewed short-video content packages. Groq writes the creative; your publishing approval stays in your hands.</p></div><div className="affiliate-target"><b>7</b><span>DAILY TARGET</span><small>Capacity target · not yet benchmarked</small></div></div>
  <div className="affiliate-stats"><div><small>PRODUCTS IN QUEUE</small><b>{items.length}</b></div><div><small>NEED REVIEW</small><b>{items.filter(x=>x.status==='draft').length}</b></div><div><small>APPROVED</small><b>{items.filter(x=>x.status==='approved').length}</b></div><div><small>RENDER ENGINE</small><b>Next phase</b></div></div>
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
      <div className="affiliate-item-actions"><button className="affiliate-generate" onClick={()=>void generate(item)} disabled={!!generating}>{generating===item.id?<LoaderCircle size={14} className="affiliate-spin"/>:<Sparkles size={14}/>} {item.script?'Regenerate with Groq':'Generate with Groq'}</button>{item.script&&<button className="affiliate-export" onClick={()=>downloadKit(item)}><ArrowDownToLine size={14}/> Export kit</button>}{item.status!=='approved'&&item.script&&<button className="affiliate-approve" onClick={()=>void setStatus(item,'approved')}><Check size={14}/> Approve</button>}</div>
    </article>):<div className="affiliate-empty-state"><Clapperboard size={30}/><b>Your production queue is ready.</b><span>Add a Shopee product on the left, then let Groq write its first video package.</span></div>}
   </div>
  </div>
  <div className="affiliate-footer-note">{note}</div>
  <div className="affiliate-roadmap"><b>Production stages</b><span className="done">01 · Product intake</span><span className="done">02 · Groq script + caption</span><span className="done">03 · Review + approval</span><span>04 · HyperFrames / FFmpeg MP4 renderer</span><span>05 · iPhone review + manual publishing</span></div>
 </section>;
}
