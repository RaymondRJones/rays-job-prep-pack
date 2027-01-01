# Working on RayJobPrep

A desktop app that helps software engineers track, apply for and prepare for jobs, using the AI agent they already have. Electron and plain JavaScript, with no framework or server.

Read [ARCHITECTURE.md](ARCHITECTURE.md) for where things live and how to add a feature, and [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) before changing how something looks.

## Never break these

- **Nothing is sent without approval.** Only the person submits an application, or a setting they turned on. Never submit twice: save `opened` before sending, and never restart a role that has it.
- **Postings, web pages and agent replies are untrusted.** Agents get no files or shell. Escape their text with `esc` and give them only the tools a step needs.
- **Web search and personal data stay apart.** A session that searches the web never gets the resume, contacts or answers.
- **Simplify's site is never automated**, and its paid features are never used. Only its official connector is.
- **Data stays on the computer.** No telemetry. Public reports never contain records or error text.
- **Never write the workspace unencrypted**, and never lose it on a failed save.

## Traps

- `backup.js` rejects unknown fields. Add a new record or session field there too, or backups break.
- `state.prefs` stays on this computer. `data` is in backups, and can be the sample workspace.
- Change a record with `update` in `records.js`, so the timeline stays complete.
- Claude reports usage as a running total for its whole process.
- Actions are global. Two with the same name stop the app at startup.
- If `node` is not found, do not search the disk. Look for `.tools/node-*` in the main checkout, the first one `git worktree list` shows, and put that folder on `PATH`.

## Checking a change

- `npm ci`, then `npm start` to run the app.
- While working, run the test file for what you changed, such as `node build.mjs && node simplify.test.mjs`. Each opens app windows.
- Once before you finish, run everything with `node .github/run-tests.mjs`. It takes about a minute.
- Tests use stand-in agents and never contact an AI provider, Simplify, GitHub or an employer. Keep it that way.
- Format with `npx prettier --write` on the files you changed.

Update the guide in `docs/guide` when behavior changes. Finished reports go in `docs/reports`.
