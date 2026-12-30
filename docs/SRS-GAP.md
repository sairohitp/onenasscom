# Accubate SRS (SRS-ACB-01 v1.0) against onenasscom

Every feature in the Accubate SRS is the functional bare minimum for onenasscom. The design stays onenasscom's own.
Status: **Have** works today, **Partial** exists but lacks part of the requirement, **Missing** not built. Phase is the build order.

| Area | SRS ref | Status | Phase | Notes |
|---|---|---|---|---|
| Header search palette, Cmd/Ctrl+K, blur | FR-GEN-02 | Have | | |
| Header Notifications with unread badge | FR-GEN-03, FR-USR-01 | Have | 1 | |
| Header Tasks (assigned to or by me, Add New) | FR-USR-02 | Have | 1 | |
| Header Inbox (mails delivered to me) | FR-USR-03 | Have | 1 | Shows mail once delivered |
| Header Chat | FR-USR-04 | Missing | 4 | |
| Header Grievance, public support form | FR-GEN-03, 06 | Have | 4 | Header Grievances button; public /support form with honeypot and per-address rate limit; footer Support link on public pages |
| Language and region | FR-GEN-03, NFR-07 | Missing | 4 | English (India) only for now |
| Skip link, collapsible rail, phone drawer | FR-GEN-05, 07 | Have | | |
| Home: actions required, pending evaluations, recent activity chips | FR-HOME-01..03 | Have | 2 | |
| Roles as audiences (38 in Accubate) | 2.3 | Have | 1 | Access stays Superadmin, Admin, User; roles are labels for audiences and assignment |
| Groups (existing users or spreadsheet), group workspace | 9.2 | Have | 1 | |
| Mail templates | 9.5 | Have | 1 | |
| Announcement composer: scope, sender, CC, BCC, de-duplication, data-file merge, template, designer, attachment, unsubscribe | FR-ANN-01..05, 11.1 | Have | 1 | |
| Announcements list, resend, delivery report | 10.1 | Have | 1 | Opens and clicks tracked; bounces depend on the mail provider |
| Programs | 9.3 | Have | | |
| Cohorts | 9.3 | Missing | 4 | Startup pipelines stand in for cohorts until then |
| Pipelines with rounds | 5, 9.4 | Have | | Campaigns with rounds |
| Change pipeline with search, status filter, favourites | 202 | Have | 2 | |
| Round quick settings and automated round mails | 5.2 | Have | 2 | Five mails per round; "draft saved" mail not built (forms have no drafts) |
| Bulk reject, withdraw, demote, next stage, onboard, tags, evaluators | FR-APP-04, 05 | Have | 2 | |
| Filters on system fields and form answers, edit columns | FR-APP-06, 07 | Have | 2 | Single-choice answers, up to six filters |
| Application record: journey, documents, evaluations, announcements, comments with visibility | FR-REC-01..05 | Have | 2 | |
| Meetings, analytics, marketing link visits, payments, document builder, mail log, edit requests | 5.5 | Partial | 2 | All but application payments (phase 4, with Razorpay keys) |
| Startup pipelines, tasks with checklist, milestones, inline status | FR-STU-01..04 | Have | 3 | List and grid, status chips, bulk status, move, tags, freeze and unfreeze scope |
| Startup profile completion, documentation checklist, engagements, help tickets | 6.1 | Have | 3 | Also fundings (nominations, recipients), connect requests, evaluations, analytics, announcement log; founders act from the portal |
| Mentoring relationships, meetings, mentors, mentees, feedback, analytics | FR-MEN-01..05 | Have | 3 | Anchor and one-time; founders request meetings and rate them, mentors confirm and complete them from the portal |
| Events: card list, map link, attendee limit | FR-EVT-01..03 | Partial | 4 | Upcoming events card list on the public site, attendee limit across ticket types, show-address switch; map link remains |
| Events: category, banner, visibility, external link, approval, time zone | FR-EVT-01, 04 | Have | 4 | Category and sub-category (required to open registrations), uploaded banner, public listing switch, agenda, speakers, details and organiser blocks, time zone, external registration link, registration approval (free tickets) with notifications; registration and calendar mails wait for the mail provider |
| Learning: sessions, courses, library | 8.2 | Have | 4 | Hub with pins; sessions with seats, audience, registration from the portal, attendance and cancel or move notices; courses with ordered lessons (notes, link, file), publish and archive, per-learner progress; library folders of files and links with audience; portal Learning section |
| Funding: grant, equity, debt funds, nominations, recipients, requests | FR-FUN-01..04 | Have | 4 | Funds with corpus, window and eligibility; nominations and recipients linked from any startup pipeline; tranches with conditions; founder requests from the portal; committed, disbursed and remaining derived from the records |
| Insights Studio reports | 8.4 | Have | 5 | Twelve data sources, up to two groupings, measures, filters and period; bar, column, line or table; private or shared reports, pinned to Home (cached, refreshed at most hourly); Excel and CSV export, PDF through print; a run that would read over 100,000 records asks for a narrower filter |
| Assistant and plain-language list refinement | 11.4 | Have | 5 | Records engine answers counts, breakdowns, lists and profile questions with how it read the question and its sources; nine prepared tasks, @ mentions, list attachments, saved and searchable chats, kept files (Excel, CSV, JSON, Word as .rtf, PDF through print); Claude words answers only when an Anthropic key is added. Ask bar on the Organizations list only |
| Deal room | 16.1 | Have | 5 | Investor accounts accept a disclaimer first; founders or staff list deals in four steps; staff review before live; stages per group; interest reaches the lister in the app only, never by email |
| Personal data and cookies | 17.1.9 | Have | 6 | Account, My data: download everything held about the person as JSON, stated retention periods applied nightly at 03:00 IST, account deletion by request with admin review in Setup, Privacy; only the necessary sign-in cookie is set and no analytics or advertising scripts exist, so there is nothing to consent to |
| Public mentor and startup directories | 13.1, 17.1 | Have | 5 | /explore/mentors and /explore/startups, each switched on in Setup; consented entries only (mentor or founder in the portal, or staff recording the startup's agreement); no contact details; programme history shows cohorts and campaign records that reached a done stage |
| Setup hub, site settings, site usage, login history, calendar | 9, 9.6 | Have | 4 | Hub in four lifecycle groups with live counts, pins and recent visits; site details, preferences (time zone, currency, working days), custom options feeding Events and the Noticeboard, integrations status without secrets; holiday calendar with events, sessions and fund deadlines and an optional public calendar; records, storage, mail delivery and login history. Not built: MFA switch, subscription dates, partnership and payment-account records (no data or provider yet) |
| Tools: noticeboard, survey, grievances, documents, resources, mappings, accounting, invoices | 10.2 | Partial | 4 | Noticeboard (category, link, audience, end date, Active switch) on Home and in the portal; Grievances list across pipelines with assignee, Assign to me, close after confirmation and export; surveys exist as forms; Resources (wave 6) holds guides, templates and links with an audience of staff, founders or both, founders seeing theirs in the portal; documents, mappings, accounting and invoices remain |
| Export to Excel, print to PDF | NFR-11 | Have | 2 | .xlsx and CSV; print uses the browser's Save as PDF |
| MFA for all users | NFR-02 | Not needed | | Sign-in is email and password, Microsoft, Google, or a one-time email code |

## Outliers carried from the SRS

- Accubate observations 1, 2, 4, 7 and 8 (count mismatches, duplicate group titles, one-click deletes, no undo) are avoided: counts come from one query, deletes confirm, auto-saving switches show a toast.
- Accubate has 38 permission roles. onenasscom keeps the three access levels the user set; roles are audience labels only.
- File features (documents, library, attachments, banners) need an R2 bucket on the Cloudflare account.
- Auto-promote is read as: once every evaluator assigned to an application for its round has scored, it moves to the next round. The SRS names the switch without defining the trigger.
- "Add applications" decides which round new form submissions land in (the first round with it on, else the first round).
- Reject and withdraw keep the application in its round with a status, so reports still show where it stopped.
- Automated mails reach applicants by email only once the mail sender is connected; until then they get an in-app notification only.
- Link visits count every load of an application link, including reloads; they are a trend, not unique visitors.
- Startup documents use six SRS categories with fixed document types (General per FIG. 25a; the other five lists are onenasscom's choice, since the SRS shows only General). Uploads are capped at 10 MB.
- Profile completion counts the cohort's profile fields and the six General documents equally.
- Team members beyond the founder (the record's applicant) are not modelled; a startup has one portal account.
- Grievances and the public support form reuse the tickets table (issue type, assignee, source, last update added in migration 0011).
- Feedback reminders are in-app notifications to everyone on a completed meeting who has not rated it.
