# onenasscom feature repository

Every requirement of the five reference specifications, grouped into features by what they do and why. Built by `docs/features/build.py` from `features.py` (the features) and `requirements.json` (the requirements as extracted); `catalogue.json` is the machine-readable result.

| Source | Requirements |
|---|---|
| Accubate SRS | 137 |
| Explara SRS | 353 |
| ProGull whitepaper | 21 |
| Sched SRS | 301 |
| Tracxn SRS | 242 |
| Total | 1054 |

Withdrawn requirements and acceptance tests are kept in the catalogue but not counted.

| Status | Features | Requirements |
|---|---|---|
| have | 77 | 584 |
| partial | 37 | 418 |
| build | 0 | 0 |
| na | 4 | 52 |

## Shell

### Application frame (have)

**Intent.** Every signed-in page shares one header, rail and footer so people always know where they are.

**How it works in onenasscom.** Header, collapsible rail, footer and skip link on every page; rail becomes a drawer on phones; panels open full width on phones; content centred on wide screens.

**Sources.** A:4.4.1, A:4.4.6, A:4.4.7, A:4.4.8, A:4.6.1, A:4.6.2, A:4.6.3, E:3.12.1, E:3.12.2, E:3.12.4, E:3.12.5, S:3.4.5, S:4.1.4, S:22.4.1, S:22.4.5, T:4.8.1, T:4.8.2, T:4.8.3

### Access decisions and redirects (have)

**Intent.** A person reaches only what their access allows, and is told why when sent elsewhere.

**How it works in onenasscom.** Modules a person cannot open are hidden; a workspace link opened while signed out asks for sign-in and returns to it; a participant or non-administrator who opens a page they may not use is taken to the first page they may open, with a notice naming the reason and who grants access; every request is checked on the server.

**Sources.** A:17.1.1, E:3.12.3, E:3.12.6, E:25.2.2, E:25.4.1, S:22.1.1, T:18.5.1

### Module launcher and product search (have)

**Intent.** People find any module or page by name, even ones they rarely use.

**How it works in onenasscom.** A Product search page lists every module and page with a filter box; the rail groups sub-pages in flyouts.

**Sources.** E:4.2.1, E:4.2.3, E:4.3.1, E:4.4.3, T:4.8.4, T:4.8.5, T:4.8.6, T:4.8.7

### Global search (have)

**Intent.** Any record is one keystroke away.

