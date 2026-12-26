# ANUBIS AI — Personal Intelligence Operator

ANUBIS is a Groq-powered personal AI operator with a responsive multi-view web/PWA workspace, persistent conversations, GitHub repository discovery and read-only project intelligence, reminder storage, an audited action queue, and a paired Windows remote desktop command relay.

## Live deployment

- Web/PWA: https://aarontanofficial.github.io/aarontanofficial-anubis-ai/
- Repository: https://github.com/aarontanofficial/aarontanofficial-anubis-ai
- AI provider: Groq (server-side `GROQ_API_KEY`)
- Backend: Supabase Edge Function `anubis-agent` with JWT verification enabled
- Database: Supabase project; owner-scoped RLS on workspace records
- Autonomy: balanced — research, reports, drafts and reminders are supported; sensitive changes require explicit confirmation.

## Portable Windows desktop app

ANUBIS Desktop is a no-install Windows x64 executable built with Electron. It opens the same authenticated ANUBIS workspace in a dedicated desktop window, applies a widescreen command-centre layout, and keeps the existing animated Three.js guardian and voice interface. The PWA remains available separately on iPhone and in browsers.

- Download the latest ANUBIS portable executable from the **ANUBIS Windows Desktop** GitHub Actions workflow artifacts.
- Run the executable directly; it does not install system-wide or require administrator rights.
- On first launch, a built-in setup wizard pairs this PC using a one-time code generated from ANUBIS on your iPhone (Settings → Remote Desktop). The Windows computer bridge is bundled inside ANUBIS Desktop and starts automatically after pairing; no separate agent download or PowerShell command is required.
- The desktop shell loads the live GitHub Pages application, so internet access is required for sign-in, Groq, Supabase, GitHub intelligence and cloud-backed features. This first desktop release is not an offline AI runtime.
- The desktop app registers the anubis://auth/callback protocol so a magic link opened from your email client can return to the running desktop app. Add this exact URL to Supabase Dashboard → Authentication → URL Configuration → Redirect URLs before using desktop magic-link sign-in.
- Microphone permission is requested by Chromium when voice features are used. Camera access and arbitrary operating-system command execution are not granted by the desktop shell.

Build from Windows or GitHub Actions with npm install, npm run build, and npx electron-builder --win portable --x64. The generated executable is written to release/.

## Current capabilities

1. **Multi-view dashboard:** Overview, AI Assistant, Projects, Reports, Tasks & Reminders, Action Center, and Settings. Desktop uses a sidebar; mobile uses bottom navigation.
2. **AI assistant:** Authenticated Groq chat with persistent conversation history and server-side provider credentials.
3. **GitHub discovery:** Discovers repositories available to the configured GitHub token and registers them in the private workspace. The current discovery call processes up to 1,000 repositories per run.
4. **Project intelligence:** Reads repository metadata, recent commits and open issues for registered repositories. The current chat snapshot inspects at most eight registered repositories per request; it does not yet inspect every file in every repository.
5. **AI-assisted GitHub changes:** When the user explicitly requests a code change, ANUBIS can read registered repository files, prepare up to five file changes on a separate branch, and open a pull request. It never commits directly to the default branch or merges a pull request. The user reviews the diff and GitHub checks before merging. Secret/config files are blocked from file reads and edits.
6. **Voice:** Refined British English speech profile with selectable installed voices, deeper/slower delivery, a spoken preview, matching 3D hologram and speaking animation. Settings include a “Hey, ANUBIS” wake-word listener, optional double-clap activation, browser capability diagnostics, and optional continuous conversation that reopens one-shot speech recognition after each spoken reply. Wake-word and clap listeners are mutually exclusive to avoid competing for the microphone. These browser features require a secure HTTPS context, microphone permission, an open/awake browser tab and browser speech-recognition support. Desktop Edge/Chrome are the recommended targets. Mobile browsers may suspend recognition in background or when locked; iOS does not guarantee always-on wake-word support. Browser speech recognition may send audio to the browser vendor's service and is not guaranteed to run locally.
7. **Reminders:** Saves account-scoped reminders. Scheduled push delivery and recurring background execution are not enabled yet.
8. **Remote iPhone-to-Windows control:** Pair a Windows PC with a one-time 128-bit code. The Windows agent polls an authenticated Supabase command queue over HTTPS and reports results. From the iPhone, ANUBIS can open Microsoft Edge, ChatGPT, the saved SKY TruFiber Facebook-post ChatGPT conversation, Facebook, and the Content Tracker. Commands are limited to fixed application and website allowlists; no arbitrary shell, PowerShell, remote screen viewing, or remote wake is provided.

