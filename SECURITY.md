# Reporting a security issue

Please [submit a private report on GitHub](https://github.com/RaymondRJones/rays-prep-pack/security/advisories/new). Keep sensitive details out of public issues and pull requests.

Include the Windows version, app version or commit, affected feature, expected behavior and observed impact. For agent issues, include the CLI name and version. Use invented job records and remove personal information from screenshots. Never attach a real workspace, resume, credentials or chat logs.

Security fixes target the latest code on the default branch. Windows builds are currently unsigned. Download only from a source you trust.

## What the app protects

Windows encryption protects saved records against someone who only has a copy of the files. Programs running as you can still read the workspace. Portable JSON exports contain personal data in clear text.

Agent tools are restricted by CLI settings. Each CLI runs under your Windows account and can access its own settings, authentication and logs. Use trusted installations and review the selected provider before starting or continuing a session.
