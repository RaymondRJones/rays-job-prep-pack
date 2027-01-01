// The Apply page: jobs from Simplify and saved roles, and one button to apply.
import { day } from "./data.js";
import { duplicateOf, logged, steps, update } from "./records.js";

const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
const over = ["FAILED", "EXPIRED", "CANCELLED"];
const waiting = {
  AWAITING_APPROVAL: "Needs your approval in Simplify",
  NEEDS_INPUT: "Needs an answer in Simplify",
  UNCLEAR: "Simplify has not confirmed this. Check it there",
};

export function createHub(ui) {
  const { esc, icon, btn, action, ago, heading, blank, modal, toast } = ui;
  let link = "",
    busy = null,
    problemText = "",
    // The last account check, reused while picking another job.
    account = null;
  const off = new Set(),
    sending = new Set(),
    batches = new Set(),
    states = new Map();
  // Jobs already offered by "Pick one and apply", so it moves on.
  const passed = new Set();
  // What to pick from. Kept on this computer, like the matches.
  const aim = () => ({
    by: "simplify",
    title: ui.data().target ?? "",
    years: "",
    stack: "",
    ...ui.prefs().aim,
  });
  const aimKey = () => {
    const { by, title, years, stack } = aim();
    return by === "mine" ? JSON.stringify([title, years, stack]) : "";
  };
  const kept = () => ui.prefs().matches ?? { at: "", list: [] };
  const redraw = () => {
    if (ui.page() === "Apply") ui.render();
    ui.changed();
  };

  async function call(step, input, label) {
    const id = crypto.randomUUID();
    busy = { id, label, since: Date.now() };
    problemText = "";
    redraw();
    const r = await api
      .simplify(step, input, ui.config(), id)
      .catch((e) => ({ error: e.message }));
    busy = null;
    if (r.error && r.error !== "Stopped") {
      problemText = r.error;
      if (/sign in/i.test(r.error)) link = "signin";
    }
    redraw();
    return r;
  }
  async function check() {
    link = "checking";
    link = await api.simplifyStatus().catch(() => "failed");
    redraw();
  }

  // Everything that can be applied to now. Matches come first, best first.
  function ready() {
    const { jobs } = ui.data();
    // Named after the job, so a choice cannot move to another job when the
    // list changes.
    const seen = new Set();
    const fresh = kept()
      .list.map((x, n) => ({
        ...x,
        n,
        key: "match-" + (x.id ? x.id.replace(/[^\w.-]/g, "_") : n),
        match: true,
      }))
      .filter(
        (x) =>
          !x.gone &&
          !(seen.has(x.key) || !seen.add(x.key)) &&
          // A search for a title, years and stack can return near misses.
          (!kept().asked || x.fits) &&
          !duplicateOf({ ...x, id: "" }, jobs),
      );
    const saved = jobs
      .filter(
        (x) =>
          x.status === "Saved" && !x.run && !x.opened && ui.link(x.channel),
      )
      .map((x) => ({ ...x, key: x.id, autopilot: !!x.simplify }));
    return [...fresh, ...saved];
  }
  const auto = (x) => x.autopilot && link === "connected";
  const chosen = () => ready().filter((x) => !off.has(x.key));
  const place = (x) =>
    [x.company, x.location, x.pay, x.posted && "Posted " + x.posted]
      .filter(Boolean)
      .join(" · ");
  function row(x) {
    return `<div class="suggestion job"><input type="checkbox" class="pick" data-job="${esc(x.key)}" aria-label="Apply to ${esc(x.name + " at " + x.company)}" ${off.has(x.key) ? "" : "checked"}><div><b>${esc(x.name)}</b><p>${esc(place(x))}</p>${x.why ? `<p class="why">${esc(x.why)}</p>` : ""}<small>${x.match ? "Matched by Simplify" : "Saved role"} · ${auto(x) ? "Autopilot can submit it" : "Opens in Chrome for your review"}</small></div><div class="quick">${x.channel ? action("hub-open:" + x.key, "Open posting", "external-link") : ""}${action("hub-drop:" + x.key, "Not interested in " + x.name, "x")}${btn("hub-one:" + x.key, "Apply")}</div></div>`;
  }
  function connection() {
    if (link === "connected")
      return `<div class="bar">${btn("hub-matches", kept().list.length ? "Get new matches" : "Get jobs from Simplify", "refresh-cw")}${btn("hub-tracker", "Import my Simplify applications", "download")}${btn("agent:8", "Search the web", "search", "link")}</div>`;
    if (link === "checking" || !link)
      return '<p class="hint">Checking your Simplify connection…</p>';
    return `<section class="connect"><div><h2>${link === "signin" ? "Sign in to Simplify" : "Connect Simplify"}</h2><p>Bring in your job matches and the applications you already track, and let Simplify Autopilot submit the ones you approve.</p><p>This uses Simplify’s official connector for Claude Code. ${link === "no-agent" ? "Install Claude Code first, under AI agent." : "It is added to your Claude Code, and your browser opens to sign in. Tick <b>Apply and update your profile</b> there if you want Autopilot to submit for you."}</p></div><div class="quick">${link === "no-agent" ? btn("config", "Set up Claude Code", "cpu", "primary") : btn("hub-connect", link === "signin" ? "Sign in" : "Connect Simplify", "plug-zap", "primary")}${btn("hub-check", "Check again", "refresh-cw", "link")}</div><details><summary>Do it in a terminal instead</summary><code>claude mcp add --transport http simplify https://mcp.simplify.jobs/mcp --scope user</code><code>claude mcp login simplify</code></details></section>`;
  }
  function lucky() {
    if (!link || link === "checking") return "";
    if (link !== "connected" && !ready().some((x) => !x.match)) return "";
    const { by, title, years, stack } = aim();
    return `<section class="connect lucky"><div class="row"><div><h2>Pick a job for me</h2><p>RayJobPrep picks one at random from the jobs that fit, then applies once you say yes.</p></div>${btn("hub-lucky", "Pick one and apply", "dices", "primary")}</div>${
      link === "connected"
        ? `<div class="switch" role="group" aria-label="Pick from">${[
            ["simplify", "Recommended by Simplify"],
            ["mine", "My title, years and stack"],
          ]
            .map(
              ([name, label]) =>
                `<button type="button" data-do="hub-aim:${name}" aria-pressed="${by === name}">${label}</button>`,
            )
            .join(
              "",
            )}</div>${by === "mine" ? `<div class="aim"><label>Job title<input name="aimTitle" data-aim="title" value="${esc(title)}" placeholder="For example, Backend Engineer"></label><label>Years of experience<input name="aimYears" data-aim="years" type="number" min="0" max="60" value="${esc(years)}"></label><label>Tech stack<input name="aimStack" data-aim="stack" value="${esc(stack)}" placeholder="For example, Go, Postgres, AWS"></label></div>` : ""}`
        : "<p>Simplify is not connected, so it picks from your saved roles.</p>"
    }</section>`;
  }
  const progressText = (x) =>
    sending.has(x.id)
      ? "Sending to Autopilot…"
      : x.run === "pending"
        ? "May have been submitted. Check Simplify before you apply again."
        : (waiting[states.get(x.id)] ??
          "Autopilot is working on it in Simplify.");
  function pending() {
    const { jobs } = ui.data();
    const runs = jobs.filter((x) => x.run && x.status === "Saved"),
      asks = jobs.filter((x) => x.opened && !x.run && x.status === "Saved");
    if (!runs.length && !asks.length) return "";
    const line = (x, text, buttons) =>
      `<div class="suggestion job"><div><b>${esc(x.name)}</b><p>${esc(x.company)}</p><small>${esc(text)}</small></div><div class="quick">${buttons}</div></div>`;
    return `<section class="review"><div class="row"><h2>In progress</h2>${sending.size > 1 ? btn("hub-halt", "Stop the rest", "square") : ""}</div>${runs
      .map((x) =>
        line(
          x,
          progressText(x),
          sending.has(x.id)
            ? '<span class="spin"></span>'
            : (x.run === "pending"
                ? ""
                : btn("hub-status:" + x.id, "Check", "refresh-cw")) +
                btn("hub-run:" + x.id, "Open in Simplify", "external-link") +
                btn("submitted:" + x.id, "Did it go through?"),
        ),
      )
      .join("")}${asks
      .map((x) =>
        line(
          x,
          "Opened in Chrome " + ago(x.opened).toLowerCase(),
          btn("submitted:" + x.id, "Did you submit it?"),
        ),
      )
      .join("")}</section>`;
  }
  function page() {
    if (!link) check();
    const list = ready(),
      picked = list.filter((x) => !off.has(x.key)),
      hands = picked.filter(auto).length;
    return (
      heading(
        "Apply",
        "Let RayJobPrep pick a job, or choose them yourself. It applies with Simplify and keeps track.",
        ui.phoneButton(),
      ) +
      connection() +
      (busy
        ? `<div class="pending" role="status"><span class="spin"></span><div><b>${esc(busy.label)}</b><p>This can take a few minutes. You can use the rest of the app meanwhile.</p></div><time data-since="${busy.since}" aria-hidden="true"></time>${btn("hub-stop", "Stop", "square")}</div>`
        : "") +
      (problemText
        ? `<div class="notice warn">${esc(problemText)}${btn("hub-clear", "Dismiss")}</div>`
        : "") +
      lucky() +
      pending() +
      `<section class="review"><div class="row"><h2>Ready to apply</h2>${kept().at ? `<small>Matches from ${esc(ago(kept().at).toLowerCase())}</small>` : ""}</div>${
        list.length
          ? `<div class="go"><label class="check"><input type="checkbox" data-job="all" ${picked.length ? "checked" : ""}>${picked.length} of ${list.length} selected</label><p>${hands ? `${hands} by Autopilot${picked.length > hands ? `, ${picked.length - hands} in Chrome` : ""}` : ""}</p>${picked.length ? btn("hub-apply", "Apply to " + plural(picked.length, "job"), "sparkles") : ""}</div>` +
            list.map(row).join("")
          : blank(
              "briefcase-business",
              "No jobs waiting",
              link === "connected"
                ? "Get your matches from Simplify, or search the web for openings."
                : "Connect Simplify for matches, or search the web for openings.",
              btn("agent:8", "Find roles", "search") +
                btn("edit:jobs", "Add a role yourself", "plus", "link"),
            )
      }</section>`
    );
  }

  const real = () => {
    if (!ui.demo()) return true;
    ui.problem("Exit the sample data first. Simplify uses your real account.");
    return false;
  };
  // "request" comes from a phone. An empty one means what Simplify recommends.
  async function matches(quiet, request) {
    if (!real() || busy) return false;
    const typed = request !== undefined;
    const { title, years, stack } = aim(),
      by = typed ? "phone" : aim().by,
      asked = typed ? request : aimKey();
    const r = await call(
      "matches",
      {
        count: 20,
        ...(request ? { aim: { request } } : {}),
        ...(by === "mine"
          ? {
              aim: { title, years: years === "" ? null : Number(years), stack },
            }
          : {}),
      },
      by === "mine"
        ? "Looking for " + title + " jobs"
        : request
          ? "Looking for " + request
          : "Reading your job matches",
    );
    if (r.error) return false;
    off.clear();
    passed.clear();
    ui.prefs().matches = { at: day(), asked, list: r.list };
    ui.save();
    redraw();
    if (quiet !== true)
      ui.notify(
        ready().some((x) => x.match)
          ? plural(ready().filter((x) => x.match).length, "job") +
              " from Simplify"
          : "Simplify found no new matches. Check your preferences there.",
      );
    return true;
  }
  // Jobs that may be picked. Ones Autopilot can send go first, since the
  // others still need a form checked in Chrome.
  function pool() {
    const all = ready().filter(
      (x) => !passed.has(x.key) && (link === "connected" ? x.match : !x.match),
    );
    const hands = all.filter(auto);
    return hands.length ? hands : all;
  }
  async function pick(account) {
    if (!real() || busy) return;
    if (link === "connected") {
      if (aim().by === "mine" && !aim().title.trim())
        return ui.problem("Add the job title you are aiming for.");
      // Searches are limited per day, so use up today's results first.
      const fresh = kept().at === day() && (kept().asked ?? "") === aimKey();
      if ((!fresh || !pool().length) && !(await matches(true))) return;
    }
    const list = pool();
    if (!list.length)
      return ui.problem(
        aim().by === "mine" && link === "connected"
          ? "No job fits all of that right now. Try fewer technologies or a broader title."
          : "No more jobs to pick from right now.",
      );
    const x = list[Math.floor(Math.random() * list.length)];
    passed.add(x.key);
    await apply([x], { account });
  }
  async function tracker() {
    if (!real() || busy) return;
    const store = ui.data();
    const r = await call("tracker", {}, "Reading your Simplify tracker");
    if (r.error || ui.data() !== store) return;
    const known = [...steps, "Rejected", "Withdrawn"];
    const usable = r.list.filter((x) => known.includes(x.status));
    const fresh = [];
    for (const x of usable)
      if (!duplicateOf({ ...x, id: "" }, [...store.jobs, ...fresh]))
        fresh.push({ ...x, id: crypto.randomUUID(), ref: x.id });
    const skipped = r.list.length - usable.length;
    modal(
      "Import from Simplify",
      `<p>Simplify has ${plural(r.list.length, "job")}. ${fresh.length} ${fresh.length === 1 ? "is" : "are"} new, and ${usable.length - fresh.length} ${usable.length - fresh.length === 1 ? "is" : "are"} already here and will not change.${skipped ? ` ${plural(skipped, "job")} had a status RayJobPrep does not know and will be skipped.` : ""}</p>` +
        `<ul class="names">${fresh
          .slice(0, 50)
          .map(
            (x) =>
              `<li><b>${esc(x.name)}</b> ${esc(x.company)}<em>${esc(x.status)}</em></li>`,
          )
          .join("")}</ul>` +
        (fresh.length > 50 ? `<p>And ${fresh.length - 50} more.</p>` : ""),
      fresh.length
        ? () => {
            const added = fresh.map(({ ref, date, status, ...x }) => {
              const good =
                /^\d{4}-\d\d-\d\d$/.test(date) && !isNaN(Date.parse(date));
              const job = update(
                { ...x, due: "", next: "", notes: "" },
                { status, date: good ? date : day() },
              );
              const note =
                "Imported from Simplify." +
                (good ? "" : " It gave no date, so today is used.");
              return Object.assign(job, logged(job, { at: day(), note }));
            });
            store.jobs.unshift(...added);
            ui.commit();
            toast(
              plural(added.length, "application") + " imported",
              ui.undoable(
                () =>
                  (store.jobs = store.jobs.filter((x) => !added.includes(x))),
              ),
            );
          }
        : undefined,
      "Import " + fresh.length,
    );
  }

  // A match becomes a saved role the moment someone applies to it.
  function keep(x) {
    const { jobs } = ui.data();
    if (!x.match) return jobs.find((j) => j.id === x.key);
    const { name, company, location, pay, channel } = x;
    const job = update(
      {
        ...{ id: crypto.randomUUID(), name, company, location, pay, channel },
        ...{ due: "", next: "", notes: "" },
        ...(x.autopilot ? { simplify: x.id } : {}),
      },
      { status: "Saved", date: day() },
    );
    const note = ("Matched by Simplify. " + (x.why ?? "")).trim();
    Object.assign(job, logged(job, { at: day(), note }));
    jobs.unshift(job);
    return job;
  }
  const names = (list) =>
    `<ul class="names">${list.map((x) => `<li><b>${esc(x.name)}</b> ${esc(x.company)}</li>`).join("")}</ul>`;
  const details = (x) =>
    `<div class="chosen"><b>${esc(x.name)}</b><p>${esc(place(x))}</p>${x.why ? `<p>${esc(x.why)}</p>` : ""}${x.channel ? btn("hub-open:" + x.key, "Open posting", "external-link", "link") : ""}</div>`;
  // Why Autopilot cannot submit this many jobs, or "".
  function blocker(r, count) {
    if (r.missing.length)
      return "Simplify still needs: " + r.missing.join(", ") + ".";
    if (!r.resumes.length) return "Add a resume in Simplify first.";
    return r.credits !== null && r.credits < count
      ? `You have ${plural(r.credits, "Autopilot credit")} left for ${plural(count, "job")}.`
      : "";
  }
  // The Simplify job a match or a saved role stands for.
  const ref = (x) => (x.match ? x.id : x.simplify);
  // Whether these jobs can still be applied to. A list may have been on screen
  // for a while, here or on a phone, and the other one may have sent it.
  const unchanged = (list) =>
    list.every((x) => {
      const now = find(x.key);
      return now && ref(now) === ref(x) && !ui.applying.has(x.key);
    });
  const moved = "The list has changed. Choose again.";
  // Returns why nothing was sent, or "". "device" is the phone that asked.
  async function submit(list, resume, settings, device) {
    if (!unchanged(list) || !list.every(auto)) return moved;
    const jobs = list.map(keep);
    for (const job of jobs) {
      job.run = "pending";
      sending.add(job.id);
    }
    const batch = { device, halted: false };
    batches.add(batch);
    // Saved before sending, so a crash cannot lead to applying twice.
    if (!(await ui.save())) {
      batches.delete(batch);
      for (const job of jobs) {
        job.run = "";
        sending.delete(job.id);
      }
      redraw();
      return "This could not be saved, so nothing was sent.";
    }
    send(jobs, resume, settings, batch);
    redraw();
    return "";
  }
  // Keeps jobs that were not started from being sent.
  function halt(device) {
    for (const batch of batches)
      if (!device || batch.device === device) batch.halted = true;
  }
  // "one" means the app picked the job, so it can offer a different one.
  async function apply(list, one) {
    if (!list.length) return;
    const show = one ? (some) => some.map(details).join("") : names;
    const title = one
      ? "Apply to this job?"
      : "Apply to " + plural(list.length, "job") + "?";
    const extra = one
      ? btn("hub-another", "Pick another", "dices") +
        '<span class="spacer"></span>' +
        btn("close", "Cancel")
      : "";
    const hands = list.filter(auto),
      mine = list.filter((x) => !auto(x) && x.channel);
    if (!hands.length) {
      if (!mine.length)
        return ui.problem("This job has no link to apply with.");
      if (mine.length === 1 && !one) return chrome(mine);
      return modal(
        title,
        one
          ? show(mine) +
              "<p>It opens in Chrome. Simplify fills in the form, and you approve the answers before anything is sent.</p>"
          : "<p>They open one after another in Chrome. Simplify fills in each form, and you approve the answers before anything is sent.</p>" +
              names(mine),
        () => {
          ui.close();
          if (!unchanged(mine)) return ui.problem(moved);
          chrome(mine);
        },
        "Start applying",
        extra,
      );
    }
    if (!real() || busy) return;
    const r =
      one?.account ??
      (await call("ready", {}, "Checking your Simplify account"));
    if (r.error) return;
    account = r;
    const blocked = blocker(r, hands.length);
    const main = r.resumes.find((x) => x.main) ?? r.resumes[0];
    modal(
      title,
      (blocked
        ? `<div class="notice warn">${esc(blocked)}</div><p>Autopilot cannot submit ${hands.length === 1 ? "this" : "these"}, so ${hands.length === 1 ? "it opens" : "they open"} in Chrome for your review.</p>${show(hands)}`
        : `${one ? "" : `<h3>Simplify Autopilot submits ${hands.length === 1 ? "this" : "these"}</h3>`}${show(hands)}<div class="notice warn">Simplify Autopilot sends ${hands.length === 1 ? "this" : "each"} application without a final review, and it can’t be undone.</div>` +
          `<label>Resume in Simplify<select name="resume">${r.resumes.map((x) => `<option value="${esc(x.id)}" ${x === main ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>` +
          `<p>${r.credits === null ? "Uses one Autopilot credit for each successful application." : `Uses up to ${hands.length} of your ${plural(r.credits, "credit")}.`}</p>` +
          (r.settings
            ? `<details><summary>Your Autopilot settings</summary><pre>${esc(r.settings)}</pre></details>`
            : "") +
          `<label class="check"><input type="checkbox" name="review">Let me review ${hands.length === 1 ? "it" : "these"} in Chrome instead</label>`) +
        (mine.length
          ? `<h3>You review ${mine.length === 1 ? "this" : "these"} in Chrome</h3>${names(mine)}`
          : ""),
      async (v) => {
        ui.close();
        if (!unchanged(list)) return ui.problem(moved);
        if (blocked || v.review) return chrome(list.filter((x) => x.channel));
        const why = await submit(hands, v.resume, r.settings);
        if (why) return ui.problem(why);
        if (mine.length) chrome(mine);
        else redraw();
      },
      blocked
        ? "Start applying"
        : "Submit " + plural(list.length, "application"),
      extra,
    );
  }
  function chrome(list) {
    const jobs = list.map(keep);
    ui.save();
    redraw();
    ui.applying.beginAll(
      jobs.map((job) => ({ ...job, url: ui.link(job.channel) })),
    );
  }
  async function send(jobs, resume, settings, batch) {
    let done = 0,
      failed = 0,
      stopped = "",
      reason = "";
    for (const job of jobs) {
      if (batch.halted) stopped ||= "Stopped. The rest were not sent.";
      if (!stopped) {
        const r = await api
          .simplify(
            "apply",
            { id: job.simplify, resume, settings },
            ui.config(),
            crypto.randomUUID(),
          )
          .catch((e) => ({ error: e.message, sent: true }));
        // Without this, every job after it would fail the same way.
        if (r.error) stopped = r.error;
        if (r.error || !r.sent) {
          if (!r.sent) job.run = "";
          stopped ||= "Claude did not start the application.";
        } else if (settle(job, r)) done++;
        else if (over.includes(r.status)) {
          failed++;
          reason ||=
            `Autopilot did not submit ${job.name} at ${job.company}. ${r.reason ?? ""}`.trim();
        }
      } else job.run = "";
      sending.delete(job.id);
      ui.save();
      redraw();
    }
    batches.delete(batch);
    problemText = stopped || reason;
    redraw();
    ui.notify(
      stopped
        ? "Autopilot stopped early. Open Apply to see why"
        : failed
          ? `Autopilot could not submit ${failed} of ${plural(jobs.length, "application")}`
          : done === jobs.length
            ? plural(done, "application") + " submitted"
            : plural(jobs.length, "application") + " handed to Autopilot",
    );
    // Autopilot usually needs a minute or two. Look once, then on request.
    if (jobs.some((x) => x.run && x.run !== "pending"))
      setTimeout(async () => {
        for (const job of jobs)
          if (job.run && job.run !== "pending") await look(job, true);
      }, 120000);
  }
  // Only Simplify's own "submitted" counts as applied.
  function settle(job, r) {
    states.set(job.id, r.status);
    if (r.url) job.runUrl = r.url;
    if (r.status === "SUBMITTED") {
      update(job, { status: "Applied", date: day() });
      return true;
    }
    if (over.includes(r.status)) {
      job.run = "";
      // It can be tried in Chrome, but not by Autopilot again by accident.
      delete job.simplify;
      const note =
        "Autopilot did not submit this. " +
        (r.reason || r.status.toLowerCase());
      Object.assign(job, logged(job, { at: day(), note }));
    } else job.run = r.submission || job.run || "pending";
    return false;
  }
  async function look(job, quiet) {
    if (busy) return;
    const input = { submission: job.run };
    const r = quiet
      ? await api.simplify("status", input, ui.config(), crypto.randomUUID())
      : await call("status", input, "Checking " + job.company);
    if (r.error) return;
    const done = settle(job, r);
    ui.save();
    redraw();
    if (done) ui.notify("Applied to " + job.company);
    else if (!quiet || waiting[r.status] || over.includes(r.status))
      ui.notify(
        job.company +
          ": " +
          (waiting[r.status] ??
            (over.includes(r.status)
              ? "Autopilot could not submit it"
              : "Autopilot is still working")),
      );
  }
  const find = (key) => ready().find((x) => x.key === key);

  // What a phone can see and do. It gets the same steps as this page, and
  // never more than the jobs themselves: no notes, contacts or resume text.
  let offer = null;
  // Long lists of long texts would not fit in one message.
  const short = (v) => String(v ?? "").slice(0, 200);
  const forPhone = () => ready().filter((x) => !ui.applying.has(x.key));
  const card = (x) => ({
    key: x.key,
    name: short(x.name),
    company: short(x.company),
    place: short(
      [x.location, x.pay, x.posted && "Posted " + x.posted]
        .filter(Boolean)
        .join(" · "),
    ),
    why: short(x.why),
    url: (ui.link(x.channel) || "").slice(0, 1000),
    auto: auto(x),
  });
  const refuse = (error) => ({ error });
  const phone = {
    state() {
      if (ui.demo()) return { sample: true };
      if (!link) check();
      const { jobs } = ui.data();
      return {
        link: link || "checking",
        busy: busy?.label ?? (sending.size ? "Sending to Autopilot" : ""),
        canStop: !!busy || sending.size > 1,
        problem: problemText.slice(0, 1000),
        jobs: forPhone().slice(0, 60).map(card),
        going: jobs
          .filter((x) => x.run && x.status === "Saved")
          .slice(0, 60)
          .map((x) => ({
            ...{ id: x.id, name: short(x.name), company: short(x.company) },
            text: progressText(x),
            canCheck: x.run !== "pending" && !sending.has(x.id),
          })),
        applied: jobs
          .filter((x) => x.simplify && x.status === "Applied")
          .slice(0, 5)
          .map((x) => ({
            ...{ name: short(x.name), company: short(x.company) },
            date: x.date,
          })),
      };
    },
    async find(request) {
      if (ui.demo()) return refuse("Your computer is showing sample data.");
      if (link !== "connected")
        return refuse("Connect Simplify on your computer first.");
      if (busy) return refuse("Your computer is busy. Try again in a moment.");
      const ok = await matches(true, request);
      return ok ? { found: ready().filter((x) => x.match).length } : {};
    },
    stop: () => (busy ? api.cancel(busy.id) : halt()),
    halt,
    // Nothing is sent here. It returns exactly what "submit" would send.
    async prepare(keys, device) {
      if (ui.demo()) return refuse("Your computer is showing sample data.");
      if (busy || sending.size)
        return refuse("Your computer is busy. Try again in a moment.");
      const list = forPhone().filter((x) => keys.includes(x.key) && auto(x));
      if (!list.length || list.length !== keys.length) return refuse(moved);
      const r = await call("ready", {}, "Checking your Simplify account");
      if (r.error) return refuse(r.error);
      const blocked = blocker(r, list.length);
      if (blocked) return refuse(blocked);
      const { resumes, credits, settings } = r;
      const id = crypto.randomUUID();
      offer = { id, device, list, resumes, settings, at: Date.now() };
      return { offer: id, jobs: list.map(card), resumes, credits, settings };
    },
    // An offer works once, so a repeated request cannot apply twice.
    async submit(id, resume, device, name) {
      const given = offer;
      if (!given || given.id !== id || given.device !== device)
        return refuse("That was already used. Check In progress.");
      offer = null;
      if (Date.now() - given.at > 10 * 60 * 1000)
        return refuse("That took too long. Review the jobs again.");
      if (ui.demo() || busy || sending.size)
        return refuse("Your computer is busy. Review the jobs again.");
      if (!given.resumes.some((x) => x.id === resume))
        return refuse("Choose a resume.");
      const why = await submit(given.list, resume, given.settings, device);
      if (why) return refuse(why);
      ui.notify(
        "Applying to " + plural(given.list.length, "job") + " from " + name,
      );
      return { sent: given.list.length };
    },
    async check(id) {
      const job = ui.data().jobs.find((x) => x.id === id);
      if (ui.demo() || !job?.run || job.run === "pending")
        return refuse("There is nothing to check.");
      if (busy) return refuse("Your computer is busy. Try again in a moment.");
      await look(job);
      return {};
    },
  };
  const open = async (url) => {
    if ((await api.open(url, "default")) !== true)
      ui.problem("Couldn’t open your browser.");
  };
  const actions = {
    "hub-check": check,
    "hub-matches": () => matches(),
    "hub-lucky": () => pick(),
    "hub-another": () => {
      const known = account;
      ui.close();
      pick(known ?? undefined);
    },
    "hub-aim": (by) => {
      ui.prefs().aim = { ...ui.prefs().aim, by };
      ui.save();
      redraw();
    },
    "hub-tracker": tracker,
    "hub-stop": () => api.cancel(busy?.id),
    "hub-halt": () => halt(),
    "hub-clear": () => {
      problemText = "";
      redraw();
    },
    "hub-apply": () => apply(chosen()),
    "hub-one": (key) => apply([find(key)]),
    "hub-open": (key) => open(find(key).channel),
    "hub-run": (key) =>
      open(
        ui.data().jobs.find((x) => x.id === key).runUrl ||
          "https://simplify.jobs/tracker",
      ),
    "hub-status": (key) => look(ui.data().jobs.find((x) => x.id === key)),
    "hub-drop": (key) => {
      const x = find(key);
      if (!x.match) return ui.dismiss(ui.data().jobs.find((j) => j.id === key));
      const match = kept().list[x.n];
      match.gone = true;
      ui.save();
      redraw();
      toast(
        x.company + " removed",
        ui.undoable(() => delete match.gone),
      );
    },
    "hub-connect": async () => {
      if (busy) return;
      const id = crypto.randomUUID();
      busy = {
        id,
        label: "Sign in to Simplify in your browser",
        since: Date.now(),
      };
      problemText = "";
      redraw();
      const r = await api.simplifyConnect(id);
      busy = null;
      if (r.status) link = r.status;
      if (r.error && r.error !== "Stopped") problemText = r.error;
      else if (r.status && link !== "connected")
        problemText =
          "Simplify is not signed in yet. Try again, or use the terminal commands.";
      redraw();
      if (link === "connected") matches();
    },
  };
  document.addEventListener("input", (e) => {
    const name = e.target.dataset?.aim;
    if (name)
      ui.prefs().aim = { ...ui.prefs().aim, [name]: e.target.value.trim() };
  });
  document.addEventListener("change", (e) => {
    if (e.target.dataset?.aim) ui.save();
  });
  return {
    page,
    actions,
    phone,
    sending: (id) => sending.has(id),
    pick(key, on) {
      for (const x of key === "all" ? ready() : [{ key }])
        off[on ? "delete" : "add"](x.key);
      redraw();
    },
    count: () => ready().length,
  };
}
