// The page a paired phone opens. It shows what the computer sends and asks it
// to do things. Everything from the computer is placed as text, never markup.
import {
  channel,
  decode,
  deviceKey,
  encode,
  inOrder,
  keyFrom,
  newPair,
  numberOf,
  pairOf,
  random,
  VERSION,
} from "./link.mjs";

const $ = (s) => document.querySelector(s);
const plural = (n, one) => n + " " + one + (n === 1 ? "" : "s");
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((x) => x !== "" && x != null));
  return node;
}

// The key stays in this browser. Scripts can use it but cannot read it.
function database(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("rayjobprep", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("link");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const work = open.result.transaction("link", mode);
      const ask = run(work.objectStore("link"));
      work.oncomplete = () => {
        open.result.close();
        resolve(ask.result);
      };
      work.onerror = work.onabort = () => reject(work.error);
    };
  });
}
const load = () => database("readonly", (s) => s.get("computer"));
const keep = (v) => database("readwrite", (s) => s.put(v, "computer"));
const forget = () => database("readwrite", (s) => s.delete("computer"));

let saved = null,
  code = null,
  // A code from a link nobody has agreed to yet. Nothing connects with it.
  offered = null,
  socket = null,
  line = null,
  state = null,
  wait = 1000,
  retry,
  beat,
  working = false,
  // The application being checked here, as the computer sent it.
  sheet = null,
  // A notification was tapped, so the check opens by itself.
  eager = false;
const picked = new Set(),
  asked = new Map();

function status(text, on = false) {
  $("#status").textContent = text;
  $("#status").className = on ? "on" : "";
}
function message(text) {
  $("#message").textContent = text;
  $("#message").hidden = !text;
  if (text) scrollTo({ top: 0 });
}
// Lines are texts or elements.
function intro(title, ...lines) {
  $("#app").hidden = true;
  $("footer").hidden = true;
  $("#intro").hidden = false;
  $("#intro").replaceChildren(
    el("h2", { textContent: title }),
    ...lines.map((x) =>
      typeof x === "string" ? el("p", { textContent: x }) : x,
    ),
  );
}
const welcome = () => {
  status("Not connected");
  if (installed())
    return intro(
      "Connect your computer",
      "On your computer, open RayJobPrep and choose Apply, then Use from your phone.",
      "Scan the code with your phone’s camera. On the page that opens, choose Copy for Home Screen. Then come back here and paste.",
      paste(),
    );
  intro(
    "Connect your computer",
    "On your computer, open RayJobPrep and choose Apply, then Use from your phone.",
    "Scan the code it shows with your phone’s camera.",
  );
};
const phoneName = () =>
  /iPhone/.test(navigator.userAgent)
    ? "iPhone"
    : /iPad/.test(navigator.userAgent)
      ? "iPad"
      : /Android/.test(navigator.userAgent)
        ? "Android phone"
        : "Phone";

// Opened from the Home Screen, without the browser around it.
const installed = () =>
  navigator.standalone === true ||
  matchMedia("(display-mode: standalone)").matches;
// iPhones give notifications only to pages on the Home Screen, which keep
// their own data. So a code has to be carried over there.
const apple = () =>
  "standalone" in navigator &&
  (/iPhone|iPad/.test(navigator.userAgent) || navigator.maxTouchPoints > 1);
