import { useEffect, useRef, useState } from 'react';
import OfficeAgents3D from './OfficeTown3D';
import { supabase } from './lib/supabase';

type AgentId = 'executive'|'documents'|'spreadsheets'|'meetings'|'communications'|'marketing_strategy'|'creative_director'|'content_producer'|'marketing_analyst';
type Agent = { id:AgentId; name:string; role:string; department:'administration'|'marketing'|'both'; description:string };
type Project = { id:string; name:string; description?:string|null; repository_url?:string|null; status:string; source_type:string };
type Weather = { label:string; temperature:number|null; code:number|null; location:string; loading:boolean };
type OfficeTask = { id:string; title:string; department:string; assigned_agent:string; status:string; created_at:string; result:string|null };

const agents:Agent[] = [
 {id:'executive',name:'Office Manager',role:'Executive operations',department:'both',description:'Plans work, delegates to specialists, checks results and produces the final management-ready deliverable.'},
 {id:'documents',name:'Document Analyst',role:'Documents & knowledge',department:'administration',description:'Reviews text, extracts requirements, checks facts and drafts polished business documents.'},
 {id:'spreadsheets',name:'Spreadsheet Analyst',role:'Spreadsheets & data',department:'administration',description:'Checks tables, calculations, reconciliations, duplicates, anomalies and reporting trends.'},
 {id:'meetings',name:'Meeting Secretary',role:'Meetings & follow-ups',department:'administration',description:'Prepares agendas, minutes, decisions, action items and follow-up lists.'},
 {id:'communications',name:'Communications Drafter',role:'Business communications',department:'administration',description:'Prepares professional emails, memos, announcements and internal communications.'},
 {id:'marketing_strategy',name:'Marketing Strategist',role:'Campaign strategy',department:'marketing',description:'Builds campaign briefs, audience profiles, positioning, channel plans and measurable objectives.'},
 {id:'creative_director',name:'Creative Director',role:'Creative & brand direction',department:'marketing',description:'Develops poster concepts, visual direction, art briefs and brand-consistent creative prompts.'},
 {id:'content_producer',name:'Content Producer',role:'Content production',department:'marketing',description:'Creates platform-ready captions, scripts, hooks, calls to action and publishing calendars.'},
 {id:'marketing_analyst',name:'Marketing Analyst',role:'Marketing intelligence',department:'marketing',description:'Analyses reach, engagement, leads, campaign results and performance opportunities.'}
];

