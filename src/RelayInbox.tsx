import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Clock3, ExternalLink, Image as ImageIcon, Inbox, MapPin, RefreshCw, ShieldCheck, Video } from 'lucide-react';
import { supabase } from './lib/supabase';
import './relay-inbox.css';

type RelayAttachment = {
  name: string;
  path: string;
  media_type: string;
  storage_path?: string;
  storage_ready?: boolean;
  storage_error?: string;
  width?: number;
  height?: number;
  duration_seconds?: number;
  bytes?: number;
  signed_url?: string;
};
type RelayMetadata = {
  package_type?: string;
  creative_status?: string;
  workflow_status?: string;
  campaign_title?: string;
  content_category?: string;
  brand?: string;
  headline?: string;
  target_area?: string;
  intended_platforms?: string[];
  intended_posting_date?: string;
  timezone?: string;
  suggested_posting_times?: { poster?: string; reel?: string };
  facebook_caption?: string;
  reel_caption?: string;
  hashtags?: string[];
  cta?: string;
  verification_notes?: string[];
  approval_required?: boolean;
  published?: boolean;
  scheduled?: boolean;
  budget_spent?: boolean;
};
type RelayMessage = {
  message_id: string;
  subject: string;
  body: string;
  message_type: string;
  campaign_id: string | null;
  processing_status: string;
  received_at: string;
  source_url: string;
  attachments: RelayAttachment[];
  metadata: RelayMetadata;
};

function formatDate(value?: string) {
  if (!value) return 'Date not set';
  const date = new Date(value + (value.length === 10 ? 'T12:00:00+08:00' : ''));
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-PH', { dateStyle: 'medium', timeZone: 'Asia/Manila' });
}
function formatTime(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
}

