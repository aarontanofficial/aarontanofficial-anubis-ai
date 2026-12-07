import React, { useState } from 'react';
import { supabase } from './lib/supabase';
import './provider-evaluation.css';

type TestResult = {
  test: string;
  ok: boolean;
  passed?: boolean;
  reply?: string;
  error?: string;
  http_status?: number;
  model?: string | null;
  latency_ms?: number;
  finish_reason?: string | null;
  usage?: { prompt_tokens?: number | null; completion_tokens?: number | null; total_tokens?: number | null; cost?: number | null } | null;
  tool_calls?: Array<{ function?: { name?: string; arguments?: string } }>;
};

type Evaluation = {
  ok: boolean;
  provider: string;
  requested_model: string;
  actual_models_used: string[];
  test_count: number;
  passed_requests: number;
  tool_selection_passed: boolean;
  manual_review_required: string[];
  results: TestResult[];
  billing_safeguard: string;
  note: string;
};

const labels: Record<string, string> = {
  english: 'English response',
  filipino: 'Filipino / Tagalog response',
  taglish: 'Natural Taglish response',
  conversation_context: 'Conversation context retention',
  tool_selection: 'Tool-call selection and JSON validation',
};

export default function ProviderEvaluation() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Evaluation | null>(null);

  const runEvaluation = async () => {
    if (!supabase) {
      setError('ANUBIS Supabase configuration is unavailable.');
      return;
    }
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData.session) {
        throw new Error('Please sign in to the main ANUBIS PWA first, then reopen this evaluation page.');
      }
      const { data, error: invokeError } = await supabase.functions.invoke('anubis-openrouter-test', { body: {} });
      if (invokeError) throw invokeError;
      if (!data) throw new Error('The provider test returned no result.');
      setResult(data as Evaluation);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The provider evaluation could not be completed.');
    } finally {
      setBusy(false);
    }
  };

  const backUrl = new URL(import.meta.env.BASE_URL, window.location.origin).toString();

  return (
    <main className="provider-eval-page">
      <header className="provider-eval-header">
        <div className="provider-eval-mark">A</div>
        <div>
          <p className="provider-eval-eyebrow">ANUBIS INTELLIGENCE LAB</p>
          <h1>AI Provider Evaluation</h1>
          <p className="provider-eval-subtitle">Controlled free-tier benchmark · production remains unchanged</p>
        </div>
      </header>

      <section className="provider-eval-panel">
        <div className="provider-eval-panel-heading">
          <div>
            <p className="provider-eval-eyebrow">CURRENT TEST TARGET</p>
            <h2>NVIDIA Nemotron 3 Ultra</h2>
            <code>nvidia/nemotron-3-ultra-550b-a55b:free</code>
          </div>
          <span className="provider-eval-free">FREE MODEL</span>
        </div>
        <p className="provider-eval-description">
          Runs five synthetic prompts covering English, Filipino, Taglish, conversation context, and tool selection.
          The tool is selected and validated only; it is never executed.
        </p>
        <ul className="provider-eval-list">
          <li>Five inference requests per run.</li>
          <li>Explicit free model ID; no automatic paid fallback or credit purchase.</li>
          <li>Language quality is presented for human review.</li>
          <li>No production provider, database, or user settings are changed.</li>
        </ul>
        <button className="provider-eval-run" onClick={runEvaluation} disabled={busy}>
          {busy ? 'Running five tests…' : 'Run free provider evaluation'}
        </button>
        {error && <p className="provider-eval-error" role="alert">{error}</p>}
      </section>

      {result && (
        <section className="provider-eval-results">
          <div className="provider-eval-summary">
            <div>
              <p className="provider-eval-eyebrow">EVALUATION RESULT</p>
              <h2>{result.ok ? 'Requests and tool validation passed' : 'Evaluation needs review'}</h2>
              <p>{result.passed_requests} of {result.test_count} requests succeeded · tool selection {result.tool_selection_passed ? 'valid' : 'not validated'}</p>
            </div>
            <span className={result.ok ? 'provider-eval-status good' : 'provider-eval-status warn'}>{result.ok ? 'PASSED' : 'INCOMPLETE'}</span>
          </div>
          <p className="provider-eval-model">Actual model: {result.actual_models_used?.join(', ') || result.requested_model}</p>
          <div className="provider-eval-test-list">
            {result.results?.map((item) => (
              <article className="provider-eval-test" key={item.test}>
                <div className="provider-eval-test-top">
                  <h3>{labels[item.test] || item.test}</h3>
                  <span className={item.ok && (item.test !== 'tool_selection' || item.passed) ? 'provider-eval-mini good' : 'provider-eval-mini warn'}>
                    {item.ok && (item.test !== 'tool_selection' || item.passed) ? 'OK' : 'CHECK'}
                  </span>
                </div>
                <p className="provider-eval-meta">
                  {item.latency_ms != null ? item.latency_ms + ' ms' : 'No latency'}{item.usage?.total_tokens != null ? ' · ' + item.usage.total_tokens + ' tokens' : ''}
                  {item.http_status ? ' · HTTP ' + item.http_status : ''}
                </p>
                {item.reply && <p className="provider-eval-reply">{item.reply}</p>}
                {item.tool_calls?.map((call, index) => (
                  <pre className="provider-eval-code" key={index}>{call.function?.name || 'tool'}({call.function?.arguments || '{}'})</pre>
                ))}
                {item.error && <p className="provider-eval-error">{item.error}</p>}
              </article>
            ))}
          </div>
          <p className="provider-eval-note">{result.billing_safeguard}</p>
          <p className="provider-eval-note">{result.note}</p>
        </section>
      )}
      <footer className="provider-eval-footer">
        <a href={backUrl}>Return to ANUBIS</a>
        <span>Provider tests are isolated from production conversations.</span>
      </footer>
    </main>
  );
}