export default function OfficeAgents({projects}:{projects:Project[]}) {
 const [agent,setAgent]=useState<AgentId>('executive');
 const [selectedProject,setSelectedProject]=useState('');
 const [weather,setWeather]=useState<Weather>({label:'Weather unavailable',temperature:null,code:null,location:'Your local area',loading:false});
 const [request,setRequest]=useState('');
 const [source,setSource]=useState('');
 const [fileName,setFileName]=useState('');
 const [result,setResult]=useState('');
 const [busy,setBusy]=useState(false);
 const [note,setNote]=useState('Ready · the Office Manager can delegate to the specialist teams.');
 const [tasks,setTasks]=useState<OfficeTask[]>([]);
 const fileRef=useRef<HTMLInputElement>(null);
 const selected=agents.find(a=>a.id===agent)!;

 const refreshWeather=()=>{
  if(!navigator.geolocation){setWeather(w=>({...w,loading:false,label:'Location unavailable'}));return;}
  setWeather(w=>({...w,loading:true}));
  navigator.geolocation.getCurrentPosition(async position=>{
   try{
    const url='https://api.open-meteo.com/v1/forecast?latitude='+position.coords.latitude+'&longitude='+position.coords.longitude+'&current=temperature_2m,weather_code,precipitation,wind_speed_10m&timezone=auto';
    const response=await fetch(url);if(!response.ok)throw new Error('Weather service unavailable');
    const data=await response.json(),code=Number(data.current.weather_code),temperature=Number(data.current.temperature_2m);
    const label=code===0?'Clear sky':code<=3?'Partly cloudy':code<=48?'Foggy':code<=57?'Drizzle':code<=67?'Rain':code<=77?'Snow':code<=82?'Rain showers':code<=86?'Snow showers':'Thunderstorms';
    setWeather({label,temperature,code,location:'Your local area',loading:false});
   }catch{setWeather(w=>({...w,loading:false,label:'Weather feed unavailable'}));}
  },()=>setWeather(w=>({...w,loading:false,label:'Allow location for local weather'})),{enableHighAccuracy:false,timeout:9000,maximumAge:900000});
 };

 const refreshTasks=async()=>{
  if(!supabase)return;
  const {data,error}=await supabase.from('office_tasks').select('id,title,department,assigned_agent,status,created_at,result').order('created_at',{ascending:false}).limit(8);
  if(!error)setTasks((data??[]) as OfficeTask[]);
 };

 useEffect(()=>{refreshWeather();void refreshTasks();},[]);

 const loadFile=async(file?:File)=>{
  if(!file)return;
  if(file.size>250000){setNote('File exceeds 250 KB. Please use a smaller text export.');return;}
  if(!/\.(txt|md|csv|json|log)$/i.test(file.name)){
   setNote('This release accepts TXT, MD, CSV, JSON and LOG files. Native Word, Excel and PDF extraction is a later upgrade.');
   return;
  }
  try{const text=await file.text();setSource(text.slice(0,30000));setFileName(file.name);setNote('Loaded '+file.name+' · '+Math.min(text.length,30000)+' characters.');}
  catch{setNote('Could not read that file. Paste its text instead.');}
 };

 const run=async()=>{
  if(!request.trim()){setNote('Describe the work first so the office can assign it.');return;}
  if(request.trim().length>12000){setNote('Please keep task instructions below 12,000 characters.');return;}
  if(!supabase){setNote('ANUBIS cloud service is not configured.');return;}
  setBusy(true);setResult('');setNote(selected.id==='executive'?'Office Manager is planning and delegating…':selected.name+' is working…');
  try{
   const keywords=/campaign|marketing|brand|social media|facebook|instagram|tiktok|content|poster|promotion|lead|engagement/i;
   const department=selected.department==='both'?(keywords.test(request+' '+source)?'marketing':'administration'):selected.department;
   const {data,error}=await supabase.functions.invoke('anubis-office',{body:{
    title:request.trim().slice(0,90),department,selected_agent:agent,project_id:selectedProject||null,
    request_text:request.trim(),source_material:source.trim().slice(0,30000)
   }});
   if(error)throw error;
   if(data?.error)throw new Error(data.error);
   const answer=String(data?.result??'').trim();
   if(!answer)throw new Error('The office returned an empty result.');
   setResult(answer);
   const completedRuns=Array.isArray(data?.runs)?data.runs.length:1;
   setNote(selected.id==='executive'?'Office Manager completed · '+completedRuns+' specialist execution(s) · nothing was published or sent.':selected.name+' completed · draft/review output only.');
   await refreshTasks();
  }catch(error){
   setNote('Office task failed: '+(error instanceof Error?error.message:'Unknown error'));
   await refreshTasks();
  }finally{setBusy(false);}
 };

 const download=()=>{
  if(!result)return;
  const blob=new Blob([result],{type:'text/markdown;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='ANUBIS-Office-'+selected.id+'-output.md';a.click();URL.revokeObjectURL(url);
 };

 return <section className="office-agents">
  <OfficeAgents3D agents={agents} projects={projects} weather={{...weather,refresh:refreshWeather}}
   selectedProject={selectedProject} setSelectedProject={setSelectedProject} selected={agent} onSelect={setAgent}
   busy={busy} request={request} setRequest={setRequest} source={source} setSource={setSource}
   run={()=>void run()} note={note} result={result}/>
  <input ref={fileRef} type="file" accept=".txt,.md,.csv,.json,.log" hidden onChange={e=>void loadFile(e.target.files?.[0])}/>
  <div className="office-upload-row"><span>{fileName?('SOURCE FILE · '+fileName):'Optional source file · TXT / MD / CSV / JSON / LOG'}</span><button onClick={()=>fileRef.current?.click()} disabled={busy}>Attach source</button><button onClick={download} disabled={!result}>Export result</button></div>
  <section className="office-history">
   <div className="office-history-head"><div><span>PRIVATE WORKSPACE</span><h3>Recent office tasks</h3><p>Only your authenticated account can read these task records and agent outputs.</p></div><button onClick={()=>void refreshTasks()} disabled={busy}>Refresh history</button></div>
   {tasks.length===0?<div className="office-history-empty">No saved office tasks yet. Assign your first task to begin building a private execution history.</div>:
    <div className="office-history-list">{tasks.map(task=><button key={task.id} className="office-history-item" onClick={()=>{setResult(task.result??'No final result was saved for this task.');setNote('Loaded saved task · '+task.title);}}>
     <span className={'office-task-status '+task.status}>{task.status.replace('_',' ')}</span>
     <span className="office-task-copy"><b>{task.title}</b><small>{task.department} · {task.assigned_agent.replace(/_/g,' ')} · {new Date(task.created_at).toLocaleString()}</small></span>
     <span className="office-task-open">VIEW OUTPUT ↗</span>
    </button>)}</div>}
  </section>
  <p className="office-disclaimer">ANUBIS can plan, delegate, analyse and prepare work. Sending messages, publishing campaigns, changing company records and other external actions remain approval-gated.</p>
 </section>;
}
