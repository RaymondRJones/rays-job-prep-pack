# RayJobPrep

A Windows and Mac desktop workspace for job applications, recruiter outreach and company research. Inspired by [Ray's Job Prep Package](https://github.com/RaymondRJones/rays-job-prep-package).

## [Download v1.0.0-alpha.3](https://github.com/RaymondRJones/rays-job-prep-pack/releases/tag/v1.0.0-alpha.3)

This is a public alpha. Back up existing data before upgrading.

- **[Windows](https://github.com/RaymondRJones/rays-job-prep-pack/releases/download/v1.0.0-alpha.3/RayJobPrep-Windows-x64.zip)** (64-bit)
- **[Mac](https://github.com/RaymondRJones/rays-job-prep-pack/releases/download/v1.0.0-alpha.3/RayJobPrep-Mac.dmg)** (Apple silicon and Intel)

**Windows:** Extract the entire ZIP to a folder, then open **RayJobPrep.exe** in it. Keep the supporting files alongside it. The app has no publisher certificate yet, so Windows may warn you. Verify the source and checksum before choosing **More info** and **Run anyway** if offered.

**Mac:** Open the DMG and drag **RayJobPrep** to **Applications**. The app is not notarized by Apple yet, so macOS may block first launch. After verifying the download, see **System Settings > Privacy & Security > Open Anyway**. macOS may also ask to use your keychain, which holds the key that encrypts your data.

Then choose **Explore sample data** for a separate example workspace with a finished resume review, or add your first application. Use **Profile** to save your target role, resume and LinkedIn text. On a new workspace, saving your resume continues to connecting an AI agent and then to finding roles. An imported PDF is shown as the original pages. Other files and pasted text are shown as a formatted page. Choose **Edit text** to correct it. Your LinkedIn link is filled in when the file contains one. Scanned PDFs need OCR elsewhere.

New roles start as **Saved**. Applications exclude saved roles and roles you dismissed before applying. Outreach excludes drafts. Interview and offer totals count every role that got that far, including ones later rejected. Activity uses the date on each record, so update the date when sending a draft or applying to a saved role. Set a next step date to show an item under **Up next**. Rejected, withdrawn and closed records drop off that list. Text you have not saved yet is kept until you submit it, including in an application or contact you close early. Records with a web link show a button that opens it in your browser.

Choose a record to see its details beside the list: next step, pay, location, linked contacts, AI sessions and a timeline of status changes and notes. The timeline starts when you first use this version, and older records keep only their known date. Switch between **Table** and **Board** above the list. A copy icon marks possible duplicates. Each page remembers its view, filter and sorting.

While RayJobPrep is open behind other windows, it shows a desktop notification once a day when next steps are due, and when an AI session finishes. Notifications never include names. Turn them off in **Local data**.

Record how you applied under **How you applied**: referral, recruiter, company site, job board, Simplify or other. RayJobPrep suggests a value when a linked contact, the job link or the timeline supports it, and stores it only when you accept it. Under the totals on **Overview**, **Compare ways of applying and writing** shows how many applications reached a screening and an interview for each way, and how many contacts replied. Anything from the last 14 days is left out, even if it was answered, because counting only quick answers would flatter new applications. So are closed records that do not say how far they got. Percentages start at 10 and comparisons at 20 in each group, and a way is named only when the gap is larger than chance would easily explain. These are your own numbers, not proof of what caused them. All of it is worked out on your computer.

In **Outreach**, link a contact to an application and keep a message draft. Copy the draft, send it yourself, then choose **Mark as sent** to add it to the contact history and set a follow-up.

**Up next** lists what is due today, then what is late. **Done** clears the next step and adds a line to that record's timeline. The clock button moves it to tomorrow.

In **Applications** and **Outreach**, change a status from the row itself, select a column title to sort, or tick several rows (hold Shift for a range) to change or delete them together. Moving a saved role to Applied, or a draft to Sent, sets its date to today. Each change offers **Undo** for a few seconds.

| Shortcut           | Action                                |
| ------------------ | ------------------------------------- |
| Ctrl+K             | Search records, sessions and commands |
| Ctrl+N             | Add an application or contact         |
| Ctrl+F             | Search the current list               |
| Ctrl+Enter         | Save or send from a text box          |
| Ctrl and +, - or 0 | Zoom                                  |
| J, K               | Move through a list                   |
| E                  | Edit the record in focus              |
| X                  | Dismiss a saved role                  |
| Escape             | Close the details                     |

Use Command instead of Ctrl on a Mac. The window can be made narrow enough to sit beside your browser while you apply.

## Stories

Open **Stories** to write about your own work: a time you led, disagreed, failed or fixed something hard. **Save and score** sends the story and your target role to your agent, which scores seven criteria from 1 to 10: context, ownership, actions, judgment, results, reflection and clarity. It quotes the words each score is based on, says what would raise it, and writes a stronger version with every missing fact in [brackets]. Nothing replaces your text until you save it. Score it again after editing to see what changed. The page shows which kinds of interview question you have a story for and where your stories are usually weak. Scores are the AI's opinion. **What I learned** is never sent. Turn on **Let AI use this story to draft application answers** for stories your agent may use when a form asks for a longer answer. You still approve every answer.

## New versions and problem reports

When a newer version is out, **Overview** shows a notice with **What's new** and **Download**. Both open the release page in your browser. Export a backup first, then install it yourself. RayJobPrep never downloads, installs or runs an update. Dismissing the notice hides it until the next version.

To tell us about a problem, choose **Report a problem** in **Local data** or search. RayJobPrep also offers it after an unexpected error. It fills in the app version, operating system, agent name and a short error type such as "TypeError". It never copies the error's own text, your records or an agent's answer. You see and can edit the whole report before it opens as a GitHub issue in your browser. **GitHub issues are public**, so leave out anything private. [Report security problems privately](https://github.com/RaymondRJones/rays-job-prep-pack/security/advisories/new) instead.

## Apply with Simplify Copilot

Open **Apply** for jobs that are open right now, read from the job boards of about 200 companies, with the pay when it is listed and how long ago each was posted. Change the job title and place to search again. Your matches from Simplify and saved roles with a link are in the same list. Choose **Apply** on one, tick several, or use **Pick one and apply** to let RayJobPrep choose. Claude Code then opens the employer's own form in your everyday Chrome, runs the Simplify extension and fills in what is left. RayJobPrep shows you every answer, where it came from and what is missing. **Nothing is sent until you choose Submit application for that job.** Up to five are done one after another. **Find roles** searches the wider web with AI. RayJobPrep leaves out the ones it can tell have closed.

RayJobPrep opens Chrome when it is closed, and always uses the Chrome on this computer, also when you have the extension on another one. This needs Claude Code and the [Claude in Chrome](https://claude.com/chrome) extension, signed in, in the Chrome you use every day. Claude in Chrome works with the sites you are signed in to there, so close anything you do not want open while it works. Claude is told to stop before submitting and to ignore instructions on pages, but it is an AI, so watch the first few. Without Claude Code, matches open in Chrome for you to fill in, and saved roles with an employer's link open in RayJobPrep's own Chrome window.

**My details** holds your legal name, address, work authorization, sponsorship, non-competes, pay, voluntary questions and privacy policies. Connecting Simplify fills in what it knows. Nothing is asked before an application. Anything missing is asked once, at the final check, and can be remembered. Essay questions are drafted from your resume and the stories you allowed, for you to edit. Signatures, arbitration and certifications are always yours to approve. So are sign-ins, codes and CAPTCHAs, where Claude stops and waits.

**Connect Simplify** adds Simplify's [official connector](https://help.simplify.jobs/articles/8107058) to your Claude Code and opens its sign-in page in Chrome, with a small window that closes when you are done. It then fills in your resume, details and job search where they are empty. Leave **Apply and update your profile** unticked. RayJobPrep only reads your profile, preferences, matches and tracker. It uses only Simplify's free features and never Autopilot, which costs credits. It needs Claude Code, even if another agent is selected for the other tools. Simplify limits how much a free account can search each day, and reading through Claude Code counts toward your Claude plan. **Import my Simplify applications** adds jobs from your Simplify tracker and leaves existing records unchanged. A role from Simplify moves to **Applied** when you say you submitted it.

To apply in Chrome:

1. In **Applications**, add a role with its posting or application URL in **Job link**. New roles start as **Saved**.
2. Choose **Apply with Simplify**. The first time, choose **Open setup in Chrome**, add [Simplify Copilot](https://simplify.jobs/copilot) and sign in. RayJobPrep uses its own Chrome profile because Chrome does not let other apps control your everyday one.
3. RayJobPrep opens the application, starts Simplify's autofill and lists every answer for review. A connected AI agent suggests answers to remaining required questions from your resume and earlier answers.
4. Check each answer, then choose **Approve & submit**, or fill in the form and submit it yourself in Chrome. The role becomes **Applied** only when the employer's page confirms it, or when you choose **I submitted it**.

Approved answers are saved for next time. Answers to open-ended or company-specific questions are reused only for the same company. Edit or clear them in **Profile > Saved answers**. Personal questions, such as gender, ethnicity, disability and pronouns, and consent boxes are never sent to the AI agent.

**Submit without asking** is off by default. When on, RayJobPrep submits without a review only if every filled-in answer matches one you approved before and nothing required is missing. Sign-ins, human checks and forms it cannot read are left to you in Chrome.

On Simplify's first data collection question, RayJobPrep chooses **Essentials only**. It works without Simplify too, using only saved and suggested answers. **Open in my everyday Chrome instead** just opens the link and saves the role. If the app cannot confirm a submission, **Overview** keeps asking **Did you submit?** until you answer.

## Connect an AI agent

Tracking works without an agent. AI tools run one of these command-line agents, installed on your computer and signed in with your own account:

| Agent       | Install                                                                                                       | Sign in                               |
| ----------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Claude Code | `irm https://claude.ai/install.ps1 \| iex` (Windows), `curl -fsSL https://claude.ai/install.sh \| bash` (Mac) | `claude auth login`                   |
| Codex       | `npm install -g @openai/codex`                                                                                | `codex login`                         |
| Gemini      | `npm install -g @google/gemini-cli`                                                                           | Set `GEMINI_API_KEY`, or run `gemini` |

Select **Connect agent**, choose a configured agent, pick a model and click **Use agent**. The first model is the suggested one. If an agent cannot list its models, it chooses for you. **Test connection** sends one short check through the selected CLI without adding your profile or chat history. It counts toward provider usage and does not save a chat in RayJobPrep. A configured agent can still have an expired login or exhausted quota.

New sessions use the selected agent. Existing sessions keep theirs unless you retry a failed request. RayJobPrep asks before sending a conversation to another provider on retry or sending the first message from a restored session. Canceling leaves your draft intact.

### Company research

Open a role and choose **Research**, or start from **AI tools**. Your agent searches the web and returns a cheat sheet to read in two minutes: what the company does, recent news, what the role may need, reasons to be interested, questions to ask and things to watch out for. It is saved with the role.

RayJobPrep counts how many facts link to the company's own site and marks facts with no source, no date or a source over 18 months old. It checks that sources are given, not that they are right, so open the ones you plan to mention. Two agents can find different numbers for the same company. Adding the job posting makes the role section much more useful.

**Write to someone there** opens the outreach writer with dated facts from the research, which you can edit before anything is sent to your agent. The company, role title and the text on the form are sent for research. Your resume, LinkedIn text and contacts are not.

Your CLI handles authentication. RayJobPrep passes provider-specific authentication variables to that CLI. To see whether Gemini is signed in, it checks for `GEMINI_API_KEY` and a sign-in method in Gemini's settings file. Usage counts against your own plan or API key, and each provider's terms apply to use through another app. Sessions run in a temporary folder with shell, image and file reading tools turned off. Web search is off too, except in **Find roles** and **Company research**, and `@file` mentions in pasted text are neutralized. These limits rely on each command-line tool honoring its settings, so review job descriptions from sources you do not trust. Codex and Gemini also send your own global `AGENTS.md` or `GEMINI.md` instructions if you have them.

Open **AI tools** to find roles, compare your resume with one job, research a company, review a resume or LinkedIn profile, or draft outreach. Choose an application to include its role and notes. Before you start, the form lists exactly what will be sent and shows the tool's instructions. Sessions can run concurrently and appear under **History**. To compare several roles with your resume, select them in **Applications** and choose **Compare with resume**. They run one at a time, up to 25 in one go, while RayJobPrep stays open. If one fails, the rest are not sent. Each role is one request on your plan. **Role match** lists what a job asks for and the evidence in your resume, and marks quotes that are not really in it. **Find roles** searches the web for openings that match your target role. Open each posting to check it is real and still open, then save the ones you want. **Company research** writes a cheat sheet with links to its sources and shows it on the role. Both can be wrong or out of date. Resume and LinkedIn rewrites appear as changes you can accept, edit or dismiss. Accepting one updates your saved profile, not LinkedIn or a file. It asks you to replace every [bracketed] question first, and the original text must appear once in your profile. A resume review draws numbered marks on your resume, with the weakest bullet first. Choose **With changes** to see the new wording in place. The PDF itself is never edited. For **LinkedIn checker**, open your profile in Chrome from the app, save it as a PDF and import it. Verify every suggestion before using it. These tools do not send outreach, submit applications or read LinkedIn themselves.

## Data and privacy

On first launch this version automatically encrypts the workspace and recovery copy with Electron safeStorage. Windows uses account protection and keeps the files in `%APPDATA%\Ray Prep`. A Mac uses a keychain key and keeps them in `~/Library/Application Support/RayJobPrep`. Close older versions before upgrading. Older builds cannot read the upgraded files. This protects files at rest. Other programs running as you can still access your data. Old exports and previously quarantined files may still contain readable data.

Under **Local data**, choose **Export encrypted backup** for recovery on this computer with the same account. To change computers, export unencrypted JSON first, transfer it securely, and remove the portable file when finished. Both formats include drafts and history, but not view and filter settings. Backups made by this version contain new fields, so older versions cannot restore them. Restoring a trusted backup replaces personal data after confirmation and keeps your current agent selected. **Undo last restore** reopens the encrypted copy saved immediately before the last restore. This copy includes unsaved drafts and is replaced on the next restore or undo. Sample data is excluded. You can undo a deletion for 20 seconds. Deleted records can remain in old sessions, recovery files and exports.

The app limits document imports to 12 MB and 500,000 characters, PDFs to 100 pages, backups to 64 MiB and agent output to 4 MiB per request. CLI processes receive selected runtime variables and provider-specific authentication variables. Custom proxy and provider overrides may require configuration in the CLI itself. Gemini cache cleanup targets newly created directories for the current run. A crash or CLI update may leave copies behind.

**Open jobs:** when you open **Apply**, RayJobPrep asks the public job boards of about 200 companies (on Greenhouse, Ashby and Lever) for their open jobs, at most once every 30 minutes. It looks for your job title and place on this computer, so neither is sent. It also asks these boards whether a job you are about to apply to, or one the AI found, is still open. The boards see your IP address, as any website does.

**Checking for new versions** is the other request RayJobPrep makes by itself. It is on by default. At most once a day, while the app is open, it asks GitHub's public API for the list of RayJobPrep releases. The first check happens when you first open a version that has this feature. The request contains the app's name but no version, account, identifier or anything from your workspace. GitHub sees your IP address, as any website does. When you are offline or GitHub does not answer, nothing is shown. Turn it off with **Check for new versions** in **Local data**. The setting stays on this computer and is not in backups.

A problem report goes to GitHub only when you choose **Open on GitHub**, and is public once you submit it there. If it is too long for a link, RayJobPrep copies it to your clipboard for you to paste.

Opening a job link shares the URL with your browser. Applying sends your approved answers and resume to the employer's site, and Simplify handles data under its own terms. With Simplify connected, Claude Code reads your Simplify profile, preferences, matches and tracker. It is never given the tools that submit applications or change your account. To find the employer's page, Claude searches the web with only the company, title, place, pay and the description Simplify gives for a match. To fill in a form, it gets that job, your standard and saved answers, your saved resume and the stories you allowed, and types them into the employer's form in your Chrome before you approve sending it. Your resume PDF is stored encrypted beside the workspace and is not in backups, which contain its text. Saved answers are encrypted with the workspace and included in backups. The application Chrome profile, with its sign-ins, is in the `chrome-profile` folder beside the workspace and is not in backups. When questions need suggestions, your AI agent receives those questions, the job, your target role, resume, earlier answers and, for longer answers, the stories you allowed, without saved contact or personal answers. Each AI session sends the text you enter, your target role, the selected job and its notes, and for most tools your saved resume, to Anthropic, OpenAI or Google. **Find roles** sends only your target role and preferences. **Company research** sends only the company, role title and the text on its form, which starts from that role's notes, so remove anything private. Search terms the agent chooses reach its search provider. The agent choice is shared with the sample workspace.

## Build from source

Use Windows x64 or a Mac with Node.js 24 and npm. Run `npm ci`, then `npm start`. The first build downloads Electron. Run `npm test` to exercise the UI, document imports, persistence and all three agents with stand-in command-line tools. It also applies to a local test form, which needs Google Chrome. Tests never contact GitHub. Run `npm run package` to create the Windows ZIP or Mac DMG in `dist`, depending on your computer. A version tag matching the package version builds, tests and publishes both on GitHub. Tags with a prerelease suffix publish as prereleases.

### Signing a Windows build

For a signed build, install the Windows SDK and a trusted code-signing certificate with its private key in the current user's Personal certificate store. Set `RAY_SIGNTOOL` to the absolute path of the SDK's `signtool.exe` and `RAY_CERT_THUMBPRINT` to the certificate's 40-character thumbprint without spaces. Run `npm run package:signed`. The command signs the executable after setting the Electron fuses, requests a timestamp and verifies the signature before creating a separate ZIP ending in `-signed.zip`. Keep private keys outside the project.

Both packaging commands produce a SHA-256 checksum file next to the ZIP or DMG. Compare the result of `Get-FileHash` with a checksum from a trusted source before extracting the download.

## License

[MIT](LICENSE)
