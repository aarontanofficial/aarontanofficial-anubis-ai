import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Inbox, RefreshCw, ShieldCheck } from 'lucide-react';
import { supabase } from './lib/supabase';
import './relay-inbox.css';
type RelayMessage = { message_id:string; subject:string; body:string; message_type:string; campaign_id:string|null; processing_status:string; received_at:string; source_url:string; };
export default function RelayInbox(){
 const [messages,setMessages]=useState<RelayMessage[]>([]);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState('');
 const [refreshedAt,setRefreshedAt]=useState<Date|null>(null);
 const loadMessages=useCallback(async()=>{
  if(!supabase){setError('ANUBIS Supabase is not configured on this device.');setLoading(false);return;}
  setLoading(true);setError('');
  const {data,error:queryError}=await supabase.from('anubis_relay_inbox').select('message_id,subject,body,message_type,campaign_id,processing_status,received_at,source_url').order('received_at',{ascending:false}).limit(50);
  if(queryError){setError(queryError.message);setMessages([]);}else{setMessages((data||[]) as RelayMessage[]);setRefreshedAt(new Date());}
  setLoading(false);
 },[]);
 useEffect(()=>{void loadMessages();},[loadMessages]);
 const queued=messages.filter(m=>m.processing_status==='queued').length;
 const processed=messages.filter(m=>m.processing_status==='processed').length;
 const failed=messages.filter(m=>m.processing_status==='failed').length;
 return <section className="relay-page">
  <div className="settings-intro"><span className="eyebrow">ANUBIS · COMPANY CHATGPT BRIDGE</span><h2>AI-to-AI <em>message relay</em></h2><p>Messages committed by Company ChatGPT arrive here through the private GitHub relay. Incoming content is stored for review; it cannot publish campaigns or approve external actions.</p></div>
  <div className="relay-overview">
   <div className="card relay-stat"><span>INBOX</span><strong>{messages.length}</strong><small>Latest 50 messages</small></div>
   <div className="card relay-stat"><span>AWAITING REVIEW</span><strong>{queued}</strong><small>Received and queued</small></div>
   <div className="card relay-stat"><span>PROCESSED</span><strong>{processed}</strong><small>{failed} failed</small></div>
  </div>
  <div className="card relay-inbox-card">
   <div className="cardhead"><b><Inbox size={16}/> INCOMING MESSAGES</b><button className="textaction" onClick={()=>void loadMessages()} disabled={loading}><RefreshCw size={14}/>{loading?'Refreshing…':'Refresh'}</button></div>
   {refreshedAt&&<p className="relay-refresh-note">Last checked {refreshedAt.toLocaleTimeString('en-PH',{hour:'2-digit',minute:'2-digit'})}</p>}
   {error&&<div className="relay-error">{error}</div>}
   {loading&&!messages.length?<p className="command-empty">Loading the private relay inbox…</p>:messages.length?<div className="relay-message-list">{messages.map(message=><article className="relay-message" key={message.message_id}>
    <div className="relay-message-head"><div><span className="relay-message-type">{message.message_type.replaceAll('_',' ')}</span><h3>{message.subject}</h3></div><span className={'relay-status relay-status-'+message.processing_status}>{message.processing_status.replaceAll('_',' ')}</span></div>
    <p className="relay-message-body">{message.body}</p>
    <div className="relay-message-meta"><span>{new Date(message.received_at).toLocaleString('en-PH',{dateStyle:'medium',timeStyle:'short'})}</span><span>{message.campaign_id||message.message_id}</span><a href={message.source_url} target="_blank" rel="noreferrer">Source commit <ExternalLink size={13}/></a></div>
   </article>)}</div>:!error?<div className="relay-empty"><ShieldCheck size={25}/><b>Your relay inbox is clear</b><span>New Company ChatGPT messages will appear here after delivery.</span></div>:null}
  </div>
  <p className="relay-safety-note"><ShieldCheck size={15}/> Read-only inbox · owner approval remains required for publishing, spending, or sensitive changes.</p>
 </section>;
}
