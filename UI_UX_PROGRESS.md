# UI/UX progress

Branch `ui/ux-excellence`, based on `ce78fcf`. Scores are from 1 to 10. The work is complete and uncommitted.

This log was written after the last round. I did not rescore after rounds 1 to 4, so those rounds have no score here. Scores after round 5 come from independent reviewers.

| Stage | Score | Source |
| --- | ---: | --- |
| Baseline | 6.4 | My audit |
| Baseline, rated later | 5.8 and 6.0 | Two independent reviewers |
| After round 5 | 7.5 | Average of six independent reviewers (6.6 to 7.9) |
| After round 6 | 7.8 | New independent reviewer |
| After round 7 | 7.9 | New independent reviewer, weighted by category |

## Round 1: Foundation

- **Done:** new tokens and type scale, no glow, grid or colored tiles, denser rows, one left edge at every width. Fixed the Delete icon that did not exist in the icon set.
- **Left:** the structure was unchanged.

## Round 2: Structure

- **Done:** Overview leads with Up next. Tabs follow the pipeline. Added Due and No next step views, Ctrl+K search, tools grouped by goal, and a side sheet for records. Answers open at the top. Simplify shows only for saved roles.
- **Left:** status changes still needed the editor.

## Round 3: Features

- **Done:** status menu in the row, sorting, automatic applied dates, readable session context, resume rewrites that can be reviewed and applied, save a drafted message to a contact, profile save state, history search, and sample data with a finished review.
- **Left:** bulk work, failures, narrow windows.

## Round 4: Interaction and edge cases

- **Done:** bulk edit with range selection, Undo, elapsed time, useful failure messages, layouts down to 320px, sticky column titles, and lists that draw 200 rows at a time.
- **Found by looking:** every row appeared selected, status colors were lost, the sticky header sat 24px low, and cells were 5px off their titles. All fixed.

## Round 5: Critique

- **Done:** menu arrows on status pills, sectioned Local data, quieter Delete, highlighted gaps in rewrites, and an "Unsaved edits" mark.

## Round 6: Six independent reviews

- **Bugs they found in the new code, all fixed:** bulk delete could include hidden records, Undo could cross from sample to personal data, a rewrite could hit the wrong bullet, Undo could erase later edits, one arrow key press could change every selected record, and keyboard focus was lost after most actions.
- **Done:** Today before Late, exact "what will be sent" list, sessions linked from records, zoom, screen reader messages, and dated notes when a step is done.

## Round 7: Adversarial testing and a cold review

- **Reproduced and fixed:** 11 more bugs, including lost unsaved notes after Done and a double click that completed two tasks.
- **Done:** a second missing icon fixed, and tests now fail on any missing icon. Labeled Prepare action, clearer editor title, and fuller search.
- **Last pass:** clipped placeholders, notice width, uneven spacing, and delete prompts that name the record.

## Files changed

`app/ui.js`, `app/style.css`, `app/data.js` (sample data and one icon), `app/index.html`, `app/main.cjs` (minimum window size and zoom), `test.mjs`, `smoke.mjs`, `README.md`. New: the `UI_UX_*` files, `DESIGN_SYSTEM.md` and `docs/ux`.

Not changed: `storage.cjs`, `backup.js`, `agents.cjs`, `preload.cjs`, `build.mjs`, and all dependencies.

## Next steps

See "Remaining weaknesses" and "Future ideas" in [UI_UX_FINAL_REPORT.md](UI_UX_FINAL_REPORT.md).
