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
  // Jobs ticked in the list. Nothing is ticked until someone does.
  const on = new Set();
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
  const redraw = () => ui.page() === "Apply" && ui.render();

  async function call(step, input, label) {
    const id = crypto.randomUUID();
    busy = { id, label, since: Date.now() };
    problemText = "";
    redraw();
    const r = await api
      .simplify(step, input, ui.config(), id)
      .catch((e) => ({ error: e.message }));
    busy = null;
    ui.count("Reading Simplify", "Claude Code", r);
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
    const fresh = kept()
      .list.map((x, n) => ({ ...x, key: "match" + n, match: true }))
      .filter(
        (x) =>
          !x.gone &&
          // A search for a title, years and stack can return near misses.
          (!kept().asked || x.fits) &&
          !duplicateOf({ ...x, id: "" }, jobs),
      );
    const saved = jobs
      .filter(
        (x) =>
          x.status === "Saved" &&
          !x.run &&
          !x.opened &&
          !ui.assist.active(x.id) &&
          ui.link(x.channel),
      )
      .map((x) => ({ ...x, key: x.id }));
    return [...fresh, ...saved];
  }
  const chosen = () => ready().filter((x) => on.has(x.key));
  const posted = (d) =>
    /^\d{4}-\d\d-\d\d$/.test(d) ? ago(d).toLowerCase() : d;
  const place = (x) =>
    [x.company, x.location, x.pay, x.posted && "Posted " + posted(x.posted)]
      .filter(Boolean)
      .join(" · ");
  function row(x) {
    return `<div class="suggestion job"><input type="checkbox" class="pick" data-job="${esc(x.key)}" aria-label="Apply to ${esc(x.name + " at " + x.company)}" ${on.has(x.key) ? "checked" : ""}><div><b>${esc(x.name)}</b><p>${esc(place(x))}</p>${x.why ? `<p class="why">${esc(x.why)}</p>` : ""}<small>${x.match ? "Matched by Simplify" : "Saved role"}</small></div><div class="quick">${x.channel ? action("hub-open:" + x.key, "Open posting", "external-link") : ""}${action("hub-drop:" + x.key, "Not interested in " + x.name, "x")}${btn("hub-one:" + x.key, "Apply")}</div></div>`;
  }
  function connection() {
    if (link === "connected")
      return `<div class="bar">${btn("hub-matches", kept().list.length ? "Get new matches" : "Get jobs from Simplify", "refresh-cw")}${btn("hub-tracker", "Import my Simplify applications", "download")}${btn("assist-setup", "My standard answers", "list-checks")}${btn("agent:8", "Search the web", "search", "link")}</div>`;
    if (link === "checking" || !link)
      return '<p class="hint">Checking your Simplify connection…</p>';
    return `<section class="connect"><div><h2>${link === "signin" ? "Sign in to Simplify" : "Connect Simplify"}</h2><p>Bring in your job matches and the applications you already track. This is free, with daily limits set by Simplify. RayJobPrep never uses Simplify’s paid Autopilot.</p><p>This uses Simplify’s official connector for Claude Code. ${link === "no-agent" ? "Install Claude Code first, under AI agent." : "It is added to your Claude Code. A small window opens while you sign in in your browser, and closes when you are done. Leave <b>Apply and update your profile</b> unticked, because RayJobPrep does not use it."}</p></div><div class="quick">${link === "no-agent" ? btn("config", "Set up Claude Code", "cpu", "primary") : btn("hub-connect", link === "signin" ? "Sign in" : "Connect Simplify", "plug-zap", "primary")}${btn("hub-check", "Check again", "refresh-cw", "link")}</div><details><summary>Do it in a terminal instead</summary><code>claude mcp add --transport http simplify https://mcp.simplify.jobs/mcp --scope user</code><code>claude mcp login simplify</code></details></section>`;
  }
  function lucky() {
    if (!link || link === "checking") return "";
    if (link !== "connected" && !ready().some((x) => !x.match)) return "";
    const { by, title, years, stack } = aim();
    return `<section class="connect lucky"><div class="row"><div><h2>Pick a job for me</h2><p>RayJobPrep picks one at random from the jobs that fit, fills in the application and asks you before it is sent.</p></div>${btn("hub-lucky", "Pick one and apply", "dices", "primary")}</div>${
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
      (x) =>
        (x.opened || x.run) && x.status === "Saved" && !ui.assist.active(x.id),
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
      picked = list.filter((x) => on.has(x.key));
    return (
      heading(
        "Apply",
        "Let RayJobPrep pick a job, or choose them yourself. Claude fills in the form in your Chrome, and nothing is sent until you say so.",
      ) +
      connection() +
      ui.assist.card() +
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
  async function matches(quiet) {
    if (!real() || busy) return false;
    const { by, title, years, stack } = aim(),
      asked = aimKey();
    const r = await call(
      "matches",
      {
        count: 20,
        ...(by === "mine"
          ? {
              aim: { title, years: years === "" ? null : Number(years), stack },
            }
          : {}),
      },
      by === "mine"
        ? "Looking for " + title + " jobs"
        : "Reading your job matches",
    );
    if (r.error) return false;
    on.clear();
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
        ...{ due: "", next: "", notes: "", simplify: x.id },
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
    // Claude Code does the work. Without it, the person fills in the form.
    if (link !== "no-agent") {
      if (!real()) return;
      const now = list.slice(0, batch);
      const start = () => {
        on.clear();
        const jobs = now.map(keep);
        ui.save();
        ui.assist.begin(jobs.map((x) => x.id));
      };
      if (list.length === 1 && !one) return start();
      return modal(
        one
          ? "Apply to this job?"
          : "Apply to " + plural(now.length, "job") + "?",
        (one ? list.map(details).join("") : names(now)) +
          `<p>Claude finds the employer’s form, opens it in your Chrome and fills it in with Simplify’s extension and your saved answers. You see every answer before anything is sent.${now.length > 1 ? " They are done one after another." : ""}</p>` +
          (list.length > batch
            ? `<p>Only ${batch} at a time. The other ${list.length - batch} stay in the list.</p>`
            : ""),
        () => {
          ui.close();
          start();
        },
        now.length > 1 ? "Fill them in" : "Fill it in",
        one
          ? btn("hub-another", "Pick another", "dices") +
              '<span class="spacer"></span>' +
              btn("close", "Cancel")
          : "",
      );
    }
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
    "hub-one": (key) => apply([find(key)]),
    "hub-open": (key) => open(find(key).channel),
    "hub-drop": (key) => {
      const x = find(key);
      if (!x.match) return ui.dismiss(ui.data().jobs.find((j) => j.id === key));
      const match = kept().list[Number(key.slice(5))];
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
    pick(key, checked) {
      for (const x of key === "all" ? ready() : [{ key }])
        on[checked ? "add" : "delete"](x.key);
      redraw();
    },
    count: () => ready().length,
  };
}
