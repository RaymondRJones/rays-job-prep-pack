# Design system

Everything lives in [app/style.css](app/style.css). Tokens are on `:root`. Use a token before writing a new value.

## Principles

1. **Work first.** What the user should do next outranks totals and charts.
2. **Lines, not boxes.** Pages sit on one surface. Thin lines separate rows and sections. Only true containers (dialogs, messages, warnings) get a border on all sides.
3. **Color means something.** Green is selection and success, amber and red are time and problems, and each pipeline stage has its own hue. Nothing is colored for decoration.
4. **Say exactly what will happen.** List what is sent, name the record being deleted, and offer Undo.

## Type

Geist for text, Geist Mono for commands and raw errors. Two weights: 500 for controls and row titles, 600 for headings.

| Token       | Size | Use                                 |
| ----------- | ---: | ----------------------------------- |
| `--text-xs` | 12px | Dates, column titles, status, hints |
| `--text-sm` | 13px | Body text, buttons, labels          |
| `--text-md` | 14px | Inputs, AI answers                  |
| `--text-lg` | 16px | Section and dialog titles           |
| `--text-xl` | 22px | Page title                          |

Line height is 1.45, 1.55 for paragraphs and 1.65 for AI answers. Exceptions: navigation labels drop to 11px and 10px in narrow windows, and chart axes are 11px. Use tabular numbers for counts.

## Color

| Token                                         | Use                                | Contrast note             |
| --------------------------------------------- | ---------------------------------- | ------------------------- |
| `--bg`, `--surface`, `--surface-2`, `--hover` | Page, dialogs, controls, row hover |                           |
| `--line`, `--line-2`                          | Separators, control borders        |                           |
| `--field`                                     | Input and checkbox borders         | 3:1 or better on the page |
| `--text`, `--muted`, `--faint`                | Primary, secondary, tertiary text  | 4.5:1 or better           |
| `--focus`                                     | Keyboard focus ring                | Above 10:1                |

Status is a tinted pill:

| Status                               | Hue          |
| ------------------------------------ | ------------ |
| Saved, Draft                         | Outline only |
| Applied, Sent, Running               | Blue         |
| Screening, Replied                   | Purple       |
| Interview, Meeting                   | Pink         |
| Offer, New                           | Green        |
| Rejected, Withdrawn, Closed, Stopped | Gray         |
| Today, Needs attention               | Amber        |
| Late                                 | Red          |

Stages never use amber or red, because both appear beside dates in the same row. Color is never the only signal: pills have words, the active filter has an underline, and outreach bars are outlined while application bars are solid.

## Space and shape

- Spacing uses small even steps, mostly 4, 8, 12, 16, 20, 24 and 28px.
- `--control` (34px) is the height of buttons and fields. Row buttons are 32px. List rows are 42px.
- `--radius` (6px) for controls, `--radius-lg` (10px) for dialogs.
- Shadows only on things that float: dialogs and messages.
- Lists use up to 1240px, reading and forms up to 820px. Both share a left edge.

## Components

| Component    | How                                | Rules                                                                     |
| ------------ | ---------------------------------- | ------------------------------------------------------------------------- |
| Button       | `btn(action, label, icon, style)`  | One `.primary` per view. Default for secondary, `.link` for quiet         |
| Icon button  | `action(name, label, icon)`        | The label is the accessible name and tooltip                              |
| Destructive  | `.danger`, `.remove`               | Quiet until hovered. Red only on the confirming button                    |
| Record list  | `record()`, `.line`, `.labels`     | Row button, status menu and link are separate controls on one shared grid |
| Status menu  | `select.status`                    | A closed menu saves nothing on a key press. Arrow keys open it            |
| Bulk bar     | `.bulk`                            | Replaces the column titles. Acts only on records in the current view      |
| Session row  | `sessionRow()`                     | Shows the start of the answer. A status appears only when it matters      |
| Record sheet | `edit()`, `.sheet`                 | Side panel, so the list stays visible. Unsaved text is kept and labeled   |
| Dialog       | `modal()`                          | For confirmations and settings. Clears itself on close                    |
| Search       | `palette()`, Ctrl+K                | Commands first, then records and sessions                                 |
| Empty state  | `blank()`                          | Says what goes here and offers one action                                 |
| Message      | `toast()`, `notify()`, `problem()` | See below                                                                 |

### Messages

- `toast` reports an action and can carry Undo. It pauses while hovered or focused, and can be dismissed.
- `notify` is for news that arrives by itself, such as a finished session. It waits if an Undo is showing.
- `problem` stays longer.
- `say` speaks to screen readers when the screen already shows the change.

### Undo

Undo restores only the fields that changed. It goes away after a later save or a workspace switch, so it can never overwrite newer work.

## States

| State    | Treatment                                                   |
| -------- | ----------------------------------------------------------- |
| Hover    | Slightly lighter surface                                    |
| Focus    | 2px `--focus` ring, drawn inside full-width rows            |
| Selected | Fill plus a green line or border                            |
| Disabled | Half opacity                                                |
| Working  | Spinner, elapsed time and a way to stop                     |
| Failed   | Plain title, the original error, likely cause, next actions |

## Motion

Color transitions of 0.12 seconds and one spinner. Both stop when the system asks for reduced motion.

## Narrow windows

| Width               | Change                                                                   |
| ------------------- | ------------------------------------------------------------------------ |
| 1120px              | Narrower sidebar                                                         |
| 900px               | Labels under sidebar icons, stacked rows, one column                     |
| 600px               | Navigation at the bottom, scorecards stack so their buttons stay visible |
| 380px or 460px tall | Icons only, and dialogs scroll as one piece. Covers high zoom            |

## Not included

There is no light theme. It needs a second set of tokens and a place to store the choice, which the strict backup format does not have today.