export default function RelayInbox() {
  const [messages, setMessages] = useState<RelayMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshedAt, setRefreshedAt] = useState<Date | null>(null);

  const loadMessages = useCallback(async () => {
    const client = supabase;
    if (!client) { setError('ANUBIS Supabase is not configured on this device.'); setLoading(false); return; }
    setLoading(true); setError('');
    const { data, error: queryError } = await supabase
      .from('anubis_relay_inbox')
      .select('message_id,subject,body,message_type,campaign_id,processing_status,received_at,source_url,attachments,metadata')
      .order('received_at', { ascending: false }).limit(50);
    if (queryError) {
      setError(queryError.message);
      setMessages([]);
    } else {
      const rows = (data || []) as RelayMessage[];
      const hydrated = await Promise.all(rows.map(async (message) => {
        const attachments = await Promise.all((message.attachments || []).map(async (attachment) => {
          if (!attachment.storage_ready || !attachment.storage_path) return attachment;
          const { data: signed, error: signError } = await client.storage.from('anubis-relay-assets').createSignedUrl(attachment.storage_path, 3600);
          return { ...attachment, signed_url: signError ? undefined : signed?.signedUrl };
        }));
        return { ...message, attachments };
      }));
      setMessages(hydrated);
      setRefreshedAt(new Date());
    }
    setLoading(false);
  }, []);

  useEffect(() => { void loadMessages(); }, [loadMessages]);

  const queued = messages.filter((m) => m.processing_status === 'queued').length;
  const processed = messages.filter((m) => m.processing_status === 'processed').length;
  const failed = messages.filter((m) => m.processing_status === 'failed').length;

  return <section className="relay-page">
    <div className="settings-intro">
      <span className="eyebrow">ANUBIS · COMPANY CHATGPT BRIDGE</span>
      <h2>AI-to-AI <em>message relay</em></h2>
      <p>Company ChatGPT campaign packages arrive here for owner review. Private creative files are previewed through authenticated ANUBIS storage. Nothing is published, scheduled, or paid for automatically.</p>
    </div>
    <div className="relay-overview">
      <div className="card relay-stat"><span>INBOX</span><strong>{messages.length}</strong><small>Latest 50 messages</small></div>
      <div className="card relay-stat"><span>AWAITING REVIEW</span><strong>{queued}</strong><small>Received and queued</small></div>
      <div className="card relay-stat"><span>PROCESSED</span><strong>{processed}</strong><small>{failed} failed</small></div>
    </div>
    <div className="card relay-inbox-card">
      <div className="cardhead"><b><Inbox size={16}/> INCOMING MESSAGES</b><button className="textaction" onClick={() => void loadMessages()} disabled={loading}><RefreshCw size={14}/>{loading ? 'Refreshing…' : 'Refresh'}</button></div>
      {refreshedAt && <p className="relay-refresh-note">Last checked {refreshedAt.toLocaleTimeString('en-PH', { hour: '2-digit', minute: '2-digit' })}</p>}
      {error && <div className="relay-error">{error}</div>}
      {loading && !messages.length ? <p className="command-empty">Loading the private relay inbox…</p> : messages.length ? <div className="relay-message-list">
        {messages.map((message) => {
          const meta = message.metadata || {};
          const isCampaign = meta.package_type === 'creative_package' || (message.attachments || []).length > 0;
          const poster = (message.attachments || []).find((a) => a.media_type?.startsWith('image/'));
          const reel = (message.attachments || []).find((a) => a.media_type?.startsWith('video/'));
          return <article className={isCampaign ? 'relay-message relay-campaign' : 'relay-message'} key={message.message_id}>
            <div className="relay-message-head">
              <div><span className="relay-message-type">{message.message_type.replaceAll('_', ' ')}</span><h3>{meta.campaign_title || message.subject}</h3></div>
              <span className={'relay-status relay-status-' + message.processing_status}>{message.processing_status.replaceAll('_', ' ')}</span>
            </div>
            {isCampaign ? <>
              <div className="relay-campaign-meta">
                <span><b>{meta.creative_status || 'Prepared'}</b></span>
                {meta.brand && <span>{meta.brand}</span>}
                {meta.content_category && <span>{meta.content_category}</span>}
              </div>
              <div className="relay-campaign-facts">
                <span><CalendarDays size={14}/>{formatDate(meta.intended_posting_date)}</span>
                {meta.target_area && <span><MapPin size={14}/>{meta.target_area}</span>}
                {meta.intended_platforms?.length ? <span>{meta.intended_platforms.join(' · ')}</span> : null}
              </div>
              <div className="relay-asset-grid">
                {poster && <div className="relay-asset relay-poster">
                  <div className="relay-asset-label"><ImageIcon size={14}/> POSTER · {poster.width || 1080} × {poster.height || 1350}</div>
                  {poster.signed_url ? <a href={poster.signed_url} target="_blank" rel="noreferrer"><img src={poster.signed_url} alt={poster.name}/></a> : <div className="relay-asset-unavailable">{poster.storage_error || 'Poster preview is still being prepared. Refresh shortly.'}</div>}
                  <small>{poster.name}</small>
                </div>}
                {reel && <div className="relay-asset relay-reel">
                  <div className="relay-asset-label"><Video size={14}/> REEL · {reel.duration_seconds ? reel.duration_seconds + ' seconds' : 'Video'}</div>
                  {reel.signed_url ? <video src={reel.signed_url} controls playsInline preload="metadata" /> : <div className="relay-asset-unavailable">{reel.storage_error || 'Video preview is still being prepared. Refresh shortly.'}</div>}
                  <small>{reel.name}</small>
                </div>}
              </div>
              {meta.facebook_caption && <div className="relay-caption"><div className="relay-section-label">FACEBOOK FEED CAPTION</div><p>{meta.facebook_caption}</p></div>}
              {meta.reel_caption && <div className="relay-caption"><div className="relay-section-label">REEL CAPTION</div><p>{meta.reel_caption}</p></div>}
              {meta.cta && <div className="relay-cta"><b>CALL TO ACTION</b><p>{meta.cta}</p></div>}
              {meta.suggested_posting_times && <div className="relay-times">
                {meta.suggested_posting_times.poster && <span><Clock3 size={13}/> Poster {formatTime(meta.suggested_posting_times.poster)}</span>}
                {meta.suggested_posting_times.reel && <span><Clock3 size={13}/> Reel {formatTime(meta.suggested_posting_times.reel)}</span>}
                <small>Suggested times only · Asia/Manila</small>
              </div>}
              {meta.verification_notes?.length ? <details className="relay-notes"><summary>Verification notes ({meta.verification_notes.length})</summary><ul>{meta.verification_notes.map((note, i) => <li key={i}>{note}</li>)}</ul></details> : null}
              <div className="relay-approval-note"><ShieldCheck size={15}/><span>Prepared for review only. Not published or scheduled. Owner approval is still required.</span></div>
            </> : <p className="relay-message-body">{message.body}</p>}
            <details className="relay-raw-details"><summary>Full relay message and technical details</summary><p className="relay-message-body">{message.body}</p></details>
            <div className="relay-message-meta"><span>{new Date(message.received_at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' })}</span><span>{message.campaign_id || message.message_id}</span><a href={message.source_url} target="_blank" rel="noreferrer">Source commit <ExternalLink size={13}/></a></div>
          </article>;
        })}
      </div> : !error ? <div className="relay-empty"><ShieldCheck size={25}/><b>Your relay inbox is clear</b><span>New Company ChatGPT messages will appear here after delivery.</span></div> : null}
    </div>
    <p className="relay-safety-note"><ShieldCheck size={15}/> Private asset previews · Signed-in owner review · No automatic publishing, scheduling, or spending.</p>
  </section>;
}
