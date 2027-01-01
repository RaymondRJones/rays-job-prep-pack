# Reporting a security issue

Please [submit a private report on GitHub](https://github.com/RaymondRJones/rays-job-prep-pack/security/advisories/new). Keep sensitive details out of public issues and pull requests.

Include your operating system and version, app version or commit, affected feature, expected behavior and observed impact. For agent issues, include the CLI name and version. Use invented job records and remove personal information from screenshots. Never attach a real workspace, resume, credentials or chat logs.

Security fixes target the latest code on the default branch. Windows builds are currently unsigned and Mac builds are ad hoc signed without notarization. Download only from a source you trust.

## What the app protects

Operating system encryption protects saved records against someone who only has a copy of the files. Programs running as you can still read the workspace. Portable JSON exports contain personal data in clear text.

A paired phone can search jobs, see the ones on the **Apply** page, save some for the computer, and mark those as applied or take them back. It cannot submit an application, or ask for other records, files or settings. Access is off until you confirm a phone on the computer, and ends when you remove it or after 60 days without use.

A search runs your AI agent with read-only Simplify tools for jobs and job preferences. It has no tool for your profile, resumes, tracker or applying. Titles, companies and links come from Simplify's own results instead of the AI's reply whenever the app can read those results.

Messages are end-to-end encrypted, but the phone page comes from the relay, so phones have to trust whoever runs it. See [how the relay stays private](relay/README.md#how-it-stays-private).

The app's own page may copy text and use the microphone, and nothing else: the camera, the screen and every other permission are refused. Sound stays in memory. The speech model comes from a fixed revision on Hugging Face, every file must match a SHA-256 hash in the app each time it is loaded, and it runs as WebAssembly in a worker.

Agent tools are restricted by CLI settings. Each CLI runs under your user account and can access its own settings, authentication and logs. Use trusted installations and review the selected provider before starting or continuing a session.
