# RideScape

Client-only offline PWA: indoor bike trainer with routes, maps and Street View.

## Commands
Node tooling runs in Docker via the `Makefile`: `make install`, `make dev`, `make test`, `make lint`, `make lint-fix`. `make dev` builds with `DEBUG=true`; simulators show only in a DEBUG build.

## Stack
Vite + React + TypeScript, Tailwind CSS, shadcn/ui (`base-nova`, neutral, orange accent), lucide icons, MapLibre, Recharts. Logic lives in `src/core` with tests.

## Code
- Never add comments unless absolutely critical — and even then, as short as possible.
- Prefer self-documenting code (clear variable and function names) over inline text comments.
- No history tracking in comments or documentation.

## UI conventions
- Must look good on phone, tablet and desktop, portrait and landscape. Content uses the full width with responsive grids.
- Light and dark theme; default follows the system.
- Show a metric only when its source exists.
- Mutually exclusive options: one button whose icon changes, with a tooltip. If the icon is not obvious, use a switch with text labels; phones show no tooltips. Secondary actions are small ghost icon buttons grouped in a corner.
- No browser `prompt` / `confirm` / `alert`. Use dialogs; errors are toasts.
- Navigation goes into browser history (URL hash). Dialogs and the drawer close on Back. Details open as pages with a Back button, not popups.
- Charts: use the shared chart code. No tooltip animation or lag. Tooltip lines are titled (`Name: value unit`), the chart's Y metric first. Hover is synced across all charts on a page and shown as a dot on the map.
- Maps: use the shared map component. Start and end flags. Embedded maps need Ctrl+scroll to zoom and two fingers to pan. Dark map style in dark mode.
- Reuse shared components between screens so they cannot drift.
- Values are stored metric. Units, date and time format are applied only at display/input, in one place (`src/core/format.ts`).
