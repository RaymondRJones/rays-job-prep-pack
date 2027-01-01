// The Apply page: jobs from Simplify and saved roles, and one button to apply.
// It uses only what Simplify offers for free, and never its paid Autopilot.
import { day } from "./data.js";
import {
  duplicateOf,
  logged,
  onSimplify,
  posted,
  steps,
  update,
} from "./records.js";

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
  // Open jobs from employers' own boards. Kept on this computer.
  const board = () => ui.prefs().board ?? { at: "", list: [] };
  const wanted = () => ({
    title: ui.prefs().find?.title ?? ui.data().target ?? "",
    where: ui.prefs().find?.where ?? "",
  });
  let searching = false,
    searchProblem = "",
    more = false;
  async function search() {
    if (searching) return;
    const want = wanted();
    if (!want.title.trim()) return redraw();
    searching = true;
    searchProblem = "";
    redraw();
    const r = await api.jobSearch(want).catch((e) => ({ error: e.message }));
    searching = false;
    // The fields can change while the boards answer.
    if (JSON.stringify(want) !== JSON.stringify(wanted())) return search();
    if (r.error) searchProblem = r.error;
    else {
      more = false;
      ui.prefs().board = {
        ...{ at: day(), want: JSON.stringify(want), list: r.list },
        ...{ checked: r.checked, companies: r.companies },
      };
      ui.save();
    }
    redraw();
  }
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
    const fromBoard = board()
      .list.map((x, n) => ({ ...x, key: "board" + n, board: true }))
      .filter((x) => !x.gone && !duplicateOf({ ...x, id: "" }, jobs));
    return [
      ...saved,
      ...fresh.filter((x) => !duplicateOf({ ...x, id: "" }, fromBoard)),
      ...fromBoard,
    ];
  }
  const chosen = () => ready().filter((x) => on.has(x.key));
  const place = (x) =>
    [x.company, x.location, x.pay, x.posted && "Posted " + posted(x.posted)]
      .filter(Boolean)
      .join(" · ");
  function row(x) {
    return `<div class="suggestion job"><input type="checkbox" class="pick" data-job="${esc(x.key)}" aria-label="Apply to ${esc(x.name + " at " + x.company)}" ${on.has(x.key) ? "checked" : ""}><div><b>${esc(x.name)}</b><p>${esc(place(x))}</p>${x.why ? `<p class="why">${esc(x.why)}</p>` : ""}<small>${x.board ? "Open on the company’s job board" : x.match ? "Matched by Simplify" : "Saved role"}</small></div><div class="quick">${x.channel ? action("hub-open:" + x.key, "Open posting", "external-link") : ""}${action("hub-drop:" + x.key, "Not interested in " + x.name, "x")}${btn("hub-one:" + x.key, "Apply", "", "primary")}</div></div>`;
  }
  function connection() {
    if (link === "connected")
      return `<h2>From Simplify</h2><div class="bar">${btn("hub-matches", kept().list.length ? "Get new matches" : "Get jobs from Simplify", "refresh-cw")}${btn("hub-tracker", "Import my Simplify applications", "download")}${btn("agent:8", "Search the web", "search", "link")}</div>`;
    return "";
  }
  // The next step until Simplify is connected, above the jobs.
  function connect() {
    if (!link || link === "checking" || link === "connected") return "";
    if (link === "no-agent")
      return `<section class="connect"><h2>Install Claude Code first</h2><p>It fills in the applications for you, with your own Claude account.</p><div class="quick">${btn("config", "Set up Claude Code", "cpu", "primary")}</div></section>`;
    return `<section class="connect next"><div class="row"><div><h2>${link === "signin" ? "Next: sign in to Simplify" : "Next: connect Simplify"}</h2><p>Fills in your resume, contact details and work status, so applications do not ask you. Free.</p></div>${btn("hub-connect", link === "signin" ? "Sign in with Chrome" : "Connect with Chrome", "plug-zap", "primary")}</div><details><summary>What happens</summary><p>Chrome opens Simplify’s sign-in page, and a small window stays open until you are done. This uses Simplify’s official connector for Claude Code, only to read. You can leave <b>Apply and update your profile</b> unticked. RayJobPrep never uses Simplify’s paid Autopilot.</p><p>If it does not open, run these in a terminal, then ${btn("hub-check", "check again", "", "link")}.</p><code>claude mcp add --transport http simplify https://mcp.simplify.jobs/mcp --scope user</code><code>claude mcp login simplify</code></details></section>`;
  }
  function lucky() {
    if (!link || link === "checking") return "";
    if (!ready().length && link !== "connected") return "";
    const { by, title, years, stack } = aim();
    return `<section class="connect lucky"><div class="row"><div><h2>Pick a job for me</h2><p>RayJobPrep picks one at random from the jobs that fit, fills in the application and asks you before it is sent.</p></div>${btn("hub-lucky", "Pick one and apply", "dices", "primary")}</div>${
      link === "connected"
        ? `<div class="switch" role="group" aria-label="Pick from">${[
            ["simplify", "Any job in the list"],
            ["mine", "My title, years and stack"],
          ]
            .map(
              ([name, label]) =>
                `<button type="button" data-do="hub-aim:${name}" aria-pressed="${by === name}">${label}</button>`,
            )
            .join(
              "",
            )}</div>${by === "mine" ? `<div class="aim"><label>Job title<input name="aimTitle" data-aim="title" value="${esc(title)}" placeholder="For example, Backend Engineer"></label><label>Years of experience<input name="aimYears" data-aim="years" type="number" min="0" max="60" value="${esc(years)}"></label><label>Tech stack<input name="aimStack" data-aim="stack" value="${esc(stack)}" placeholder="For example, Go, Postgres, AWS"></label></div>` : ""}`
        : ""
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
    if (
      !searching &&
      !searchProblem &&
      wanted().title &&
      (board().at !== day() || board().want !== JSON.stringify(wanted()))
    )
      setTimeout(search);
    const list = ready(),
      picked = list.filter((x) => on.has(x.key));
    return (
      heading(
        "Apply",
        "Jobs that are open right now, from the companies’ own job boards. Claude fills in the form, and nothing is sent until you say so.",
        btn("assist-setup", "My details", "list-checks"),
      ) +
      ui.usage("Claude Code") +
      ui.assist.card() +
      connect() +
      `<form id="finder" class="finder"><label>Job title<input name="title" value="${esc(wanted().title)}" placeholder="For example, Senior Backend Engineer" required></label><label>Where<input name="where" value="${esc(wanted().where)}" placeholder="United States, including remote"></label><button ${searching ? "disabled" : ""}>${icon("search")}Search</button></form>` +
      (searchProblem
        ? `<div class="notice warn">${esc(searchProblem)}</div>`
        : "") +
      (busy
        ? `<div class="pending" role="status"><span class="spin"></span><div><b>${esc(busy.label)}</b><p>This can take a few minutes. You can use the rest of the app meanwhile.</p></div><time data-since="${busy.since}" aria-hidden="true"></time>${btn("hub-stop", "Stop", "square")}</div>`
        : "") +
      (problemText
        ? `<div class="notice warn">${esc(problemText)}${btn("hub-clear", "Dismiss")}</div>`
        : "") +
      lucky() +
      pending() +
      `<section class="review"><div class="row"><h2>Open jobs</h2>${searching ? "<small>Checking company job boards…</small>" : board().checked ? `<small>${board().checked.toLocaleString("en-US")} jobs at ${board().companies} companies checked ${esc(ago(board().at).toLowerCase())}</small>` : ""}</div>${
        list.length
          ? `<div class="go"><label class="check"><input type="checkbox" data-job="all" ${picked.length ? "checked" : ""}>${picked.length} of ${list.length} selected</label>${picked.length ? btn("hub-apply", "Apply to " + plural(picked.length, "job"), "sparkles") : ""}</div>` +
            (more ? list : list.slice(0, 20)).map(row).join("") +
            (!more && list.length > 20
              ? btn("hub-more", `Show all ${list.length}`, "chevron-down")
              : "")
          : blank(
              "briefcase-business",
              searching ? "Looking for open jobs…" : "No jobs waiting",
              wanted().title
                ? "Try a broader job title or another place."
                : "Enter the job title you are looking for.",
              btn("agent:8", "Find roles", "search") +
                btn("edit:jobs", "Add a role yourself", "plus", "link"),
            )
      }</section>${connection()}`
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
      (x) => !passed.has(x.key) && (aim().by !== "mine" || x.match),
    );
  async function pick() {
    if (!real() || busy) return;
    if (link === "connected" && aim().by === "mine") {
      if (!aim().title.trim())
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
    apply([x]);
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
    if (!x.match && !x.board) return jobs.find((j) => j.id === x.key);
    const { name, company, location, pay, channel } = x;
    const job = update(
      {
        ...{ id: crypto.randomUUID(), name, company, location, pay, channel },
        ...{ due: "", next: "", notes: "" },
        ...(x.match ? { simplify: x.id } : {}),
      },
      { status: "Saved", date: day() },
    );
    const note = x.board
      ? "Open on the company's job board." +
        (x.posted ? " Posted " + x.posted + "." : "")
      : ("Matched by Simplify. " + (x.why ?? "")).trim();
    Object.assign(job, logged(job, { at: day(), note }));
    jobs.unshift(job);
    return job;
  }
  const names = (list) =>
    `<ul class="names">${list.map((x) => `<li><b>${esc(x.name)}</b> ${esc(x.company)}</li>`).join("")}</ul>`;
  // Nothing to answer first. Every application is checked before it is sent.
  function apply(list) {
    list = list.filter((x) => x.channel);
    if (!list.length) return ui.problem("This job has no link to apply with.");
    if (!real()) return;
    const now = list.slice(0, batch);
    const start = () => {
      on.clear();
      const jobs = now.map(keep);
      ui.save();
      ui.assist.begin(jobs.map((x) => x.id));
      document.querySelector("main").scrollTop = 0;
    };
    if (now.length === 1) return start();
    modal(
      "Apply to " + plural(now.length, "job") + "?",
      names(now) +
        `<p>Claude fills them in one after another in your Chrome. You check each one before it is sent.</p>` +
        (list.length > batch
          ? `<p>Only ${batch} at a time. The other ${list.length - batch} stay in the list.</p>`
          : ""),
      async () => {
        await ui.close();
        start();
      },
      "Fill them in",
    );
  }
  // Without Claude Code, the person fills in the forms.
  function manual(ids) {
    const list = ids.map((id) => ({
      ...ui.data().jobs.find((x) => x.id === id),
      key: id,
    }));
    // Simplify does not allow other programs to work on its pages, so those
    // open in everyday Chrome, where its extension and sign-in already are.
    const theirs = list.filter((x) => onSimplify(x.channel)),
      now = theirs.slice(0, batch),
      mine = list.filter((x) => !theirs.includes(x));
    if (now.length)
      everyday(now, !mine.length).then(() => mine.length && chrome(mine));
    else chrome(mine);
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
  // Fills in what is still empty here from the Simplify profile.
  async function bring() {
    const store = ui.data();
    const r = await call("profile", {}, "Bringing in your details");
    if (r.error || ui.data() !== store) return;
    const got = [];
    const fill = (on, key, value, name) => {
      if (!value || String(on[key] ?? "").trim()) return;
      on[key] = value;
      if (name) got.push(name);
    };
    fill(store, "resume", r.resume, "resume");
    fill(store, "target", r.target, "job title");
    fill(store, "linkedin", r.linkedin);
    store.standing ??= {};
    for (const [key, value] of Object.entries(r.standing))
      fill(store.standing, key, value);
    if (r.standing.authorized) got.push("work status");
    const find = (ui.prefs().find ??= {});
    if (!find.where && r.where) find.where = r.where;
    ui.save();
    redraw();
    if (got.length)
      ui.notify("Filled in from Simplify: " + got.join(", "), [
        ["Check", () => ui.open("Profile")],
      ]);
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
      if (!x.match && !x.board)
        return ui.dismiss(ui.data().jobs.find((j) => j.id === key));
      const match = (x.board ? board() : kept()).list[Number(key.slice(5))];
      match.gone = true;
      ui.save();
      redraw();
      toast(
        x.company + " removed",
        ui.undoable(() => delete match.gone),
      );
    },
    "hub-connect": async () => {
      if (busy || !real()) return;
      if (ui.page() !== "Apply") ui.open("Apply");
      // Someone who connects Simplify is using Claude Code.
      if (!ui.config().provider) ui.useClaude();
      const id = crypto.randomUUID();
      busy = {
        id,
        label: "Sign in to Simplify in Chrome",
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
          "Simplify is not signed in yet. Approve it in Chrome while the small window is open, or use the terminal commands.";
      redraw();
      if (link !== "connected") return;
      await bring();
      matches();
    },
    "hub-more": () => {
      more = true;
      redraw();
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
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "finder") return;
    const v = Object.fromEntries(new FormData(e.target));
    const title = v.title.trim(),
      data = ui.data();
    ui.prefs().find = { title, where: v.where.trim() };
    if (!data.target?.trim()) data.target = title;
    ui.save();
    on.clear();
    passed.clear();
    search();
  });
  return {
    page,
    actions,
    manual,
    pick(key, checked) {
      for (const x of key === "all" ? ready() : [{ key }])
        on[checked ? "add" : "delete"](x.key);
      redraw();
    },
    count: () => ready().length,
  };
}
