---
name: anubis-ui-design
description: Design, implement, audit, and refine ANUBIS PWA and desktop UI. Use for dashboard work, responsive layout, visual hierarchy, accessibility, interaction states, and UI quality validation.
---

# ANUBIS UI Design & Quality Skill

Use this skill whenever changing ANUBIS screens, navigation, dashboards, panels, forms, tables, cards, charts, or responsive behavior.

## Product identity and constraints

- ANUBIS is a personal Jarvis-like assistant, not a generic SaaS admin template.
- Keep PWA and Windows Desktop as distinct presentation experiences while sharing tokens, interaction semantics, and brand identity. Do not accidentally port desktop-only HUD/3D treatments into the PWA.
- PWA direction: pearl white surfaces, matte-black readable typography, cobalt/azure accents, restrained forest/deep-pine atmosphere. Use glass only where it improves layering; avoid blanket blur and decorative gradients.
- Desktop may use the more immersive futuristic HUD and guardian/orb presentation already established for that surface.
- Preserve existing routes, Supabase contracts, authentication, roles, offline behavior, notifications, voice behavior, and relay semantics unless the task explicitly changes them.
- Never fabricate telemetry, weather, calendar events, agent activity, task progress, provider health, or relay status. Distinguish live, stale, unavailable, queued, failed, and demo data.
- Free-first: do not add paid UI services, dependencies, API usage, or background polling without explicit approval.
- Mobile-first means actual thumb-friendly use on iPhone and Android tablets, not merely shrinking desktop.

## Mandatory project-fit inspection

Before editing:
1. Read repository instructions and relevant docs; if none exist, do not invent them.
2. Inspect package.json and current framework, dependencies, routes, component conventions, CSS tokens, and icon system.
3. Inspect the target screen and its entry/exit flows, including loading, empty, error, success, offline, and permission states.
4. Identify which behavior belongs to UI and which belongs to existing backend/domain services. Do not move authorization or persistence rules into presentation code.
5. Reuse existing primitives and dependencies. Do not add a library for a problem that can be solved with the current stack.
6. State the purpose of each screen in one sentence and make its primary information/action visible without unnecessary scrolling.

## Dashboard information architecture

- Treat Overview as an operational command center: what is happening, what needs attention, and the next useful action.
- Establish a clear hierarchy: primary assistant/status area, actionable work, project/agent activity, then secondary diagnostics and history.
- Group by user task and relationship, not by equal-sized decorative cards.
- Use progressive disclosure for advanced diagnostics and rarely used controls.
- Avoid redundant navigation, duplicate status summaries, nested cards, and large empty hero areas.
- Keep labels concrete. Prefer “Relay Inbox · 2 queued” over vague “Intelligence activity”.
- Every action must produce visible feedback and a meaningful outcome or recovery path.
- Make current location/section and return path obvious. Keep frequent destinations reachable on touch devices; do not hide essential actions behind hover.

## Visual system

- Use existing design tokens first. If a missing token is needed, add it centrally and reuse it.
- Limit accent colors: cobalt/azure for primary actions and active focus; green only for confirmed healthy/success; amber for attention; red for error/destructive state; neutrals for structure.
- Color is never the only carrier of meaning. Pair state color with text/icon/shape.
- Prefer hierarchy through typography, spacing, alignment, and contrast before shadows, borders, gradients, or animation.
- Use a deliberate type scale, readable line lengths, tabular numerals for changing metrics, stable icon sizing, and consistent spacing/radius/elevation tokens.
- Avoid generic AI-purple gradients, indiscriminate glassmorphism, emoji controls, excessive glow, ornamental charts, and decorative motion.
- Use motion to communicate state or continuity; animate transform/opacity rather than layout. Respect prefers-reduced-motion.
- Keep focus rings visible and high contrast. Ensure keyboard and screen-reader semantics.

## Responsive behavior

