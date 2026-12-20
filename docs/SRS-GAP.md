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
| Header Grievance, public support form | FR-GEN-03, 06 | Missing | 4 | |
| Language and region | FR-GEN-03, NFR-07 | Missing | 4 | English (India) only for now |
| Skip link, collapsible rail, phone drawer | FR-GEN-05, 07 | Have | | |
| Home: actions required, pending evaluations, recent activity chips | FR-HOME-01..03 | Have | 2 | |
| Roles as audiences (38 in Accubate) | 2.3 | Missing | 1 | Access stays Superadmin, Admin, User; roles are labels for audiences and assignment |
| Groups (existing users or spreadsheet), group workspace | 9.2 | Missing | 1 | |
| Mail templates | 9.5 | Missing | 1 | |
| Announcement composer: scope, sender, CC, BCC, de-duplication, data-file merge, template, designer, attachment, unsubscribe | FR-ANN-01..05, 11.1 | Partial | 1 | Mailing-list campaigns exist |
| Announcements list, resend, delivery report | 10.1 | Missing | 1 | Opens and clicks tracked; bounces depend on the mail provider |
| Programs | 9.3 | Have | | |
| Cohorts | 9.3 | Missing | 1 | |
| Pipelines with rounds | 5, 9.4 | Have | | Campaigns with rounds |
| Change pipeline with search, status filter, favourites | 202 | Have | 2 | |
| Round quick settings and automated round mails | 5.2 | Have | 2 | Five mails per round; "draft saved" mail not built (forms have no drafts) |
| Bulk reject, withdraw, demote, next stage, onboard, tags, evaluators | FR-APP-04, 05 | Have | 2 | |
| Filters on system fields and form answers, edit columns | FR-APP-06, 07 | Have | 2 | Single-choice answers, up to six filters |
| Application record: journey, documents, evaluations, announcements, comments with visibility | FR-REC-01..05 | Have | 2 | |
| Meetings, analytics, marketing link visits, payments, document builder, mail log, edit requests | 5.5 | Partial | 2 | All but application payments (phase 4, with Razorpay keys) |
| Startup pipelines, tasks with checklist, milestones, inline status | FR-STU-01..04 | Missing | 3 | |
| Startup profile completion, documentation checklist, engagements, help tickets | 6.1 | Partial | 3 | Directory profile exists |
| Mentoring relationships, meetings, mentors, mentees, feedback, analytics | FR-MEN-01..05 | Missing | 3 | |
| Events: card list, map link, attendee limit | FR-EVT-01..03 | Partial | 4 | Tickets, payments, check-in exist |
| Events: category, banner, visibility, external link, approval, time zone | FR-EVT-01, 04 | Missing | 4 | |
| Learning: sessions, courses, library | 8.2 | Missing | 4 | |
| Funding: grant, equity, debt funds, nominations, recipients, requests | FR-FUN-01..04 | Missing | 4 | Public grants repository exists |
| Insights Studio reports | 8.4 | Missing | 4 | |
| Public mentor and startup directories | 8.4 | Missing | 4 | Public grants and use cases exist |
| Setup hub, site settings, site usage, login history, calendar | 9, 9.6 | Partial | 4 | Access and audit exist |
| Tools: noticeboard, survey, grievances, documents, resources, mappings, accounting, invoices | 10.2 | Missing | 4 | Surveys exist as forms |
| Export to Excel, print to PDF | NFR-11 | Have | 2 | .xlsx and CSV; print uses the browser's Save as PDF |
| MFA for all users | NFR-02 | Not needed | | Sign-in is Microsoft, Google or a one-time email code |

## Outliers carried from the SRS

- Accubate observations 1, 2, 4, 7 and 8 (count mismatches, duplicate group titles, one-click deletes, no undo) are avoided: counts come from one query, deletes confirm, auto-saving switches show a toast.
- Accubate has 38 permission roles. onenasscom keeps the three access levels the user set; roles are audience labels only.
- File features (documents, library, attachments, banners) need an R2 bucket on the Cloudflare account.
- Auto-promote is read as: once every evaluator assigned to an application for its round has scored, it moves to the next round. The SRS names the switch without defining the trigger.
- "Add applications" decides which round new form submissions land in (the first round with it on, else the first round).
- Reject and withdraw keep the application in its round with a status, so reports still show where it stopped.
- Automated mails reach applicants by email only once the mail sender is connected; until then they get an in-app notification only.
- Link visits count every load of an application link, including reloads; they are a trend, not unique visitors.
