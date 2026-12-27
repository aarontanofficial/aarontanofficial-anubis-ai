# ANUBIS Cinematic Studio — Architecture Foundation

**Status:** Foundation proposal on an isolated feature branch. This document does not claim that GPU rendering, ComfyUI connectivity, or a production UI is already deployed.

## Purpose

Upgrade the existing CINEMATIC REALISM ENGINE into a private video-production department inside ANUBIS. Preserve the current ANUBIS PWA, Windows desktop shell, authentication, project intelligence, and balanced-autonomy rules. The studio is a coordinated workflow, not a collection of unrelated chat prompts.

## Product principles

1. **Free-first, never paid-by-surprise.** Prefer local/open-weight models and code-based production. No paid API fallback, auto-top-up, paid cloud GPU start, or model download that triggers a charge without explicit approval.
2. **Phone-first control, remote compute.** The iPhone/PWA is the control surface. Heavy ComfyUI/model execution happens only on a user-approved local or cloud GPU worker. A phone is not treated as a GPU host.
3. **Hybrid, not AI-only.** Use generative models for difficult image/video synthesis; use Three.js, Python and FFmpeg for deterministic scene construction, editing, subtitles, sound mixing, reframing and export.
4. **Approval at cost and creative gates.** The user approves the creative brief/story bible, shot plan, reference stills, and any paid resource. Do not interrupt at every harmless step.
5. **Resumable and auditable.** Every project has a manifest recording prompt, references, model, workflow, seed, output, duration, estimated/actual compute, license note, status and approvals.
6. **Fail closed.** If a route, credential, GPU, model, node or license check is missing, report it and stop that route. Never silently switch to a paid or materially different model.
7. **Existing ANUBIS security remains authoritative.** Secrets stay server-side. Treat prompts, imported skills, repository text and generated metadata as untrusted data. Never execute arbitrary shell commands from a model response.

## Existing system fit

The current ANUBIS application is a React/Vite PWA with a Supabase Edge Function, account-scoped data, a paired Windows agent, and a separate Windows desktop shell. Its current GitHub integration can inspect projects and prepare code changes through a reviewable PR. The Cinematic Studio should be added as a new department/view and backend job domain; it must not replace the current assistant, Projects, Reports, Tasks, Action Center, voice, or desktop workflows.

The existing general-purpose CINEMATIC REALISM ENGINE remains the creative/quality standard. The open-higgsfield-skills repository is an optional workflow implementation source, not a replacement for that skill.

## Reference implementation

- Upstream: https://github.com/mojomast/open-higgsfield-skills
- The upstream README currently describes 38 Agent Skills and an agent-agnostic `video-director` orchestrator.
- The upstream project is early/community-built. Most ComfyUI workflows have not been run end-to-end on a GPU by that project. Its Colab runner is explicitly described as unverified on a real Colab GPU.
- No model weights are bundled. Model-weight terms are separate from the code/workflow licences. In particular, LTX-2 weights use the Lightricks LTX-2 Community License, which is not OSI-approved; FLUX variants can have different commercial-use restrictions.
- Do not blindly copy all skills or workflows. Audit each skill's `SKILL.md`, requirements, node packs, upstream provenance, code licence, model-weight licence, VRAM estimate and actual readiness before enabling it.
- Do not treat the comment's `comfyanonymous/open-higgsfield` clone URL as the skills source. The skills source is the upstream repository above.

## Department agents

These are logical roles coordinated by one orchestrator. They do not require seven separately hosted LLMs.

| Role | Responsibility | Output |
|---|---|---|
| Studio Director | Intake, route selection, approvals, manifest and production state | Project plan and job graph |
| Story & Script | Premise, hook, script, dialogue and pacing | Script and timed beats |
| Continuity Supervisor | Character, wardrobe, prop, location, palette and voice bible | Locked continuity bible |
| Shot Planner / DP | Framing, lens character, lighting, movement and duration | Shot list and per-shot prompts |
| Visual Artist | Keyframes, image editing, matte and reference assets | Approved stills |
| Motion Supervisor | Image-to-video, text-to-video, camera control and motion routes | Shot clips |
| Audio Producer | Voice, dialogue, music, Foley and captions | Stems, mix and subtitle files |
| Editor | Assembly, grade, titles, aspect ratios and platform exports | Master and delivery copies |
| QC Supervisor | Technical and creative inspection, continuity and defect report | Pass/fail report and fix list |

The Studio Director may delegate to these roles using the configured ANUBIS model. A role is a task boundary, not a promise that an independent autonomous agent or GPU is already running.

## Production routes

### Route A — Open-weight ComfyUI workflow

1. Run ComfyUI preflight against an explicitly configured endpoint.
2. Confirm the required nodes, workflow files and model files are present.
3. Confirm model-weight terms and intended use, especially monetized/commercial use.
4. Select the highest tier that fits the verified worker and the user's compute budget.
5. Generate and approve keyframes.
6. Render shots, then run per-shot QC and continuity checks.
7. Generate audio/subtitles and assemble with FFmpeg.
8. Inspect the actual rendered master and export platform versions.

The upstream tier labels (draft 16 GB, standard 24 GB, max 40 GB) are planning estimates, not guarantees. Actual VRAM varies by model, resolution, quantization, node pack and offloading. Preflight and a small test render are mandatory.

### Route B — Code-first / mobile-friendly production

Use Three.js and procedural geometry/animation for blocky 3D, stylized scenes, camera choreography, title cards and predictable motion. Use screen recording on the phone when browser capture/export support is limited, then finish with FFmpeg or a free mobile editor. This route is the dependable no-GPU/no-paid-generation fallback for the user's Roblox-inspired horror and mystery work; it must not be described as photorealistic AI video generation.

