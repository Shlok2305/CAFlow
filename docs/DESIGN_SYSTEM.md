# Frontend design foundation

## Product direction

CAFlow keeps stock, sales, purchases, payments and reports together for Indian retail and clothing teams. Its interface should feel precise, grounded and efficient, like a working ledger at a shop counter. The public page explains a real transaction flow; the workspace puts recorded data and next actions first. Thin rules, quiet surfaces and tabular figures provide continuity across modules. Use teal for primary actions and links, and reserve status colours for actual states. Avoid decorative gradients, tilted mockups, generic greetings, repeated uppercase labels and fabricated figures.

This visual refinement applies [Unslop by Damir Sokolovsky (@heydamir)](https://heydamir.design/unslop), licensed CC BY 4.0. The shared CSS tokens and page primitives carry the direction through the application without changing business logic or API contracts.

The interface now uses 4 px corners for cards, inputs, buttons, menus, dialogs and the assistant. This gives the workspace the sharper edge requested for its ledger-like layout; circular loading markers remain circular.

CAF-016B-1 establishes a calm financial workspace. The palette pairs a deep navy navigation rail with a warm neutral canvas and teal actions. Status colours remain distinct from brand colours. The token source is `frontend/app/design.css`; Tailwind 4 exposes the core colours through `@theme inline`. Light and dark themes use the same semantic variables, and the selected theme is stored locally. System preference is the initial default.

Use the primitives in `frontend/src/components/ui` for new work: button, input, select, card, table, badge, native dialog, tooltip, skeleton, notice and empty state. Existing page controls retain their working contracts while shared CSS brings them into the new visual language. Use Lucide icons with visible labels; icon-only controls need an accessible name.

The workspace shell owns navigation, responsive drawer, business switcher, profile controls, breadcrumbs and theme switching. Business roles continue to determine visible navigation. Each dashboard metric still comes from its existing authorized API hook; the new layout adds no calculated or sample values.

CAF-016B-2 carries the tokens through the functional workspace. `SectionHeading` supplies a shared page heading and action area; `ResourceNotice` shows loading skeletons and a retry state. Catalogue, inventory, contacts, transactions, expenses, financial reports, GST, compliance and settings share the same filter, table, form, badge and empty state styles. Destructive actions use the reusable native `ConfirmDialog`. Tables scroll horizontally on narrow screens, while action controls remain reachable. Transaction entry keeps estimated totals visible alongside line items at desktop widths and stacks them on smaller screens. The assistant uses a conversation rail, suggested prompts and source chips from the authorized assistant response. Historical messages retain the backend's source text in their answer body.

Invoice and financial report print styles remove workspace navigation and interactive controls, preserve the document hierarchy and use ink friendly table colours. Chart colours are semantic tokens, so reports remain legible in both themes. Future page work should add to shared tokens and components before introducing module-specific colours.

CAF-016B-3 makes scrollable tables keyboard focusable, keeps native dialog focus within the modal, strengthens visible focus and narrow viewport behaviour, and respects reduced-motion preferences. Search-only list requests wait briefly before dispatch; in-flight requests are cancelled when filters or tenants change. Transaction lines share their initial variant lookup, while local line previews and report charts avoid unnecessary work. Error states expose retry actions and form-level errors are associated with their forms. These improvements target WCAG 2.2 AA principles; a formal accessibility review remains a separate step.
