# Architecture

RayJobPrep is an Electron app in plain JavaScript with no framework. Views are functions that return HTML strings.

## What lives where

Files ending in `.cjs` run in the main process. `preload.cjs` lists everything the page may ask for, as `api`.

| File                           | What it does                                                   |
| ------------------------------ | -------------------------------------------------------------- |
| `main.cjs`, `storage.cjs`      | The window, encrypted workspace and backups                    |
| `agents.cjs`                   | Runs Claude Code, Codex and Gemini, and reports their progress |
| `simplify.cjs`, `apply.cjs`    | The Simplify connector, and filling in forms in Chrome         |
| `assist.cjs`                   | Claude Code filling in applications in everyday Chrome         |
| `boards.cjs`, `companies.json` | Open jobs from employers' public job boards                    |
| `updates.cjs`                  | Asks GitHub for newer releases                                 |
| `phone.cjs`                    | Paired phones and the encrypted connection to them             |
| `push.cjs`                     | Notifications for paired phones whose page is closed           |
| `speech.cjs`                   | Downloads, checks and deletes the speech model                 |

Everything else in `app` runs in the page.

| File                                                             | What it does                                                                                                    |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `ui.js`                                                          | Entry point. Creates each feature, connects them and lists the pages                                            |
| `state.js`                                                       | The open workspace and what is on screen. The only file that changes those values                               |
| `actions.js`                                                     | Clicks and forms                                                                                                |
| `dom.js`, `messages.js`, `shell.js`                              | Markup helpers, messages and dialogs, the sidebar and drawing a page                                            |
| `data.js`, `records.js`, `backup.js`                             | Fixed lists and prompts, rules about records, and backup checks. No page access                                 |
| `overview.js`, `rates.js`                                        | Overview, and Response rates                                                                                    |
| `list.js`, `filters.js`, `product.js`, `editor.js`, `changes.js` | Applications and Outreach                                                                                       |
| `outreach.js`, `submitted.js`                                    | Messages to contacts, and recording a submitted application                                                     |
| `sent.js`                                                        | What was sent with an application                                                                               |
| `phone.js`                                                       | Adding phones, and answering them with what `hub.js` and, once turned on, `assist.js` allow                     |
| `usage.js`                                                       | What RayJobPrep used, by tool, and what is left of a plan                                                       |
| `hub.js`, `assist.js`, `apply.js`, `answers.js`, `looks.js`      | The Apply page, whether a job is still open and the review before sending, filling in a form, and saved answers |
| `details.js`                                                     | My details, by hand, from the resume or by asking the AI agent                                                  |
| `tools.js`, `agent.js`, `runs.js`, `progress.js`                 | AI tools, choosing an agent, sending and queueing sessions, and live progress                                   |
| `conversation.js`, `history.js`, `suggestions.js`, `research.js` | One session, the list of them, review suggestions and the research sheet                                        |
| `stories.js`                                                     | Stories, their scores and which questions they cover                                                            |
| `voice.js`, `voice-capture.js`, `voice-worker.js`                | Speaking into a text box and reading aloud, hearing the microphone, and turning sound into text                 |
| `profile.js`, `documents.js`, `resume.js`, `viewer.js`           | Profile, and reading and showing resumes                                                                        |
| `resumes.js`                                                     | Resume versions, and which roles use them                                                                       |
| `schedules.js`                                                   | Sessions that start at set times while the app is open                                                          |
| `settings.js`, `updates.js`, `report.js`                         | Local data, the new version notice and Report a problem                                                         |
| `palette.js`, `keyboard.js`, `reminders.js`                      | Search, shortcuts and desktop notifications                                                                     |

`app/phone` is the page a phone opens. It runs on the phone, served by the relay in `relay`, and shares only `link.mjs` with the app. See [relay/README.md](relay/README.md).

## Adding things

- **A feature:** export a `create…` function from a new file, take what it needs from other features as arguments, and call it in `ui.js`. Features do not import each other's `create…` functions.
- **An action:** call `on({ name(k, id, button) {} })`. A button with `data-do="name:k:id"` runs it. Two actions with the same name stop the app at startup.
- **A page:** add its name and view to `pages` in `ui.js`. Add it to `nav` in `shell.js` to show it in the sidebar.
- **A dialog:** call `modal(title, html, submit, label)` from `messages.js`.
- **A notice above every page:** add a function to `notices` in `ui.js`. Return an empty string to show nothing.
- **Shared state:** import the value from `state.js` and change it with `set({ name: value })`.
- **A record field:** allow it in `backup.js` too, which rejects fields it does not know.

`state.js` loads the workspace with a top-level `await`, so nothing it imports may import it back while loading.
