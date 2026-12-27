import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, ArrowRight, AudioLines, CheckCircle2, Clapperboard, Clock3, Cloud, Film, FolderOpen, Gauge, Image as ImageIcon, Layers3, LockKeyhole, Monitor, Plus, RefreshCw, ShieldCheck, Sparkles, Video, WandSparkles, X } from 'lucide-react';
import { supabase } from './lib/supabase';
import './cinematic-studio.css';

type StudioProject = { id:string; title:string; description:string|null; mode:string; aspect_ratio:string; target_duration_seconds:number; status:string; created_at:string };
type StudioJob = { id:string; project_id:string; title:string; brief:string; mode:string; status:string; stage:string; progress:number; created_at:string; updated_at:string; metadata:Record<string,unknown> };
type StudioAsset = { id:string; project_id:string; job_id:string|null; name:string; asset_type:string; storage_path:string|null; created_at:string };
const roles = [
 ['Studio Director','Plans and coordinates the production.','compass'],
 ['Story & Script','Builds the hook, script and scene beats.','book'],
 ['Continuity Supervisor','Locks character, wardrobe and location details.','shield'],
 ['Shot Planner / DP','Defines framing, lens, lighting and camera motion.','camera'],
 ['Visual Artist','Creates and checks keyframes and visual assets.','image'],
 ['Motion Supervisor','Plans image-to-video and animation shots.','video'],
 ['Audio Producer','Handles voice, ambience, Foley and captions.','audio'],
 ['Editor','Assembles, grades and exports the master.','film'],
 ['QC Supervisor','Checks continuity, artifacts and technical quality.','check']
] as const;
const statusLabel = (s:string) => s.replaceAll('_',' ');
const dateLabel = (s:string) => new Date(s).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
export default function CinematicStudio(){
 const [projects,setProjects]=useState<StudioProject[]>([]);
 const [jobs,setJobs]=useState<StudioJob[]>([]);
 const [assets,setAssets]=useState<StudioAsset[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [note,setNote]=useState('');
 const [showNew,setShowNew]=useState(false);
 const [saving,setSaving]=useState(false);
 const [selected,setSelected]=useState<string|null>(null);
 const [title,setTitle]=useState('');
 const [brief,setBrief]=useState('');
 const [mode,setMode]=useState<'hybrid'|'code_first'|'open_weight'>('hybrid');
 const [aspect,setAspect]=useState('9:16');
 const [duration,setDuration]=useState('30');
 const [genre,setGenre]=useState('Cinematic realism');
 const [refreshing,setRefreshing]=useState(false);
 const [worker,setWorker]=useState<'not_connected'|'checking'>('not_connected');
 const current=useMemo(()=>jobs.find(j=>j.id===selected)||jobs[0]||null,[jobs,selected]);
 const load=useCallback(async()=>{
  if(!supabase){setError('ANUBIS database is not configured in this build.');setLoading(false);return;}
  setLoading(true);setError('');
  try{
   const {data:userData,error:userError}=await supabase.auth.getUser();
   if(userError)throw userError;
   if(!userData.user)throw new Error('Sign in to ANUBIS to open your private Cinematic Studio.');
   const [p,j,a]=await Promise.all([
    supabase.from('cinematic_projects').select('*').order('updated_at',{ascending:false}).limit(50),
    supabase.from('cinematic_jobs').select('*').order('created_at',{ascending:false}).limit(100),
    supabase.from('cinematic_assets').select('*').order('created_at',{ascending:false}).limit(100)
   ]);
   if(p.error)throw p.error;if(j.error)throw j.error;if(a.error)throw a.error;
   setProjects((p.data||[]) as StudioProject[]);setJobs((j.data||[]) as StudioJob[]);setAssets((a.data||[]) as StudioAsset[]);
   setNote('Private workspace connected · owner-scoped records');
  }catch(e:any){
   const message=String(e?.message||'Unable to load Cinematic Studio.');
   setError(message.includes('cinematic_projects')||message.includes('does not exist')?'Studio database is not installed yet. Apply the cinematic-studio migration from this branch, then refresh.':message);
  }finally{setLoading(false);setRefreshing(false);}
 },[]);
 useEffect(()=>{void load();},[load]);
 const createProject=async(e:React.FormEvent)=>{
  e.preventDefault();if(!supabase||!title.trim()||!brief.trim())return;
  setSaving(true);setError('');
  try{
   const {data:userData,error:userError}=await supabase.auth.getUser();if(userError)throw userError;if(!userData.user)throw new Error('Your ANUBIS session has expired. Sign in again.');
   const projectPayload={owner_id:userData.user.id,title:title.trim(),description:brief.trim(),mode,aspect_ratio:aspect,target_duration_seconds:Number(duration),status:'active'};
   const {data:project,error:projectError}=await supabase.from('cinematic_projects').insert(projectPayload).select('*').single();if(projectError)throw projectError;
   const {data:job,error:jobError}=await supabase.from('cinematic_jobs').insert({owner_id:userData.user.id,project_id:project.id,title:title.trim(),brief:brief.trim(),mode,status:'awaiting_brief_approval',stage:'Brief review',progress:0,metadata:{aspect_ratio:aspect,target_duration_seconds:Number(duration),genre,route_policy:'free_first_no_paid_fallback'}}).select('*').single();
   if(jobError)throw jobError;
   await supabase.from('cinematic_job_events').insert({owner_id:userData.user.id,project_id:project.id,job_id:job.id,event_type:'brief_submitted',details:{status:'awaiting_brief_approval',mode,aspect_ratio:aspect,target_duration_seconds:Number(duration)}});
   setTitle('');setBrief('');setShowNew(false);setSelected(job.id);setNote('Project created. Brief is waiting for your creative approval; no rendering has started.');
   await load();
  }catch(e:any){setError(e?.message||'Could not create the project.');}
  finally{setSaving(false);}
 };
 const approveBrief=async()=>{
  if(!supabase||!current)return;
  setSaving(true);setError('');
  try{
   const {data:userData}=await supabase.auth.getUser();if(!userData.user)throw new Error('Sign in again to approve this brief.');
   const {error:upError}=await supabase.from('cinematic_jobs').update({status:'planning',stage:'Ready for shot planning',updated_at:new Date().toISOString()}).eq('id',current.id).eq('status','awaiting_brief_approval');
   if(upError)throw upError;
   await supabase.from('cinematic_job_events').insert({owner_id:userData.user.id,project_id:current.project_id,job_id:current.id,event_type:'brief_approved',details:{approved_by:userData.user.id}});
   setNote('Creative brief approved. Shot planning is recorded as the next stage; agent execution is not connected yet.');
   await load();
  }catch(e:any){setError(e?.message||'Could not approve brief.');}finally{setSaving(false);}
 };
 const checkWorker=()=>{setWorker('checking');window.setTimeout(()=>setWorker('not_connected'),700);};
 const signedAssets=async()=>{if(!supabase)return;const client=supabase;const paths=assets.filter(a=>a.storage_path).slice(0,6);const out=await Promise.all(paths.map(async a=>{const {data}=await client.storage.from('cinematic-assets').createSignedUrl(a.storage_path!,300);return {id:a.id,url:data?.signedUrl};}));return out;};
 const [assetUrls,setAssetUrls]=useState<Record<string,string>>({});
 useEffect(()=>{let alive=true;void signedAssets().then(rows=>{if(!alive||!rows)return;setAssetUrls(Object.fromEntries(rows.filter(x=>x.url).map(x=>[x.id,x.url!])));});return()=>{alive=false;};},[assets]);
 return <section className="cinema-page">
  <div className="cinema-hero">
   <div><span className="cinema-eyebrow"><span/> ANUBIS · PRODUCTION DEPARTMENT</span><h2>Cinematic <em>Studio</em></h2><p>One private workspace for story development, visual production, sound, editing and quality control.</p></div>
   <button className="cinema-primary" onClick={()=>setShowNew(true)}><Plus size={16}/> New production</button>
  </div>
  <div className="cinema-status-strip">
   <div><span className="cinema-status-dot good"/><b>Private workspace</b><small>{note||'Account-scoped production records'}</small></div>
   <div><span className="cinema-status-dot warn"/><b>Render worker</b><small>{worker==='checking'?'Checking local connection…':'Not connected · no jobs will render yet'}</small><button onClick={checkWorker} disabled={worker==='checking'}><RefreshCw size={12}/> Check</button></div>
   <div><span className="cinema-status-dot neutral"/><b>Spend policy</b><small>Free-first · paid routes disabled</small></div>
  </div>
  {error&&<div className="cinema-alert"><LockKeyhole size={17}/><span>{error}</span><button onClick={()=>void load()}><RefreshCw size={14}/> Retry</button></div>}
  <div className="cinema-metrics">
   <div className="cinema-metric"><span>PROJECTS</span><b>{projects.length}</b><small>Private productions</small></div>
   <div className="cinema-metric"><span>ACTIVE JOBS</span><b>{jobs.filter(j=>!['completed','cancelled','failed'].includes(j.status)).length}</b><small>Including approval stages</small></div>
   <div className="cinema-metric"><span>ASSETS</span><b>{assets.length}</b><small>Saved production files</small></div>
   <div className="cinema-metric"><span>AGENT ROLES</span><b>09</b><small>Orchestration roles defined</small></div>
  </div>
  <div className="cinema-main-grid">
   <div className="cinema-column">
    <div className="cinema-section-head"><div><span className="cinema-eyebrow">WORKSPACE</span><h3>Production projects</h3></div><button onClick={()=>{setRefreshing(true);void load();}} disabled={loading||refreshing}><RefreshCw size={14}/> Refresh</button></div>
    <div className="cinema-project-list">
     {loading?<div className="cinema-empty"><Activity className="cinema-spin"/><b>Loading your studio</b><small>Checking private projects and production jobs…</small></div>:projects.length?projects.map(p=>{const projectJobs=jobs.filter(j=>j.project_id===p.id);const activeJob=projectJobs[0];return <button className={'cinema-project-card '+(activeJob&&selected===activeJob.id?'selected':'')} key={p.id} onClick={()=>activeJob&&setSelected(activeJob.id)}><span className="cinema-project-icon"><Film size={19}/></span><span className="cinema-project-info"><b>{p.title}</b><small>{p.mode.replaceAll('_',' ')} · {p.aspect_ratio} · {p.target_duration_seconds}s</small><i>{activeJob?statusLabel(activeJob.status):'Project created'}</i></span><ArrowRight size={16}/></button>; }):<div className="cinema-empty"><Clapperboard size={30}/><b>Your production floor is ready.</b><small>Create your first project brief. ANUBIS will save it privately and wait for your approval before planning.</small><button onClick={()=>setShowNew(true)}><Plus size={15}/> Create first production</button></div>}
    </div>
    <div className="cinema-section-head cinema-agent-head"><div><span className="cinema-eyebrow">COORDINATED CREW</span><h3>Production agents</h3></div><span className="cinema-muted-tag">9 roles · standby</span></div>
    <div className="cinema-agent-grid">{roles.map((r,i)=><div className="cinema-agent" key={r[0]}><span className="cinema-agent-number">0{i+1}</span><b>{r[0]}</b><small>{r[1]}</small><i>STANDBY</i></div>)}</div>
   </div>
   <aside className="cinema-side-column">
    <div className="cinema-panel-card">
     <div className="cinema-section-head"><div><span className="cinema-eyebrow">CURRENT PRODUCTION</span><h3>{current?.title||'No active production'}</h3></div><Video size={18}/></div>
     {current?<><p className="cinema-brief-preview">{current.brief}</p><div className="cinema-job-progress"><div><span>{current.stage}</span><b>{current.progress}%</b></div><div className="cinema-progress-track"><i style={{width:current.progress+'%'}}/></div><small>Status: {statusLabel(current.status)} · {dateLabel(current.created_at)}</small></div>{current.status==='awaiting_brief_approval'&&<div className="cinema-approval"><ShieldCheck size={17}/><div><b>Creative approval required</b><small>Review the brief before shot planning. This does not start rendering.</small></div><button onClick={()=>void approveBrief()} disabled={saving}>{saving?'Saving…':'Approve brief'}</button></div>}</>:<div className="cinema-empty compact"><Film size={24}/><small>Choose a project or create a new production to see its stage and approvals.</small></div>}
    </div>
    <div className="cinema-panel-card">
     <div className="cinema-section-head"><div><span className="cinema-eyebrow">COMPUTE & ROUTES</span><h3>Production readiness</h3></div><Gauge size={18}/></div>
     <div className="cinema-readiness-row"><span><Monitor size={15}/> Local GPU worker</span><b className="muted">Not paired</b></div>
     <div className="cinema-readiness-row"><span><Cloud size={15}/> Cloud GPU</span><b className="muted">Disabled</b></div>
     <div className="cinema-readiness-row"><span><WandSparkles size={15}/> ComfyUI</span><b className="muted">Not connected</b></div>
     <div className="cinema-readiness-row"><span><ImageIcon size={15}/> Image / video models</span><b className="muted">Not verified</b></div>
     <p className="cinema-footnote">No GPU runtime, model download or paid service starts from this screen. Worker pairing and model preflight are the next integration phase.</p>
    </div>
    <div className="cinema-panel-card">
     <div className="cinema-section-head"><div><span className="cinema-eyebrow">ASSET LIBRARY</span><h3>Recent outputs</h3></div><FolderOpen size={18}/></div>
     {assets.length?assets.slice(0,6).map(a=><div className="cinema-asset-row" key={a.id}><span><Layers3 size={15}/></span><div><b>{a.name}</b><small>{a.asset_type} · {dateLabel(a.created_at)}</small></div>{assetUrls[a.id]?<a href={assetUrls[a.id]} target="_blank" rel="noreferrer">Preview</a>:<small>Private</small>}</div>):<p className="cinema-footnote">No generated assets yet. Approved production jobs will add keyframes, clips, audio and final exports here.</p>}
    </div>
   </aside>
  </div>
  {showNew&&<div className="cinema-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setShowNew(false);}}><form className="cinema-modal" onSubmit={createProject}><div className="cinema-modal-head"><div><span className="cinema-eyebrow">NEW PRODUCTION</span><h3>Start with a creative brief</h3></div><button type="button" onClick={()=>setShowNew(false)} aria-label="Close"><X size={19}/></button></div><label>Project title<input value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. The Last Signal" required maxLength={100}/></label><label>Creative brief<textarea value={brief} onChange={e=>setBrief(e.target.value)} placeholder="Describe the story, subject, atmosphere, key action and intended audience…" rows={5} required maxLength={5000}/></label><div className="cinema-form-grid"><label>Production route<select value={mode} onChange={e=>setMode(e.target.value as any)}><option value="hybrid">Hybrid · recommended</option><option value="code_first">Code-first · deterministic</option><option value="open_weight">Open-weight · GPU required</option></select></label><label>Visual direction<select value={genre} onChange={e=>setGenre(e.target.value)}><option>Cinematic realism</option><option>Roblox 3D cinematic</option><option>Stylized animation</option><option>Commercial / product film</option><option>Documentary</option></select></label><label>Aspect ratio<select value={aspect} onChange={e=>setAspect(e.target.value)}><option value="9:16">9:16 · vertical</option><option value="16:9">16:9 · landscape</option><option value="1:1">1:1 · square</option><option value="4:5">4:5 · portrait</option></select></label><label>Target duration<select value={duration} onChange={e=>setDuration(e.target.value)}><option value="15">15 seconds</option><option value="30">30 seconds</option><option value="45">45 seconds</option><option value="60">60 seconds</option><option value="90">90 seconds</option><option value="120">2 minutes</option></select></label></div><div className="cinema-modal-policy"><ShieldCheck size={16}/><span>Free-first. No paid API, paid GPU or automatic fallback. Creating this brief does not start rendering.</span></div>{error&&<p className="cinema-form-error">{error}</p>}<div className="cinema-modal-actions"><button type="button" className="cinema-secondary" onClick={()=>setShowNew(false)}>Cancel</button><button type="submit" className="cinema-primary" disabled={saving||!title.trim()||!brief.trim()}>{saving?'Saving brief…':'Save project & submit brief'} <ArrowRight size={15}/></button></div></form></div>}
  </section>;
}
