# Product patterns and ideas

Every pattern from the product brief, and what was decided. RayJobPrep is a local desktop app with no server or contact database. Updated January 1, 2027. Gaps against T3 Code are in [docs/T3_CODE_GAPS.md](docs/T3_CODE_GAPS.md).

**Built** came with the product brief. **Already there** is older.

## Overview

| Pattern                          | Decision                                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Next actions, overdue follow-ups | Built. Up next mixes due steps, unsent drafts and "Did you submit?" questions                                          |
| Jobs awaiting review             | Built. Saved roles to decide on                                                                                        |
| Applications awaiting approval   | Built. Every answer is reviewed before a form is sent. When a page does not confirm it, the app asks "Did you submit?" |
| Upcoming interviews              | Partly. An interview appears when its next step has a date. There is no separate interview time field                  |
| Recent AI activity               | Built                                                                                                                  |
| Conversion rates                 | Built. Percentages start at 10 applications, before that you see counts                                                |
| Resume improvement opportunities | Built. Open high-priority suggestions are listed under Holding you back                                                |

## Applications and job review

| Pattern                                      | Decision                                                                                                  |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Split pane, side panel details               | Built. Below 1180px the details replace the list                                                          |
| Persistent filters and sorting               | Built. Kept per page on this computer                                                                     |
| Named saved filters                          | Rejected for now. Status tabs, Due, No next step, Quiet and Duplicates cover the likely needs             |
| Keyboard shortcuts                           | Built: J, K, E, X, Escape. Already there: arrows, Ctrl K, Ctrl F, Ctrl N                                  |
| Quick save and dismiss                       | Built. Dismissed is its own status and never counts as an application                                     |
| Match explanations                           | Built as the Role match tool. Quotes are checked against the resume, and there is no match percentage     |
| Salary visibility                            | Built as free text. Sorting by pay was rejected, since hourly rates, ranges and currencies do not compare |
| Duplicate detection                          | Built. Ignores tracking parameters. Different links on one site count as different postings               |
| Table and board                              | Built. Drag a card, or use its status menu                                                                |
| Timelines                                    | Built. Starts when you upgrade. Older records show only their known date                                  |
| Inline status, search, sorting, bulk actions | Already there. Search now covers location, pay, links and drafts                                          |
| Follow-up reminders                          | Built. Desktop notification once a day while the app is open behind other windows                         |

## AI suggestions and activity

| Pattern                                            | Decision                                                                                                                       |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Inline differences, reasons, priority              | Built for resume and LinkedIn                                                                                                  |
| Accept, reject, edit first                         | Built. Decisions are kept. Open [bracketed] questions block accepting                                                          |
| Before and after preview                           | Built as one combined word diff                                                                                                |
| Less text                                          | Built. The summary and suggestions come first, the full answer is collapsed                                                    |
| In progress, failed, stopped, completed, to review | Built as filters in History                                                                                                    |
| Queued                                             | Built for comparing several roles with your resume. They run one at a time while the app is open, and a failure stops the rest |
| Facts against recommendations                      | Built. AI text is labelled, and Role match marks whether each quote is really in the resume                                    |

## Outreach

| Pattern                                                        | Decision                                                |
| -------------------------------------------------------------- | ------------------------------------------------------- |
| Contact history, last contact, next follow-up, response status | Built                                                   |
| Company context, linked application                            | Built                                                   |
| Message drafts                                                 | Built. You copy and send them, then choose Mark as sent |

## Power users

| Pattern                                      | Decision                                                                                                                  |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Command palette, global search, multi-select | Already there. Results now open the details pane                                                                          |
| Inline editing                               | Built for next step, date, status, notes and drafts. Editing every table cell was rejected as easy to trigger by accident |
| Preferences                                  | Built: view, filter, sort and activity range                                                                              |

## Runs in the background now

No server is involved. Both stop when RayJobPrep is closed.

- Due next steps are checked every minute and announced once a day.
- Role matches for up to 25 roles run one after another.

Small next steps that also need no backend: run resume checks for several roles the same way, suggest follow-ups for quiet applications each morning, and export a follow-up as a calendar file.

## Later, needs a backend or new access

| Idea                              | What it needs                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------- |
| Automatic job discovery           | Scheduled searches. Simplify matches and **Find roles** already work when asked |
| Fill in a role from its link      | Requests to job boards. Greenhouse has a public API, other sites vary           |
| Contact lookup                    | A contact data provider, with consent and cost questions                        |
| Sending messages                  | Email sign-in and an approval step for each message                             |
| Detecting replies                 | Mailbox access. Submissions through Claude are already confirmed from the page  |
| Calendar and interview times      | Calendar sign-in, or an interview time field with file export                   |
| Reminders while the app is closed | A start-with-Windows option, or a server                                        |
| AI work while the app is closed   | A server with its own AI access, or a system service                            |
| Resume versions per application   | Named versions. The resume text saved with each application is already kept     |

## Phone access, next steps

| Idea                                       | What it needs                                                                          |
| ------------------------------------------ | -------------------------------------------------------------------------------------- |
| Approve Chrome applications from the phone | Showing each form's questions there. Sign-ins and human checks still need the computer |
| Keep running with the window closed        | A tray icon                                                                            |
| Alerts on the phone                        | Web push, and a server that sends it                                                   |

## Company research, next steps

| Idea                                                | Why it waits                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------- |
| Open each source and confirm the quote              | Needs page fetching, which gives a malicious page more to work with |
| Compare two agents and show where they disagree     | Doubles the usage for each company                                  |
| Research several saved roles in the queue           | Easy to add once people use single research                         |
| Suggest a "Why this company?" answer while applying | Should reuse only facts the person has checked                      |

## Later: a live preview while Claude applies

Show a small picture of the Chrome tab in Apply while Claude fills in a form, so people can watch without switching windows. Claude's own screenshots already pass through the app and could be shown as they arrive. Asked for on January 1, 2027, as a later idea.
