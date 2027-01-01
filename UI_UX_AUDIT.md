# UI/UX audit

Baseline: commit `ce78fcf`, audited 31 December 2026. Later rounds are recorded in [UI_UX_PROGRESS.md](UI_UX_PROGRESS.md).

## What the product is

RayJobPrep is a **local Electron desktop app**, not a web SaaS. It has no server, accounts or network calls of its own. It tracks applications and outreach, and runs the user's own Claude Code, Codex or Gemini command line for coaching.

| Requested capability | In the product? |
| --- | --- |
| Save, organize and track jobs | Yes |
| Track recruiter outreach, draft messages | Yes |
| AI resume and LinkedIn feedback, interview practice | Yes |
| Apply with AI | Partly. It opens the job in Chrome for Simplify Copilot. The user reviews and submits |
| Discover jobs | **No.** Needs a job data source |
| Find contacts | **No.** Needs a contact data source |
| Sign-up and accounts | **No**, by design |

The missing capabilities are not faked anywhere in the interface.

## Architecture

- `app/ui.js`: all rendering, as string templates. Clicks go through `data-do="action:arg:id"` and one `switch`.
- `app/style.css`: all styling, dark only, a few color tokens and no spacing or type scale.
- `app/data.js`: tools, prompts, statuses, sample data. `app/backup.js`: strict schema that rejects unknown fields.
- Main process: `main.cjs`, `preload.cjs`, `storage.cjs` (encrypted save), `agents.cjs` (CLI runner).

Routes (in-memory, no URLs): Overview, Applications, Outreach, AI tools (hub, 6 forms, conversation), History, Profile. Dialogs: record editor, next steps, delete, AI agent, local data, restore, share conversation.

## Method

- Real app driven with Playwright, always with a temporary data folder, a mock keychain and stand-in agents. No real AI request, application or message was sent.
- Fixtures: empty, 1, 10, **225 applications** (150 saved, 75 submitted, 8 at interview) with 40 contacts and 24 sessions, and an edge set with very long names and missing fields.
- Sizes: 1920x1080, 1440x900, 1280x800, 1024x768, 768x1024, 390x844.
- axe-core 4.10 on every screen. Scores are my own judgement against the rubric, not user research.

## Baseline scores

All scores use the 1 to 10 scale. Page scores are weighted by the category table in the brief. These are my own. Independent reviewers later rated the same version 5.8 and 6.0 (see [UI_UX_FINAL_REPORT.md](UI_UX_FINAL_REPORT.md)), so mine were slightly generous.

| Page | Score |
| --- | ---: |
| Overview | 6.7 |
| Applications | 6.3 |
| Outreach | 6.3 |
| AI tools and forms | 6.6 |
| Conversation | 6.2 |
| History | 6.3 |
| Profile | 6.4 |
| Dialogs | 6.2 |
| **Overall** | **6.4** |

| Page | Visual hierarchy | Typography | Spacing | Color | Consistency | IA | Workflow | Discoverability | Interaction | AI trust | Accessibility | Responsive | States | Performance |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Overview | 7 | 7 | 7 | 8 | 7 | 6 | 6 | 7 | 6 | 6 | 8 | 4 | 7 | 9 |
| Applications | 7 | 7 | 7 | 8 | 8 | 6 | 4 | 6 | 5 | 6 | 8 | 4 | 7 | 8 |
| Outreach | 7 | 7 | 7 | 8 | 8 | 6 | 4 | 6 | 5 | 5 | 8 | 4 | 7 | 8 |
| AI tools and forms | 6 | 7 | 7 | 7 | 7 | 6 | 6 | 7 | 6 | 7 | 8 | 5 | 6 | 8 |
| Conversation | 5 | 6 | 7 | 8 | 7 | 6 | 5 | 6 | 6 | 6 | 8 | 5 | 6 | 7 |
| History | 6 | 7 | 7 | 8 | 8 | 5 | 5 | 5 | 6 | 6 | 8 | 5 | 7 | 8 |
| Profile | 6 | 7 | 7 | 8 | 7 | 6 | 6 | 6 | 5 | 6 | 8 | 5 | 5 | 8 |
| Dialogs | 6 | 7 | 6 | 8 | 6 | 6 | 5 | 6 | 6 | 7 | 7 | 4 | 6 | 8 |

## Findings by page

Impact and complexity are H, M or L.

### Overview: "What should I do today?"

- **Usability:** the chart outranks the to-do list. Overdue items say "Overdue" with no age. Three "Airbnb, Follow up with recruiter" rows cannot be told apart because the role is missing.
- **Visual:** colored card tops, icon tiles and a green glow read as a template. Four large tool cards repeat the AI tools page. Everything is a floating panel.
- **Cognitive load:** "15 next steps need you today" beside a list of 4.
- **Missing states:** snooze. **Clicks:** postponing takes 4.
- **Do:** lead with the to-do list, show role and days late, add snooze, shrink the chart. Impact H, complexity M.

### Applications: "Where does everything stand?"

- **Usability:** changing a status takes 4 clicks. No sorting or bulk actions. 150 saved jobs bury 8 interviews.
- **Visual:** 52px rows show 13 roles on a laptop. Overdue steps look like any other text. The header scrolls away.
- **Cognitive load:** tabs run Applied, Screening, Interview, Rejected, Withdrawn, Saved, which is not the order work happens in.
- **Missing states:** selection, undo after delete, a "no next step" view.
- **Do:** change status in the row, sort, bulk edit, order tabs as a pipeline, add Due and No next step views. Impact H, complexity M.

