# Cabin Trip Planner

## Mobile layout (must check)

Navigation tabs breaking on phones has happened on three sites now. For any UI change:

- Check it at phone width (375px) and tablet width (768px), not just desktop.
- Every nav tab must be visible on screen without scrolling the tab bar. A tab hidden
  off the edge of an `overflow-x-auto` row counts as broken.
- `npm run build && npm run test:mobile` enforces both (no page overflow, every
  `header nav` button inside the viewport). It runs in CI; keep it passing, and extend it
  when you add a new view or nav.

## Checks

`npm run ci` runs typecheck, build, unit/API tests and the mobile checks.