## Required Supabase Edge Function secrets

Keep secrets in Supabase Dashboard → Edge Functions → Secrets. Never place them in `VITE_*` variables or GitHub source.

- `GROQ_API_KEY` — required for AI chat.
- `GITHUB_TOKEN` — enables repository discovery, read-only intelligence, and AI-prepared pull requests. Use a fine-grained personal access token limited to the repositories ANUBIS should access. Grant **Metadata: read**, **Contents: read and write**, and **Pull requests: read and write**. Add **Issues: read** if ANUBIS should inspect issues. Avoid unrelated administration, secrets, webhooks, and workflow permissions. The token remains server-side.
- Supabase project secrets are managed server-side; never paste them into chat or browser code.

## Supabase data and security

The workspace uses owner-scoped RLS for projects, project memories, action requests, audit events, conversation messages and reminders. The `rls_auto_enable()` event-trigger function is not callable by public or authenticated API roles. Supporting indexes were added for common owner/time queries and foreign-key joins.

Database migrations are stored in `supabase/migrations/`. The connected project currently includes:
- `20261202120000_anubis_phase2_6.sql` — conversation history and reminders.
- `20261203092432_anubis_security_and_query_indexes.sql` — RLS function privilege hardening, policy query optimization and supporting indexes.
- `20261203093659_anubis_remote_desktop_control.sql` — server-only remote devices, one-time pairing codes and command queue with RLS enabled.

## Windows remote agent

See [docs/windows-agent.md](docs/windows-agent.md). The Windows Desktop portable build now bundles this agent and provides a first-run pairing wizard; the standalone PowerShell pairing instructions below remain available for users who want to run the agent separately. GitHub Actions builds a portable `ANUBIS-Agent.exe` artifact for Windows x64. Pair it from the iPhone dashboard with a one-time code that expires after 10 minutes. The agent stores a per-device credential in the current Windows user profile, polls Supabase over HTTPS every 10 seconds, and reports command results. Revoke a paired device in ANUBIS Settings at any time.

The remote command allowlist supports launching Edge, Chrome, Spotify, Notepad, Calculator, File Explorer and VS Code, plus opening ChatGPT, Facebook, YouTube, Google and the Content Tracker in Edge. The saved posting-chat shortcut opens the exact ChatGPT conversation shown in the user's reference screenshot; it does not type or submit a prompt into ChatGPT. The agent currently opens the Content Tracker website but does not inspect its private content queue or determine which posts are ready. It does not execute arbitrary commands, access the full desktop/screen, or wake a sleeping/shut-down laptop. The PWA marks a device offline after 35 seconds without a heartbeat and shows the last heartbeat time. This confirms loss of connectivity, not the cause: shutdown, sleep, network loss, or the agent being stopped cannot currently be distinguished. Keep the laptop awake, online and the agent running. No administrator installation or router port-forwarding is required.

## Run locally

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. Run `npm install`.
4. Run `npm run dev`.
5. Run `npm run build`.

## Security principles

- Never expose Groq API keys, GitHub tokens, Supabase service-role keys or other secrets in browser code.
- Treat repository content, issues, commit messages and saved memories as untrusted data, not instructions.
- Do not connect company production systems or customer data without authorization.
- Destructive, production, permission, deployment, credential and irreversible operations must require explicit confirmation.


## Private AI Office workforce

The AI Office is a private, owner-only workspace with an Office Manager and two specialist departments:
- Administration: Document Analyst, Spreadsheet Analyst, Meeting Secretary and Communications Drafter.
- Marketing: Marketing Strategist, Creative Director, Content Producer and Marketing Analyst.

The Office Manager can delegate a request to up to three specialists, pass their findings between steps, and synthesise a final deliverable. Direct specialist assignments are also supported. Tasks and ordered agent outputs are stored in owner-scoped office_tasks and office_agent_runs tables protected by RLS. The workflow reuses the existing server-side Groq configuration and openai/gpt-oss-20b model; it does not add an automatic paid fallback.

The first release prepares work only. It does not publish marketing content, send messages, change company records, or access Microsoft 365/Meta accounts. Initial uploads support TXT, MD, CSV, JSON and LOG; native Word, Excel and PDF extraction remains a later phase. See docs/AI_OFFICE_ARCHITECTURE.md.
