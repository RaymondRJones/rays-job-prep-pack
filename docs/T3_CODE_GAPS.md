# What T3 Code does that RayJobPrep does not

A record of features worth borrowing for software engineers looking for jobs, and ones to leave alone.

Compared January 1, 2027, by reading code and documentation. Neither app was run side by side.

- RayJobPrep at `20697be`
- [T3 Code](https://github.com/pingdotgg/t3code) at `3167f18`. Links below go to that version

T3 Code manages coding agents across many repositories and devices. RayJobPrep runs agents for one person's job search. A T3 Code feature is listed as a gap only if it helps that person find, apply for or prepare for a job.

**Done:** #1, #3, #5, #7, #9, #11, #13, the Mock interview part of #2, the repository clean-up and the missing follow-up. Their rows describe the app before the change.

Effort is a rough size: **S** touches one or two files, **M** adds a feature module or a saved field, **L** changes how the app runs.

## Do first

| #   | Gap                                       | RayJobPrep today                                                                                                                                                                                                       | T3 Code                                                                                                          | What to build                                                                                                                                                          | Effort |
| --- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | **Record of what was sent** (done)        | After Claude submits a form, the role keeps a confirmation and what was agreed to. The full list of answers, the resume version and the steps Claude took are dropped (`app/assist.js`, job fields in `app/backup.js`) | Saves each tool step in the thread ([activity log][composer])                                                    | Save the approved answers, the resume text used and a short step list on the role. Show it before an interview                                                         | M      |
| 2   | **Interview practice**                    | Mock interview, Interview prep and Design review still exist but are hidden: `retired = [2, 4, 5]` in `app/data.js`. Only Stories covers interviews                                                                    | Not a T3 Code feature. Included because it is the largest gap for engineers                                      | Bring them back as one **Interview** page per role, using its posting, research and stories. Add coding rounds                                                         | M      |
| 3   | **Applications survive a restart** (done) | The list of jobs waiting to be filled in is only in memory (`queue` in `app/assist.js`). Closing the app loses it, though the roles stay Saved                                                                         | Resumes supported threads after a crash or update, and never one that waits for approval ([updating][updating])  | Save the waiting list. On launch, offer to continue. Never repeat a submission by itself                                                                               | M      |
| 4   | **Computer stays awake**                  | Nothing prevents sleep while a form is filled in, which may take up to 20 minutes                                                                                                                                      | Keeps the computer awake while agents work ([diagnostics][diagnostics])                                          | Electron `powerSaveBlocker` while a session or application runs                                                                                                        | S      |
| 5   | **Usage and limits** (done)               | Agent results are read for their text only. A limit shows as an error, and the rest of a queue stops                                                                                                                   | Shows tokens, cost, remaining quota and reset time, and can resume at reset ([usage][usage], [threads][threads]) | Save the usage that the agents report per session. Show a total per tool. Keep a queue paused after a limit instead of failing it                                      | M      |
| 6   | **Check the AI's advice**                 | Tests use pretend agents with canned answers. They prove the app works, not that the advice is good                                                                                                                    | Runs prompts against real models with saved cases ([evals][evals])                                               | A few invented resumes and postings. Check for made-up facts, obeying instructions hidden in a posting, and tables the app can read. Run by hand, since it costs usage | M      |

## Do next

| #   | Gap                               | RayJobPrep today                                                                                            | T3 Code                                                                                     | What to build                                                                                                                                                                      | Effort |
| --- | --------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 7   | **Scheduled work**                | Only a daily reminder and update check. Every search is started by hand                                     | One-time and repeating tasks, with Run now and pause ([tasks][tasks])                       | "Find new roles each weekday at 8" and "Draft follow-ups for quiet applications". Runs while the app is open. Results wait for review and nothing is sent                          | M      |
| 8   | **One "Needs you" list**          | Waiting work is split across Apply, History and Overview                                                    | Approvals, questions and failures surface together, and can be snoozed ([threads][threads]) | One list on Overview: forms to check, sign-ins, failed sessions, suggestions. Allow snooze                                                                                         | M      |
| 9   | **Message while the agent works** | The reply box disappears until the answer is done                                                           | Queue the next message or steer the current one ([composer][composer])                      | Queue only. Steering would need a different way of running the agents                                                                                                              | S      |
| 10  | **Go back and branch**            | A conversation only moves forward. A bad turn means starting again                                          | Edit an earlier message, fork, or ask in a side chat ([composer][composer])                 | **Edit from here** and **Try another version**. Every turn already sends the full transcript, so no agent support is needed                                                        | M      |
| 11  | **Resume versions**               | One saved resume. Accepted edits change it for every role                                                   | Restores files to an earlier checkpoint                                                     | Named versions with a diff, and one linked to each role. Supports #1                                                                                                               | L      |
| 12  | **Clear control levels**          | **Submit without asking** exists only for RayJobPrep's own Chrome window, not for Claude in everyday Chrome | Four named permission modes, set per thread ([permissions][permissions])                    | One setting for both: **Fill in only**, **Ask before sending** (default), **Send if every answer was approved before**. Keep signatures and legal agreements manual in all of them | M      |
| 13  | **Voice**                         | Typing only. The app refuses microphone access                                                              | Dictation and reading aloud, on the device or in the cloud ([voice][voice])                 | Spoken answers in mock interviews. Prefer on-device. Depends on #2                                                                                                                 | L      |
| 14  | **Your own tools and skills**     | Ten built-in tools with fixed prompts. Connectors are fixed in code                                         | Add MCP servers and skills per project ([tools][tools])                                     | Start with saved custom instructions for a tool. Do not let connectors into sessions that hold a resume                                                                            | M      |
| 15  | **More agents**                   | Three agents written into `agents.cjs`, `state.js` and `backup.js`                                          | Around a dozen, and any agent that speaks ACP ([ACP][acp])                                  | First keep the agent list in one place. Then consider ACP. Each agent must prove its file and shell tools can be turned off                                                        | L      |

## Later

| Gap                             | T3 Code                                     | Why it waits                                                                                                           |
| ------------------------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Work while the window is closed | [Background service][service]               | A tray icon and start at login would be enough, but only matter after #7                                               |
| Approve from a phone            | [Remote access][remote]                     | Useful, but needs a server and sends private data off the computer                                                     |
| Let other agents use RayJobPrep | [MCP server][outside]                       | Read-only access to roles and next steps would fit an agent-based app. It needs sign-in and limits on what can be read |
| Compare two agents on one task  | Same prompt to several models               | Doubles usage. Most useful for resume rewrites                                                                         |
| Suggested next message          | [Suggested prompts][composer]               | Fixed follow-ups already cover the common cases                                                                        |
| Light theme, custom shortcuts   | [Appearance][appearance], [shortcuts][keys] | Only a dark theme exists. Helpful, but does not change outcomes                                                        |
| Export one session or role      | T3 Code has no whole-thread export either   | A Markdown export is small and useful for sharing interview notes                                                      |

## Leave out

| T3 Code feature                                 | Why                                                                   |
| ----------------------------------------------- | --------------------------------------------------------------------- |
| Git worktrees, diffs, pull requests, terminal   | For changing code, not for applying                                   |
| Device simulators, multi-repository projects    | Same                                                                  |
| Workflows written in TypeScript                 | Too much machinery. Scheduled tasks cover the need                    |
| Accounts, relay, telemetry                      | RayJobPrep promises that data stays on the computer                   |
| Full access mode                                | A job posting is untrusted text. Agents must not get files or a shell |
| Cookie import                                   | Claude already works in everyday Chrome                               |
| T3 Code's server, Effect and monorepo structure | Plain JavaScript modules are easier to keep clean at this size        |

## Already comparable

Using your own subscription, several agents, live progress, stopping and retrying, a one-at-a-time queue, command palette, session search, kept drafts, desktop notifications, update notices, problem reports, and review before changes are applied.

RayJobPrep is stricter in three places worth keeping: the workspace is encrypted, each form lists exactly what will be sent, and web searches never include the resume.

## For software engineers, outside T3 Code

Comparing with T3 Code does not surface these, because it is not a job search app. Ideas, not yet researched:

- **Done:** Apply lists open jobs from public job board APIs and checks that a role is still open. [SIMPLIFY-FINDINGS.md](reports/SIMPLIFY-FINDINGS.md) found that Greenhouse's returned title, location and description for all nine postings tested.
- Turn chosen GitHub projects and pull requests into evidence for resume bullets and stories. Employer code needs a clear warning.
- Track interview rounds by type: recruiter, coding, system design, behavioral. There is no interview time or round field today.
- Compare offers by base, bonus, equity and level.

## Cleaning up the repository

All done:

1. `AGENTS.md` gives agents the rules, traps and test commands in one place, as [T3 Code does][agents]. `CLAUDE.md` points to it.
2. `PRODUCT_IDEAS.md` no longer says the app never submits or lists reusable answers as future work.
3. Finished reports moved to `docs/reports`.
4. The README is short, and its guides are in `docs/guide`.
5. `agents.cjs` and `assist.cjs` share one way of reading an agent's events.

## Found while comparing

- **Fixed:** no follow-up was set when Claude submitted an application. One is now set for a week later, as when confirming by hand.
- **Fixed:** signing in to Simplify failed on Macs, because the sign-in command needs a terminal.
- **Added to #5:** what is left of a Claude or Codex plan, as the agents report it. Work stopped early is not counted in the app's own totals.

## Suggested order

1. #4, which is small and protects long applications.
2. #2, the biggest gain for engineers.
3. #6, before changing more prompts.
4. #8, so scheduled results have a place to go.

[composer]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/composer.md
[updating]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/updating.md
[diagnostics]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/diagnostics.md
[usage]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/usage.md
[threads]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/thread-sidebar.md
[evals]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/evals/README.md
[tasks]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/project-settings.md
[permissions]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/permission-modes.md
[voice]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/voice-input.md
[tools]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/tools.md
[acp]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/providers-acp.md
[service]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/background-service.md
[remote]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/remote-access.md
[outside]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/outside-agents.md
[appearance]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/appearance.md
[keys]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/docs/user/keybindings.md
[agents]: https://github.com/pingdotgg/t3code/blob/3167f189774be4ee090182b67bdd43b5382c7188/AGENTS.md
