// The Apply page: jobs from Simplify and saved roles, and one button to apply.
// It uses only what Simplify offers for free, and never its paid Autopilot.
import { day } from "./data.js";
import { duplicateOf, logged, onSimplify, steps, update } from "./records.js";

const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
// Tabs to open at once. Each one is a form to finish by hand.
const batch = 5;

export function createHub(ui) {
  const { esc, icon, btn, action, ago, heading, blank, modal, toast } = ui;
  let link = "",
    busy = null,
    problemText = "";
  const off = new Set();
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
      .map((x) => ({ ...x, key: x.id }));
    return [...fresh, ...saved];
  }
  // Jobs picked on a phone, as { id, made }. "made" means the phone added the
  // role, so taking it back removes it. Kept here, like the matches.
  const picks = () => ui.prefs().phonePicks ?? [];
  const isPicked = (x) => picks().some((p) => p.id === x.key);
  const chosen = () => ready().filter((x) => !off.has(x.key));
  const place = (x) =>
    [x.company, x.location, x.pay, x.posted && "Posted " + x.posted]
      .filter(Boolean)
      .join(" · ");
  function row(x) {
    return `<div class="suggestion job"><input type="checkbox" class="pick" data-job="${esc(x.key)}" aria-label="Apply to ${esc(x.name + " at " + x.company)}" ${off.has(x.key) ? "" : "checked"}><div><b>${esc(x.name)}</b><p>${esc(place(x))}</p>${x.why ? `<p class="why">${esc(x.why)}</p>` : ""}<small>${x.match ? "Matched by Simplify" : isPicked(x) ? "Picked on your phone" : "Saved role"} · Opens in Chrome for your review</small></div><div class="quick">${x.channel ? action("hub-open:" + x.key, "Open posting", "external-link") : ""}${action("hub-drop:" + x.key, "Not interested in " + x.name, "x")}${btn("hub-one:" + x.key, "Apply")}</div></div>`;
  }
  function connection() {
    if (link === "connected")
      return `<div class="bar">${btn("hub-matches", kept().list.length ? "Get new matches" : "Get jobs from Simplify", "refresh-cw")}${btn("hub-tracker", "Import my Simplify applications", "download")}${btn("agent:8", "Search the web", "search", "link")}</div>`;
    if (link === "checking" || !link)
      return '<p class="hint">Checking your Simplify connection…</p>';
    return `<section class="connect"><div><h2>${link === "signin" ? "Sign in to Simplify" : "Connect Simplify"}</h2><p>Bring in your job matches and the applications you already track. This is free, with daily limits set by Simplify. RayJobPrep never uses Simplify’s paid Autopilot.</p><p>This uses Simplify’s official connector for Claude Code. ${link === "no-agent" ? "Install Claude Code first, under AI agent." : "It is added to your Claude Code. A small window opens while you sign in in your browser, and closes when you are done. Leave <b>Apply and update your profile</b> unticked, because RayJobPrep does not use it."}</p></div><div class="quick">${link === "no-agent" ? btn("config", "Set up Claude Code", "cpu", "primary") : btn("hub-connect", link === "signin" ? "Sign in" : "Connect Simplify", "plug-zap", "primary")}${btn("hub-check", "Check again", "refresh-cw", "link")}</div><details><summary>Do it in a terminal instead</summary><code>claude mcp add --transport http simplify https://mcp.simplify.jobs/mcp --scope user</code><code>claude mcp login simplify</code></details></section>`;
  }
  function fromPhone() {
    const list = ready().filter(isPicked);
    return list.length
      ? `<section class="connect lucky"><div class="row"><div><h2>From your phone</h2><p>${plural(list.length, "job")} you picked ${list.length === 1 ? "is" : "are"} ready to open.</p></div>${btn("hub-phone", "Apply to " + plural(list.length, "job"), "smartphone")}</div></section>`
      : "";
  }
  function lucky() {
    if (!link || link === "checking") return "";
    if (link !== "connected" && !ready().some((x) => !x.match)) return "";
    const { by, title, years, stack } = aim();
    return `<section class="connect lucky"><div class="row"><div><h2>Pick a job for me</h2><p>RayJobPrep picks one at random from the jobs that fit, then opens it for you to apply.</p></div>${btn("hub-lucky", "Pick one and apply", "dices", "primary")}</div>${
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
  function pending() {
    const { jobs } = ui.data();
    // "run" is from test versions that could use Autopilot.
    const asks = jobs.filter(
      (x) => (x.opened || x.run) && x.status === "Saved",
    );
    if (!asks.length) return "";
    return `<section class="review"><h2>In progress</h2>${asks
      .map(
        (x) =>
          `<div class="suggestion job"><div><b>${esc(x.name)}</b><p>${esc(x.company)}</p><small>${x.opened ? "Opened in Chrome " + esc(ago(x.opened).toLowerCase()) : "May have been submitted. Check Simplify before you apply again."}</small></div><div class="quick">${btn("submitted:" + x.id, "Did you submit it?")}</div></div>`,
      )
      .join("")}</section>`;
  }
  function page() {
    if (!link) check();
    const list = ready(),
      picked = list.filter((x) => !off.has(x.key));
    return (
      heading(
        "Apply",
        "Let RayJobPrep pick a job, or choose them yourself. Simplify fills in the forms for free, and you send them.",
        ui.phoneButton(),
      ) +
      connection() +
      (busy
        ? `<div class="pending" role="status"><span class="spin"></span><div><b>${esc(busy.label)}</b><p>This can take a few minutes. You can use the rest of the app meanwhile.</p></div><time data-since="${busy.since}" aria-hidden="true"></time>${btn("hub-stop", "Stop", "square")}</div>`
        : "") +
      (problemText
        ? `<div class="notice warn">${esc(problemText)}${btn("hub-clear", "Dismiss")}</div>`
        : "") +
      fromPhone() +
      lucky() +
      pending() +
      `<section class="review"><div class="row"><h2>Ready to apply</h2>${kept().at ? `<small>Matches from ${esc(ago(kept().at).toLowerCase())}</small>` : ""}</div>${
        list.length
          ? `<div class="go"><label class="check"><input type="checkbox" data-job="all" ${picked.length ? "checked" : ""}>${picked.length} of ${list.length} selected</label>${picked.length ? btn("hub-apply", "Apply to " + plural(picked.length, "job"), "sparkles") : ""}</div>` +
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
  const pool = () =>
    ready().filter(
      (x) => !passed.has(x.key) && (link === "connected" ? x.match : !x.match),
    );
  async function pick() {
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
    apply([x], true);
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
  // "one" means the app picked the job, so it can offer a different one.
  function apply(list, one) {
    list = list.filter((x) => x.channel);
    if (!list.length) return ui.problem("This job has no link to apply with.");
    // Simplify does not allow other programs to work on its pages, so those
    // open in everyday Chrome, where its extension and sign-in already are.
    const theirs = list.filter((x) => onSimplify(x.channel)),
      now = theirs.slice(0, batch),
      mine = list.filter((x) => !theirs.includes(x));
    if (list.length === 1 && !one)
      return now.length ? everyday(now) : chrome(mine);
    modal(
      one
        ? "Apply to this job?"
        : "Apply to " + plural(now.length + mine.length, "job") + "?",
      (one ? list.map(details).join("") : "") +
        (now.length
          ? `${one ? "" : `<h3>${plural(now.length, "job")} from Simplify</h3>${names(now)}`}<p>${now.length === 1 ? "It opens" : "They open"} in your everyday Chrome. Choose <b>Apply</b> there, let the Simplify extension fill in the form, check it and send it. Autofill is free.</p>${theirs.length > batch ? `<p>Only ${batch} open at a time. The other ${theirs.length - batch} stay in the list.</p>` : ""}`
          : "") +
        (mine.length
          ? `${one ? "" : `<h3>${plural(mine.length, "saved role")}</h3>${names(mine)}`}<p>${mine.length === 1 ? "It opens" : "They open one after another"} in RayJobPrep’s own Chrome window. You approve the answers before anything is sent.</p>`
          : ""),
      async () => {
        ui.close();
        if (now.length) await everyday(now, !mine.length);
        if (mine.length) chrome(mine);
      },
      now.length + mine.length === 1 ? "Open in Chrome" : "Start applying",
      one
        ? btn("hub-another", "Pick another", "dices") +
            '<span class="spacer"></span>' +
            btn("close", "Cancel")
        : "",
    );
  }
  async function everyday(list, ask = true) {
    const jobs = list.map(keep);
    ui.save();
    // One job asks right away whether it was submitted. Several wait in the list.
    if (jobs.length === 1 && ask) return ui.everyday(jobs[0].id);
    for (const job of jobs) {
      if ((await api.open(ui.link(job.channel), "chrome")) !== true) {
        ui.problem(
          "Couldn’t open Google Chrome. Open the jobs yourself from the list.",
        );
        break;
      }
      job.opened = day();
    }
    ui.save();
    redraw();
  }
  function chrome(list) {
    const jobs = list.map(keep);
    ui.save();
    redraw();
    ui.applying.beginAll(
      jobs.map((job) => ({ ...job, url: ui.link(job.channel) })),
    );
  }
  const find = (key) => ready().find((x) => x.key === key);

  // What a phone can see and do: find jobs, pick some for this computer, and
  // say which ones were applied to. It never gets notes, contacts or resumes.
  const short = (v) => String(v ?? "").slice(0, 200);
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
  });
  const waiting = () =>
    picks().flatMap((p) => {
      const job = ui.data().jobs.find((x) => x.id === p.id);
      return job?.status === "Saved" ? [job] : [];
    });
  const refuse = (error) => ({ error });
  const unsaved = "Your computer could not save this.";
  const phone = {
    state() {
      if (ui.demo()) return { sample: true };
      if (!link) check();
      return {
        link: link || "checking",
        busy: busy?.label ?? "",
        problem: short(problemText),
        jobs: ready()
          .filter((x) => !isPicked(x))
          .slice(0, 60)
          .map(card),
        picks: waiting()
          .slice(0, 60)
          .map((x) => ({ ...card({ ...x, key: x.id }), opened: !!x.opened })),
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
    stop: () => busy && api.cancel(busy.id),
    async pick(keys, name) {
      if (ui.demo()) return refuse("Your computer is showing sample data.");
      const list = ready().filter((x) => keys.includes(x.key) && !isPicked(x));
      if (!list.length || list.length !== keys.length)
        return refuse("The list has changed. Choose again.");
      const added = list.map((x) => ({ id: keep(x).id, made: !!x.match }));
      ui.prefs().phonePicks = [
        ...added,
        ...waiting().map((x) => picks().find((p) => p.id === x.id)),
      ];
      const ok = await ui.save();
      redraw();
      if (!ok) return refuse(unsaved);
      ui.notify(plural(list.length, "job") + " picked on " + name);
      return { picked: list.length };
    },
    async unpick(id) {
      const pick = picks().find((p) => p.id === id);
      if (ui.demo() || !pick) return refuse("That job is no longer waiting.");
      const store = ui.data(),
        job = store.jobs.find((x) => x.id === id);
      ui.prefs().phonePicks = picks().filter((p) => p !== pick);
      // Anything added to it since then is worth keeping.
      const touched = job?.opened || job?.notes || job?.next || job?.due;
      if (pick.made && job?.status === "Saved" && !touched)
        store.jobs = store.jobs.filter((x) => x !== job);
      const ok = await ui.save();
      redraw();
      return ok ? {} : refuse(unsaved);
    },
    async applied(id, name) {
      const job = waiting().find((x) => x.id === id);
      if (ui.demo() || !job) return refuse("That job is no longer waiting.");
      update(job, { status: "Applied", date: day() });
      ui.prefs().phonePicks = picks().filter((p) => p.id !== id);
      const ok = await ui.save();
      redraw();
      if (!ok) return refuse(unsaved);
      ui.notify(job.company + " marked as applied on " + name);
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
      ui.close();
      pick();
    },
    "hub-aim": (by) => {
      ui.prefs().aim = { ...ui.prefs().aim, by };
      ui.save();
      redraw();
    },
    "hub-tracker": tracker,
    "hub-stop": () => api.cancel(busy?.id),
    "hub-clear": () => {
      problemText = "";
      redraw();
    },
    "hub-apply": () => apply(chosen()),
    "hub-phone": () => apply(ready().filter(isPicked)),
    "hub-one": (key) => apply([find(key)]),
    "hub-open": (key) => open(find(key).channel),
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
          "Simplify is not signed in yet. Approve it in your browser while the small window is open, or use the terminal commands.";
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
    pick(key, on) {
      for (const x of key === "all" ? ready() : [{ key }])
        off[on ? "delete" : "add"](x.key);
      redraw();
    },
    count: () => ready().length,
  };
}
