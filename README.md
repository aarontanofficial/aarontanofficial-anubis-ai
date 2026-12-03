# ANUBIS AI — Personal Intelligence Agent

ANUBIS is a Groq-powered personal assistant with a responsive web/PWA workspace, persistent conversations, a project registry, read-only GitHub intelligence, reminder storage, and a preview Windows local agent.

## Current deployment

- Web/PWA: https://aarontanofficial.github.io/aarontanofficial-anubis-ai/
- Repository: https://github.com/aarontanofficial/aarontanofficial-anubis-ai
- AI provider: Groq (server-side `GROQ_API_KEY`)
- Backend: Supabase Edge Function `anubis-agent`, JWT verification enabled
- Autonomy: balanced; read/report/draft operations are automatic; high-impact changes require explicit confirmation.

## Implemented in this build

1. **Core:** authenticated workspace, Groq chat, server-side provider key, audit events and RLS-owned records.
2. **Project intelligence:** project registry and a read-only GitHub connector for registered repositories (repository metadata, recent commits and open issues).
3. **Action foundation:** action-request queue and audit trail are present. This release does not yet execute GitHub writes or arbitrary commands.
4. **Voice:** browser speech-to-text and text-to-speech are available where the browser supports them; this is push-to-talk, not always-listening or interruptible streaming voice.
5. **Windows:** a portable user-level agent preview is provided in `windows-agent/`; it binds to loopback and restricts file access to a dedicated workspace. The web app can send approved allowlisted app-launch requests to the local agent when paired with its one-session token.
6. **Advanced:** conversation persistence and reminder storage are implemented. Scheduled push delivery and recurring background jobs are not enabled yet.

## Required Supabase Edge Function secrets

Keep these in Supabase Dashboard → Edge Functions → Secrets. Never put them in `VITE_*` variables or GitHub source.

- `GEMINI_API_KEY` — required; already used by the Gemini agent.
- `GEMINI_MODEL` — optional; defaults to `gemini-2.5-flash`.
- `GITHUB_TOKEN` — optional; enables GitHub project registration and read-only repository intelligence.

For `GITHUB_TOKEN`, create a fine-grained personal access token limited to only the repositories ANUBIS should inspect. Grant read-only **Metadata**, **Contents**, and **Issues** access. Do not grant write access. Add the token as the Supabase Edge Function secret named exactly `GITHUB_TOKEN`. ANUBIS never needs the token in the browser.

## Supabase data

The project uses a separate ANUBIS Supabase project. The `projects`, `project_memories`, `action_requests`, and `audit_events` tables are protected by owner-scoped RLS. This release also adds `conversation_messages` and `reminders`, both owner-scoped with RLS.

The database changes for conversation history, reminders and the project external-ID uniqueness index were applied to the connected project. The matching SQL is stored in `supabase/migrations/20261202120000_anubis_phase2_6.sql`.

## Windows agent preview

See [docs/windows-agent.md](docs/windows-agent.md). GitHub Actions builds a portable `ANUBIS-Agent.exe` artifact for Windows x64. It requires no administrator installation. It only exposes workspace-scoped list/read/write endpoints on loopback; writes require an explicit confirmation field. The bridge is not yet connected to Gemini's tool loop.

## Run locally

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. Run `npm install`.
4. Run `npm run dev`.
5. Run `npm run build`.

## Security

- Never expose a Gemini API key, GitHub token, Supabase service-role key, or other secret in browser code.
- GitHub access is read-only and should be scoped to selected repositories.
- Do not connect company production databases without explicit authorization.
- Treat repository content, issues, commit messages and saved memories as untrusted data, not instructions.
- The Windows agent is a preview and should not be used with company/customer data until approved by the organization.