Validate at minimum 320, 375, 768, 1024, and 1280 CSS px.
- At 320–375: one clear content column; no horizontal page overflow; touch targets preferably at least 44×44 CSS px; critical navigation/actions reachable; tables become intentionally scrollable or reflowed.
- At 768: tablet layouts use available width without forcing desktop density; preserve readable card/table widths.
- At 1024+: use a deliberate multi-column grid where it improves comparison and scan speed; constrain prose width.
- Use min-width: 0 on flex/grid children; minmax(0, 1fr) for flexible grid tracks; min-height: 0 for nested scroll regions.
- Long labels, IDs, URLs, names, errors, and generated text must wrap, clamp with a way to reveal the full value, or scroll intentionally. Never silently clip important content.
- Avoid fixed heights around variable text. Use stable dimensions only for controls and media where appropriate.
- Drawers/dialogs must contain scroll and not scroll the page behind them. Sticky headers must not obscure focused elements.
- Hover is enhancement only; all essential actions must work by touch and keyboard.

## Interaction and state quality

For every interactive component define:
- default, hover (where supported), focus-visible, pressed, selected, disabled, loading, success, and error states as relevant.
- clear action label and consequence.
- immediate feedback, prevention of accidental destructive actions, and a recovery route.
- empty state with a next action; offline/stale state with last-updated context where possible.
- no silent failures, dead buttons, unexplained disabled controls, or fake progress.
- preserve user-entered values after recoverable errors.
- avoid noisy toasts for routine events; put important state in the relevant surface.

## Accessibility and content resilience

- Target WCAG 2.2 AA for text and essential UI contrast.
- Use semantic headings, landmarks, labels, button/link semantics, keyboard navigation, and visible focus.
- Do not rely on color, hover, animation, or icon alone to convey meaning.
- Respect reduced motion and forced-colors modes.
- Test long and adversarial content: long names, long unbroken tokens, URLs, UUIDs, mixed-language text, missing values, empty arrays, large tables, and error messages.
- Truncated values must be inspectable by touch, keyboard, and assistive technology; title-only tooltips are insufficient.
- Use tabular numerals for aligned or changing metrics.
- Avoid text below 12px for meaningful UI content.

## Implementation discipline

- Make the smallest coherent change that solves the screen-level problem; avoid broad rewrites without evidence.
- Keep styles near components where the repository convention supports it; keep global CSS for tokens and true global behavior.
- Do not add packages unless required and approved.
- Do not change data contracts or polling frequency just to make the UI look populated.
- Keep PWA and desktop branches explicit when their presentation requirements differ.
- Add/update tests for changed behavior where the project supports them.
- Build with the repository's existing scripts and fix all introduced type/build errors.

## Visual QA gate before claiming completion

1. Review the changed screen at 320, 375, 768, 1024, and 1280 widths.
2. Check horizontal overflow, clipped labels, broken grids, awkward scroll nesting, sticky/fixed overlays, and safe-area spacing.
3. Test navigation, buttons, forms, menus, drawers, and keyboard focus.
4. Inspect loading, empty, error, offline, stale, success, and disabled states.
5. Check long strings and dense/empty data.
6. Check contrast, focus visibility, reduced motion, and color-independent state cues.
7. Compare PWA and desktop to ensure the change stayed in the intended surface.
8. Run typecheck/build and relevant tests. Report what was and was not visually verified; never claim screenshot/device validation without actually performing it.

## Upstream references informing this original ANUBIS-specific skill

This file is an original project-specific synthesis, not a verbatim copy of the upstream skills. Consult their current versions when useful:
- Frontend Craft (MIT): https://github.com/ldaume/agentic-engineering-harness/tree/main/skills/frontend/frontend-craft
- Frontend Quality Guardrails: https://github.com/YangsonHung/awesome-agent-skills/tree/main/skills/en/frontend-quality-guardrails
- UX Usability Foundations: https://github.com/hueyexe/frontend-agent-skills/tree/main/ux-usability-foundations
- UI Visual Composition (MIT): https://github.com/hueyexe/frontend-agent-skills/tree/main/ui-visual-composition

The upstream skills are separate works; this project file does not relicense or redistribute their full text. Check each upstream repository's license and notices before copying or vendoring its source.
