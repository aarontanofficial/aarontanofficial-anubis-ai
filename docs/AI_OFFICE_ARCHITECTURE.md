# ANUBIS AI Office — Private Edition

## Workspace boundary
- Initial audience: one authenticated owner only.
- Every task and agent run is keyed to the authenticated Supabase user.
- Row Level Security is enforced in PostgreSQL, not merely in the UI.
- The private workspace is separate from any future company/team edition.

## Departments
**Administration:** Document Analyst, Spreadsheet Analyst, Meeting Secretary and Communications Drafter.

**Marketing:** Marketing Strategist, Creative Director, Content Producer and Marketing Analyst.

**Office Manager:** receives a request, chooses up to three relevant specialists, orders their work, passes findings forward, and synthesises one final deliverable.

## Execution lifecycle
1. An authenticated request creates an owner-scoped office task.
2. Office Manager plans specialist handoffs (maximum three specialists per workflow).
3. Each specialist receives the original request, source material and prior findings.
4. Specialist prompts and outputs are saved as ordered agent runs.
5. Office Manager synthesises a final result.
6. Task status and final output are persisted; an audit event records completion or failure.

Direct specialist assignments skip delegation and run only the chosen specialist.

## Data model
- `office_tasks`: request, department, project link, plan, status and final result.
- `office_agent_runs`: ordered, attributable specialist prompts and outputs.
- Existing `audit_events`: completion/failure audit trail.
- Existing `projects`: optional owner-scoped project context.

## AI provider and cost controls
- Reuses the existing server-side Groq secret and `openai/gpt-oss-20b` model.
- No automatic paid-provider fallback or paid top-up.
- Manager workflows are capped at three specialists, plus planning and synthesis calls.
- Specialist runs are sequential to preserve context and keep concurrency predictable.

## Approval boundary
Agents may prepare analysis, drafts, recommendations and campaign materials. They do not publish, send, schedule, delete, change permissions, deploy, or modify company systems through this workflow. Those operations remain separate, explicit approval-gated actions.

## Current limitations / next phases
- Initial uploads are text-based: TXT, MD, CSV, JSON and LOG. Native DOCX, XLSX and PDF parsing remains a follow-up.
- No external Microsoft 365, Meta, Teams or SharePoint connection is implied.
- Task history is private and persistent; retention/deletion controls should be added before storing highly sensitive business archives.
- A future company edition requires a separate tenant/workspace model and explicit role-based access; it must not weaken this private workspace's RLS.
