import { createClient } from '@supabase/supabase-js';
const url=import.meta.env.VITE_SUPABASE_URL as string|undefined;
const key=import.meta.env.VITE_SUPABASE_ANON_KEY as string|undefined;
// Client-only GitHub Pages PWA: implicit redirects avoid a PKCE verifier mismatch
// when Gmail/Mail opens the confirmation link in Safari instead of the installed PWA.
// The confirmed browser registers a passkey usable by the PWA on this same RP origin.
export const supabase=url&&key?createClient(url,key,{auth:{flowType:'implicit',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,experimental:{passkey:true}}}):null;
export const isConfigured=!!supabase;
export const hasMagicLinkCallback=typeof window!=='undefined'&&/access_token=/.test(window.location.hash);