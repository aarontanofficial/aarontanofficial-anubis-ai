# ANUBIS Dashboard Review Checklist

Use this checklist for every dashboard or major screen refinement. Record findings before implementation and verify them afterward.

## Product purpose
- [ ] Screen purpose is clear in one sentence.
- [ ] Primary information and next action are visible immediately.
- [ ] Live data is distinguished from stale, unavailable, queued, and demo data.
- [ ] No invented metrics, statuses, or activity.

## Structure
- [ ] Information is grouped by task and relationship.
- [ ] Primary action is visually distinct; secondary actions do not compete.
- [ ] No redundant cards, repeated summaries, or decorative empty space.
- [ ] Advanced details use progressive disclosure.
- [ ] Navigation and current location are clear.

## Mobile and tablet
- [ ] 320px: no page-level horizontal overflow.
- [ ] 375px: readable, thumb-friendly layout.
- [ ] 768px: tablet layout uses width intentionally.
- [ ] 1024px and 1280px: multi-column composition improves scan speed.
- [ ] Touch targets are preferably 44×44px or larger.
- [ ] Safe areas, drawers, sticky bars, and nested scrolling behave correctly.
- [ ] No essential action depends on hover.

## Content resilience
- [ ] Long names, IDs, URLs, labels, and errors do not break layout.
- [ ] Missing and empty values have clear representations.
- [ ] Dense tables have intentional scroll/reflow behavior.
- [ ] Truncated content can be fully inspected on touch and keyboard.
- [ ] Metrics use tabular numerals.

## States and accessibility
- [ ] Loading, empty, success, error, offline, stale, focus, disabled, and pressed states are considered.
- [ ] Disabled controls explain why they cannot run.
- [ ] Errors preserve user input and provide recovery.
- [ ] Text and essential UI meet WCAG 2.2 AA contrast.
- [ ] Keyboard focus is visible and logical.
- [ ] Meaning is not conveyed by color alone.
- [ ] Reduced-motion and forced-colors behavior are considered.

## Engineering
- [ ] Existing routes, roles, backend contracts, offline behavior, and desktop/PWA split are preserved.
- [ ] No unapproved dependencies, paid services, or extra polling.
- [ ] Typecheck/build/tests pass.
- [ ] Screenshot/device checks are reported honestly; unverified sizes are marked unverified.
