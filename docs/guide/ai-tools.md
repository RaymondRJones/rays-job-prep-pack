# AI agents and tools

Tracking works without an agent. AI tools run one of these command-line agents, installed on your computer and signed in with your own account:

| Agent       | Install                                                                                                       | Sign in                               |
| ----------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Claude Code | `irm https://claude.ai/install.ps1 \| iex` (Windows), `curl -fsSL https://claude.ai/install.sh \| bash` (Mac) | `claude auth login`                   |
| Codex       | `npm install -g @openai/codex`                                                                                | `codex login`                         |
| Gemini      | `npm install -g @google/gemini-cli`                                                                           | Set `GEMINI_API_KEY`, or run `gemini` |

Select **Connect agent**, choose a configured agent, pick a model and click **Use agent**. The first model is the strongest one on your plan, and is selected for you: Claude Fable on Claude Max, Claude Opus on other Claude plans, the newest GPT Astra in Codex and Gemini Neon. Claude bills Fable as extra usage on plans that do not include it, so there it is marked and never chosen for you. Stronger models are slower and use up a plan faster, so pick a lighter one if you reach your limit. The same choice is used for filling in applications. If Claude cannot use the model you chose, a lighter one answers and RayJobPrep tells you which. If an agent cannot list its models, it chooses for you. **Test connection** sends one short check through the selected CLI without adding your profile or chat history. It counts toward provider usage and does not save a chat in RayJobPrep. A configured agent can still have an expired login or exhausted quota.

New sessions use the selected agent. Existing sessions keep theirs unless you retry a failed request. RayJobPrep asks before sending a conversation to another provider on retry or sending the first message from a restored session. Canceling leaves your draft intact.

While an answer is being written you can already write your next message. **Send when done** sends it as soon as the answer is there. You can edit or remove it until then. If the answer fails, you stop it or the app closes, the message is not sent and waits in the reply box.

## Resume versions

Your resume in **Profile** is the main one. To keep a different version for some roles, choose **Versions** there, or **Make a version** on a role. A version starts as a copy, and its page shows what differs from your main resume. Choose which version a role uses on the version's page or when you edit the role. AI tools, drafted answers and the record of what was sent use that version. **Resume checker** can review any version, and accepted changes go into the one it reviewed. **Use as main resume** swaps a version in and keeps the old main resume as a version.

Versions are text. RayJobPrep cannot change which file Simplify attaches to an application, so add a matching file there. Only the main resume keeps its original PDF.

## Company research

Open a role and choose **Research**, or start from **AI tools**. Your agent searches the web and returns a cheat sheet to read in two minutes: what the company does, recent news, what the role may need, reasons to be interested, questions to ask and things to watch out for. It is saved with the role.

RayJobPrep counts how many facts link to the company's own site and marks facts with no source, no date or a source over 18 months old. It checks that sources are given, not that they are right, so open the ones you plan to mention. Two agents can find different numbers for the same company. Adding the job posting makes the role section much more useful.

**Write to someone there** opens the outreach writer with dated facts from the research, which you can edit before anything is sent to your agent. The company, role title and the text on the form are sent for research. Your resume, LinkedIn text and contacts are not.

Your CLI handles authentication. RayJobPrep passes provider-specific authentication variables to that CLI. To see whether Gemini is signed in, it checks for `GEMINI_API_KEY` and a sign-in method in Gemini's settings file. Usage counts against your own plan or API key, and each provider's terms apply to use through another app. Sessions run in a temporary folder with shell, image and file reading tools turned off. Web search is off too, except in **Find roles** and **Company research**, and `@file` mentions in pasted text are neutralized. These limits rely on each command-line tool honoring its settings, so review job descriptions from sources you do not trust. Codex and Gemini also send your own global `AGENTS.md` or `GEMINI.md` instructions if you have them.

Open **AI tools** to find roles, compare your resume with one job, research a company, review a resume or LinkedIn profile, practice an interview, or draft outreach. Choose an application to include its role and notes. Before you start, the form lists exactly what will be sent and shows the tool's instructions. Sessions can run concurrently and appear under **History**. To compare several roles with your resume, select them in **Applications** and choose **Compare with resume**. They run one at a time, up to 25 in one go, while RayJobPrep stays open. If one fails, the rest are not sent. At your plan's limit they wait instead. Each role is one request on your plan. **Role match** lists what a job asks for and the evidence in your resume, and marks quotes that are not really in it. **Find roles** searches the web for openings that match your target role. Open each posting to check it is real and still open, then save the ones you want. **Company research** writes a cheat sheet with links to its sources and shows it on the role. Both can be wrong or out of date. Resume and LinkedIn rewrites appear as changes you can accept, edit or dismiss. Accepting one updates your saved profile, not LinkedIn or a file. It asks you to replace every [bracketed] question first, and the original text must appear once in your profile. A resume review draws numbered marks on your resume, with the weakest bullet first. Choose **With changes** to see the new wording in place. The PDF itself is never edited. For **LinkedIn checker**, open your profile in Chrome from the app, save it as a PDF and import it. Verify every suggestion before using it. These tools do not send outreach, submit applications or read LinkedIn themselves.

## Mock interview

Open **AI tools** and choose **Mock interview**, with an application if you want questions about that role. Your agent asks one question at a time, gives short feedback on each answer and sums up when you ask it to finish. Your target role, saved resume, the chosen role and its notes are sent, as the form shows.

Choose **Speak** under the reply box to answer out loud, in English. This works in every session. The text appears when you pause, and nothing is sent until you check it and choose **Send reply**. Your agent gets only the text and is told not to criticize words that were misheard.

**Read aloud** reads a question and its feedback with a voice that is installed on your computer. Turn on **Read questions aloud** to hear each new one as it arrives. Starting to speak stops the reading. Both are hidden if your computer has no voice of its own.

## Scheduled work

Choose **Scheduled work** in **AI tools** to let something happen by itself on the days and at the time you pick:

- **Find new roles** searches the web for openings. Only your target role and preferences are sent.
- **Draft follow-ups** writes up to three messages each time, where a follow-up is due or nobody answered for two weeks. Your target role, resume and that record's details and notes are sent to your agent. Nobody gets a second scheduled draft within two weeks.

It runs only while RayJobPrep is open. A time you missed earlier the same day runs when you open the app, and older ones are skipped. Results wait in **History**. You save the roles you want and send each message yourself, and nothing is ever submitted. Use **Run now** to try one, and pause or delete it at any time. Each search or message is one request on your plan. At your plan's limit they wait like other queued sessions. Schedules stay on this computer and are not in backups.

## Usage and limits

The line at the top of **Apply** and **AI tools** shows what RayJobPrep used today and how much is left of your Claude or Codex plan. It turns amber at 20% or less. Choose it, or search for **AI usage**, to see every limit, when it resets, and the last 30 days for each tool.

What is left comes from Claude Code and Codex, and includes what you used outside RayJobPrep. Asking does not use any of your plan. It is asked again after a request, or when you open one of these pages, at most every five minutes. Choosing the line asks again sooner. Gemini does not report it, and neither do API keys. The counts per tool cover only what RayJobPrep used. Claude Code also estimates the price at API rates, which is not what a subscription costs. Work that was stopped early is not counted.

When your plan reaches its limit while several roles are compared, the rest wait. **History** shows why and, if the agent says so, when the limit resets. Choose **Continue now**, **Continue at** that time while RayJobPrep is open, or **Cancel them**. They also wait if you close the app.