function codeIn(text) {
  const found = text.trim().match(/#([\w-]{43})\.([\w-]{43})$/);
  return found && { room: found[1], text: found[2] };
}
function paste() {
  const input = el("input", {
    ...{ id: "code", autocomplete: "off", spellcheck: false },
  });
  const form = el(
    "form",
    {},
    el("label", { htmlFor: "code", textContent: "Code you copied" }),
    input,
    el("button", { className: "primary", textContent: "Continue" }),
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    offered = codeIn(input.value);
    if (!offered)
      return message("That is not a code. Copy it again, then paste it here.");
    message("");
    offer();
  };
  return form;
}

// Notifications, for when this page is closed.
const canAlert = () =>
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;
async function alertsOff() {
  const worker = await navigator.serviceWorker?.getRegistration();
  await (await worker?.pushManager?.getSubscription())?.unsubscribe();
}
async function alertsOn() {
  // First, while the tap still counts as a yes to being asked.
  if ((await Notification.requestPermission()) !== "granted") return {};
  try {
    await navigator.serviceWorker.register("worker.js");
    const { pushManager } = await navigator.serviceWorker.ready;
    // An old one may belong to another computer.
    await (await pushManager.getSubscription())?.unsubscribe();
    const to = await pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decode(line.push),
    });
    const r = await ask("alerts", { to: to.toJSON() });
    if (r.alerts) line.alerts = true;
    else await to.unsubscribe();
    return r;
  } catch {
    return {
      error:
        "This phone could not turn on notifications. Check its connection and try again.",
    };
  }
}
// Offered until it is on. Older versions of the app cannot send any.
function alerts(on) {
  if (!on || !line.push || line.alerts) return "";
  const box = (text, ...more) =>
    el(
      "section",
      { className: "run" },
      el("h2", { textContent: "Get a notification when you are needed" }),
      el("p", { textContent: text }),
      ...more,
    );
  if (canAlert())
    return Notification.permission === "denied"
      ? box(
          "Notifications are blocked for this page. Allow them in your phone’s settings, then open this page again.",
        )
      : box(
          "Your phone tells you when an application is ready to check or needs an answer, even when this page is closed.",
          press("Turn on notifications", () => during(alertsOn), on, "primary"),
        );
  return apple() && !installed()
    ? box(
        "On an iPhone this works only from the Home Screen. On your computer, choose Use from your phone, then Add another phone. Scan that code and choose Copy for Home Screen.",
      )
    : "";
}
// The person is here now, so nothing has to call them any more.
async function seen() {
  if (document.visibilityState !== "visible") return;
  const worker = await navigator.serviceWorker?.getRegistration();
  for (const x of (await worker?.getNotifications?.()) ?? []) x.close();
}
function follow() {
  if (!eager || state.sample) return;
  eager = false;
  if (state.run?.step === "review" && !sheet && !working) check(state.run);
}
navigator.serviceWorker?.addEventListener("message", ({ data }) => {
  if (data !== "check") return;
  eager = true;
  // Otherwise it opens once the connection is back.
  if (line?.ready) ask("state");
});

// Requests are never repeated by themselves. If the connection drops, the
// person sees the computer's latest list and decides.
function ask(type, details = {}) {
  return new Promise((resolve) => {
    if (!line?.ready) return resolve({ error: "Your computer is offline." });
    const id = encode(random(12));
    asked.set(id, resolve);
    line.out({ ...details, type, id });
  });
}
function unplug() {
  const old = socket;
  socket = line = null;
  clearInterval(beat);
  clearTimeout(retry);
  old?.close();
  for (const done of asked.values()) done({ error: "", dropped: true });
  asked.clear();
  draw();
}
function connect() {
  clearTimeout(retry);
  const room = code?.room ?? saved?.room;
  if (socket || !room) return;
  status("Connecting…");
  const url = new URL("/room/" + room + "?as=phone", location.href);
  url.protocol = url.protocol.replace("http", "ws");
  const ws = (socket = new WebSocket(url));
  let heard = Date.now();
  const run = inOrder(() => ws === socket && lost());
  function lost() {
    if (ws !== socket) return;
    unplug();
    status("Connecting…");
    retry = setTimeout(connect, wait);
    wait = Math.min(wait * 2, 30000);
  }
  ws.onclose = ws.onerror = lost;
  ws.onmessage = ({ data }) => {
    heard = Date.now();
    if (data !== "pong") run(() => receive(ws, JSON.parse(data)));
  };
  beat = setInterval(() => {
    if (Date.now() - heard > 70000) lost();
    else if (ws.readyState === WebSocket.OPEN) ws.send("ping");
  }, 30000);
}
async function receive(ws, { online, data }) {
  if (ws !== socket) return;
  if (online === false) {
    line = null;
    for (const done of asked.values()) done({ error: "", dropped: true });
    asked.clear();
    status("Computer offline");
    if (!state)
      intro(
        "Your computer is offline",
        "Open RayJobPrep on it and make sure it is awake. This page connects by itself.",
      );
    return draw();
  }
  if (online) return greet(ws);
  if (data?.refused) return refused(data.refused);
  if (!line) return;
  if (!line.channel) return agree(ws, data);
  const reply = await line.channel.open(data);
  if (reply.type === "welcome") {
    if (code) {
      saved = line.found;
      await keep(saved);
      // Asks the browser not to clear the key when space runs low.
      navigator.storage?.persist?.();
      code = null;
    }
    line.ready = true;
    line.push = reply.push;
    line.alerts = !!reply.alerts;
    wait = 1000;
    status("Connected", true);
    message("");
    ask("state");
  } else if (reply.type === "state") {
    state = reply.state;
    draw();
    seen().catch(() => {});
    follow();
  } else if (asked.has(reply.re)) {
    asked.get(reply.re)(reply);
    asked.delete(reply.re);
  }
}
const post = (ws, data) =>
  ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ data }));