**How it works in onenasscom.** Cmd/Ctrl+K or / opens search (on a list page / focuses that list's search); scope chips for organizations, people, events, records and pages; recent searches shown before typing and removable one by one; advanced search with entity, field, operator (contains, starts with, exact, excludes) and keyword, over a fixed list of searchable fields.

**Sources.** A:4.4.2, A:4.4.3, A:4.4.4, T:4.9.1, T:4.9.2, T:4.9.3, T:4.9.4, T:4.9.5, T:4.9.6, T:4.9.7, T:4.9.8, T:19.2.1, T:19.2.2

### Notifications (have)

**Intent.** People hear about what needs them without checking every module.

**How it works in onenasscom.** Bell with unread count capped at 9+; notifications grouped by day and filtered by module.

**Sources.** A:4.4.5, A:4.4.12, A:4.4.13, T:4.9.9

### Help menu (have)

**Intent.** Help is one click away from every page.

**How it works in onenasscom.** Help menu with the support form, keyboard shortcuts, feature guide and contact routes; product feedback rating 0 to 10 that can be dismissed.

**Sources.** E:3.12.7, S:4.6.1, S:4.7.1, S:4.7.2, T:4.9.10

### Account menu and theme (have)

**Intent.** Personal settings and sign-out are always in the same place.

**How it works in onenasscom.** Account menu shows name and email, profile, privacy, dark mode switch and log out that ends every session of the browser.

**Sources.** E:4.4.2, S:4.4.1, S:4.4.2, S:4.4.3, S:4.4.4, S:4.5.1, S:4.5.2, T:16.7.5, T:16.7.6

### Exports panel (have)

**Intent.** Large exports finish in the background and are easy to find again.

**How it works in onenasscom.** Whole-list exports that are not fully loaded are prepared in the background (up to 50,000 rows) while the person keeps working; the file is stored for 30 days and listed in the Exports panel in the header, with status and a download link, and under Account, Exports. Only the person who made an export, or an administrator, can download it.

**Sources.** E:25.1.3, T:4.9.11, T:6.13.6

## Home

### Actions required and evaluations (have)

**Intent.** Staff start the day with what is waiting on them.

**How it works in onenasscom.** Home lists open items with a View button and pending evaluations.

**Sources.** A:4.4.9, A:4.4.10, A:4.4.11

### Tasks (have)

**Intent.** Work assigned between colleagues is tracked to completion.

**How it works in onenasscom.** Tasks filter by assigned to me and assigned by me.

**Sources.** A:4.4.14

### Personal dashboard (have)

**Intent.** Home adapts to each person: shortcuts, watched records and setup progress.

**How it works in onenasscom.** Customisable quick access shortcuts; resource panel of my lists, boards and saved searches with a plus to create; feed of updates on followed organisations; onboarding checklist with count completed; greeting by first name.

**Sources.** E:4.2.2, S:4.1.1, S:4.1.2, S:4.1.3, T:5.4.1, T:5.4.2, T:5.4.3, T:5.4.5, T:5.4.6, T:5.4.7, T:5.4.9, T:5.4.10, T:5.4.12

## Lists

### Shared table behaviour (have)

**Intent.** Every list behaves the same, so one learnt habit works everywhere.

**How it works in onenasscom.** Count beside the title; sort by column; row ticks kept across loads; toolbar actions need ticked rows; bulk actions replace the toolbar when rows are ticked; endless scroll keeps visible rows in place; name column stays put when scrolling sideways.

**Sources.** A:3.4.1, A:3.4.2, A:3.4.3, A:5.3.12, E:5.3.2, E:8.3.2, E:8.3.3, E:8.3.4, E:8.3.5, E:8.3.7, E:9.3.5, E:25.1.1, T:6.11.1, T:6.11.4, T:6.11.5, T:6.11.12, T:18.4.3, T:19.2.5, T:19.2.6

### Views, columns and density (have)

**Intent.** People shape a list to their task and find it the same way next time.

**How it works in onenasscom.** Table, card and grid views of one result set; the last view chosen is remembered across lists and devices; column picker, column order and named column presets saved per person; relaxed, comfortable and compact density; a summary line above the list with the count, loaded rows and sort.

**Sources.** A:6.4.4, E:5.2.7, E:8.5.1, E:8.5.2, T:6.11.2, T:6.11.3, T:6.11.6, T:6.11.7, T:6.11.8, T:6.11.9, T:16.4.7, T:19.2.4

### Shareable list addresses (have)

**Intent.** A copied link opens the same list a colleague sees.

**How it works in onenasscom.** Filters, sort, layout and search are kept in the page address and restored when the link is opened; parameters a page does not know show as a warning chip that removes them.

**Sources.** T:3.8.1, T:3.8.2, T:3.8.3, T:3.8.4, T:19.2.3

### Filters (have)

**Intent.** Narrow a long list quickly and see the effect before applying.

**How it works in onenasscom.** A Filters side panel groups filters by theme with a finder; record count beside each option; several choices per filter; match all (AND) or any (OR); predefined regions select their countries; the number of matches shows before applying and Apply stays disabled until something changes; applied filters show as removable chips with Clear all; a warning chip when a parameter does not apply to the page. Gap: the full panel is on Organizations; other lists keep their filter buttons with the same chips.

**Sources.** A:3.4.4, E:8.4.1, E:8.4.2, E:8.4.3, E:9.3.3, E:9.7.4, T:6.12.1, T:6.12.2, T:6.12.3, T:6.12.4, T:6.12.5, T:6.12.6, T:6.12.7, T:6.12.8, T:6.12.9, T:6.12.10, T:16.4.9, T:19.2.7, T:19.2.8

### Saved searches and alerts (have)

**Intent.** A search worth repeating is saved and watched.

**How it works in onenasscom.** Save a filtered list under a name; open it from Home; get an email and a notification when new records match.

**Sources.** T:6.13.7, T:6.13.8, T:6.13.12, T:12.12.12, T:16.4.4, T:19.2.12

### Export with field choice (have)

**Intent.** Data leaves the platform in the shape the reader needs, and every export is accounted for.

**How it works in onenasscom.** Export the ticked rows or the whole list; choose fields with Select all and Clear all; CSV and Excel; an internal-use statement must be ticked; exports are logged with their filters and can be repeated.

**Sources.** A:17.1.8, E:8.3.8, E:8.3.9, E:8.8.1, E:8.8.2, E:8.8.3, E:8.8.4, E:9.6.1, E:9.6.2, E:9.10.1, E:25.3.6, T:6.13.1, T:6.13.2, T:6.13.3, T:6.13.4, T:6.13.5, T:6.13.9, T:6.13.10, T:6.13.11, T:12.12.1, T:12.12.2, T:12.12.3, T:12.12.4, T:12.12.10, T:16.4.1, T:16.4.2, T:16.4.3, T:18.5.6, T:19.2.10, T:19.2.11

### Record preview over the list (have)

**Intent.** Check a record without losing your place in the list.

**How it works in onenasscom.** A preview icon opens the record in a side panel with a link to the full page; closing returns to the same scroll position.

**Sources.** E:8.6.1, S:3.6.1, S:3.6.4, T:6.11.13, T:8.11.6, T:8.11.7

### Plain-language list refinement (partial)

**Intent.** Ask for a list in words instead of building filters.

**How it works in onenasscom.** An ask bar turns a sentence into filters on the current list, shows what it applied and what it could not, and links to the full question as a report. Gap: built on the Organizations list only; other lists still use their filter chips.

**Sources.** T:6.11.14

## Shell

### Loading, empty, saved and error states (have)

**Intent.** People always know whether data is loading, missing, saved or failed.

**How it works in onenasscom.** Skeletons while loading; empty states that name the missing record or the filters that hid it, with a create or clear button; drafts kept on the device for forms; required fields marked with an asterisk; focus moves into opened forms and Escape closes them; a notice with Retry and the Status page after 10 s without data; clear messages for too many requests and server errors; recovery steps with a status link when the app cannot load.

**Sources.** A:3.4.7, A:3.4.8, A:3.4.9, E:5.2.6, E:5.3.5, E:12.3.4, E:23.7.7, E:25.5.4, S:3.6.2, S:3.6.3, S:3.6.5, S:22.3.2, T:3.8.6, T:3.8.7, T:3.8.8, T:3.8.9, T:18.4.2, T:18.4.4, T:18.4.5

## Applications

### Pipeline workspace and list (have)

**Intent.** Work an application pipeline round by round.

**How it works in onenasscom.** One pipeline at a time; change pipeline with status filter; round stepper filters the list; journey column; filters on status, stage, source and form answers; edit columns; bulk actions disabled until rows are ticked.

**Sources.** A:5.3.1, A:5.3.2, A:5.3.3, A:5.3.4, A:5.3.5, A:5.3.6, A:5.3.7, A:5.3.8, A:5.3.9, A:5.3.10, A:5.3.11

### Round quick settings (have)

**Intent.** Round behaviour changes at once without a save step.

**How it works in onenasscom.** Switches save at once and show Saved; add application form; auto promote; communication mails per event.

**Sources.** A:5.4.1, A:5.4.2, A:5.4.3, A:5.4.4, A:5.4.5

### Send announcement from a pipeline (have)

**Intent.** Mail exactly the applicants a filter shows.

**How it works in onenasscom.** Scope dialog defaulting to matching filters; de-duplicated recipients with untick; data-file merge; 5 MB attachment cap; unsubscribe tag added; cancel discards.

**Sources.** A:5.5.1, A:5.5.2, A:5.5.3, A:5.5.4, A:5.5.5, A:5.5.6, A:5.5.7, A:5.5.8, A:5.5.9

### Application record (have)

**Intent.** Everything about one application on one page.

**How it works in onenasscom.** Round journey, read-only submitted form, comments defaulting to Admin only, previous and next, documents by round, evaluations hidden from the startup.

**Sources.** A:5.6.1, A:5.6.2, A:5.6.3, A:5.6.4, A:5.6.5, A:5.6.6, A:5.6.7

### Analytics, marketing, mails and requests (have)

**Intent.** See how a call performs and who needs a reply.

**How it works in onenasscom.** Chart card per field; reference link visits split by outcome; mail log filters; requests open on Pending.

**Sources.** A:5.7.1, A:5.7.2, A:5.7.3, A:5.7.4

## Startups

### Startup workspace (have)

**Intent.** Track each onboarded startup through its programme.

**How it works in onenasscom.** List with logo, founder, onboarding date, inline status and milestone progress; status filters; list and grid; tasks with founder shortcut and defaults; profile completion; documentation by category; engagements with staff-only resources.

**Sources.** A:6.4.1, A:6.4.2, A:6.4.3, A:6.4.5, A:6.4.6, A:6.4.7, A:6.4.8, A:6.4.9, A:6.4.10, A:6.4.11

## Mentoring

### Mentoring relationships and meetings (have)

**Intent.** Run anchor and one-time mentoring and see whether it happens.

**How it works in onenasscom.** Relationship cards with type, mentor, mentees, status; scheduling only when ongoing; meetings by day; mentor usage; completed and cancelled meetings by month.

**Sources.** A:7.3.1, A:7.3.2, A:7.3.3, A:7.3.4, A:7.3.5, A:7.3.6

## Events

### Event list (partial)

**Intent.** The working entrance to every event, with its headline numbers.

**How it works in onenasscom.** Upcoming and past sections; card and list views; cards show banner, visibility, status, mode, title, dates, city, category, map link, registrations and revenue; search by name; sort by created, start, end, status or name; my access shown; empty states with Create event; title opens the public page.

**Sources.** A:8.3.1, E:5.2.1, E:5.2.2, E:5.2.3, E:5.2.4, E:5.2.5, E:5.2.8, E:5.3.1, E:5.3.3, E:5.3.4

### Create an event (partial)

**Intent.** Start an event with the decisions that cannot wait.

**How it works in onenasscom.** Category and sub-category required; Active and Public on and mode Physical by default; dates optional with Not decided yet; time zone required; event address proposed from the name; event types Registration, Ticketing and RSVP; on-platform registration needs a form and a mail; external link sends people away; the creator becomes an event admin.

**Sources.** A:8.3.2, A:8.3.3, A:8.3.4, A:8.3.5, A:8.3.6, A:8.3.7, E:5.4.1, E:5.4.3, S:4.2.1, S:4.2.2, S:4.2.3, S:4.2.4, S:4.3.1, S:4.3.2, S:16.11.2

### Event workspace and setup checklist (partial)

**Intent.** One frame per event guides an organiser from empty event to live.

**How it works in onenasscom.** Event workspace with side menu grouped by stage and current page marked; countdown in days; five setup steps with count completed and next step opened; Create new menu for session, ticket, invitation and page; preview opens the public page; banner while the event is unpublished.

**Sources.** S:3.4.1, S:3.4.2, S:3.4.3, S:3.4.4, S:3.4.6, S:5.1.1, S:5.1.2, S:5.1.3, S:5.1.4, S:5.1.5, S:5.1.6, S:5.2.1

### Event overview numbers (have)

**Intent.** See at a glance whether an event is on track.

**How it works in onenasscom.** Registrations, revenue in event currency, sales state of each ticket type, page visits, incomplete orders and registrations per day chart.

**Sources.** E:6.2.1, E:6.2.2, E:6.2.3, E:6.2.4, E:6.2.5, E:6.2.6

### Event details and page content (partial)

**Intent.** The public page always shows the current, complete details.

**How it works in onenasscom.** Saved details show on the public page at once; sessions; sponsors; video gallery; SEO title, description and keywords; KYC and tax details; tracking script on landing and confirmation pages; every change written to the event activity log.

**Sources.** E:6.3.1, E:6.3.4, E:6.3.6, E:6.3.7, E:6.3.8, E:6.3.9, E:6.3.10, E:6.3.11, S:16.3.1, S:16.3.2

### Registration rules (partial)

**Intent.** Keep registrations to the people and numbers intended.

**How it works in onenasscom.** Unique buyer and unique attendee switches; allowed email list or domain list; invite-only sign-up; double booking of sessions refused when switched off; schedules can be frozen.

**Sources.** E:6.3.2, E:6.3.3, E:6.3.5, S:16.1.2, S:16.2.1, S:16.2.2, S:16.4.3

### Ticket types (partial)

**Intent.** Sell or give places in any structure the event needs.

**How it works in onenasscom.** Unlimited ticket types; free, paid and donation; inventory stops sale at zero and never oversells under concurrent orders; sale period per type; group by category; buyer pays fee switch; offline payment by cheque, bank deposit or at venue; access rules by day and session type.

**Sources.** E:6.4.1, E:6.4.2, E:6.4.3, E:6.4.5, E:6.4.6, E:6.4.7, E:6.4.8, E:25.1.4, E:25.6.4, E:25.6.5, S:7.7.1, S:7.7.2, S:7.7.3

### Discounts and coupons (have)

**Intent.** Reward early or bulk buyers and partners without manual refunds.

**How it works in onenasscom.** Code, bulk and flat discounts with limits and dates; a valid coupon reduces the ticket price; discount codes can be sent to past attendees.

**Sources.** E:6.4.4, E:7.2.4, S:7.7.4

### Registration and attendee forms (partial)

**Intent.** Collect exactly what the event needs about each buyer and each attendee.

**How it works in onenasscom.** Buyer form per event; attendee form asked per ticket; builder with intro message up to 1,024 characters with counter, required first name, last name and email, conditional questions and a confirmation message; forms reusable across events; every form field becomes a list column.

**Sources.** E:6.5.1, E:6.5.2, E:6.5.3, E:6.5.4, E:6.5.5, S:7.1.1, S:7.1.2, S:7.2.1, S:7.2.2, S:7.4.1, S:7.4.2, S:7.3.1, S:7.3.2, S:7.3.3, S:7.3.4, S:7.3.5

### Event page appearance and pages (have)

**Intent.** The public event page looks right and carries the sections the event needs.

**How it works in onenasscom.** Default, Minimal and Split themes; cover image size checked; header and footer images with recommended sizes; custom CSS; speakers section switch; page modules in the menu; up to three custom pages; pages as tabs in a stored order, hideable; choice of landing page.

**Sources.** E:5.4.2, E:6.6.1, E:6.6.3, E:6.6.4, S:16.8.1, S:16.8.2, S:16.8.3, S:16.8.4, S:16.8.5, S:16.9.1, S:16.7.1, S:16.7.2, S:16.7.3, S:16.7.4

### Private events, invitations and access requests (have)

**Intent.** Invite-only events stay invite-only and visitors can still ask to join.

**How it works in onenasscom.** Four privacy levels as Sched names them: public with open sign-up, public with invite-only login, private with invite-only login, and private behind one event password (stored as a keyed hash; changing it locks out earlier visitors, ticket holders stay in). Private and password events show only their name until the visitor is admitted, and their schedule, calendar feed, speaker photos and widget stay closed; invite-only levels hide registration and offer Request access; requests land in Pending requests; invitations go from the dashboard (email follows the outgoing-mail switch) and an uploaded list issues guest tickets; a signed-in person who has not joined is asked to join.

**Sources.** E:5.4.4, E:5.4.5, E:7.2.6, E:10.4.1, E:10.4.2, E:10.4.3, S:17.15.1, S:16.4.1, S:16.4.2

### Attendee list (partial)

**Intent.** The working record of who attends.

**How it works in onenasscom.** One row per ticket; column selector built from the form; search, sort and filters; details panel with seat and bib numbers and only answered questions; update and cancel actions; Inactive marked for people who never signed in; sorted by last activity; incomplete registrations listed separately; ticket holders and guest buyers listed.

**Sources.** E:8.3.1, E:8.6.2, E:8.6.3, E:8.6.4, E:8.7.1, E:8.7.2, E:8.7.3, E:12.2.3, S:7.5.1, S:7.6.1, S:10.1.1, S:10.1.2, S:10.2.1

### Attendees to contacts (partial)

**Intent.** Today's attendees become tomorrow's audience.

**How it works in onenasscom.** Add selected attendees to the directory and a mailing group under chosen tags, creating tags on the way.

**Sources.** E:8.9.1, E:8.9.2

### Cancellation and refunds (have)

**Intent.** Cancel and refund correctly, with the reason on record.

**How it works in onenasscom.** Cancel asks for confirmation and refuses an already cancelled ticket; refund full, full less fee, or a set amount never above the amount paid; cancellation requests from buyers listed and accepting a paid one opens refund; cancelled tickets reported.

**Sources.** E:8.10.1, E:8.10.2, E:8.10.3, E:8.11.1, E:8.11.2, E:8.11.3, E:8.11.4, E:11.2.2, E:11.2.3, E:12.2.5

### Donations (partial)

**Intent.** Gifts are tracked apart from tickets.

**How it works in onenasscom.** Donation ticket type; donor list kept separately from attendees, toolbar hidden while empty.

**Sources.** E:8.12.1, E:8.12.2

### Orders, invoices and tax details (have)

**Intent.** One order can hold several tickets and has its own payment life.

**How it works in onenasscom.** Buyer list with one row per order and ticket quantity; unique order and ticket numbers; receipt, email ticket again, invoice, cancel; GST details with 15-character GSTIN check; order export.

**Sources.** E:9.3.1, E:9.3.2, E:9.3.4, E:9.3.6, E:9.4.1, E:9.4.2, E:9.4.3, E:9.4.4, E:9.4.5, E:9.5.1, E:9.5.2, E:9.5.3, E:22.2.9, E:24.5.1, E:24.5.2, E:24.5.3

### Pending and offline payments (have)

**Intent.** Money promised offline is confirmed before a ticket is issued.

**How it works in onenasscom.** Unpaid orders listed apart with campaign source; filters, sort and form columns; confirm issues the tickets; cancel asks first; failed online payments recorded as incomplete.

**Sources.** E:9.7.1, E:9.7.2, E:9.7.3, E:9.7.5, E:12.2.2, E:22.2.10, E:22.2.11, E:9.8.1, E:9.8.2, E:9.9.1, E:9.9.2

### Issue tickets by hand (have)

**Intent.** Staff can register people who did not use the public page.

**How it works in onenasscom.** Add attendee only once published; a released ticket equals an online one; uploaded lists are de-duplicated and an empty or invalid file is named as such.

**Sources.** E:10.2.1, E:10.2.2, E:10.2.3, E:10.2.4

### Event messages and automatic mails (partial)

**Intent.** Reach the right participants at the right time, with approval where needed.

**How it works in onenasscom.** Send to all or selected attendees or one of nine audiences with live counts; send test copy; schedule for later; subject starts with event and session; automatic welcome invite with set-password link, daily personal agenda, survey reminder at most once, ticket confirmation; reply address applies everywhere; speaker drafts wait for admin approval; log of sent and scheduled mails with edit, reschedule and delete.

**Sources.** E:10.3.1, E:10.3.2, E:10.3.4, E:22.2.12, S:11.9.1, S:11.9.2, S:11.9.3, S:13.1.1, S:13.1.2, S:13.1.3, S:13.1.4, S:13.1.5, S:13.2.1, S:13.2.2, S:13.3.1, S:13.6.1, S:13.6.3, S:13.7.1, S:13.7.2, S:13.7.3, S:13.4.1, S:13.4.2, S:13.4.3, S:13.5.1, S:13.5.2

### Ask the organiser (have)

**Intent.** Visitors get answers, and the organiser sees every question in one place.

**How it works in onenasscom.** Ask organiser form on the public page with required name, email, phone and question, private to the organiser; questions inbox per event; replies go by email; report an issue with type and comment.

**Sources.** E:11.2.1, E:11.2.4, E:22.3.1, E:22.3.2, E:22.4.1, E:22.4.2

### Widgets, affiliates and sharing (have)

**Intent.** Bring visitors from other sites and partners, and credit them.

**How it works in onenasscom.** Embed code for a registration widget and a button; sales from widgets recorded on the event; affiliate links credit sales and are reported; share links to social networks and copy link.

**Sources.** E:7.2.1, E:7.2.2, E:7.2.3, E:7.2.5, E:12.2.6, E:22.2.3, E:23.7.6, S:17.5.4, S:17.12.1

### Sessions and schedule (partial)

**Intent.** The agenda is the backbone that every other part refers to.

**How it works in onenasscom.** Sessions with title, start, end (default 15 minutes after start), type colour, venue, capacity and people; draft sessions stay off the public site; secret sessions hidden; seven sort orders and search; bulk actions; spreadsheet import adds and updates; session panel with capacity, waitlist and attached people; removing a person keeps the person.

**Sources.** S:11.1.1, S:11.1.2, S:11.1.3, S:11.1.4, S:11.1.5, S:11.2.1, S:11.2.2, S:11.3.1, S:11.4.1, S:11.4.2, S:11.4.3, S:11.4.4, S:11.4.6, S:11.4.7, S:11.4.8, S:11.6.1, S:11.6.2, S:11.6.3, S:11.7.1, S:20.6.2, S:20.6.3, S:11.5.1, S:11.5.2

### Venues, free rooms and conflicts (partial)

**Intent.** No room or speaker is double booked by accident.

**How it works in onenasscom.** Venues with address, map and session count; sessions without venue go to TBA; free venues for a date range; venue and speaker conflicts listed but publishing still allowed; venue QR codes for self check-in.

**Sources.** S:11.10.1, S:11.10.2, S:11.10.3, S:11.13.1, S:11.14.1, S:11.14.2, S:11.14.3, S:11.11.1, S:11.11.2, S:11.12.1

### Speakers, sponsors, exhibitors and artists (partial)

**Intent.** One person record serves the agenda, directories, messages and badges.

**How it works in onenasscom.** Speaker library reused across events with required name, image, email, bio and positions; featured speakers; initials when no photo; sponsors in eight renamable levels with logo sizes; exhibitors apart from sponsors; artists apart from speakers; add any kind from one panel with name only; spreadsheet import and update; admins invited by email; profile panel with sessions, check-ins and contacts; role change moves lists; tags.

**Sources.** E:6.6.2, E:19.2.1, E:19.2.2, E:19.3.1, E:19.3.2, E:19.3.3, E:19.3.4, E:19.3.5, S:9.1.1, S:9.1.2, S:9.1.3, S:9.1.4, S:9.1.5, S:9.3.1, S:9.3.2, S:9.3.3, S:9.3.4, S:9.3.5, S:9.4.1, S:9.4.2, S:9.5.1, S:9.5.2, S:9.5.4, S:9.5.5, S:9.5.6, S:9.6.1, S:9.6.2, S:9.7.1, S:9.8.1, S:9.8.2, S:9.8.3, S:9.9.1, S:9.9.2, S:9.10.1, S:9.12.1, S:9.2.1, S:9.2.2

### Capacity and waitlists (have)

**Intent.** Full sessions fill fairly and people know where they stand.

**How it works in onenasscom.** Capacity per session with places taken; labels Limited, Filling from 75% and Full, each reworded by the organiser; waitlist when full, first come first served, with an editable message; waiting count on each session.

**Sources.** S:11.6.4, S:16.5.1, S:16.5.2, S:17.5.3, S:16.6.1, S:16.6.2, S:16.6.3

### Check-in (partial)

**Intent.** Know who came to the event and to each session.

**How it works in onenasscom.** Event check-in recorded apart from session check-in; check-in managers; QR scan; self check-in to a session from the public site.

**Sources.** S:11.8.1, S:12.1.1, S:12.1.2, S:12.1.3, S:12.1.4

### Badges (have)

**Intent.** Printed badges that identify each participant.

**How it works in onenasscom.** Gallery of four templates drawn as badges; choosing one opens the editor with badge size, print medium, design, base colour theme, roles and tickets, text fields, event banner image and QR code (the ticket code, read by the Check-in scanner); front and back with a live preview at printed size; backs print after the fronts mirrored row by row for double-sided printing; plan limits on export do not apply (no paid plans).

**Sources.** S:8.1.1, S:8.1.2, S:8.2.1, S:8.2.2, S:8.2.3, S:8.2.4

### Session and event feedback (partial)

**Intent.** Learn what worked from the people who were there.

**How it works in onenasscom.** One session form for all sessions and a separate event form; offered per session on the public site; responses listed; reminder settings; placeholders replaced with session data; builder to add, change and remove questions with a default introduction.

**Sources.** S:14.1.1, S:14.1.2, S:14.1.3, S:14.2.1, S:14.3.1, S:14.4.1, S:14.4.2, S:14.4.3, S:14.4.4, S:14.4.5

### Call for proposals (have)

**Intent.** Gather and score talk proposals, then turn the best into sessions.

**How it works in onenasscom.** Proposal form; reviewers score proposals; confirming a speaker adds the speaker and session to the schedule.

**Sources.** S:6.1.1, S:6.1.2, S:6.1.3, S:6.1.4

### Event reports (partial)

**Intent.** Compare sales, attendance and money received.

**How it works in onenasscom.** Event report with revenue, attendees, discounts, daily sales and traffic; checkout funnel; incomplete and cancelled lists; downloads; account-wide events report with attendees, revenue and refunds as CSV and PDF; Sched Reports page with 18 report cards in Print-Ready, Attendees, Schedule and Directory groups, each naming its file type (CSV, Excel or Print) and row count, or No data yet; attendance lists with a signature column, speaker schedules, inactive attendees and empty schedules; payment ledger. Not yet: payouts list (E:12.4) and re-engagement results (E:12.2.7).

**Sources.** E:12.2.1, E:12.2.4, E:12.2.7, E:12.3.1, E:12.3.2, E:12.3.3, E:12.4.1, E:12.4.2, S:15.1.1, S:15.1.2, S:15.2.1, S:15.2.2

### Public event site (partial)

**Intent.** The part of the product the audience uses.

**How it works in onenasscom.** Event page with name, dates, time zone, venue, map and description; SOLD OUT when sales close; registration opens ticket choice; RSVP; cookie notice; ratings and public questions when switched on; schedule grouped by day and start time in simple, expanded, grid and by-venue views with type colours and filters; session page with time zone and admin edit link; speakers directory and profiles; My Schedule; search of sessions and people; calendar feeds for the event and a personal agenda; print page; ended state; times in the event time zone.

**Sources.** E:22.2.1, E:22.2.2, E:22.2.4, E:22.2.5, E:22.2.6, E:22.2.7, E:22.2.8, E:22.5.1, S:16.2.3, S:16.2.4, S:17.1.1, S:17.1.2, S:17.1.3, S:17.1.4, S:17.1.5, S:17.1.7, S:17.2.1, S:17.3.1, S:17.4.1, S:17.4.2, S:17.5.1, S:17.5.2, S:17.6.1, S:17.6.3, S:17.7.1, S:17.8.1, S:17.8.2, S:17.9.1, S:17.9.2, S:17.10.1, S:17.10.2, S:17.10.3, S:17.11.1, S:17.15.3, S:21.3.3, S:21.3.4, S:22.5.2, S:22.5.3

### Participant profile and privacy (have)

**Intent.** Participants control what others see and can leave or ask for their data.

**How it works in onenasscom.** Own profile with required email; hide profile and personal schedule; leave an event; request account deletion and a copy of personal data; join prompt for non-members.

**Sources.** S:17.7.2, S:17.13.1, S:17.14.1, S:17.14.2, S:17.14.3, S:17.14.4, S:20.7.2, S:20.7.3, S:20.7.4, S:20.7.5

### Device previews and signage (have)

**Intent.** Judge the event on the screens and paper the audience will use.

**How it works in onenasscom.** Web, mobile, signage and print previews in one row of tabs; signage refreshes every minute; print preview of event, day and room.

**Sources.** S:5.3.1, S:18.1.1, S:18.1.2, S:18.2.1, S:18.3.1, S:18.4.1

### Event admins (have)

**Intent.** Each event has a named team.

**How it works in onenasscom.** Admins listed with last sign-in; the creator is an admin; tags visible to admins only; chat for participants where switched on.

**Sources.** E:25.3.3, S:13.6.2, S:16.1.1, S:16.1.3, S:16.11.1, S:16.11.3, S:16.1.4, S:16.1.5

## Learning

### Attendance credits and certificates (have)

**Intent.** Attendance turns into recognised credit.

**How it works in onenasscom.** Credits calculated from attendance; a certificate and a transcript for each participant.

**Sources.** S:15.5.1, S:15.5.2, S:15.5.3

### Learning hub (have)

**Intent.** Learning grouped by how it is delivered.

**How it works in onenasscom.** Sessions, courses and library as pinnable cards; session list with mode, date, time, status; course filters; library folders and files.

**Sources.** A:9.1.1, A:9.1.2, A:9.1.3, A:9.1.4

## Funding

### Funds and requests (have)

**Intent.** Record grant, equity and debt funds and who receives them.

**How it works in onenasscom.** Fund counters; required fields and defaults; request status filters; Demo days.

**Sources.** A:10.1.1, A:10.1.2, A:10.1.3, A:10.1.4, A:10.1.5

### Deal room (have)

**Intent.** Connect startups raising money with investors under clear notices.

**How it works in onenasscom.** Disclaimer before any deal; deals visible only to investor accounts with the reason stated; deals in stages per group; four-step listing form with website suggested from email domain; investor contact shown to the startup when the investor engages (in-app notification, no email); staff review before a listing goes live; sample listing and deck outline shown read-only.

**Sources.** T:10.5.1, T:10.5.2, T:10.5.3, T:10.5.4, T:10.5.5, T:10.5.6, T:10.5.7, T:10.5.8, T:10.5.9, T:16.4.8, T:19.2.16

## Directory

### Public directories (have)

**Intent.** Mentors and startups are discoverable outside the workspace.

**How it works in onenasscom.** Public mentor and startup directories linked from the sidebar, each switched on in Setup; mentors list themselves and founders list their startup in the portal, or staff record the startup's agreement; no contact details published.

**Sources.** A:11.1.2, A:11.1.3

### Directory databases (partial)

**Intent.** Find any organisation, person or deal from one tree of databases.

**How it works in onenasscom.** Databases in one tree with one section open at a time; each with its own default columns and sort; overview pages with counts that open the matching records; ranked pages state their rule; benchmarks show record counts and median or average; reports as PDF or Excel; removal notices link to replacements.

**Sources.** T:7.17.1, T:7.17.2, T:7.17.3, T:7.17.4, T:7.17.5, T:7.17.6, T:7.17.7, T:7.17.8, T:7.17.9, T:7.17.10, T:7.17.11, T:7.17.14, T:18.6.6, T:19.2.9

### Organisation profile (have)

**Intent.** Everything about one organisation, traceable to its source, laid out as the Tracxn company profile.

**How it works in onenasscom.** Opening view with name, founded year, city and stage, a 0 to 100 score ring from ranks among competitors, and Follow, Add to list, Pipeline and Request actions; the header shrinks to a sticky bar on scroll. Tabs: Profile, Competitive landscape, Market share and retention, All reports, Metrics, Records, My activity, Edit details and Change log. The Profile tab has a left navigator listing only sections with data (key metrics, about, corporate structure, public market fundamentals, coverage areas, IPO, funding and investors, valuation, people, trademarks, competitors, financials, cap tables, documents, investments and acquisitions, comparables, reports, news, similars) that scrolls to each, marks the one in view and reveals empty sections to add data; sections load as they near view; a profile ask bar; currency and number format switch (compact or full figure) applied to every figure. Key metrics customisable with sparklines and a curated-only switch hiding estimates; funding rounds with pre-money, post-money, revenue, EV multiples, linked lead investors, facilitators and an exclude-grants switch; valuation step-ups; financial statements per legal entity with growth trends and chosen rows; dated cap tables tied to their round with grouped holdings and a donut; legal entities with financials and employee filters; employee counts by source; competitors ranked on size, execution, growth and team with relevance votes; future dates refused on rounds, statements and figures. Gap: no automatic data feeds (exchange prices, web traffic, app retention, registry filings); staff enter these figures with their source and the page says so.

**Sources.** A:17.1.3, T:7.17.12, T:7.17.13, T:7.17.15, T:8.11.1, T:8.11.2, T:8.11.3, T:8.11.4, T:8.11.5, T:8.12.1, T:8.12.2, T:8.12.3, T:8.12.4, T:8.12.5, T:8.12.7, T:16.7.1, T:16.7.2, T:16.7.4, T:19.2.13

### Profile actions (have)

**Intent.** Colleagues share what they know and keep records current.

**How it works in onenasscom.** Profile visits recorded and shown to colleagues, with notice to the visitor; request a data update for the whole profile or one section, routed to the SPOC; suggest an edit; ask a question answered from the profile; download or print the profile summary; helpful and not-helpful feedback per section; founders claim a publicly listed startup from the public directory, staff approve or reject with a reason, and approved claimants suggest corrections from their portal; add to the CRM pipeline; add to a list. Nothing is emailed. Gap: the profile ask bar answers from fixed rules over the profile data and hands harder questions to the assistant.

**Sources.** T:8.13.1, T:8.13.2, T:8.13.3, T:8.14.1, T:8.14.3, T:8.14.4, T:8.14.5, T:16.4.13, T:18.5.5, T:19.2.14

### Sectors and coverage (partial)

**Intent.** Explore by theme, not only by record type.

**How it works in onenasscom.** Coverage areas in named groups that fold; feed search; opening a feed limits every list to it; sectors ranked by funding amount and rounds for a period; one sector across up to three geographies; market maps with last update month; requests for new coverage.

**Sources.** T:9.7.1, T:9.7.2, T:9.7.3, T:9.7.4, T:9.7.5, T:9.7.6, T:9.7.7, T:9.7.8, T:9.7.9, T:16.4.14, T:19.2.15

### Custom lists and boards (partial)

**Intent.** Collect organisations for a purpose and be told when new ones match.

**How it works in onenasscom.** Lists of up to 1,000 records with a required name; share within Nasscom with edit rights chosen by the owner; sourcing boards built in three steps with several mandates; email alert and Home card when a new organisation matches; history of alerts; follow an organisation and get its updates; portfolio tracker.

**Sources.** T:8.14.7, T:12.10.1, T:12.10.2, T:12.10.3, T:12.10.4, T:12.10.5, T:12.10.6, T:12.10.7, T:12.10.8, T:12.10.9, T:12.12.13, T:12.12.14, T:16.4.5, T:19.2.18

### Compare (have)

**Intent.** Put organisations side by side on the measures that matter.

**How it works in onenasscom.** Compare up to ten organisations or legal entities on chosen metrics.

**Sources.** T:12.11.1, T:12.11.2, T:16.4.6

### Relationship pipeline (CRM) (have)

**Intent.** Track every partner, member or investor conversation through stages.

**How it works in onenasscom.** Several named pipelines, one default; Kanban and table views; Create disabled until named; add an organisation from its profile.

**Sources.** T:8.14.6, T:12.11.3, T:12.11.4, T:12.11.5, T:12.11.6, T:12.11.7

### Notes (have)

**Intent.** Knowledge about an organisation stays with the organisation.

**How it works in onenasscom.** Notes on any organisation, private or shared with colleagues.

**Sources.** T:12.12.7, T:12.12.8

### Research requests and newsletters (partial)

**Intent.** Ask the research team and receive curated digests.

**How it works in onenasscom.** Research queries with attachments up to 25 MB passed to the research desk with average turnaround; list of my requests with status; newsletters by geography, practice, technology and feed; next-round investor suggestions.

**Sources.** T:12.12.5, T:12.12.6, T:12.12.9, T:12.12.11, T:12.12.15, T:13.5.12

### Partners (partial)

**Intent.** Organisations that co-host events and groups are reported on their own.

**How it works in onenasscom.** Partner list with name, email, mobile, website; edit; delete with confirmation; partner group and partner events reports as CSV and PDF.

**Sources.** E:17.2.1, E:17.2.2, E:17.3.1, E:17.5.1, E:17.5.2, E:17.5.3, E:17.6.1, E:17.6.2, E:17.6.3

### Membership (partial)

**Intent.** Nasscom members, their plans and renewals in one place.

**How it works in onenasscom.** Membership plans per group; members listed as active, in grace period or expired; membership requests; email members; joined, renewed and expired report; group events listed; tour while empty.

**Sources.** E:21.2.1, E:21.2.3, E:21.2.4, E:21.2.5, E:21.2.6, E:21.2.7, E:21.2.8, E:21.2.9

### Money display (have)

**Intent.** Amounts read correctly to every audience.

**How it works in onenasscom.** Currency switch restating amounts in USD, INR, GBP, EUR or SGD; Indian number units (lakh, crore) for INR; estimated values marked.

**Sources.** T:6.11.10, T:6.11.11, T:8.12.6, T:18.6.4, T:18.6.5

## Insights

### Insights Studio (have)

**Intent.** Build analytics reports without asking a developer.

**How it works in onenasscom.** New report from twelve data sources with up to two groupings, a measure, filters, period and chart; saved private or shared reports; pinned to Home; Excel and CSV export; PDF through print.

**Sources.** A:11.1.1

## Assistant

### Assistant (have)

**Intent.** Answers and drafts from the platform's own records.

**How it works in onenasscom.** Free-text prompt with Send disabled while empty; attachments; mention a record; slash lists skills; saved and searchable chats; generated files kept; unsent prompt kept; usage shown; provider becomes default when its key is added. Answers are computed from the records and name how the question was read and its sources.

**Sources.** A:12.8.15, T:5.4.4, T:8.14.2, T:11.4.1, T:11.4.2, T:11.4.3, T:11.4.4, T:11.4.5, T:11.4.6, T:11.4.7, T:11.4.8, T:11.4.9, T:11.4.10, T:11.4.11, T:11.4.12, T:11.4.13, T:19.2.17

## Setup

### Setup hub (have)

**Intent.** Every configuration area is reachable from one page grouped by lifecycle.

**How it works in onenasscom.** Hub cards with live counts, pins and recent visits.

**Sources.** A:3.4.5, A:3.4.6

### Users (have)

**Intent.** Manage who uses the platform.

**How it works in onenasscom.** Filter by role with counts; archived users hidden with a Show link.

**Sources.** A:12.8.1, A:12.8.2, A:12.8.3, A:12.8.4

### Groups (have)

**Intent.** Audiences for announcements built from users or a spreadsheet.

**How it works in onenasscom.** Existing users or new users with template download; user search after three characters; Send announcement to members.

**Sources.** A:12.8.5, A:12.8.6, A:12.8.7, A:12.8.8

### Programs, cohorts and pipelines (partial)

**Intent.** The structure every operational module hangs from.

**How it works in onenasscom.** Program and cohort cards with counts; pipeline cards with status, type, purpose, program, cohort, rounds and records; editor switches save at once.

**Sources.** A:12.8.9, A:12.8.10, A:12.8.11

### Forms and mail templates (have)

**Intent.** Reusable forms and mails for every module.

**How it works in onenasscom.** Form category and status; templates with edit, duplicate, delete; template blocks added, edited and deleted; system templates.

**Sources.** A:12.8.12, A:12.8.13, E:7.3.1, E:7.3.2, E:7.3.4, E:7.3.5

### Two-step sign-in (partial)

**Intent.** Accounts stay safe even if a password leaks.

**How it works in onenasscom.** Second sign-in factor (authenticator code or passkey), optional per user and required by an MFA switch.

**Sources.** A:12.8.14, E:25.2.6, T:13.5.6

### Login history and activity log (have)

**Intent.** Every sign-in and change can be traced.

**How it works in onenasscom.** Fifty most recent logins with user, type, application and time; activity log with time, user, channel and IP, newest first; exports logged.

**Sources.** A:12.8.16, A:17.1.2, E:14.10.1, E:14.10.2

### Site identity and preferences (partial)

**Intent.** The platform carries Nasscom's identity and defaults.

**How it works in onenasscom.** Logo, header logo and favicon each up to 1 MB; time zone applied to event times; social links on event pages; business name, address, PAN and GST with format checks shown in event messages; default language and currency.

**Sources.** A:17.1.6, E:14.2.1, E:14.2.2, E:14.2.3, E:14.2.4, E:14.2.5, E:14.2.6, E:14.2.7, E:14.3.1, E:14.3.2, E:14.3.3

### Event and module permissions (partial)

**Intent.** Give colleagues exactly the access a task needs.

**How it works in onenasscom.** Access stays Superadmin, Admin and User; within that, per-module and per-event managers can be named; a co-admin per event invited by email; removing a member withdraws access at once with a confirmation.

**Sources.** E:14.4.1, E:14.4.2, E:14.4.3, E:14.5.1, E:14.5.2, E:14.6.1, E:14.6.2, E:14.6.3, E:14.6.4, E:14.7.1, E:14.7.2, E:14.7.3, E:14.7.4, E:14.7.5, E:17.4.1

### Payment accounts (partial)

**Intent.** Money goes to the right account by the right route.

**How it works in onenasscom.** Payment options per country and currency; bank details; PAN or TDS acceptance; Razorpay, PayPal or Stripe account linked; card numbers never stored.

**Sources.** E:14.8.1, E:14.8.2, E:14.8.3, E:14.8.4, E:14.8.5, E:14.8.6, E:16.4.2

### Mail gateway (have)

**Intent.** Mail goes out from Nasscom's own sender.

**How it works in onenasscom.** Sender name, address and keys of the mail provider stored with secrets masked; system mail from the platform address under Nasscom's name; delivery, open, click, bounce and suppression recorded per recipient.

**Sources.** A:15.1.1, A:15.1.2, E:14.9.1, E:14.9.2, E:14.9.4, E:14.9.5, E:25.2.4

### Custom domains and public menu (partial)

**Intent.** The public site can run under any Nasscom domain with its own menu.

**How it works in onenasscom.** DNS record to create and verify; site served on the verified domain with a certificate; primary domain, subdomain and title; home page menus and lists switchable; custom menu items to a link or a content page, titles up to 30 characters, delete with a named confirmation.

**Sources.** E:15.2.1, E:15.2.2, E:15.2.3, E:15.2.4, E:15.2.5, E:15.3.1, E:15.3.2, E:15.3.3, E:15.4.1, E:15.5.1, E:15.5.2, E:15.5.3, E:15.6.1, E:15.6.2

### API keys, apps and webhooks (have)

**Intent.** Other systems can read and write through a controlled door.

**How it works in onenasscom.** Personal access tokens, read-only and read-write, hidden until shown and masked in logs; a new token revokes the old; registered apps with name, callback URL and logo; requests without a valid key refused; 30 requests a minute then 429; read-only keys never see email addresses; methods to add, change and delete sessions and people and read personal agendas; webhooks send each new registration.

**Sources.** E:18.2.1, E:18.2.2, E:18.2.3, E:18.2.4, E:18.2.5, E:18.3.1, E:18.3.3, E:23.7.1, E:23.7.2, E:23.7.3, E:23.7.4, E:23.7.5, E:25.2.3, S:15.3.1, S:15.3.2, S:15.3.3, S:15.3.4, S:15.4.1, S:15.4.2, S:15.4.3, S:15.4.4, S:15.4.5, S:15.4.6, S:15.4.7, S:19.1.3, S:22.1.3, S:22.1.4, S:22.1.5, S:22.1.6, S:22.2.1

### Integrations hub (partial)

**Intent.** See every connected service and its state.

**How it works in onenasscom.** Integrations grouped by purpose with search; Connect starts authorisation; Express interest while unavailable; Not configured shown without a key; cloud storage for reports; analytics identifier on the public site; calendar and roster imports.

**Sources.** A:15.1.3, S:19.1.2, S:16.12.1, T:14.6.1, T:14.6.2, T:14.6.3, T:14.6.4, T:14.6.6

## Tools

### Announcements and delivery reports (have)

**Intent.** Know who received, opened and clicked each announcement.

**How it works in onenasscom.** List with subject, type, time and recipients; resend; report with delivered, opened and clicked rates and per-recipient times; send by role; personalisation needs Name and Email.

**Sources.** A:13.3.1, A:13.3.2, A:13.3.3, A:13.3.4, A:13.3.5, A:13.3.6

### Noticeboard (have)

**Intent.** Short notices shown where people look.

**How it works in onenasscom.** Active switch shows or hides a notice at once.

**Sources.** A:13.3.7

### Grievances (have)

**Intent.** Every complaint is owned and closed.

**How it works in onenasscom.** Filter All, Open, Closed; view, close and assign to me.

**Sources.** A:13.3.8, A:13.3.9

### Resources (have)

**Intent.** Shared links and files for staff and founders.

**How it works in onenasscom.** Resource cards with Access, Edit and Delete.

**Sources.** A:13.3.10

## Account

### Personal profile (partial)

**Intent.** People keep their own details correct.

**How it works in onenasscom.** Edit name, gender and time zone; email and account read-only; Save disabled until a change; picture size and weight checked; contact verified by code; address with country list.

**Sources.** E:13.2.1, E:13.2.2, E:13.2.5, E:13.2.6, E:13.3.1, E:13.3.2, E:13.3.3, E:13.3.4, E:13.4.1, E:13.4.2, T:13.5.1, T:13.5.2, T:13.5.3, T:19.2.19

### Password and recovery (have)

**Intent.** Passwords change safely and can be recovered.

**How it works in onenasscom.** Change needs the current password, matching entries and shows the rules; forgot password by code with the same answer for any address.

**Sources.** E:13.5.1, E:13.5.2, E:13.5.3, E:22.7.1, E:22.7.2, E:22.8.1, E:22.8.2, E:22.8.3

### Sessions and sign-in alerts (have)

**Intent.** People can see and end their own sessions.

**How it works in onenasscom.** List active sessions and sign one out; email alert on a new sign-in.

**Sources.** T:13.5.4, T:13.5.5, T:13.5.8

### My data (have)

**Intent.** Personal data stays under the person's control.

**How it works in onenasscom.** Download my data; request account deletion; analytics and advertising cookies can be switched off; consent before analytics scripts; retention periods stated and applied.

**Sources.** A:17.1.9, E:13.2.3, E:13.2.4, E:24.5.4, E:24.5.5, E:25.3.4, E:25.3.5, T:18.5.3, T:18.5.4

### Notification settings and templates (have)

**Intent.** Each person decides what reaches them, and reuses their own wording.

**How it works in onenasscom.** Notification switches saved at once; personal message templates with variables for organisation, founders and location.

**Sources.** T:13.5.7, T:13.5.11

### Saved guests (have)

**Intent.** Register colleagues quickly without retyping.

**How it works in onenasscom.** Guest list with add, edit and delete; first name, last name and email required.

**Sources.** E:13.7.1, E:13.7.2, E:13.7.3, E:13.8.1, E:13.8.2

### My orders and tickets (have)

**Intent.** Attendees find their own tickets and receipts.

**How it works in onenasscom.** My orders with event, date, status, order number and amount; printable receipt.

**Sources.** E:20.2.1, E:20.2.2

### Language and region (partial)

**Intent.** Each person reads the platform in their language and region.

**How it works in onenasscom.** Interface language and region per person; defaults from site preferences; one date format on every list; personal and organisation time zones kept apart.

**Sources.** A:17.1.5, E:25.5.5, E:25.6.3

## Public

### Visitor sign-in (partial)

**Intent.** Visitors sign in where they are and come back to the same page.

**How it works in onenasscom.** Email and password; Google, Microsoft and Apple; code verification continues the interrupted step and can be resent; return to the page after sign-in; session end returns to the same page.

**Sources.** E:22.6.1, E:22.6.2, E:22.6.3, S:17.15.2, S:17.15.4, S:22.3.3

### Contact Nasscom (partial)

**Intent.** Visitors reach the right team with the details needed.

**How it works in onenasscom.** Contact form with required name, work email, phone, organisation and country; Submit disabled until complete; sent to the team.

**Sources.** E:16.2.3, E:16.3.1, E:16.3.2, E:22.9.1, E:22.9.2, E:22.10.1, E:22.10.2, E:22.10.3, E:22.10.4

## Platform

### Security (have)

**Intent.** Data is safe in transit and only the right people see it.

**How it works in onenasscom.** HTTPS everywhere; tokens masked; attendee data only with permission; rate limits. Uploads are checked by their bytes (pictures and PDFs must be real; scripts, pages and SVG are refused) and downloads never run in the browser; limited discount codes cannot be over-redeemed by buyers racing; scripts/qa/security.mjs runs the fourteen common attacks against a local server.

**Sources.** E:25.2.1, T:18.5.2

### Performance (have)

**Intent.** Lists and saves feel immediate.

**How it works in onenasscom.** First rows within 3 s for 95% of list loads; session saves within 2 s; 2.5 s public schedule with 500 sessions.

**Sources.** E:25.1.2, S:22.2.2, S:22.2.3, S:22.2.4, T:18.4.1

### Reliability and health (have)

**Intent.** The platform stays up and says plainly when it is not.

**How it works in onenasscom.** 99.9% monthly availability target; unsaved form values kept 24 hours after a session ends; health check page.

**Sources.** E:25.4.2, E:25.4.3

### Accessibility (have)

**Intent.** Everyone can use every page.

**How it works in onenasscom.** WCAG 2.1 AA; every icon button named; dialogs and panels completed by keyboard; contrast at least 4.5:1.

**Sources.** A:17.1.4, E:25.5.1, E:25.5.2, S:22.4.2, S:22.4.3, S:22.4.4, S:22.4.6, T:18.6.1, T:18.6.2

### Portability (have)

**Intent.** Works on the devices people have.

**How it works in onenasscom.** 390 px to 2,100 px; current and previous Chrome, Edge, Firefox and Safari; one shared component per interface part; all functions at seven sizes.

**Sources.** A:17.1.7, E:25.6.1, E:25.6.2, S:21.3.1, S:21.3.2, S:21.3.5, S:22.5.1, S:22.5.4, T:15.4.1, T:15.4.2, T:15.4.3, T:15.4.4, T:15.4.5, T:15.4.6, T:15.4.7, T:18.6.3, T:19.2.20

### Data rules (partial)

**Intent.** Records stay consistent across modules.

**How it works in onenasscom.** User-owned objects stay in their account; one subdomain-free address per event; dates that cannot be in the future are refused; import attendee records from other systems.

**Sources.** E:24.5.6, S:20.6.1, T:16.4.10, T:16.4.11, T:16.4.12, T:16.7.3

## None

### Vendor subscription plans (na)

**Intent.** Explara and Sched charge customers for plans; onenasscom is Nasscom's own tool with no plans.

**How it works in onenasscom.** Not built: every module is open to staff by access level.

**Sources.** E:4.2.4, E:4.3.2, E:4.4.1, E:5.4.6, E:16.2.1, E:16.2.2, E:16.2.4, E:16.4.1, E:16.5.1, E:18.3.2, E:21.2.2, S:8.1.3, S:8.1.4, S:8.1.5, S:9.11.1, S:16.10.1, S:16.10.2, S:17.1.6

### Vendor referral and credits (na)

**Intent.** Referral rewards and paid credits are vendor business models.

**How it works in onenasscom.** Not built: no referral programme or credit currency; exports are free and logged instead.

**Sources.** E:13.6.1, E:13.6.2, S:5.4.1, T:5.4.8, T:5.4.11, T:13.5.9, T:13.5.10, T:13.5.13, T:13.5.14, T:14.6.5, T:14.6.7, T:14.6.8, T:14.6.9

### ProGull thermal and airflow (na)

**Intent.** Hardware cooling requirements of a desktop server.

**How it works in onenasscom.** Not applicable to a web platform. Carried over in spirit: a failure of one part raises the others to cover it (mail and storage fall back with an alert), and every requirement carries a verification status.

**Sources.** P:8.4.1, P:8.4.2, P:8.4.3, P:8.4.4, P:8.4.5, P:8.4.6, P:8.4.7, P:8.4.8, P:8.4.9, P:8.4.10, P:8.4.11, P:8.5.1, P:8.5.2, P:8.5.3, P:8.5.4, P:8.5.5, P:8.5.6, P:8.5.7, P:8.5.8, P:8.5.9, P:8.5.10

### Withdrawn requirements (na)

**Intent.** Requirements their own documents withdrew in favour of another.

**How it works in onenasscom.** Kept for traceability only.

**Sources.** E:4.3.3, E:7.3.3, E:8.3.6, E:10.3.3, E:14.9.3, E:14.10.3, E:25.2.5, E:25.3.1, E:25.3.2, E:25.5.3, S:9.5.3, S:10.1.3, S:11.4.5, S:11.7.2, S:17.6.2, S:19.1.1, S:20.7.1, S:22.1.2, S:22.3.1, T:3.8.5
