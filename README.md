# RayJobPrep

A Windows and Mac desktop workspace for job applications, recruiter outreach and interview practice. Inspired by [Ray's Job Prep Package](https://github.com/RaymondRJones/rays-job-prep-package).

## [Download v1.0.0-alpha.1](https://github.com/RaymondRJones/rays-job-prep-pack/releases/tag/v1.0.0-alpha.1)

This is the first public alpha. Back up existing data before upgrading.

- **[Windows](https://github.com/RaymondRJones/rays-job-prep-pack/releases/download/v1.0.0-alpha.1/RayJobPrep-Windows-x64.zip)** (64-bit)
- **[Mac](https://github.com/RaymondRJones/rays-job-prep-pack/releases/download/v1.0.0-alpha.1/RayJobPrep-Mac.dmg)** (Apple silicon and Intel)

**Windows:** Extract the entire ZIP to a folder, then open **RayJobPrep.exe** in it. Keep the supporting files alongside it. The app has no publisher certificate yet, so Windows may warn you. Verify the source and checksum before choosing **More info** and **Run anyway** if offered.

**Mac:** Open the DMG and drag **RayJobPrep** to **Applications**. The app is not notarized by Apple yet, so macOS may block first launch. After verifying the download, see **System Settings > Privacy & Security > Open Anyway**. macOS may also ask to use your keychain, which holds the key that encrypts your data.

Then choose **Try sample data** for a separate example workspace, or add your first application. Use **Profile** to save your target role, resume and LinkedIn text. Review imported text for layout errors. Scanned PDFs need OCR elsewhere.

Applications exclude saved roles. Outreach excludes drafts. Interview and offer totals count every role that got that far, including ones later rejected. Activity uses the date on each record, so update the date when sending a draft or applying to a saved role. Set a next step date to show an item under **Up next**. Clear the date when done. Rejected, withdrawn and closed records drop off that list. Text you have not saved yet is kept until you submit it, including in an application or outreach record you close early. Records with a web link show a button that opens it in your browser.

## Apply with Simplify Copilot

1. Install [Simplify Copilot](https://simplify.jobs/copilot) in Google Chrome, sign in and complete your Simplify profile.
2. In **Applications**, add or edit a role. Choose **Saved** for a job you haven't applied to yet. Paste the full posting or application URL into **Job link**.
3. Choose **Open in Chrome for Simplify**. If Chrome offers several profiles, choose the one with Copilot enabled. Follow the posting's Apply link if needed. On supported forms, use Copilot to autofill, check every answer and attachment, then submit in Chrome.
4. Once the employer confirms submission, return to RayJobPrep, choose **Applied**, set the application date and save.

Opening a link leaves the form open and does not save changes. RayJobPrep passes only the URL to Chrome. It cannot detect Copilot or confirm submission. On Windows, if Chrome is installed outside the standard locations, copy the link into Chrome manually. **Open** still uses your default browser.

## Connect an AI agent

Tracking works without an agent. AI tools run one of these command-line agents, installed on your computer and signed in with your own account:

| Agent | Install | Sign in |
| --- | --- | --- |
| Claude Code | `irm https://claude.ai/install.ps1 \| iex` (Windows), `curl -fsSL https://claude.ai/install.sh \| bash` (Mac) | `claude auth login` |
| Codex | `npm install -g @openai/codex` | `codex login` |
| Gemini | `npm install -g @google/gemini-cli` | Set `GEMINI_API_KEY`, or run `gemini` |

Select **Connect agent**, choose a configured agent, pick a model and click **Use agent**. **Default** leaves the choice to the agent. **Test connection** sends one short check through the selected CLI without adding your profile or chat history. It counts toward provider usage and does not save a chat in RayJobPrep. A configured agent can still have an expired login or exhausted quota.

New sessions use the selected agent. Existing sessions keep theirs unless you retry a failed request. RayJobPrep asks before sending a conversation to another provider on retry or sending the first message from a restored session. Canceling leaves your draft intact.

Your CLI handles authentication. RayJobPrep passes provider-specific authentication variables to that CLI. To see whether Gemini is signed in, it checks for `GEMINI_API_KEY` and a sign-in method in Gemini's settings file. Usage counts against your own plan or API key, and each provider's terms apply to use through another app. Sessions run in a temporary folder with shell, web, image and file reading tools turned off, and `@file` mentions in pasted text are neutralized. These limits rely on each command-line tool honoring its settings, so review job descriptions from sources you do not trust. Codex and Gemini also send your own global `AGENTS.md` or `GEMINI.md` instructions if you have them.

Open **AI tools** to review a resume or LinkedIn profile, draft outreach, prepare for a screen, practice a mock interview or review a system design transcript. Choose an application to include its role and notes. Ask the mock interviewer to finish for a debrief. Sessions can run concurrently and appear under **History**. Verify every suggestion before using it. The app does not send outreach, submit applications or access LinkedIn.

## Data and privacy

On first launch this version automatically encrypts the workspace and recovery copy with Electron safeStorage. Windows uses account protection and keeps the files in `%APPDATA%\Ray Prep`. A Mac uses a keychain key and keeps them in `~/Library/Application Support/RayJobPrep`. Close older versions before upgrading. Older builds cannot read the upgraded files. This protects files at rest. Other programs running as you can still access your data. Old exports and previously quarantined files may still contain readable data.

Under **Local data**, choose **Export encrypted backup** for recovery on this computer with the same account. To change computers, export unencrypted JSON first, transfer it securely, and remove the portable file when finished. Both formats include drafts and history. Restoring a trusted backup replaces personal data after confirmation and keeps your current agent selected. **Undo last restore** reopens the encrypted copy saved immediately before the last restore. This copy includes unsaved drafts and is replaced on the next restore or undo. Sample data is excluded. Deleting a record can leave copies in old sessions, recovery files and exports.

The app limits document imports to 12 MB and 500,000 characters, PDFs to 100 pages, backups to 64 MiB and agent output to 4 MiB per request. CLI processes receive selected runtime variables and provider-specific authentication variables. Custom proxy and provider overrides may require configuration in the CLI itself. Gemini cache cleanup targets newly created directories for the current run. A crash or CLI update may leave copies behind.

Opening a job link shares the URL with your browser. Each AI session sends the text you enter, your target role, the selected job and its notes, and for most tools your saved resume, to Anthropic, OpenAI or Google. The agent choice is shared with the sample workspace.

## Build from source

Use Windows x64 or a Mac with Node.js 24 and npm. Run `npm ci`, then `npm start`. The first build downloads Electron. Run `npm test` to exercise the UI, document imports, persistence and all three agents with stand-in command-line tools. Run `npm run package` to create the Windows ZIP or Mac DMG in `dist`, depending on your computer. A version tag matching the package version builds, tests and publishes both on GitHub. Tags with a prerelease suffix publish as prereleases.

### Signing a Windows build

For a signed build, install the Windows SDK and a trusted code-signing certificate with its private key in the current user's Personal certificate store. Set `RAY_SIGNTOOL` to the absolute path of the SDK's `signtool.exe` and `RAY_CERT_THUMBPRINT` to the certificate's 40-character thumbprint without spaces. Run `npm run package:signed`. The command signs the executable after setting the Electron fuses, requests a timestamp and verifies the signature before creating a separate ZIP ending in `-signed.zip`. Keep private keys outside the project.

Both packaging commands produce a SHA-256 checksum file next to the ZIP or DMG. Compare the result of `Get-FileHash` with a checksum from a trusted source before extracting the download.

## License

[MIT](LICENSE)