async function greet(ws) {
  const mine = await newPair();
  const hello = { v: VERSION, key: mine.raw, nonce: encode(random()) };
  if (code) hello.pair = await pairOf(code.text);
  else hello.device = saved.device;
  line = { mine, hello };
  post(ws, hello);
}
async function agree(ws, data) {
  const mine = line;
  let key = saved?.key;
  if (code) {
    key = await keyFrom(
      await deviceKey(mine.mine, data.key, code.text, "phone"),
    );
    mine.found = { room: code.room, device: data.device, key };
    status("Waiting for you");
    intro(
      "Approve this phone on your computer",
      "RayJobPrep shows this number there. Choose The number matches.",
      el("p", { className: "number", textContent: await numberOf(key) }),
    );
  }
  mine.channel = await channel(key, mine.mine, mine.hello, data, "phone");
  const order = inOrder(() => {});
  mine.out = (value) =>
    order(async () => post(ws, await mine.channel.seal(value)));
  mine.out({ type: "hello", name: phoneName() });
}
function refused(why) {
  const pairing = !!code;
  const again = pairing && !!saved;
  unplug();
  code = null;
  if (why === "elsewhere") {
    status("Not connected");
    return intro(
      "Open in another tab",
      "RayJobPrep is already open in newer tabs on this phone. Use one of those, or close them and open this page again.",
    );
  }
  if (why === "version") {
    status("Not connected");
    return intro(
      "Update RayJobPrep",
      "The app on your computer and this page do not match. Install the newest version there, then open this page again.",
    );
  }
  if (again) {
    message("That code no longer works. Your earlier connection is still on.");
    return connect();
  }
  status("Not connected");
  intro(
    pairing ? "That code no longer works" : "This phone is not connected",
    pairing
      ? "Codes work once, for 10 minutes. Make a new one on your computer and scan it."
      : "It may have been removed on your computer. Choose Use from your phone there and scan the new code.",
  );
}

function card(x, ...more) {
  return el(
    "div",
    { className: "text" },
    el("b", { textContent: x.name }),
    el("span", { textContent: x.company }),
    ...more.filter(Boolean).map((t) => el("small", { textContent: t })),
  );
}
const posting = (x) =>
  /^https?:\/\//.test(x.url)
    ? el("a", {
        href: x.url,
        target: "_blank",
        rel: "noopener noreferrer",
        textContent: "Open posting",
      })
    : "";