### Route C — Hybrid

Use code-built environments, props, overlays and deterministic motion where exact control matters; use open-weight generation for shots that need complex organic motion or photorealism. Composite and finish in code.

## Runtime and trust boundaries

- **PWA / Windows desktop:** creates projects, collects approvals, displays progress and previews, and requests jobs. It must never contain a ComfyUI secret, model-provider token, Supabase service-role key or tunnel credential.
- **Supabase Edge Function:** authenticates the user, validates allowed job types and project ownership, records job state and mediates signed/short-lived job requests. It does not render video or host model weights.
- **GPU worker:** user-started local/Colab/other explicitly approved worker runs ComfyUI and the selected workflow. Worker access is scoped to a job and should be revocable. A public unauthenticated ComfyUI endpoint is not acceptable.
- **Storage:** generated assets are stored in a private, owner-scoped bucket with signed, expiring preview/download URLs. Keep raw files separate from exports and apply retention/cleanup rules.
- **Manifest:** canonical JSON record in account-scoped storage/database; append job events rather than silently rewriting history.

Do not expose ComfyUI directly to the public internet without authenticated access, rate limits and a narrow worker gateway. Do not send large video payloads through the Edge Function; use signed storage URLs or direct worker-to-storage transfers.

## Job lifecycle

`draft → awaiting_brief_approval → planning → awaiting_shot_approval → preflight → queued → running → quality_check → awaiting_final_review → completed`

Terminal/exception states: `cancelled`, `blocked_missing_route`, `blocked_license`, `blocked_budget`, `failed`.

Every transition records actor, timestamp and reason. Paid resources and any action that can incur a charge require a fresh explicit approval immediately before execution. A previous approval for a creative plan is not consent to spend.

## Manifest minimum

- project ID, owner ID, title, purpose, target platforms, aspect ratio, duration and delivery profile
- script version, story bible version and shot list version
- per-shot prompt, negative prompt, references, seed, workflow ID and model/checkpoint
- code/workflow licence and model-weight licence review status
- worker ID, ComfyUI version, node-pack versions and preflight result
- job status, timestamps, retries, output asset IDs and QC scores
- estimated versus actual GPU minutes/compute units and any approved charge
- approvals, cancellation reason, warnings and final export checksums

## Initial skill adoption policy

Adopt capabilities in this order, only after inspection and test:

**Core first:** `video-director`, `story-bible`, `shot-planning`, `comfyui-preflight`, `comfyui-connect`, `flux3-klein-stills`, `ltx25-image-to-video`, `voiceover`, `subtitles-captions`, `film-assembly`, `shot-qc`, `continuity-check`, `still-qa`.

**Optional later:** camera control, control-to-video, background matte, relighting, image editing, frame interpolation, video upscale, music/SFX, transitions, lip-sync, VFX and multi-GPU dispatch.

**Hold/require special review:** LoRA training, character swaps, MiniMax H3, and any model/node whose licence, consent requirements, territory restrictions or commercial terms are unclear. Do not enable these by default.

Do not vendor third-party skill files until the exact upstream commit is pinned and attribution/licence files are retained. Keep the upstream project as a separately versioned dependency or documented source; do not copy its entire repository into ANUBIS without a per-file licence audit.

## Suggested ANUBIS implementation sequence

### Phase 1 — Foundation (this change)
- Document architecture, agent responsibilities, trust boundaries, job lifecycle and adoption policy.
- Preserve the existing engine's creative and QC rules.
- No live UI, database migration, GPU worker or generation route is claimed by this phase.

### Phase 2 — Read-only Studio UI and data model
- Add a mobile-first Cinematic Studio view with project list, stage, progress, recent outputs and clear blocked/approval states.
- Add owner-scoped project, job, asset and event tables plus RLS policies.
- Add a private storage bucket and signed preview/download flow.
- Add no rendering capability until security and data tests pass.

### Phase 3 — Worker connection and preflight
- Add explicit worker pairing, heartbeat, revocation and capability report.
- Test ComfyUI `/object_info`, route availability, model presence and one low-resolution sample render.
- Never start a cloud runtime or paid resource automatically.

### Phase 4 — Controlled pilot
- Enable the core route set one by one.
- Run a short vertical pilot, compare actual compute/time to estimates, inspect defects and verify license fit.
- Keep paid services disabled unless separately approved by the user.

### Phase 5 — Production automation
- Enable resumable orchestration, bounded retries, audio, assembly, export profiles and QC.
- Add scheduled/background work only after the user approves its autonomy and cost boundaries.

## Acceptance criteria before calling the studio operational

- Existing ANUBIS build and current routes remain unchanged.
- Mobile UI works on the user's iPhone and desktop layout remains usable.
- RLS tests prove one account cannot read another account's projects, jobs or assets.
- No secrets are present in browser bundles, logs or manifests.
- A disconnected/revoked worker cannot accept jobs.
- A paid resource cannot start without explicit approval; no automatic paid fallback exists.
- Preflight fails safely on missing nodes/models.
- A pilot video is actually rendered, inspected and exported; docs-only or dry-run success is not presented as a completed render.
- The final report shows model/licence details, actual compute, QC and known defects.

## Known limitations

- The upstream skills pack is not a guaranteed one-click production service.
- Google Colab GPU availability, runtime duration, GPU type and free access are variable; "zero credits" is not guaranteed.
- The upstream demo used a 96 GB RTX PRO 6000 and about 99 GB of model downloads; it is not evidence that a free T4/L4/A100 session will reproduce the same run.
- A free model/code licence does not guarantee free compute or unrestricted commercial use.
- iPhone is the control device, not the assumed rendering machine.
