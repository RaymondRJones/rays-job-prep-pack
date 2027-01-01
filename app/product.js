// Views for the board, the details pane, the overview and AI suggestions.
// ui.js passes in its own helpers, so markup stays consistent across the app.
import { agents, day } from "./data.js";
import {
  active,
  applied,
  blockers,
  closed,
  company,
  daysSince,
  diff,
  findPassage,
  lastContact,
  linked,
  openSuggestions,
  priorities,
  openings,
  posted,
  quiet,
  reached,
  roleMatch,
  steps,
  strengths,
  suggested,
  suggestions,
  summary,
  unsent,
} from "./records.js";

import { version } from "./data.js";
import { readable } from "./resume.js";
import { stale } from "./research.js";

const gap = /\[[^\]]*\]/;
const dropped = ["Rejected", "Withdrawn", "Dismissed"];
const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);

export function createViews(ui) {
  const { esc, icon, btn, action, options, ago, dueLabel } = ui;
  const badge = (status) =>
    `<em class="s-${esc(status).toLowerCase()}">${esc(status)}</em>`;
  const place = (x) => [x.location, x.pay].filter(Boolean).join(" · ");
  const sameCompany = (k, x) =>
    company(x.company)
      ? ui
          .data()
          [k].filter(
            (other) =>
              other.id !== x.id &&
              company(other.company) === company(x.company),
          )
      : [];

  // Board
  const columns = (k) =>
    k === "jobs"
      ? [...steps.map((s) => [s, [s]]), ["Ended", dropped]]
      : ["Draft", "Sent", "Replied", "Meeting", "Closed"].map((s) => [s, [s]]);
  function tile(k, x, shown) {
    const at = k + ":" + x.id,
      who = x.name + " at " + x.company;
    return `<div class="tile" draggable="true" data-drag="${at}"><button type="button" class="item" data-do="show:${at}" ${shown === x.id ? 'aria-current="true"' : ""}><span><b>${esc(x.name)}</b><p>${esc(x.company)}</p>${place(x) ? `<small>${esc(place(x))}</small>` : ""}</span></button><div class="row"><select class="status s-${esc(x.status).toLowerCase()}" data-status="${at}" aria-label="Status of ${esc(who)}">${options(ui.statuses(k), x.status)}</select>${x.due && !closed.includes(x.status) ? dueLabel(x.due) : ""}</div></div>`;
  }
  function board(k, list, shown) {
    return columns(k)
      .map(([title, names]) => {
        const some = list.filter((x) => names.includes(x.status));
        // "Ended" covers several outcomes, so it cannot be a drop target.
        return `<section class="column" ${names.length === 1 ? `data-drop="${title}"` : ""} aria-label="${title}, ${some.length}"><h2>${title}<span>${some.length}</span></h2>${some
          .slice(0, 50)
          .map((x) => tile(k, x, shown))
          .join(
            "",
          )}${some.length > 50 ? `<p>${some.length - 50} more. Use search or the table to see them.</p>` : ""}</section>`;
      })
      .join("");
  }

  // Details
  const block = (title, html, extra = "") =>
    html
      ? `<section><div class="row"><h3>${title}</h3>${extra}</div>${html}</section>`
      : "";
  const recordRow = (k, x) =>
    `<button type="button" class="item" data-do="show:${k}:${x.id}">${icon(k === "jobs" ? "briefcase-business" : "send")}<span><b>${esc(x.name)}</b><p>${esc(k === "jobs" ? x.company : "Last contact " + (lastContact(x) ? ago(lastContact(x)) : "never"))}</p></span>${badge(x.status)}</button>`;
  function timeline(x) {
    const log = (x.log ?? [])
      .map((entry, i) => ({ ...entry, i }))
      .sort((a, b) => b.at.localeCompare(a.at) || b.i - a.i);
    const known = x.log?.some((e) => e.status);
    return `<ol class="timeline">${log
      .map(
        (e) =>
          `<li><small>${ago(e.at)}</small>${e.status ? `<b>${esc(e.status)}</b>` : ""}${e.done ? `<b>Done: ${esc(e.done)}</b>` : ""}${e.note ? `<p>${esc(e.note)}</p>` : ""}</li>`,
      )
      .join(
        "",
      )}${known ? "" : `<li><small>${ago(x.date)}</small><p>Date on the record. Status changes are listed from now on.</p></li>`}</ol>`;
  }
  function match(x) {
    const s = ui.data().history.find((s) => linked(s, x) && roleMatch(s));
    if (!s) return "";
    const { shown, partial, missing, unclear } = roleMatch(s);
    const gaps = [...missing, ...partial].slice(0, 3);
    return `<p>${[
      [shown, "shown"],
      [partial, "partly shown"],
      [missing, "not shown"],
      [unclear, "unclear"],
    ]
      .filter(([list]) => list.length)
      .map(([list, label]) => list.length + " " + label)
      .join(
        ", ",
      )} in your resume.</p>${gaps.length ? `<p>Gaps: ${esc(gaps.join("; "))}</p>` : ""}<p class="hint">${icon("sparkles", 13)}AI assessment from ${ago(s.date)}. Check it yourself. ${btn("session:" + s.id, "Open", "", "link")}</p>`;
  }
  function research(x) {
    const s = ui
      .data()
      .history.find((s) => s.index === 7 && linked(s, x) && s.messages[2]);
    if (!s) return "";
    const text = summary(s.messages[2]).replace(/\[([^\]]*)\]\([^)]*\)/g, "$1");
    return `${text ? `<p>${esc(text.replace(/[*_#`]/g, "").trim())}</p>` : ""}<p class="hint">${icon("sparkles", 13)}AI research from ${ago(s.date)}.${stale(s) ? " Run it again before an interview, since news may have changed." : ""} ${btn("session:" + s.id, "Open cheat sheet", "", "link")}</p>`;
  }
  function relation(x) {
    const last = lastContact(x),
      waiting =
        x.status === "Sent" && last
          ? "No reply for " + plural(daysSince(last), "day")
          : { Draft: "Not contacted yet", Replied: "They replied" }[x.status] ||
            x.status;
    return [
      ["Relationship", waiting],
      ["Last contact", last ? ago(last) : "Never"],
      ["Next follow-up", x.due ? ago(x.due) : "Not set"],
    ];
  }
  function details(k, x, typed = "") {
    const jobs = k === "jobs",
      at = k + ":" + x.id,
      data = ui.data(),
      url = ui.link(k, x.channel),
      copy = jobs && ui.duplicate(x),
      job = !jobs && data.jobs.find((j) => j.id === x.job);
    const facts = (
      jobs
        ? [
            [x.status === "Saved" ? "Saved" : "Applied", ago(x.date)],
            ["Location", x.location],
            ["Pay", x.pay],
            ["Applied through", applied(x) && (x.via || "Not recorded")],
            ["Resume", version(data, x.resume)?.name],
          ]
        : [...relation(x), ["Contact", url ? "" : x.channel]]
    ).filter(([, v]) => v);
    const people = data.people.filter((p) => p.job === x.id);
    const others = [
      ...sameCompany("jobs", x)
        .filter((j) => j.id !== x.job)
        .map((j) => ["jobs", j]),
      ...sameCompany("people", x)
        .filter((p) => p.job !== x.id)
        .map((p) => ["people", p]),
    ];
    const sessions = data.history.filter((s) => ui.isAbout(s, k, x));
    const saved = jobs && x.status === "Saved";
    return `<div class="pane-head"><div><h2 tabindex="-1">${esc(x.name)}</h2><p>${esc(x.company)}</p></div>${action("edit:" + at, "Edit (E)", "pencil")}${action("close-pane", "Close details (Escape)", "x")}</div>
    <div class="quick"><select class="status s-${esc(x.status).toLowerCase()}" data-status="${at}" aria-label="Status">${options(ui.statuses(k), x.status)}</select>${url ? btn("open:" + at, jobs ? "Open posting" : "Open link", "external-link") : ""}${saved && url ? btn("apply:" + at, "Apply with Simplify", "sparkles") : ""}${saved ? btn("dismiss-role:" + x.id, "Dismiss", "x") : ""}</div>
    ${saved && x.opened ? `<div class="notice">Did you submit this application?${btn("submitted:" + x.id, "Answer")}</div>` : ""}
    ${copy ? `<div class="notice warn">Possible duplicate, ${esc(copy.status.toLowerCase())} ${ago(copy.date)}.${btn("show:jobs:" + copy.id, "View other")}</div>` : ""}
    <dl class="facts">${facts.map(([name, v]) => `<div><dt>${name}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
    ${jobs ? ui.how(x) : ""}
    ${closed.includes(x.status) ? "" : `<div class="step"><label>Next step<input data-next="next" data-at="${at}" value="${esc(x.next)}" placeholder="Nothing planned"></label><label>Date<input type="date" data-next="due" data-at="${at}" value="${esc(x.due)}"></label></div>`}
    ${
      jobs
        ? block(
            "Resume match",
            match(x) ||
              `<p>See what this role asks for, and where your resume shows it.</p>`,
            btn(
              "compare:" + x.id,
              match(x) ? "Run again" : "Compare",
              "",
              "link",
            ) +
              (version(data, x.resume)
                ? btn("version:" + x.resume, "Resume version", "", "link")
                : btn("version-for:" + x.id, "Make a version", "", "link")),
          ) +
          block(
            "Company research",
            research(x) ||
              "<p>What they do, recent news and questions to ask, with sources.</p>",
            btn(
              "prepare:" + at,
              research(x) ? "Run again" : "Research",
              "",
              "link",
            ),
          )
        : block(
            "Message draft",
            `<textarea data-message="${x.id}" aria-label="Message draft" placeholder="Write here or draft with AI. Nothing is sent from RayJobPrep.">${esc(x.draft)}</textarea><div class="quick">${btn("copy-message:" + x.id, "Copy", "copy")}${btn("mark-sent:" + x.id, "Mark as sent", "check")}</div>`,
            btn("write:" + x.id, "Draft with AI", "", "link"),
          )
    }
    ${jobs ? block("What you sent", ui.sent.summary(x), ui.sent.button(x)) : ""}
    ${block(jobs ? "Job description and notes" : "Notes", x.notes ? `<div class="notes">${esc(x.notes)}</div>` : "")}
    ${jobs ? block("Contacts", people.map((p) => recordRow("people", p)).join("") || "<p>Nobody linked to this role yet.</p>", btn("contact:" + x.id, "Add contact", "", "link")) : block("Application", job ? recordRow("jobs", job) : "")}
    ${block(
      "Also at " + esc(x.company),
      others
        .slice(0, 5)
        .map(([type, o]) => recordRow(type, o))
        .join("") +
        (others.length > 5 ? `<p>${others.length - 5} more</p>` : ""),
    )}
    ${block("AI sessions", sessions.slice(0, 5).map(ui.sessionRow).join(""))}
    ${block(jobs ? "Timeline" : "Contact history", `<form id="log" data-at="${at}"><input name="note" aria-label="${jobs ? "Add a note" : "Log a conversation"}" placeholder="${jobs ? "Add a note, dated today" : "Log a conversation, dated today"}" value="${esc(typed)}"><button>Add</button></form>${timeline(x)}`)}`;
  }

  // Suggestions, most useful first. The number is the same on the page.
  const ranked = (s, i) =>
    suggestions(s)
      .filter((x) => x.message === i)
      .sort(
        (a, b) =>
          priorities.indexOf(a.priority) - priorities.indexOf(b.priority) ||
          (a.score || 10) - (b.score || 10),
      )
      .map((x, n) => ({ ...x, rank: n + 1 }));
  const tone = (score) => (score < 4 ? "low" : score < 7 ? "mid" : "high");
  // What to draw on the resume: weak bullets by rank, strong ones with a tick.
  function marks(s, i, changed) {
    const draw = (text) => esc(text).replace(/\[[^\]]*\]/g, "<mark>$&</mark>");
    return [
      ...ranked(s, i)
        .filter((x) => x.state !== "dismissed")
        .map((x) => {
          const done = x.state === "accepted";
          return {
            key: x.key,
            text: x.before,
            before: x.before,
            badge: done ? "✓" : x.rank,
            tone: done ? "done" : tone(x.score || 5),
            label: done
              ? "Accepted change"
              : `Number ${x.rank}${x.score === "" ? "" : `, scored ${x.score} out of 10`}. Show the suggestion`,
            // An accepted text with questions was finished by hand, so the
            // suggestion is not what the resume says now.
            html: changed && !(done && gap.test(x.after)) ? draw(x.after) : "",
          };
        }),
      ...strengths(s, i).map((x, n) => ({
        key: "strong" + n,
        text: x.before,
        before: x.before,
        badge: x.score,
        tone: "strong",
        label: `Scored ${x.score} out of 10. Keep it as it is`,
        html: "",
      })),
    ];
  }
  // The same marks on a page made from text, when there is no PDF.
  function paper(text, list) {
    const { text: marked, used } = suggested(
      text,
      list,
      (_, n) => `@@change${n}@@`,
    );
    return `<div class="paper">${readable(marked, esc).replace(
      /@@change(\d+)@@/g,
      (_, n) => {
        const x = used[n];
        return `<span class="region ${x.tone}${x.html ? " new" : ""}" role="button" tabindex="0" data-do="mark:${x.key}" data-mark="${x.key}" aria-label="${esc(x.label)}" title="${esc(x.label)}"><i>${x.badge}</i><span>${x.html || esc(x.before)}</span></span>`;
      },
    )}</div>`;
  }
  function review(s, i, show, changed, latest) {
    const all = suggestions(s).filter((x) => x.message === i);
    if (!all.length) return "";
    const count = (state) => all.filter((x) => x.state === state).length;
    const source = s.index ? "LinkedIn profile" : "resume";
    const text = s.index ? ui.data().profile : reviewed(s);
    const open = all.filter((x) => x.state === "open"),
      ready = open.filter(
        (x) => !gap.test(x.after) && findPassage(text, x.before, true),
      );
    const list = ranked(s, i).filter((x) => x.state === show);
    const sheet = !s.index && latest;
    return `${sheet ? `<div class="markup">${desk(s, i, changed, open, ready, all)}` : ""}<section class="review" aria-label="Suggestions"><div class="tabs" role="group" aria-label="Show suggestions">${[
      ["open", "To review"],
      ["accepted", "Accepted"],
      ["dismissed", "Dismissed"],
    ]
      .map(
        ([state, label]) =>
          `<button type="button" data-do="review:${state}" aria-pressed="${state === show}">${label}<span>${count(state)}</span></button>`,
      )
      .join("")}</div>${
      list
        .map((x) => {
          const found = findPassage(text, x.before, s.index === 0);
          return `<div class="suggestion" data-key="${x.key}"><div class="row">${sheet ? `<button type="button" class="rank ${x.state === "accepted" ? "done" : tone(x.score || 5)}" data-do="mark:${x.key}" aria-label="Show number ${x.rank} on the resume">${x.rank}</button>` : ""}<em class="${{ High: "late", Medium: "soon" }[x.priority] ?? ""}">${x.priority} priority</em>${x.score === "" ? "" : `<small>Scored ${x.score}/10 by AI</small>`}</div>${x.why && !/^nothing$/i.test(x.why) ? `<p><b>${s.index ? "Why" : "Missing"}:</b> ${esc(x.why)}</p>` : ""}${x.reason ? `<p><b>Why this works better:</b> ${esc(x.reason)}</p>` : ""}<p class="diff">${diff(
            x.before,
            x.after,
          )
            .map(([kind, part]) =>
              kind ? `<${kind}>${esc(part)}</${kind}>` : esc(part),
            )
            .join(
              " ",
            )}</p>${show === "open" ? (found ? "" : `<p class="hint">This exact text is missing from your saved ${source} or appears more than once, so it can only be copied.</p>`) + `<div class="quick">${found ? btn("accept:" + x.key, /\[[^\]]*\]/.test(x.after) ? "Fill in and accept" : "Accept", "check") : btn("copy-suggestion:" + x.key, "Copy", "copy")}${found && !/\[[^\]]*\]/.test(x.after) ? btn("adjust:" + x.key, "Edit first", "pencil") : ""}${btn("reject:" + x.key, "Dismiss", "x")}</div>` : show === "dismissed" ? `<div class="quick">${btn("reopen:" + x.key, "Review again", "rotate-ccw")}</div>` : ""}</div>`;
        })
        .join("") ||
      `<p>${show === "open" ? "Everything here has been reviewed." : "None yet."}</p>`
    }</section>${sheet ? "</div>" : ""}`;
  }
  // The version that was reviewed. A deleted one has no text left to change.
  const reviewed = (s) =>
    s.resume ? (version(ui.data(), s.resume)?.text ?? "") : ui.data().resume;
  // The saved resume, or the reviewed text when that was never saved.
  function baseText(s, all) {
    const resume = reviewed(s);
    return resume &&
      all.some(
        (x) => x.state === "accepted" || findPassage(resume, x.before, true),
      )
      ? resume
      : JSON.parse(s.messages[1].content).input;
  }
  function desk(s, i, changed, open, ready, all) {
    const fills = open.filter((x) => gap.test(x.after)).length;
    return `<div class="side"><div class="bar"><div class="switch" role="group" aria-label="Resume view">${[
      ["", "Your resume"],
      ["changes", "With changes"],
    ]
      .map(
        ([name, label]) =>
          `<button type="button" data-do="markup:${name}" aria-pressed="${changed === (name === "changes")}">${label}</button>`,
      )
      .join(
        "",
      )}</div>${ready.length ? btn("acceptAll", `Accept ${ready.length === 1 ? "1 ready change" : ready.length + " ready changes"}`, "check") : ""}${btn("copySuggested", "Copy new text", "copy", "link")}</div>
    <div class="desk" ${s.resume ? "" : `data-sheet="${i}"`}>${paper(baseText(s, all), marks(s, i, changed))}</div>
    <p class="hint">${changed ? "Green is new wording. Everything else is your own." + (fills ? ` ${plural(fills, "change needs", "changes need")} a fact from you, marked in [brackets].` : "") : "Numbers show what to fix first. Red is weakest, green is strong already. Select a mark to see the suggestion."}</p></div>`;
  }
  // Openings from a web search. Nothing is saved until someone picks it.
  function roles(s, i) {
    const all = openings(s, i).map((x, n) => ({
      ...x,
      n,
      have: ui.known(x),
      seen: x.channel ? ui.look(x.channel) : { open: null },
    }));
    if (!all.length) return "";
    const list = all.filter((x) => x.seen.open !== false),
      closed = all.length - list.length;
    if (!list.length)
      return `<section class="review"><h2>All ${closed} are already closed</h2><p>The AI found old postings. Apply lists jobs that are open right now.</p>${btn("nav:Apply", "See open jobs", "rocket", "primary")}</section>`;
    const fresh = list.filter((x) => !x.have);
    return `<section class="review" aria-label="Roles found"><div class="row"><h2>${plural(list.length, "role")} found</h2>${fresh.length > 1 ? btn("save-roles:" + i, `Save all ${fresh.length}`, "plus") : ""}</div><p class="hint">${list.some((x) => x.seen === "checking") ? "Checking which ones are still open…" : closed ? `${plural(closed, "closed job was", "closed jobs were")} left out.` : ""}</p>${list
      .map(
        (x) =>
          `<div class="suggestion"><div class="found"><div><b>${esc(x.name)}</b><p>${esc([x.company, place(x), x.seen.posted ? "Posted " + posted(x.seen.posted) : x.posted && "Posted " + x.posted].filter(Boolean).join(" · "))}</p></div><div class="quick">${x.channel ? btn(`role-link:${i}:${x.n}`, "Open posting", "external-link") : ""}${x.have ? btn("show:jobs:" + x.have.id, x.have.status, "check", "link") : btn(`save-role:${i}:${x.n}`, "Save", "plus")}${x.channel && (!x.have || x.have.status === "Saved") ? btn(`role-apply:${i}:${x.n}`, "Apply", "rocket", "primary") : ""}</div></div>${x.channel ? `<small>${esc(new URL(x.channel).hostname.replace(/^www\./, ""))}${x.seen.open ? " · Open now" : x.seen === "checking" ? "" : " · May be closed"}</small>` : "<small>No link given</small>"}${x.why ? `<p>${esc(x.why)}</p>` : ""}</div>`,
      )
      .join("")}</section>`;
  }

  // AI activity
  const busy = (s) => ui.running(s) || ui.queued(s);
  const activity = {
    "In progress": (s) => ui.running(s),
    Queued: (s) => ui.queued(s),
    "Needs attention": (s) => !busy(s) && s.error && s.error !== "Stopped",
    "To review": (s) => !busy(s) && openSuggestions(s).length > 0,
    Stopped: (s) => !busy(s) && s.error === "Stopped",
    Completed: (s) => !busy(s) && !s.error,
  };
  const drafts = () => ui.data().people.filter(unsent);
  const draftRow = (x) =>
    `<button type="button" class="item" data-do="show:people:${x.id}">${icon("mail")}<span><b>Send your message to ${esc(x.name)}</b><p>${esc(x.company)} · Draft, not sent</p></span>${icon("chevron-right")}</button>`;

  // Overview
  function overview(due, agenda, limit) {
    const data = ui.data(),
      jobs = data.jobs.filter(applied),
      sent = data.people.filter((x) => x.status !== "Draft"),
      replied = sent.filter((x) => ["Replied", "Meeting"].includes(x.status)),
      saved = data.jobs.filter((x) => x.status === "Saved"),
      week = jobs.filter((x) => daysSince(x.date) < 7 && x.date <= day()),
      at = (stage) => jobs.filter((x) => reached(x, stage));
    // A percentage of a handful of applications says nothing.
    const share = (n) =>
      !jobs.length
        ? "None yet"
        : jobs.length < 10
          ? `of ${plural(jobs.length, "application")}`
          : Math.round((100 * n) / jobs.length) + "% of applications";
    const stats = [
      ["application", jobs.length, week.length + " in the last 7 days"],
      ["screening", at("Screening").length, share(at("Screening").length)],
      ["interview", at("Interview").length, share(at("Interview").length)],
      ["offer", at("Offer").length, share(at("Offer").length)],
      ["contact", sent.length, `${replied.length} replied or met`],
      ["saved", saved.length, "Not applied yet"],
    ];
    const asks = data.jobs.filter((x) => x.opened && x.status === "Saved");
    const waiting = [
      ...asks.map(
        (x) =>
          `<button type="button" class="item" data-do="submitted:${x.id}">${icon("circle-question-mark")}<span><b>Did you submit this application?</b><p>${esc(x.company + " · " + x.name)}</p></span>${icon("chevron-right")}</button>`,
      ),
      ...drafts().map(draftRow),
    ].slice(0, 4);
    const open = data.history.reduce(
      (n, s) => n + openSuggestions(s).length,
      0,
    );
    const stuck = blockers(data, ui.connected()).slice(0, 4);
    const started = data.history.filter((s) => daysSince(s.date) < 7).length;
    return {
      today:
        (waiting.length ? "<h3>Waiting for you</h3>" + waiting.join("") : "") +
        agenda(due.slice(0, limit)) +
        (saved.length
          ? `<button type="button" class="link idle" data-do="stat:5">${plural(saved.length, "saved role")} to decide on${icon("chevron-right")}</button>`
          : ""),
      empty: !waiting.length && !due.length,
      hidden: due.length - limit,
      ai: data.history.length
        ? `<p>${plural(started, "session")} in the last 7 days${open ? `, ${plural(open, "suggestion")} to review` : ""}.</p>` +
          data.history.slice(0, 3).map(ui.sessionRow).join("")
        : "<p>Nothing yet. Sessions you start with the AI tools show up here.</p>",
      stuck: stuck.length
        ? stuck
            .map(
              (x) =>
                `<div class="blocker"><p>${esc(x.text)}</p>${btn(x.action, x.label)}</div>`,
            )
            .join("")
        : "<p>Nothing stands out in your records.</p>",
      stats: stats
        .map(
          ([label, n, text], i) =>
            `<button type="button" data-do="stat:${i}" class="stat"><strong>${n}</strong>${n === 1 || label === "saved" ? label : label + "s"}<p>${text}</p></button>`,
        )
        .join(""),
    };
  }
  return {
    activity,
    agents,
    board,
    details,
    draftRow,
    drafts,
    overview,
    place,
    quiet,
    baseText,
    marks,
    review,
    roles,
    summary,
    active,
  };
}