function pick(x) {
  const box = el("input", {
    type: "checkbox",
    id: "job-" + x.key,
    checked: picked.has(x.key),
  });
  box.onchange = () => {
    picked[box.checked ? "add" : "delete"](x.key);
    bar();
  };
  const label = el("label", { htmlFor: box.id }, card(x, x.place, x.why));
  return el("div", { className: "job pick" }, box, label, posting(x));
}
const list = (title, rows, note = "") =>
  rows.length
    ? el(
        "section",
        {},
        el("h2", { textContent: title }),
        note && el("p", { textContent: note }),
        el("div", {}, ...rows),
      )
    : "";
function bar() {
  const count = picked.size;
  $("footer").hidden = !count || $("#app").hidden;
  const save = $("#save"),
    apply = $("#apply"),
    off = working || !line?.ready;
  save.textContent = "Save " + plural(count, "job") + " for my computer";
  save.className = state?.apply ? "" : "primary";
  save.disabled = off;
  apply.hidden = !state?.apply;
  apply.textContent =
    count > 5 ? "Choose up to 5 to apply" : "Apply to " + plural(count, "job");
  apply.disabled = off || count > 5;
}
function press(text, run, on = true, className = "") {
  const b = el("button", { type: "button", textContent: text, className });
  b.disabled = !on || working;
  b.onclick = run;
  return b;
}
// The application the computer works on now, and what it needs.
function applying(on) {
  const { run, paused, last } = state;
  if (!run)
    return [
      last && el("p", { className: "run", role: "status", textContent: last }),
      paused &&
        el(
          "section",
          { className: "run" },
          el("h2", {
            textContent: plural(paused.count, "application") + " waiting",
          }),
          el("p", { textContent: paused.why }),
          press("Continue", () => during(() => ask("resume")), on, "primary"),
        ),
    ];
  const busy = ["find", "fill", "send"].includes(run.step);
  const help = {
    stuck: "This one needs you at the computer. You can leave it and go on.",
    lost: "You can open this one on your computer later.",
    chrome: "Chrome on your computer has to be open and signed in to Claude.",
    unsure: "Look for a confirmation email, or check the tab in Chrome.",
  }[run.step];
  return [
    el(
      "section",
      { className: "run" },
      el("h2", {
        textContent: run.step === "review" ? "Ready for you" : "Applying now",
      }),
      card(run, run.text, help),
      el(
        "div",
        { className: "buttons" },
        run.step === "review"
          ? press("Check and submit", () => check(run), on, "primary")
          : "",
        run.step === "chrome"
          ? press(
              "Try again",
              () => during(() => ask("again", { run: run.id })),
              on,
            )
          : "",
        run.step === "send"
          ? ""
          : press(busy ? "Stop" : "Leave this one", () => leave(run), on),
      ),
      run.more
        ? el("small", {
            textContent: plural(run.more, "more job") + " after this.",
          })
        : "",
    ),
  ];
}
function waiting(x, on) {
  const button = (text, run) => press(text, run, on);
  return el(
    "div",
    { className: "job wide" },
    card(x, x.place, x.opened ? "Opened on your computer" : ""),
    posting(x),
    el(
      "div",
      { className: "buttons" },
      state.apply && !x.opened && x.url
        ? press("Apply", () => apply([x.key]), on, "primary")
        : "",
      button("I applied", () => applied(x)),
      button("Remove", () => during(() => ask("unpick", { job: x.key }))),
    ),
  );
}
function draw() {
  if (!state) return;
  const on = !!line?.ready;
  if (state.sample)
    return intro(
      "Your computer is showing sample data",
      "Choose Exit sample data in RayJobPrep on your computer to use your real jobs.",
    );
  $("#intro").hidden = true;
  $("#app").hidden = false;
  // It was sent or changed on the computer, so these answers are old.
  if (sheet && state.run?.look !== sheet.look) $("#sheet").close();
  for (const key of picked)
    if (!state.jobs.some((x) => x.key === key)) picked.delete(key);
  for (const button of document.querySelectorAll("#search button"))
    button.disabled = !on || working || !!state.busy;
  $("#busy").hidden = !state.busy;
  const stop = el("button", { type: "button", textContent: "Stop" });
  stop.onclick = () => ask("stop");
  $("#busy").replaceChildren(
    el("span", { textContent: state.busy }),
    on ? stop : "",
  );
  const connected = state.link === "connected";
  const problem = connected
    ? state.problem
    : state.link === "checking"
      ? ""
      : "Simplify is not connected. Open Apply on your computer to connect it.";
  // Redrawing must not lose the place of someone using a keyboard or reader.
  const focused = document.activeElement?.id;
  $("#lists").replaceChildren(
    ...[
      problem && el("p", { className: "warn", textContent: problem }),
      ...(state.apply ? applying(on) : []),
      state.apply && alerts(on),
      state.apply === false &&
        el("p", {
          textContent:
            "Want to apply from here? On your computer, choose Use from your phone and turn on Apply from my phone.",
        }),
      list(
        "Waiting on your computer",
        state.picks.map((x) => waiting(x, on)),
        state.apply
          ? "Your computer fills in the form. Nothing is sent before you check it."
          : "Open Apply there to fill in the forms with Simplify. Or open a posting and apply right here.",
      ),
      list("Jobs for you", state.jobs.map(pick)),
      !state.jobs.length && connected && !state.busy
        ? el("p", { textContent: "No new jobs. Search for some above." })
        : "",
    ].filter(Boolean),
  );
  $("#mute").hidden = !(on && state.apply && line.alerts);
  $("#mute").disabled = working;
  if (focused?.startsWith("job-")) document.getElementById(focused)?.focus();
  bar();
}

