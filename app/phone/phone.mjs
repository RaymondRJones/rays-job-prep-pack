// The page a paired phone opens. It shows what the computer sends and asks it
// to do things. Everything from the computer is placed as text, never markup.
import {
  channel,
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
  working = false;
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
    wait = 1000;
    status("Connected", true);
    message("");
    ask("state");
  } else if (reply.type === "state") {
    state = reply.state;
    draw();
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
  const button = $("footer button");
  button.textContent = "Review " + plural(count, "application");
  button.disabled = working || !line?.ready || !!state?.busy;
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
  const auto = state.jobs.filter((x) => x.auto),
    rest = state.jobs.filter((x) => !x.auto);
  for (const key of picked)
    if (!auto.some((x) => x.key === key)) picked.delete(key);
  for (const button of document.querySelectorAll("#search button"))
    button.disabled = !on || working || !!state.busy;
  $("#busy").hidden = !state.busy;
  const stop = el("button", { type: "button", textContent: "Stop" });
  stop.onclick = () => ask("stop");
  $("#busy").replaceChildren(
    el("span", { textContent: state.busy }),
    on && state.canStop ? stop : "",
  );
  const connected = state.link === "connected";
  const going = state.going.map((x) => {
    const check = el("button", { type: "button", textContent: "Check" });
    check.disabled = !on || !!state.busy;
    check.onclick = async () => {
      const r = await ask("check", { job: x.id });
      if (r.error) message(r.error);
    };
    return el(
      "div",
      { className: "job" },
      card(x, x.text),
      x.canCheck ? check : "",
    );
  });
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
      list("In progress", going),
      list(
        "Ready to apply",
        auto.map(pick),
        "Simplify Autopilot can submit these after you confirm.",
      ),
      !state.jobs.length && connected && !state.busy
        ? el("p", { textContent: "No jobs waiting. Search for some above." })
        : "",
      list(
        "Needs your computer",
        rest.map((x) =>
          el("div", { className: "job" }, card(x, x.place, x.why), posting(x)),
        ),
        "You approve these forms in Chrome on your computer.",
      ),
      list(
        "Recently applied",
        state.applied.map((x) =>
          el("div", { className: "job" }, card(x, x.date)),
        ),
      ),
    ].filter(Boolean),
  );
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
$("footer button").onclick = async () => {
  const r = await during(() => ask("prepare", { keys: [...picked] }));
  if (r.offer) confirm(r);
};
function confirm(r) {
  const dialog = $("dialog");
  dialog.oncancel = null;
  const one = r.jobs.length === 1;
  const resume = el("select", { id: "resume" });
  const main = r.resumes.find((x) => x.main) ?? r.resumes[0];
  for (const x of r.resumes)
    resume.append(new Option(x.name, x.id, x === main, x === main));
  const send = el("button", {
    className: "primary",
    textContent: "Submit " + plural(r.jobs.length, "application"),
  });
  const cancel = el("button", { type: "button", textContent: "Cancel" });
  cancel.onclick = () => dialog.close();
  const form = el(
    "form",
    {},
    el("h2", {
      id: "title",
      textContent: "Apply to " + plural(r.jobs.length, "job") + "?",
    }),
    el(
      "ul",
      {},
      ...r.jobs.map((x) =>
        el("li", {}, el("b", { textContent: x.name }), " at " + x.company),
      ),
    ),
    el("p", {
      className: "warn",
      textContent: `Simplify Autopilot sends ${one ? "this" : "each"} application without a final review, and it can’t be undone.`,
    }),
    el("label", { htmlFor: "resume", textContent: "Resume in Simplify" }),
    resume,
    el("p", {
      textContent:
        r.credits === null
          ? "Uses one Autopilot credit for each successful application."
          : `Uses up to ${r.jobs.length} of your ${plural(r.credits, "credit")}.`,
    }),
    r.settings &&
      el(
        "details",
        {},
        el("summary", { textContent: "Your Autopilot settings" }),
        el("pre", { textContent: r.settings }),
      ),
    el("div", { className: "buttons" }, cancel, send),
  );
  form.onsubmit = async (e) => {
    e.preventDefault();
    // It is on its way from here on, so closing must not look like stopping.
    send.disabled = cancel.disabled = true;
    send.textContent = "Sending…";
    dialog.oncancel = (e) => e.preventDefault();
    const answer = await ask("submit", {
      offer: r.offer,
      resume: resume.value,
    });
    dialog.close();
    if (answer.sent) {
      picked.clear();
      message("");
      draw();
    } else if (answer.dropped)
      message(
        "The connection dropped while sending. These may have been submitted, so check In progress before you try again.",
      );
    else message(answer.error);
  };
  dialog.replaceChildren(form);
  dialog.showModal();
}
$("#forget").onclick = () => {
  const dialog = $("dialog");
  const cancel = el("button", { type: "button", textContent: "Cancel" });
  cancel.onclick = () => dialog.close();
  const form = el(
    "form",
    {},
    el("h2", { id: "title", textContent: "Disconnect this phone?" }),
    el("p", {
      textContent:
        "You will need to scan a new code to use it again. To remove it from the list on your computer too, choose Remove there.",
    }),
    el(
      "div",
      { className: "buttons" },
      cancel,
      el("button", { className: "primary", textContent: "Disconnect" }),
    ),
  );
  form.onsubmit = async (e) => {
    e.preventDefault();
    dialog.close();
    await forget();
    unplug();
    saved = state = null;
    picked.clear();
    welcome();
  };
  dialog.replaceChildren(form);
  dialog.showModal();
};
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
  const found = location.hash.match(/^#([\w-]{43})\.([\w-]{43})$/);
  if (found) {
    offered = { room: found[1], text: found[2] };
    // Keeps the code out of the history and out of shared links.
    history.replaceState(null, "", "/");
  }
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
  go.onclick = choose(() => (code = offered));
  stay.onclick = choose(() => {});
  intro(
    "Connect this phone?",
    "Continue only if you just scanned the code on your own computer. If someone sent you this link, choose " +
      stay.textContent +
      ".",
    saved ? "This replaces the computer this phone is connected to now." : "",
    el("div", { className: "buttons" }, stay, go),
  );
}
addEventListener("hashchange", () => location.reload());
start();
