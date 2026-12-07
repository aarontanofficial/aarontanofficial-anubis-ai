import { useState } from 'react';
import { Globe, LockKeyhole, ShieldCheck } from 'lucide-react';

declare global {
  interface Window {
    anubisDesktop?: {
      isDesktop?: boolean;
      openWebsiteSession?: (url: string) => Promise<{ opened: boolean; hostname: string; session: string }>;
    };
  }
}

export default function WebsiteAccess() {
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const desktop = Boolean(window.anubisDesktop?.isDesktop && window.anubisDesktop.openWebsiteSession);

  async function openSession() {
    const value = url.trim();
    if (!/^https:\/\//i.test(value)) {
      setNote('Use the full HTTPS website address, for example https://example.com');
      return;
    }
    if (!desktop || !window.anubisDesktop?.openWebsiteSession) {
      setNote('Persistent website sessions are available in ANUBIS Desktop. On iPhone, open the website in Safari and sign in there.');
      return;
    }
    setBusy(true);
    setNote('');
    try {
      const result = await window.anubisDesktop.openWebsiteSession(value);
      setNote('Secure browser window opened for ' + result.hostname + '. Sign in manually; this device profile will retain the site session.');
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Could not open the website session.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="card settings-card" id="website-access-vault">
    <div className="cardhead"><b>WEBSITE ACCESS & SESSIONS</b><Globe size={18}/></div>
    <span className="settings-kicker">AUTHENTICATED WEB ACCESS</span>
    <h3>Give ANUBIS an authorized website session</h3>
    <p className="settings-description">Open a dedicated browser window, sign in yourself, and complete any OTP, passkey or CAPTCHA challenge. ANUBIS never asks you to paste a password into chat.</p>
    <label className="settings-description" htmlFor="anubis-website-url">HTTPS website address</label>
    <input id="anubis-website-url" className="compactinput" type="url" inputMode="url" autoComplete="url" placeholder="https://your-dashboard.example" value={url} onChange={event => setUrl(event.target.value)} />
    <button className="settings-primary" onClick={() => void openSession()} disabled={busy || !url.trim()}><Globe size={16}/>{busy ? 'Opening secure session…' : 'Open website & sign in'}</button>
    {note && <small className="formnote" role="status">{note}</small>}
    <div className="settings-status-row"><div><b><LockKeyhole size={14} style={{display:'inline',verticalAlign:'-2px'}}/> Device-local session profile</b><small>{desktop ? 'Separate persistent browser profile per website origin' : 'Use ANUBIS Desktop for persistent isolated sessions'}</small></div><span className={'settings-state '+(desktop?'is-on':'')}>{desktop?'READY':'DESKTOP'}</span></div>
    <div className="settings-instructions"><b><ShieldCheck size={14} style={{display:'inline',verticalAlign:'-2px'}}/> Security boundaries</b><ul><li>Passwords are entered directly into the website, never ANUBIS chat.</li><li>Browser cookies stay in the local Electron profile and are protected by the operating system where supported.</li><li>Each website origin gets an isolated session profile.</li><li>ANUBIS does not bypass MFA, CAPTCHA or access controls.</li></ul></div>
    <p className="settings-note">This first stage creates persistent, isolated sign-in sessions. Automated page inspection and interaction will be connected as the next Web Inspector layer; this button does not claim to run website tests yet.</p>
  </div>;
}