async function during(run) {
  working = true;
  message("");
  draw();
  const r = await run();
  working = false;
  draw();
  if (r.dropped) message("The connection dropped. Check the list below.");
  else if (r.error) message(r.error);
  return r;
}
async function search(request) {
  document.activeElement?.blur();
  const r = await during(() => ask("find", { request }));
  if (r.found === 0) message("Nothing new fits. Try different words.");
}
$("#search").onsubmit = (e) => {
  e.preventDefault();
  const request = $("#request").value.trim();
  if (request) search(request);
  else $("#request").focus();
};
$("#recommended").onclick = () => search("");
async function apply(keys) {
  const r = await during(() => ask("apply", { keys }));
  if (!r.started) return;
  picked.clear();
  draw();
  message("");
  scrollTo({ top: 0 });
}
$("#apply").onclick = () => apply([...picked]);
$("#save").onclick = async () => {
  const r = await during(() => ask("pick", { keys: [...picked] }));
  if (!r.picked) return;
  picked.clear();
  draw();
  scrollTo({ top: 0 });
};
// A question with Cancel and one other choice.
function confirm(title, text, yes, run) {
  const dialog = $("#question");
  const cancel = el("button", { type: "button", textContent: "Cancel" });
  cancel.onclick = () => dialog.close();
  const form = el(
    "form",
    {},
    el("h2", { id: "title", textContent: title }),
    el("p", { textContent: text }),
    el(
      "div",
      { className: "buttons" },
      cancel,
      el("button", { className: "primary", textContent: yes }),
    ),
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    dialog.close();
    run();
  };
  dialog.replaceChildren(form);
  dialog.showModal();
}
const leave = (run) =>
  confirm(
    "Stop applying to " + run.company + "?",
    run.step === "unsure"
      ? "Your computer asks later whether it was sent."
      : "Nothing is sent. The job stays in your list.",
    "Yes, leave it",
    () => during(() => ask("skip", { run: run.id })),
  );

