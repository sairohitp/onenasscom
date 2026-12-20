# onenasscom design system

This file is the single source of truth for how onenasscom looks and behaves. Every screen, in every session, follows it. If a screen needs something this file does not cover, add the rule here first, then build it.

Sources it is built from: Apple Human Interface Guidelines (all 174 pages, mapped in Appendix A), the shadcn/ui component library (inventory in `docs/COMPONENTS.md`), Jenifer Tidwell's *Designing Interfaces* (2nd ed.), Luke Wroblewski's *Web Form Design*, Don Norman's *The Design of Everyday Things*, and the shadcn data-table, calendar and design-system references supplied in `Resources.zip`. Data rules come from Hoffer, Prescott and McFadden, *Modern Database Management* (8th ed.), C. J. Date, *SQL and Relational Theory*, and Martin Fowler, *Patterns of Enterprise Application Architecture* (see `docs/SCHEMA.md`).

---

## 1. Principles

These are the HIG design principles, narrowed to what an internal, data-heavy tool needs.

1. **Content first, chrome second.** Branding defers to content. The name "onenasscom" (lowercase) appears once, in the sidebar header. No logo repeated on pages. (HIG Branding)
2. **Familiar over novel.** Use the standard shadcn component for every job. Never write a one-off control when a component exists. (HIG "Build on what people know", Tidwell preface: "intuitive means familiar")
3. **One way to do a thing, reachable several ways.** Every action is in the visible interface; context menus and keyboard shortcuts are accelerators, never the only path. (HIG Context menus, Keyboards)
4. **Progressive disclosure.** Show what most people need; put the rest one click away (accordion, collapsible, sheet). (HIG Layout, Disclosure controls; Wroblewski "Additional inputs")
5. **Clear feedback, every time.** Every action confirms (toast), every wait shows progress (skeleton, spinner, progress), every failure says why and what to do. (HIG Feedback, Loading; Norman: feedback)
6. **Forgive mistakes.** Destructive actions ask once (alert dialog); routine edits are undoable from the toast. (HIG Undo and redo, Alerts)
7. **Respect privacy.** Show personal data only to people whose role allows it; never put personal data in notifications, URLs or logs. (HIG Privacy, Notifications)

## 2. Tokens

Tokens live in one file, `src/styles/globals.css`, as CSS variables mapped into Tailwind with `@theme inline`. Components use token utilities (`bg-background`, `text-muted-foreground`, `border-border`) only.

**Banned in component code** (enforced by `scripts/lint-design.mjs`, which runs in `npm test`): hex, `rgb()` and `hsl()` colour literals; Tailwind arbitrary values such as `w-[123px]` or `text-[#c93733]`, except in `src/components/ui/` (shadcn source) and charts; inline `style={{ color: ... }}`.

### 2.1 Colour

Neutral-first (shadcn "neutral" base). One accent. Colour never carries meaning alone: every status also has a word or an icon. (HIG Color, Accessibility)

| Token | Light | Dark | Use |
|---|---|---|---|
| `--background` | `oklch(1 0 0)` | `oklch(0.145 0 0)` | Page |
| `--foreground` | `oklch(0.145 0 0)` | `oklch(0.985 0 0)` | Body text |
| `--card` / `--popover` | white | `oklch(0.205 0 0)` | Raised surfaces |
| `--muted` | `oklch(0.97 0 0)` | `oklch(0.269 0 0)` | Table headers, hover, quiet fills |
| `--muted-foreground` | `oklch(0.556 0 0)` | `oklch(0.708 0 0)` | Secondary text (≥ 4.5:1 on background) |
| `--border` / `--input` | `oklch(0.922 0 0)` | `oklch(1 0 0 / 10%)` | Hairlines, field borders |
| `--primary` | `#C93733` (Nasscom red) | `#E0524D` | Primary buttons, links, focus ring, selected tab underline |
| `--primary-foreground` | white | white | Text on primary |
| `--destructive` | `oklch(0.577 0.245 27.3)` | `oklch(0.704 0.191 22.2)` | Delete, errors |
| `--ring` | primary | primary | Focus |
| `--chart-1..5` | neutral greys + red | | Charts: grey series, red only for the highlighted series |

