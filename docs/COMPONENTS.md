# onenasscom component inventory

Every shadcn/ui component (new-york v4 source, copied into `src/components/ui/`) and where onenasscom uses it. **Pagination is deliberately excluded**: tables scroll endlessly (see `docs/DESIGN.md` §4). `npm test` runs `scripts/check-components.mjs`, which fails if any component below is not imported by at least one screen.

Rules:
- Use the component for its job; never hand-roll a control that exists here.
- Do not edit files in `src/components/ui/` except to swap icon imports or tokens; build app-specific pieces in `src/components/app/`.
- New component? Add a row here first.

| Component | Where it is used |
|---|---|
| Accordion | Form builder question settings; Public use case details |
| Alert | Persistent notices: form closed, payments not set up, mail not configured, read-only access |
| Alert Dialog | Every destructive confirm: delete, archive, merge, remove member |
| Aspect Ratio | Event cover images, organisation logo frames |
| Attachment | Source documents and pitch decks on records; import file drop |
| Avatar | Users, people and organisations (initials fallback) |
| Badge | Stage, status, type, tags |
| Breadcrumb | Page header path on every page |
| Bubble | Record comment thread |
| Button | All actions |
| Button Group | Table toolbars (Import · Export), board column actions |
| Calendar | Date picker, Events calendar view |
| Card | Home stat cards, program cards, event cards |
| Carousel | Home "Upcoming events" strip |
| Chart | Home and program dashboards, campaign funnel |
| Checkbox | Row selection, checkbox questions, single yes/no fields |
| Code Block | Form embed and share snippets; audit log detail |
| Collapsible | Sidebar groups, advanced filters |
| Combobox | Organisation, person and SPOC pickers |
| Command | `⌘K` palette; filter option lists |
| Context Menu | Right-click on table rows and board cards |
| Data Table | Every list: organisations, people, engagements, applications, use cases, responses, registrations |
| Date Picker | Date fields and filters |
| Dialog | Short create flows: new program, new campaign, new event |
| Direction | Root provider (`dir="ltr"`) |
| Drawer | Phone layouts: filters and row actions |
| Dropdown Menu | Row "…" menu, user menu, "More" menus |
| Empty | Every empty list or search with no result |
| Field | Every form layout (label, description, error) |
| Hover Card | Preview of a linked organisation or person |
| Input | Text inputs |
| Input Group | Search boxes, URL and currency inputs |
| Input OTP | Email sign-in code |
| Item | People lists on organisation profiles; notifications; team members |
| Kbd | Shortcut hints in the palette, tooltips and menus |
| Label | Labels outside Field (switch rows, checkbox rows) |
| Marker | System events in the record activity thread |
| Menubar | Form builder (Form · Insert · View) |
| Message | Activity thread entries |
| Message Scroller | Activity thread container that keeps the newest entry in view |
| Native Select | Public forms on phones; compact filters |
| Navigation Menu | Public site header (Use cases · Grants · Events) |
| Popover | Filter chips, column chooser, date picker |
| Progress | Imports, campaign send progress, ticket capacity, form response limit |
| Questionnaire | Public multi-step application forms |
| Radio Group | Single-choice questions, campaign audience choice |
| Resizable | List and detail split on wide screens |
| Scroll Area | Sidebar, sheet bodies, long menus |
| Select | Standard pickers: stage, type, role, team |
| Separator | Section dividers in menus, sheets and toolbars |
| Sheet | Record inspector; settings panels; mobile sidebar |
| Sidebar | App navigation |
| Skeleton | Loading state of every page and table |
| Slider | Evaluation scores; numeric range filters |
| Sonner | Toasts with Undo |
| Spinner | Buttons while saving; infinite-scroll footer |
| Switch | On/off settings (form open, publish, required) |
| Table | Base of Data Table and small static tables |
| Tabs | Page sections (profile tabs, program tabs, settings tabs) |
| Textarea | Long text fields, notes, mail body |
| Toast | Alias of Sonner (shadcn deprecated Toast in favour of Sonner) |
| Toggle | "Only mine" and "Show archived" filters |
| Toggle Group | View switch: Table · Board · Calendar |
| Tooltip | Icon-only buttons; truncated cell text |
| Trace | Import, merge and upgrade job logs |
| Typography | Long-form text: use case overview, descriptions, public pages |
| ~~Pagination~~ | Not used, by decision: tables scroll endlessly |