// The final check: every answer, what is missing, and one button that sends.
async function check(run) {
  const r = await during(() => ask("review", { look: run.look }));
  if (r.sheet) show(r.sheet);
}
function show(next, note = "") {
  const dialog = $("#sheet");
  sheet = next;
  const field = (x) => {
    const id = "answer-" + x.name;
    if (x.agree) {
      const yes = x.options[0] ?? "I agree";
      return el(
        "label",
        { className: "tick" },
        el("input", {
          ...{ type: "checkbox", name: x.name, value: yes },
          ...{ required: x.required, checked: x.value === yes },
        }),
        el("span", { textContent: x.question }),
      );
    }
    const input = x.options?.length
      ? el(
          "select",
          {},
          ...["", ...x.options].map((o) =>
            el("option", { value: o, textContent: o || "Choose" }),
          ),
        )
      : el(x.long ? "textarea" : "input");
    Object.assign(input, { id, name: x.name, required: !!x.required });
    input.value = x.value;
    return el(
      "div",
      { className: "field" },
      el("label", {
        htmlFor: id,
        textContent: x.question + (x.required ? "" : " (optional)"),
      }),
      input,
      x.why ? el("small", { textContent: x.why }) : "",
    );
  };
  const part = (title, text, ...rows) =>
    rows.length
      ? el(
          "section",
          {},
          el("h2", { textContent: title }),
          text && el("p", { textContent: text }),
          ...rows,
        )
      : "";
  const status = el("p", { role: "status", textContent: note, hidden: !note });
  const values = () => {
    const v = { keep: !!form.elements.keep?.checked };
    for (const x of form.elements)
      if (/^(notes|[mf]\d+)$/.test(x.name))
        v[x.name] = x.type === "checkbox" && !x.checked ? "" : x.value;
    return v;
  };
  // Keeps what was typed when something goes wrong.
  async function send(type, text) {
    form.inert = true;
    status.hidden = false;
    status.textContent = text;
    const r = await ask(type, { look: next.look, values: values() });
    form.inert = false;
    if (sheet !== next) {
      if (r.error) message(r.error);
      return null;
    }
    if (!r.error && !r.dropped) return r;
    status.textContent = r.dropped
      ? "The connection dropped. If this stays open once you are connected, it was not sent."
      : r.error;
    status.scrollIntoView({ block: "center" });
    return null;
  }
  const later = press("Not yet", () => dialog.close());
  const help = press("Suggest answers", async () => {
    const r = await send("answer", next.provider + " is answering…");
    if (r?.sheet) show(r.sheet, "Check each answer. Guesses are marked.");
  });
  // Not a submit button, so the keyboard's Go key cannot send it.
  const submit = press(
    "Submit application",
    async () => {
      if (!form.reportValidity()) return;
      if (await send("submit", "Sending…")) dialog.close();
    },
    true,
    "primary",
  );
  const form = el(
    "form",
    {},
    el("h2", {
      id: "sheet-title",
      textContent: "Send this to " + next.company + "?",
    }),
    el("p", {
      textContent:
        next.name +
        ". The form is filled in on your computer. Nothing has been sent.",
    }),
    next.limits.length
      ? el("p", {
          className: "warn",
          textContent: "This job says: " + next.limits.join(" · "),
        })
      : "",
    next.note ? el("p", { className: "warn", textContent: next.note }) : "",
    part(
      "Needs your answer",
      next.ai
        ? "AI suggested what it could. Edit anything, and check the guesses."
        : "",
      ...next.missing.map(field),
      ...(next.missing.length
        ? [
            el(
              "label",
              { className: "tick" },
              el("input", { type: "checkbox", name: "keep", checked: true }),
              el("span", { textContent: "Remember these for next time" }),
            ),
          ]
        : []),
    ),
    next.ai
      ? part(
          "Still empty?",
          "Tell AI what it cannot know, and it fills in the rest.",
          field({
            ...{ name: "notes", question: "Notes for AI", value: next.notes },
            long: true,
          }),
          help,
        )
      : "",
    part(
      "Written for you",
      "Check that every word is true.",
      ...next.drafts.map((x) => field({ ...x, long: true, required: false })),
    ),
    part(
      "Agreed for you",
      "",
      ...(next.agreed.length
        ? [
            el(
              "ul",
              {},
              ...next.agreed.map((x) => el("li", { textContent: x })),
            ),
          ]
        : []),
    ),
    part(
      "All other answers",
      "",
      ...(next.answers.length
        ? [
            el(
              "dl",
              {},
              ...next.answers.map((x) =>
                el(
                  "div",
                  {},
                  el("dt", { textContent: x.question }),
                  el("dd", { textContent: x.value || "Empty" }),
                  el("small", { textContent: x.source }),
                ),
              ),
            ),
          ]
        : []),
    ),
    status,
    el("div", { className: "buttons" }, later, submit),
  );
  form.onsubmit = (e) => e.preventDefault();
  dialog.replaceChildren(form);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
}
$("#sheet").onclose = () => {
  sheet = null;
  $("#sheet").replaceChildren();
};
const applied = (x) =>
  confirm(
    "Did you apply to " + x.company + "?",
    "RayJobPrep marks " + x.name + " as applied today.",
    "Yes, I applied",
    () => during(() => ask("applied", { job: x.key })),
  );
