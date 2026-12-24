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

## Monochrome refresh — December 2026

The shared UI uses neutral black, white and grey tokens in both themes, Geist Sans for interface text and Geist Mono for ledger details. Public sections use a 1.618:1 desktop proportion and stack on mobile. Sharp corners, hairline dividers and generous spacing replace coloured chrome. Semantic error and warning colours remain meaningful.

The homepage now includes connected-record workflow, capabilities, retail/clothing use cases, access controls, FAQs and a closing signup action. No financial figures or testimonials are invented. Shared custom selects replace visible system selects, retaining form values, change handlers and required validation through a hidden control. Dropdowns support arrows, Home/End, Enter, Escape and initial-letter navigation.

Design guidance: unslop by Damir Sokolovsky (CC BY 4.0) and the anti-ui-slop craft checks. Browser checks covered desktop/mobile homepage, FAQ expansion and mocked onboarding dropdown selection; no business records were written.

Responsive correction: page canvas is now pure white (#fff) or pure black (#000). Primary-button foregrounds invert with the theme. The sidebar follows the selected theme. Homepage hero and workflow use a bordered grid; form/filter tracks have explicit min-width constraints and consistent alignment. Browser checks at 390, 768 and 1440px covered homepage, catalogue and product form in both themes using intercepted synthetic API responses, with no horizontal page overflow. Dropdown positioning accounts for available viewport space. Removed an internal resource key from spread UI props to eliminate a React warning.

Navigation refinement: business selection uses the shared custom dropdown at the top of the sidebar, followed by Add business. The bottom account menu provides settings and logout, with Escape and outside-click dismissal. The desktop header contains only the theme control; mobile retains its navigation button. The drawer supports custom dropdowns in the modal top layer. Homepage spacing and heading hierarchy are refined for narrow screens. Verified sidebar switching and account opening with synthetic intercepted responses at desktop/mobile sizes; no database writes.

Compact workspace density: screen-only shared rules reduce page headings to 28px, panel padding to 20px (16px mobile), metric gaps to 12px, and desktop inputs/buttons to 40px. Mobile controls retain 44px targets and 16px input text. Filters use bounded widths with a wider search field; forms use three columns on wide screens, two on tablets and one on phones. Table rows, summary cards and chart heights are tightened. Hover, disabled and keyboard-focus states remain explicit. Print rules are unchanged. Synthetic browser checks covered products, product creation, expenses and sales creation at 1440/768/390px without horizontal page overflow.

Overview refinement: a featured month-to-date revenue card anchors the financial summary, followed by operating panels and a compact balances/action column. Existing authorized summary services supply every figure. Current inventory valuation is labeled separately from monthly metrics; unavailable costing remains explicit. Inventory alerts and records link to their existing modules. Responsive checks at 1440/768/390px used intercepted synthetic fixtures without database writes.

Overview density correction: replaced the high-contrast revenue feature with three equal ledger cells, reduced figures to 20–24px, removed redundant section labels, and tightened headers/actions to 12–16px spacing. Desktop financial summary measures 114px high in the synthetic browser fixture; desktop/mobile checks show no horizontal overflow. Existing data, reporting periods and authorization remain unchanged.

Palette refinement: light mode uses a light-grey canvas (#f1f1f1), grey navigation (#eee), pale-grey panels (#f8f8f8) and restrained black accents. Dark mode retains a black canvas with dark-grey panels (#181818), raised surfaces (#242424) and white text. Decorative diagonal arrows are removed from the homepage and overview; the inventory shortcut is an explicit text link. Semantic warnings and errors remain distinct.

Shared field-panel pattern: bordered grey filter panels use responsive grid tracks, consistent 16px gaps and top-aligned labels. Text, date, password and custom-select controls share 44px height, 8px label spacing, square edges and dedicated white/near-black field surfaces. Textareas retain resizing; mobile inputs use 16px type. Product filter top edges and heights verified in both themes; products, product/sales forms, expenses and login checked at desktop/mobile widths without overflow. Checks used synthetic intercepted API responses, with no database writes.

Corner refinement: controls use a subtle 4px radius and enclosing cards, filter grids and panels use 6px. Internal ledger dividers stay square to preserve continuous grids.

AI discovery: the assistant has a dedicated highlighted link above sidebar navigation groups, plus a compact overview introduction and Open AI assistant action. Both entry points respect existing employee restrictions. Light mode now uses off-white canvas (#f8f7f4), pale surfaces (#fcfbf8) and a neutral sidebar (#f3f2ee); dark theme is unchanged.

Neo-Swiss grid direction: equal filter columns with visible separators, stronger heading/table rules, consistent form spacing, a 2:1 desktop overview grid, and aligned financial ledger cells. Small outer radii and the off-white/dark palettes remain. Mobile fields stack with horizontal separators. Verified product filters and forms at 1440, 768 and 390px using synthetic responses.

Reference-inspired sidebar: inset 12px-radius panel, text-led navigation with subtle right chevrons, small section labels, and quiet active-row fill. The AI entry retains its distinctive icon and position. Mobile uses an inset modal drawer with an independently scrolling navigation area and bottom account menu. Business switching and role-based filtering remain unchanged. Browser checks covered desktop/mobile rendering, dropdown selection and drawer dismissal.

Sidebar correction: removed outer gaps and corner rounding. Desktop collapse toggles between full navigation and a 68px icon rail with labeled links, tooltips, account popup and a business-switch expansion action. Mobile retains a full labeled drawer flush to the viewport. Browser checks confirmed x/y=0, zero outer radius, icon visibility, account popup and expansion.

Latest sidebar reference: expanded navigation uses 21px primary links, 14px secondary links, whitespace between groups and restrained active text rather than filled rows. Group labels remain available to assistive technology. Flush square edges, icon-only collapse, the business picker and account menu are preserved. Browser checks confirmed rendering, collapsed icons and mobile labels without overflow.

Collapsed sidebar tooltips use theme surfaces and text, replacing browser-native titles. Labels appear on hover or keyboard focus, render outside the scrolling rail, and dismiss on Escape, blur, click or scroll. The tooltip itself can be hovered. Tested light/dark colours and keyboard dismissal using synthetic browser fixtures.

Public homepage editorial refresh: referenced PeakDrip's local Editorial.tsx and typography-led composition. Replaced the centered decorative grid with left-aligned display type, asymmetric sections, a receipt-inspired illustration, module rows and a dedicated AI section. No financial sample figures are presented. Brand now uses existing authenticated state to link to /dashboard when signed in, otherwise /. Verified logo navigation and desktop/mobile homepage layout.

Overview refinement: removed the assistant promotion banner (sidebar AI access remains), replaced the date rule with a This month at a glance heading, readable date range and Financial reports button. Sidebar toggle now uses X while expanded and Menu while collapsed. Reporting queries and periods are unchanged.

Removed standalone horizontal decorative rules from workspace page headings, top navigation, sidebar grouping, form section headings and public editorial sections. Spacing provides separation; control outlines, table structure and printed documents remain intact.
Personal profile and password controls live on /account-settings. The sidebar account menu links there and to separate business settings. Overview focuses on business totals, including recorded payments and outstanding balances.
