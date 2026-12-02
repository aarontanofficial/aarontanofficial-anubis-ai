# ANUBIS AI — Personal Intelligence Agent

ANUBIS is a voice-first, action-capable personal assistant designed around **balanced autonomy**. This repository is the web/PWA control surface and secure service foundation. It is separate from the ANUBIS Android launcher.

## Current milestone: Foundation 0.1.0
- Responsive dark assistant interface
- Browser speech input (where supported) and spoken responses
- Supabase client bootstrap with environment-only public credentials
- Secure-by-design conversation service integration point
- Balanced autonomy UX and project connector placeholders

## Requirements
- Node.js 22 LTS recommended
- npm
- Supabase project (separate from production/company projects)

## Run locally
1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` after the Supabase project is created.
3. Run `npm install`.
4. Run `npm run dev`.
5. Run `npm run build` to verify a production build.

The UI can be explored before Supabase is configured. The assistant service will not execute actions until the authenticated backend and tool permissions are installed.

## Security model
- Never put an AI provider secret, GitHub token, or Supabase service-role key in a `VITE_*` variable or browser code.
- Provider secrets and connector tokens belong in Supabase Edge Function secrets or another trusted server-side secret store.
- Use OAuth with minimum scopes for GitHub. Start with read-only repository access, then grant write scopes only when needed.
- Keep personal ANUBIS data in its own Supabase project. Do not point it at company production databases without explicit authorization.
- Routine read/report operations can run automatically. Changes to code/data require an explicit user request; destructive, production, permission, deployment, and credential actions require a separate confirmation.
- Every action should be logged with actor, target, intent, approval state, result, and timestamp.

## Planned milestones
1. Foundation and authentication
2. Project registry + GitHub read-only intelligence
3. Supabase project connectors and reporting
4. Tool execution with approval gates and audit trail
5. Windows user-level agent (no administrator requirement)
6. Voice experience and iPhone companion

## Status
This is an initial foundation commit, not a finished autonomous agent. Backend secrets, OAuth apps, database migrations, and tool execution are intentionally not fabricated or hard-coded.