$("#mute").onclick = () =>
  during(async () => {
    const r = await ask("alerts", { to: null });
    if (!r.error && !r.dropped) {
      line.alerts = false;
      await alertsOff().catch(() => {});
    }
    return r;
  });
$("#forget").onclick = () =>
  confirm(
    "Disconnect this phone?",
    "You will need to scan a new code to use it again. To remove it from the list on your computer too, choose Remove there.",
    "Disconnect",
    async () => {
      await forget();
      await alertsOff().catch(() => {});
      unplug();
      saved = state = null;
      picked.clear();
      welcome();
    },
  );
// Phones pause hidden pages, which quietly breaks the connection.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (line?.ready) ask("state");
  else if (!socket && !offered) {
    wait = 1000;
    connect();
  }
});

async function start() {
  offered = codeIn(location.hash);
  eager = location.search === "?check";
  // Keeps the code out of the history and out of shared links.
  if (offered || eager) history.replaceState(null, "", "/");
  try {
    saved = (await load()) ?? null;
  } catch {
    return intro(
      "This browser cannot save the connection",
      "Turn off private browsing, then scan the code again.",
    );
  }
  if (offered) return offer();
  if (!saved) return welcome();
  intro("Connecting to your computer…");
  connect();
}
// A link alone must not connect anything, since anyone can send one.
function offer() {
  status("Not connected");
  const go = el("button", { className: "primary", textContent: "Connect" });
  const stay = el("button", {
    type: "button",
    textContent: saved ? "Keep my current connection" : "Cancel",
  });
  const choose = (next) => () => {
    next();
    offered = null;
    if (!code && !saved) return welcome();
    intro("Connecting to your computer…");
    connect();
  };
  const link = location.origin + "/#" + offered.room + "." + offered.text;
  const copy = el("button", {
    type: "button",
    textContent: "Copy for Home Screen",
  });
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(link);
      copy.textContent = "Copied";
    } catch {
      message("This phone could not copy it. Connect here instead.");
    }
  };
  go.onclick = choose(() => (code = offered));
  stay.onclick = choose(() => {});
  intro(
    "Connect this phone?",
    "Continue only if you just scanned the code on your own computer. If someone sent you this link, choose " +
      stay.textContent +
      ".",
    saved ? "This replaces the computer this phone is connected to now." : "",
    el("div", { className: "buttons" }, stay, go),
    ...(apple() && !installed()
      ? [
          el("h2", { textContent: "Want notifications on this iPhone?" }),
          "They work only from the Home Screen. Do this within 10 minutes, and do not choose Connect here, because a code works once.",
          el(
            "ol",
            {},
            ...[
              "Choose Copy for Home Screen below.",
              "Choose Share in your browser, then Add to Home Screen.",
              "Open RayJobPrep from your Home Screen and paste.",
            ].map((textContent) => el("li", { textContent })),
          ),
          copy,
        ]
      : []),
  );
}
addEventListener("hashchange", () => location.reload());
start();