Rules:
- **The accent is reserved** for the one primary action per view, links, focus and the active state. Icons are never coloured (black and white only). Tags and badges are neutral; there are no coloured dots. (User rule, HIG Branding "apply accent judiciously")
- Status badges use neutral styles plus a word: `default` (in progress), `secondary` (open), `outline` (closed), `destructive` (failed or overdue). Red text alone never signals a state.
- Nasscom red on white measures 5.15:1, which passes WCAG AA for body text.
- Dark mode follows the operating system (`prefers-color-scheme`); there is no app-specific appearance switch. (HIG Dark Mode: "avoid an app-specific appearance setting")

### 2.2 Typography

- **Typeface:** the system UI stack: `ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`. HIG asks for system fonts and the fewest typefaces; on a Mac this renders SF Pro, on Windows Segoe UI. Monospace (`ui-monospace, SFMono-Regular, Menlo, monospace`) only for codes such as ticket codes and code blocks.
- **Numbers** in tables, stats and money use `tabular-nums`.
- **No light weights.** 400 body, 500 labels and table headers, 600 titles. (HIG Typography)

| Style | Size / line | Weight | Use |
|---|---|---|---|
| Page title | 20 / 28 | 600 | One per page (`h1`) |
| Section title | 15 / 22 | 600 | Card and section headings (`h2`) |
| Body | 14 / 20 | 400 | Forms, text, sheets |
| Table | 13 / 18 | 400 | Data tables and lists |
| Label | 13 / 18 | 500 | Field labels, table headers |
| Caption | 12 / 16 | 400 | Help text, timestamps, counts |

- Sentence case everywhere: titles, buttons, menu items, column headers. (HIG Writing: one capitalisation rule applied consistently)
- Long text (use case overviews, descriptions) uses the shadcn typography styles with a 70-character measure.

### 2.3 Spacing, size and shape

- **4-point grid.** Allowed steps: 1, 2, 3, 4, 5, 6, 8, 10, 12, 16 (Tailwind units, ×4 px).
- **Page inset:** content never touches the sidebar or the window edge. Page padding is `px-4` (16 px) on phones, `px-6` (24 px) on tablets and `px-8` (32 px) on desktops; vertical rhythm is `gap-6` between page sections. (HIG Tab views: "inset a tab view"; user rule: never edge to edge)
- **Targets:** controls are 36 px tall (`h-9`), compact table controls 32 px (`h-8`); every tap target is at least 44 × 44 px on touch screens (padding grows on touch, the control does not). (HIG Accessibility, Gestures: "make tap targets bigger, not the controls")
- **Radius:** `--radius: 0.625rem` (10 px). Cards 10, controls 8, badges 6, avatars round. Nested corners follow inner = outer − padding, never below half the outer radius.
- **Elevation:** borders, not shadows, separate surfaces. Shadows only on floating layers (popover, dropdown, sheet, dialog). Overlays dim and blur the page (`backdrop-blur-sm`) so focus stays on the task. (HIG Materials, used sparingly)

### 2.4 Motion

- Only purposeful motion: sheets slide, dialogs and popovers fade and scale (shadcn defaults, 150 to 200 ms), skeletons shimmer, toasts slide.
- No motion on frequent interactions (row hover, typing). No bouncing, no scroll-triggered effects.
- `prefers-reduced-motion` turns transitions into instant changes. (HIG Motion: make motion optional)

### 2.5 Iconography

- One set: **lucide-react**, stroke width 1.75, 16 px in controls and 18 px in the sidebar, coloured `currentColor` (black or white). Icon-only buttons always have an `aria-label` and a tooltip. (HIG Icons: consistent weight, alternative text)

## 3. Layout

### 3.1 App shell

```
┌ Sidebar (collapsible, 256 px / 48 px icons) ┬ Header (breadcrumb · search ⌘K · user menu) ┐
│ onenasscom                                   │ Page title          [secondary] [Primary]   │
│ Home                                         │ Tabs / toolbar                               │
│ Work: Programs, Campaigns, Forms, Events      │ Content (inset 16 / 24 / 32 px)              │
│ Directory: Organizations, People, Mail       │                                              │
│ Public: Grants, Use cases                    │                                              │
│ Manage: Teams and access, Audit log, Public  │                                              │
└──────────────────────────────────────────────┴──────────────────────────────────────────────┘
```