### Outreach: "Who do I owe a message?"

- **Usability:** same list problems. A message the AI drafts cannot be put on the contact without copy and paste. Follow-ups due are not a view.
- **Visual:** indistinguishable from Applications. Weak dates. Large gaps between columns.
- **Do:** Due view, save a draft to the contact. Impact H, complexity M.

### AI tools: "What can the AI do for me?"

- **Usability:** six equal cards with no grouping or guidance. No warning when the resume is empty. A resume pasted here is not saved for the other tools.
- **Visual:** four unrelated accent colors. Browser file picker. Half the page empty.
- **Missing states:** missing resume, import undo.
- **Do:** group by goal, list exactly what will be sent, offer to save the resume. Impact H, complexity M.

### Conversation: "What did it say and what do I do?"

- **Usability:** opens at the **bottom** of the answer. Suggested rewrites cannot be applied. Session context is raw JSON.
- **Visual:** the Score heading breaks into "Sc / ore". Headings are the same size as text. One box after another.
- **Missing states:** elapsed time, what to do after a failure. A stop looks like an error.
- **Do:** open at the top, apply a rewrite after review, readable context, elapsed time. Impact H, complexity H.

### History: "Find that session"

- **Usability:** no search or filter. Titles repeat ("Resume checker" x4). Every row says "Ready".
- **Visual:** 24 green badges with no information. No date grouping. Tall rows.
- **Do:** group by date, search, show status only when it matters. Impact M, complexity L.

### Profile: "Tell the AI who I am"

- **Usability:** text typed but not saved is kept as a draft, but the AI tools still use the old version and nothing says so. Importing overwrites text with no undo.
- **Visual:** a resume in a 160px box. Browser file picker. Save button below the fold.
- **Do:** visible unsaved state, taller editor, import undo. Impact H, complexity L.

### Dialogs

- **Usability:** the editor hides the list. Simplify shows even at Offer. Install commands cannot be copied with one click.
- **Visual:** **every Delete button has a blank gap: icon `trash-2` does not exist in the bundled set.** Heavy blur. Mixed full-width and inline buttons.
- **Do:** side sheet for records, fixed icon, one button layout. Impact M, complexity M.

## Ranked issues

Priority = (user impact x frequency x severity) / effort, each 1 to 5, scaled so the top issue is 10.

| Rank | Issue | Impact | Frequency | Severity | Effort | Priority | Status |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | Answers open at the bottom | 4 | 5 | 4 | 1 | 10.0 | Fixed |
| 2 | No progress while the agent works | 4 | 3 | 3 | 1 | 4.5 | Fixed |
| 3 | Status change takes 4 clicks | 5 | 5 | 4 | 3 | 4.2 | Fixed |
| 4 | Broken Delete icon | 2 | 4 | 4 | 1 | 4.0 | Fixed |
| 5 | Unsaved profile silently ignored by AI tools | 5 | 3 | 4 | 2 | 3.8 | Fixed |
| 6 | No sort, Due or No next step view | 4 | 5 | 4 | 3 | 3.3 | Fixed |
| 7 | To-do list is secondary and vague | 5 | 5 | 3 | 3 | 3.1 | Fixed |
| 8 | Deletes and imports cannot be undone | 4 | 2 | 5 | 2 | 2.5 | Fixed |
| 9 | Drafted message is stranded in chat | 4 | 3 | 3 | 2 | 2.3 | Fixed |
| 10 | History cannot be searched | 3 | 2 | 3 | 1 | 2.3 | Fixed |
| 11 | No keyboard access to records or commands | 4 | 4 | 3 | 3 | 2.0 | Fixed |
| 12 | Resume rewrites cannot be applied | 5 | 3 | 4 | 4 | 1.9 | Fixed |
| 13 | Narrow windows unusable (minimum 990px) | 3 | 3 | 5 | 3 | 1.9 | Fixed |
| 14 | Decorative color, glow and cards | 3 | 5 | 2 | 2 | 1.9 | Fixed |
| 15 | No bulk actions | 4 | 3 | 4 | 4 | 1.5 | Fixed |

## User journeys at baseline

Clicks were counted from the code and the running app. Typing is not counted. Items marked * are estimates.

| Journey | Baseline |
| --- | --- |
| A. First meaningful result | Resume, agent, then a tool: 3 pages, about 9 clicks*. Sample data had no AI session, so it could not show what the AI does |
| B. Mark a saved job as applied | 4 clicks and a date edit. Ten jobs: 40 clicks |
| C. 225 records | Usable but slow: interviews sit among 150 saved jobs, and overdue steps are only on Overview |
| D. Resume | Problems and rewrites are clear in the text. Applying one means copy, go to Profile, find, paste, save |
| E. LinkedIn | Scored by section. Profile must be pasted in by hand |
| F. Outreach | Contact to draft: 2 clicks. Draft to contact record: copy, 2 page changes, open, paste, save |
| G. AI automation | Shows Waiting, Stop, the error and Retry. No elapsed time, and a running session is invisible from other pages |

## Accessibility at baseline

axe reported no violations, but a manual review later found several (see the final report). It could not check contrast on 16 elements because of the gradient background. Focus outlines, labels and a live region were already present. Gaps: no landmark for navigation, no skip past the sidebar, 34px row actions, no layout below 990px.
