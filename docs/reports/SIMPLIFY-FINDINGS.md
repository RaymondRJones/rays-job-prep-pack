# Applying with Simplify: findings

Tested December 31, 2026 on Windows at `ce78fcf`, using the real app, a throwaway workspace and nine live postings. The Chrome launch was stubbed.

**Not tested:** Simplify autofill and submission. Auto mode blocked Claude from starting autofill. No applications were filled in or submitted.

## Official connector

Added later. Simplify's [terms](https://simplify.jobs/terms) forbid automated access to its site, except through features it provides for that. It provides a connector for Claude Code and other agents, so matches and the tracker go through it, and RayJobPrep never reads Simplify's pages. The tool names come from [its setup guide](https://simplify.jobs/mcp/setup.md).

Tried with a real free account on January 1, 2027:

- Signing in only works from a real terminal. Claude Code stops at once otherwise, so the app opens a small window for it.
- Reading 20 matches took about 33 seconds. Every match links to a page on simplify.jobs, and job details give no employer address either. Since that site may not be automated, matches open in everyday Chrome.
- Autopilot costs one credit per application. Free accounts get credits only on days after viewing five matches, and Simplify+ is a paid plan. RayJobPrep does not use Autopilot.

Still open: in Chrome, RayJobPrep presses the autofill button of the Simplify extension. Ask Simplify whether its terms allow that before relying on it.

## Simplify check in Chrome

- The Simplify panel loaded on a live posting opened directly by URL.
- Simplify asks for a data collection choice before the first autofill. RayJobPrep's instructions do not mention it.

## Changes made after these tests

RayJobPrep now applies from its own Chrome profile: it starts Simplify's autofill, suggests answers, asks for approval, saves approved answers and can submit. This addresses issues 1, 2, 3, 6 and 7, and the gap for reusable answers. Duplicates, filling in a role from its link, search by link and long titles are still open.

Tested end to end on a local form with a stand-in for Simplify. The form reader also read two live Greenhouse forms (Affirm and Reddit) without typing or submitting anything. The real Simplify extension and a real submission are untested in the new profile.

## Issues

### High

1. **New roles default to Applied.** Choose **Add application**, fill in a job you have not applied to, and save. All nine test roles were counted as applications. The same default applies when opening the role in Chrome for Simplify, so saving before submitting records an application that was never sent. *Suggested fix:* default to Saved.
2. **Moving Saved to Applied keeps the saved date.** Save a role dated December 24, then change only its status on December 31. It is recorded as applied on December 24, so the Overview activity is wrong. *Suggested fix:* set today's date on that change, still editable.

### Medium

3. **Opening Chrome does not save a new role.** Add only a link, choose **Open in Chrome for Simplify**, then close the dialog. The posting opens, but no role appears in the list. The link survives only as a draft in the next **Add application** dialog.
4. **No duplicate warning.** Adding the same posting URL twice creates two records with no message.
5. **A link fills in nothing.** After pasting a Greenhouse URL, role and company stay empty and saving is blocked. All details must be copied by hand. Greenhouse's public API returned the title, location and description for all nine postings.
6. **Nothing asks for the result.** The reminder to update the status is a short message shown when Chrome opens. The role is not marked as in progress, and no follow-up is set.

### Low

7. **No Simplify button in the list.** Each row has only the default-browser button. Reaching Simplify means opening every role.
8. **Search ignores links.** Searching `greenhouse.io` returned no results with ten matching links saved.
9. **Long role titles are cut off** at the default window size, hiding what separates similar roles such as Affirm's backend openings.

## Gaps

- No way to find jobs in the app.
- No fields for location, remote eligibility or pay. They can only go in notes, so roles cannot be filtered by them.
- No record of which resume was sent. The profile stores one resume as text, with no file.
- No place for reusable answers on work authorization, sponsorship, location or how you heard about the job. Most of the nine forms require several of these.

## What worked

- `npm test` passed.
- All nine roles saved and survived a restart, with no page errors.
- The Simplify button passed the correct URL to Chrome.
- Drafts came back after closing, and **Discard** cleared them.
- Search by company and notes worked, as did the status counts.

## Provisional remote jobs

These are software engineering roles chosen without knowing the target role, experience, pay or eligibility. All nine were open on the employers' Greenhouse boards when checked. Dropbox's own page returned 403 to the script, so open it in a browser to confirm.

| Role | Company | Location | Posted pay (USD) |
| --- | --- | --- | --- |
| [Full-Stack Software Engineer, Signals](https://job-boards.greenhouse.io/reddit/jobs/8415139) | Reddit | Remote, US | $190,800–$267,100 |
| [Staff Engineer, Ads Recommendations and Forecasting](https://job-boards.greenhouse.io/reddit/jobs/8486463) | Reddit | Remote, US | $217,000–$303,900 |
| [Senior Software Engineer, Backend](https://job-boards.greenhouse.io/affirm/jobs/8197334003) | Affirm | Remote, US | $173,000–$255,000 across two ranges |
| [Senior Software Engineer, Backend (Code Standards)](https://job-boards.greenhouse.io/affirm/jobs/8230078003) | Affirm | Remote, US | $173,000–$233,000 |
| [Senior Software Engineer, Backend (PBA - Core)](https://job-boards.greenhouse.io/affirm/jobs/8040404003) | Affirm | Remote, US | $173,000–$255,000 across two ranges |
| [Senior Automation Engineer, IT](https://job-boards.greenhouse.io/gitlab/jobs/8974523002) | GitLab | Remote, US | $104,800–$176,400 |
| [Staff Software Engineer, Safety Foundations](https://job-boards.greenhouse.io/discord/jobs/8948573002) | Discord | San Francisco Bay Area or remote, US | $279,000–$341,000 |
| [Infrastructure Software Engineer, Fleet Automation](https://jobs.dropbox.com/listing/8522670?gh_jid=8522670) | Dropbox | Remote, select US locations | $163,200–$248,400 across two ranges |
| [Staff Software Engineer, Code Forge](https://stripe.com/jobs/search?gh_jid=8293644) | Stripe | San Francisco, Seattle or remote, US | Not found |