- **Sidebar** (shadcn `Sidebar`): functions only, never individual programs, campaigns or forms, and never more than two levels. Collapsible to icons (`⌘B`); becomes a sheet on phones. Nothing critical sits at the bottom. (HIG Sidebars; user rule)
- **Header:** breadcrumb (path control) on the left; global search (`⌘K`, opens the Command palette) and the user menu on the right.
- **Page header:** title, one-line description if useful, then actions on the right: at most one primary button; everything else is secondary or in a "More" menu. (HIG Toolbars: avoid overcrowding, add a More menu)
- **Detail views** open as a **Sheet** from the right on list pages (the list stays visible, so context is preserved), or as a full page for organisation and person profiles. On wide screens the list and detail can sit side by side in a **Resizable** split view. (HIG Split views, Panels, Sheets)

### 3.2 Responsive

Build mobile-first at **375 px**, then check **768 px** and **1440 px** before a screen is done. Each screen has a Playwright screenshot at those widths in `test/e2e`.

| Width | Behaviour |
|---|---|
| < 768 px | Sidebar is a sheet; tables show their 3 priority columns with the rest in an expandable row; filters live in a Drawer; dialogs become drawers. |
| 768 to 1279 px | Sidebar collapses to icons; tables show priority columns plus as many as fit. |
| ≥ 1280 px | Full layout. |

Layout changes keep the same functions at every size. (HIG Layout: keep functionality the same as size classes change)

## 4. Data tables (the main surface)

Every list in the app is the shared `DataTable` (TanStack Table + shadcn `Table`). It follows the HIG "Lists and tables" and "Outline views" rules and the shadcn data-table layouts in `Resources.zip`.

- **No pagination, ever.** Tables scroll endlessly: the server returns rows by cursor (`?after=`), the table loads the next 200 as you near the end, and rows are virtualised so 10,000 rows scroll smoothly. A sticky footer shows "Showing 1,240 of 4,713". (User rule)
- **Toolbar:** search (starts as you type, scoped to this table), filter chips (Popover + Command, multi-select facets), view switch (ToggleGroup: Table · Board · Calendar where relevant), "Columns" menu (show, hide, reorder), group by, Export (CSV, Excel), and a primary "New …" button.
- **Columns:** descriptive sentence-case headers; click to sort (shift-click for multi-sort); drag edges to resize; first column pinned; widths remembered per user. Cells never wrap beyond **two lines**: text truncates with an ellipsis and shows the full value on hover (Tooltip) and in the detail sheet. (HIG: preserve readability of clipped text, expansion tooltip)
- **Rows:** 40 px tall (13 px text). Hover highlights; the selected row stays highlighted while its sheet is open. A checkbox column appears for bulk actions (move, assign, tag, export, delete). Right-click opens a Context menu with the same actions as the row's "…" menu.
- **Relationships are links, not text.** An organisation or person in a cell is a link to its profile with a HoverCard preview. A count (for example, engagements) is a link that opens the filtered list.
- **No redundant columns.** A directory has no Stage, Owner or Due columns. Never repeat the row's title in another column, and never show record IDs.
- **Grouping:** group by any select field (for example, sector or round) with collapsible group headers and per-group counts. (HIG Outline views: expose hierarchy in the first column, remember expansion)
- **Empty, loading and error states:** an `Empty` with a clear next step; `Skeleton` rows while loading; an `Alert` with Retry on failure. (HIG Writing: clear next steps on blank screens)
- **Summary cards** sit above a table only when they answer a question (for example, applications per round), and clicking one filters the table.

## 5. Forms

All forms, from the internal edit sheets to the public application forms, follow *Web Form Design* and the HIG "Entering data" page.

