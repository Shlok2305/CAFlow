# Frontend design foundation

CAF-016B-1 establishes a calm financial workspace. The palette pairs a deep navy navigation rail with a warm neutral canvas and teal actions. Status colours remain distinct from brand colours. The token source is `frontend/app/design.css`; Tailwind 4 exposes the core colours through `@theme inline`. Light and dark themes use the same semantic variables, and the selected theme is stored locally. System preference is the initial default.

Use the primitives in `frontend/src/components/ui` for new work: button, input, select, card, table, badge, native dialog, tooltip, skeleton, notice and empty state. Existing page controls retain their working contracts while shared CSS brings them into the new visual language. Use Lucide icons with visible labels; icon-only controls need an accessible name.

The workspace shell owns navigation, responsive drawer, business switcher, profile controls, breadcrumbs and theme switching. Business roles continue to determine visible navigation. Each dashboard metric still comes from its existing authorized API hook; the new layout adds no calculated or sample values. Future page redesigns should reuse tokens and primitives instead of adding page-specific colours.
