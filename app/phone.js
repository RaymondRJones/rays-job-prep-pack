// Phone access on the computer's side: adding and removing phones, and
// answering what a paired phone asks. phone.cjs keeps the connection.
import { qrcode } from "./vendor/qrcode.js";

export function createPhone(ui) {
  const { esc, btn, hub } = ui;
  let now = { available: false, online: false, pairing: null, devices: [] };
  let told = "",
    soon;

  // Dark on light with a wide edge, which every camera can read.
  function qr(text) {
    const code = qrcode(0, "M");
    code.addData(text);
    code.make();
    const n = code.getModuleCount();
    let path = "";
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if (code.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`;
    return `<svg class="qr" role="img" aria-label="QR code for your phone" viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path fill="#000" d="${path}"/></svg>`;
  }
  function device(x) {
    const seen = new Date(x.seen).toLocaleString("en-US", {
      ...{ month: "short", day: "numeric" },
      ...{ hour: "numeric", minute: "2-digit" },
    });
    return `<section class="setting"><div><h3>${esc(x.name)}</h3><p>${x.connected ? "Connected now" : "Last used " + esc(seen)}${x.alerts && allowed() ? " · Gets notifications" : ""}</p></div>${btn("phoneRemove:" + x.id, "Remove", "", "danger")}</section>`;
  }
  function body() {
    const { pairing, devices, online } = now;
    const waiting = pairing && pairing.until > Date.now();
    if (waiting && pairing.asking)
      return `<h3>Is this your phone?</h3><p>“${esc(pairing.asking.name)}” wants to connect. It will see your job matches and can change your saved jobs. Connect it only if it shows this number:</p><p class="number">${esc(pairing.asking.number)}</p><div class="quick">${btn("phoneApprove", "The number matches", "check", "primary")}${btn("phoneCancel", "Not my phone")}</div>`;
    return (
      `<p>Find jobs on your phone and pick the ones you like. They wait here, ready to open in Chrome.</p>` +
      (waiting
        ? `<div class="pair">${qr(pairing.link)}<div><h3>Scan this with your phone’s camera</h3><p>It opens a page in your browser. You then confirm here that it is your phone. The code works once, for 10 minutes, while this window is open.</p><p role="status">${online ? "Waiting for your phone…" : "Connecting…"}</p>${btn("phoneCopy", "Copy link instead", "copy")}${btn("phoneCancel", "Cancel", "", "link")}</div></div>`
        : `<div class="quick">${btn("phoneAdd", devices.length ? "Add another phone" : "Add a phone", "smartphone", "primary")}</div>`) +
      (devices.length
        ? `<section class="setting"><div><h3>Apply from my phone</h3><p>Your phone can start applications and shows every answer. This computer fills them in, and sends one only after you choose <b>Submit application</b> on the phone. Your phone then sees what is on the forms, such as your name, address and pay. Anyone who can unlock it could apply as you. Turn on notifications on the phone to hear when an application needs you.</p></div><label class="check"><input type="checkbox" id="phone-apply" ${allowed() ? "checked" : ""}>On</label></section>`
        : "") +
      devices.map(device).join("") +
      (devices.length && !online && !waiting
        ? '<div class="notice warn">Not connected right now. Check your internet connection. RayJobPrep keeps trying.</div>'
        : "") +
      `<p class="hint">RayJobPrep has to stay open. While a phone is added, it keeps this computer from going to sleep by itself. Messages pass through RayJobPrep’s relay, encrypted between your phone and this computer.</p>`
    );
  }
  const allowed = () => ui.prefs().phoneApply === true;
  const shown = () => ui.dialog.open && ui.dialog.querySelector("#phone");
  function open() {
    ui.modal("Phone access", `<div id="phone">${body()}</div>`);
  }
  function draw() {
    if (shown()) shown().innerHTML = body();
  }

  // One message has a size limit, so a very long list loses its end.
  function current() {
    const state = hub.state(allowed());
    const size = () => new TextEncoder().encode(JSON.stringify(state)).length;
    while (state.jobs?.length && size() > 120000)
      state.jobs.length = Math.floor(state.jobs.length / 2);
    while (state.picks?.length && size() > 120000)
      state.picks.length = Math.floor(state.picks.length / 2);
    return { type: "state", state };
  }
  // Called after every change on the Apply page, so wait for it to settle.
  function changed() {
    if (soon || !now.devices.some((x) => x.connected)) return;
    soon = setTimeout(() => {
      soon = null;
      const next = current(),
        text = JSON.stringify(next);
      if (text === told) return;
      told = text;
      api.phoneSend(null, next);
    }, 150);
  }
  const name = (id) =>
    now.devices.find((x) => x.id === id)?.name ?? "your phone";
  const text = (v, max) =>
    typeof v === "string" ? v.trim().slice(0, max) : "";
  const look = (m) => text(m.look, 40);
  // These need "Apply from my phone". The rest never sends anything.
  const applies = {
    apply: (m) => hub.apply(keys(m)),
    review: (m) => hub.assist.review(look(m)),
    answer: (m) => hub.assist.answer(look(m), m.values),
    submit: (m) => hub.assist.submit(look(m), m.values, name(m.device)),
    skip: (m) => hub.assist.skip(text(m.run, 40)),
    again: (m) => hub.assist.again(text(m.run, 40)),
    resume: () => hub.assist.resume(),
  };
  const keys = (m) => [
    ...new Set(Array.isArray(m.keys) ? m.keys.slice(0, 60) : []),
  ];
  const answers = {
    state: () => ({}),
    find: (m) => hub.find(text(m.request, 300)),
    stop: () => (hub.stop(), {}),
    pick: (m) => hub.pick(keys(m), name(m.device)),
    unpick: (m) => hub.unpick(text(m.job, 40)),
    applied: (m) => hub.applied(text(m.job, 40), name(m.device)),
  };
  async function answer(m) {
    let reply;
    try {
      reply = !applies[m.type]
        ? await answers[m.type](m)
        : allowed()
          ? await applies[m.type](m)
          : { error: "Turn on Apply from my phone on your computer first." };
    } catch {
      reply = { error: "Something went wrong on your computer." };
    }
    api.phoneSend(m.from, { re: m.id, ...reply });
    api.phoneSend(m.from, current());
  }

  return {
    changed,
    // A phone that may not apply cannot do anything about it.
    alert: (text) => allowed() && api.phoneAlert(text),
    button: () =>
      now.available ? btn("phone", "Use from your phone", "smartphone") : "",
    setting: (row) =>
      now.available
        ? row(
            "Phone access",
            now.devices.length
              ? `${now.devices.length === 1 ? "One phone" : now.devices.length + " phones"} can ${allowed() ? "find jobs and apply" : "find and pick jobs"} through this computer.`
              : "Find and pick jobs from your phone. Off until you add one.",
            btn(
              "phone",
              now.devices.length ? "Manage" : "Set up",
              "smartphone",
            ),
          )
        : "",
    actions: {
      phone: open,
      async phoneAdd() {
        const r = await api.phonePair();
        if (r.error) return ui.problem(r.error);
        now = r;
        draw();
      },
      phoneCancel: () => api.phoneUnpair(),
      async phoneApprove() {
        const number = now.pairing?.asking?.number;
        if (!(await api.phoneApprove(number)))
          ui.problem("That phone is no longer waiting. Scan the code again.");
      },
      phoneRemove(id) {
        // A phone added later does not get this without being asked about.
        if (now.devices.every((x) => x.id === id) && allowed()) {
          ui.prefs().phoneApply = false;
          ui.save();
        }
        return api.phoneRemove(id);
      },
      async phoneCopy() {
        await navigator.clipboard.writeText(now.pairing.link);
        ui.notify("Link copied. Open it on your phone only.");
      },
    },
    async start() {
      api.onPhone("phones", (next) => {
        now = next;
        draw();
      });
      api.onPhone("phoneAsk", answer);
      document.addEventListener("change", (e) => {
        if (e.target.id !== "phone-apply") return;
        ui.prefs().phoneApply = e.target.checked;
        ui.save();
        changed();
      });
      // A code nobody is looking at should not keep working.
      ui.dialog.addEventListener("close", () => {
        if (!ui.dialog.open && now.pairing) api.phoneUnpair();
      });
      now = await api.phones();
      if (now.available && ui.page() === "Apply") ui.render();
      // The code disappears when it stops working.
      setInterval(() => {
        if (now.pairing && now.pairing.until < Date.now()) api.phoneUnpair();
      }, 5000);
    },
  };
}