- One column, **top-aligned labels** (the fastest completion), using shadcn `Field`, `FieldLabel`, `FieldDescription` and `FieldError`.
- Group related questions under short section headings; a long form becomes steps (`Questionnaire`) with a progress indicator that shows the current step and the total.
- Ask only what is needed. Mark the few **optional** fields "(optional)" when most are required, or the few required ones "Required" when most are optional, never both.
- Field width hints at the expected answer (a postcode field is short; a description is full width).
- Prefer choices to typing: radio group (≤ 5 options), select or combobox (more), switch for an on/off setting, checkbox for a single yes/no or a hierarchy, slider for scores, calendar for dates.
- Validate **after** the person leaves a field (inline), then again on submit; errors sit under the field in plain words with the fix ("Enter an email address like name@company.com"). A top summary lists every error on submit. Inputs in error get both a red border and an icon (a double cue).
- One primary action ("Save organization", "Submit application"); Cancel is a quiet secondary button; no reset buttons.
- Sensible defaults (today's date, your own team, the current program).
- Help text only for unfamiliar questions, short and visible next to the field.

## 6. Feedback and system states

| Situation | Component | Rule |
|---|---|---|
| Action succeeded | `Sonner` toast | Short past tense ("Organization saved"), with Undo when reversible. 4 s. |
| Destructive action | `AlertDialog` | Title says what happens ("Delete 3 people?"); the destructive button names the action; Cancel is the default. |
| Content loading | `Skeleton` | Same shape as the content; a determinate `Progress` for imports and exports. |
| Short wait in a button | `Spinner` | Button keeps its width and is disabled. |
| Inline notice | `Alert` | For persistent conditions (form closed, payments not set up). |
| Nothing here yet | `Empty` | Says why it is empty and offers the next step. |
| Background job log | `Trace` | Imports, merges and upgrades show step-by-step lines. |
| Activity on a record | `Message` + `Bubble` + `Marker` in a `MessageScroller` | Comments are bubbles; system events (stage changed, merged) are markers. |

Write in a neutral, direct tone. Never "Oops". Never "OK" as a button: name the action. (HIG Alerts, Writing)

## 7. Navigation and search

- `⌘K` opens the **Command** palette everywhere: jump to any function, organisation, person, program, campaign or form; run actions ("New engagement", "Import people"). Shortcuts are shown with `Kbd`.
- Global search is one place (the palette); table search is scoped and says what it searches ("Search 4,713 startups"). (HIG Searching: show the current scope)
- Deep links: every view state that matters (filters, open record, tab) is in the URL, so links can be shared and the Back button works. (Tidwell: Deep-linked State)
- Keyboard: `/` focuses table search, `j`/`k` move between rows, `Enter` opens, `Esc` closes the topmost layer, `⌘S` saves a sheet, `⌘B` toggles the sidebar. Never override browser shortcuts. (HIG Keyboards)

## 8. Accessibility checklist (each screen)

- Text contrast ≥ 4.5:1 (body) and ≥ 3:1 (large text, icons and borders of inputs).
- Every control is reachable and usable by keyboard, in a logical order, with a visible focus ring.
- Every icon-only control has an accessible name; decorative icons are `aria-hidden`.
- Headings form an outline (`h1` per page, then `h2`).
- Status changes are announced (toasts use `aria-live`).
- Charts have a text summary and a table fallback. (HIG Charts, VoiceOver)
- Layout works at 200% zoom without horizontal scrolling of the page (tables may scroll inside their frame).

## 9. Content rules

- The product name is "onenasscom", always lowercase.
- Use Indian number grouping (`1,23,456`) and the ₹ sign for money; dates as "19 Dec 2026"; times in 24-hour IST.
- People are named by full name; organisations by their common name with the legal name in details.
- Never show record IDs, database keys or internal codes in the interface.
- No emoji, no exclamation marks in system copy.

---

## Appendix A. HIG coverage, page by page

Every one of the 174 pages in the HIG repository was reviewed. "Applied" pages shaped the rules above (section numbers in brackets). "Not applicable" pages describe Apple hardware, operating-system surfaces or Apple-only services that a browser-based internal tool cannot use.

### Getting started
| Page | Status |
|---|---|
| Design principles | Applied (§1) |
| Designing for macOS, iPadOS, iOS | Applied: desktop-first density from macOS, touch targets and sheets from iPadOS and iOS (§3.2) |
| Designing for watchOS, tvOS, visionOS, games, iPhone Duo | Not applicable: platforms and devices onenasscom does not target |

### Foundations
| Page | Status |
|---|---|
| Accessibility | Applied (§8) |
| Branding | Applied (§1, §2.1) |
| Color | Applied (§2.1) |
| Dark Mode | Applied: follows the system (§2.1) |
| Icons | Applied (§2.5) |
| Images | Applied: logos rendered at 2× with an `AspectRatio` frame and initials fallback (`Avatar`) |
| Inclusion | Applied (§9: plain language, people-first wording) |
| Layout | Applied (§3) |
| Materials | Applied sparingly: blur only behind overlays (§2.3) |
| Motion | Applied (§2.4) |
| Privacy | Applied (§1.7; role-based visibility in `docs/SCHEMA.md`) |
| Right to left | Applied: `DirectionProvider` at the root with `dir="ltr"`, logical CSS properties (`ms-`, `me-`, `ps-`, `pe-`) so RTL needs no rework |
| SF Symbols | Applied in spirit: one icon family (lucide) at one weight (§2.5); SF Symbols themselves are Apple-only |
| Typography | Applied (§2.2) |
| Writing | Applied (§6, §9) |
| App icons | Not applicable: no installable app icon; the favicon is the red "n" |
| Immersive experiences, Spatial layout | Not applicable: visionOS only |

### Patterns
| Page | Status |
|---|---|
| Charting data | Applied (§8; Chart component with text summary) |
| Collaboration and sharing | Applied: Share copies a deep link; comments thread on records (§6) |
| Drag and drop | Applied: board cards and form questions are draggable, always with a menu alternative |
| Entering data | Applied (§5) |
| Feedback | Applied (§6) |
| File management | Applied: imports and exports; attachments listed with the `Attachment` component |
| Going full screen | Applied: data tables offer a full-screen view (Fullscreen in the table settings menu) |
| Launching | Applied: the app restores the last page and the table's filters |
| Loading | Applied (§6) |
| Managing accounts | Applied: SSO plus email code (`InputOTP`); sign-out in the user menu |
| Managing notifications | Applied: in-app notifications only for assignments and mentions; no marketing notifications |
| Modality | Applied: sheets for editing, dialogs only for short tasks, alert dialogs for destruction (§3.1, §6) |
| Multitasking | Applied: work continues in the background (imports), toasts report completion |
| Offering help | Applied: tooltips on icon buttons, short field help, no help bloat (§5) |
| Onboarding | Applied: empty states teach the next step instead of a tour (§6) |
| Printing | Applied: profile and form-response pages have a print stylesheet |
| Ratings and reviews | Applied: rating questions in feedback forms; no rating prompts in the app |
| Searching | Applied (§7) |
| Settings | Applied: few settings, sensible defaults, task options live with the task |
| Undo and redo | Applied: Undo in toasts for edits, moves and archive |
| Live-viewing apps, Playing audio, Playing haptics, Playing video, Workouts | Not applicable: no media playback, haptics or fitness features |

### Components
| Page | Status |
|---|---|
| Charts | Applied: Chart (Recharts) |
| Image views | Applied: AspectRatio + Avatar |
| Text views | Applied: Typography, selectable text |
| Web views | Applied: embed code for public forms (CodeBlock); no in-app browser |
| Boxes | Applied: Card |
| Collections | Applied: board view and event cards |
| Column views | Applied: organisation hierarchy browser (parent entity → entities) |
| Disclosure controls | Applied: Collapsible and Accordion |
| Labels | Applied: Label, selectable values |
| Lists and tables | Applied (§4) |
| Lockups | Applied: Item (avatar + name + role) |
| Outline views | Applied: grouped tables and the entity hierarchy |
| Split views | Applied: Resizable list and detail |
| Tab views | Applied: Tabs, at most six per view |
| Activity views | Applied: Share menu (copy link, export) |
| Buttons | Applied: Button, ButtonGroup |
| Context menus | Applied: ContextMenu on rows |
| Edit menus | Applied: native browser edit menu kept; text stays selectable |
| Menus | Applied: DropdownMenu; ellipsis on items that open a dialog |
| Pop-up buttons | Applied: Select |
| Pull-down buttons | Applied: DropdownMenu ("More") |
| The menu bar | Applied: Menubar in the form builder (Form · Insert · View) |
| Toolbars | Applied (§3.1, §4) |
| Path controls | Applied: Breadcrumb |
| Search fields | Applied: InputGroup search with scope placeholder |
| Sidebars | Applied (§3.1) |
| Tab bars | Applied: bottom navigation is not used; top Tabs for sections |
| Token fields | Applied: multi-select filters and tag inputs as removable Badges |
| Action sheets | Applied: Drawer on phones for row actions |
| Alerts | Applied: AlertDialog (§6) |
| Panels | Applied: Sheet inspector |
| Popovers | Applied: Popover filters and HoverCard previews |
| Scroll views | Applied: ScrollArea; no nested scrollers in the same direction |
| Sheets | Applied: Sheet editing |
| Windows | Applied: deep links open in a new tab on ⌘-click |
| Color wells | Not used: the app offers no colour choices (accent is fixed) |
| Combo boxes | Applied: Combobox for organisations and people |
| Digit entry views | Applied: InputOTP for sign-in codes |
| Image wells | Applied: logo URL field with preview and fallback |
| Pickers | Applied: Calendar date picker |
| Segmented controls | Applied: ToggleGroup for view switching |
| Sliders | Applied: Slider for evaluation scores and range filters |
| Steppers | Applied: number inputs with ± buttons in ticket capacity |
| Text fields | Applied: Input, Textarea, InputGroup |
| Toggles | Applied: Switch for settings, Checkbox for options, Toggle for filter toggles |
| Gauges | Applied: Progress used as a meter (form response limits, ticket capacity) |
| Progress indicators | Applied: Progress, Spinner |
| Rating indicators | Applied: rating question type |
| Notifications | Applied: in-app notification list (Item) |
| Page controls | Not applicable: carousels show arrows; no page dots needed |
| Activity rings | Not applicable: fitness-only component |
| Dock menus, Home Screen quick actions, Ornaments | Not applicable: macOS Dock, iOS Home Screen and visionOS only |
| Virtual keyboards | Applied indirectly: correct `inputmode` and `type` on fields (email, tel, numeric); the keyboard itself is the system's |
| App Shortcuts, Complications, Controls, Live Activities, Snippets, Status bars, Top Shelf, Watch faces, Widgets | Not applicable: operating-system surfaces |

### Inputs
| Page | Status |
|---|---|
| Keyboards | Applied (§7) |
| Pointing devices | Applied: hover reveals row actions, which are also in menus |
| Focus and selection | Applied: focus ring for fields, highlight for rows (§8) |
| Gestures | Applied: swipe to close drawers; no gesture-only actions |
| Action button, Apple Pencil, Camera Control, Digital Crown, Eyes, Game controls, Gyroscope and accelerometer, Nearby interactions, Remotes | Not applicable: device hardware |

### Technologies
| Page | Status |
|---|---|
| VoiceOver | Applied (§8) |
| Generative AI | Applied as policy: any AI feature added later is labelled, editable and reversible |
| Machine learning | Applied: duplicate suggestions show their reason ("same website") and never merge automatically |
| Maps | Not used: locations are text |
| AirPlay, Always On, App Clips, Apple In-App Purchase, Apple Pay, Augmented reality, CarPlay, CareKit, Game Center, HealthKit, HomeKit, iCloud, ID Verifier, iMessage apps and stickers, In-app purchase, Live Photos, Mac Catalyst, NFC, Photo editing, ResearchKit, SharePlay, ShazamKit, Sign in with Apple, Siri, Tap to Pay on iPhone, Wallet | Not applicable: Apple-only services. Paid tickets use Razorpay; sign-in uses Google and Microsoft. |

## Appendix B. Reading list applied

| Source | What it changed |
|---|---|
| Tidwell, *Designing Interfaces* | Patterns used: Feature, Search and Browse (directory), Dashboard (Home), Settings Editor, Alternative Views (table, board, calendar), Clear Entry Points, Modal Panel, Deep-linked State, Escape Hatch, Breadcrumbs, Titled Sections, Module Tabs, Accordion, Collapsible Panels, Responsive Disclosure, plus the behaviour patterns Safe Exploration (undo), Incremental Construction, Streamlined Repetition (bulk actions) and Keyboard Only |
| Wroblewski, *Web Form Design* | §5 in full: top-aligned labels, required and optional marking, inline validation after entry, one primary action, smart defaults, progressive "additional inputs" |
| Norman, *The Design of Everyday Things* | Signifiers (every clickable thing looks clickable), mapping (actions next to what they affect), feedback (§6), constraints (choices over free text), a consistent conceptual model (organisation → people → engagements) |
| shadcn references (`Resources.zip`) | Mechanical design rules (tokens in one file, lint against hard-coded values, component inventory, build at 375 px first, screenshots at breakpoints); data-table features (summary cards, grouping, column management, inline editing, export); calendar views for events |
| Hoffer et al., Date, Fowler | `docs/SCHEMA.md` |
| Ptolemaeus (ed.), *System Design, Modeling, and Simulation* | Pipelines are modelled as finite-state machines: each stage has allowed next stages, and every transition is recorded (history) |
