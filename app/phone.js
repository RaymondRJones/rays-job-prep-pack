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
    return `<section class="setting"><div><h3>${esc(x.name)}</h3><p>${x.connected ? "Connected now" : "Last used " + esc(seen)}</p></div>${btn("phoneRemove:" + x.id, "Remove", "", "danger")}</section>`;
  }
  function body() {
    const { pairing, devices, online } = now;
    const waiting = pairing && pairing.until > Date.now();
    return (
      `<p>Find jobs and approve Autopilot applications from your phone while this computer does the work. Nothing is submitted until you confirm it on the phone.</p>` +
      (waiting
        ? `<div class="pair">${qr(pairing.link)}<div><h3>Scan this with your phone’s camera</h3><p>It opens a page in your browser. The code works once, for 10 minutes. Anyone who scans it can apply to jobs as you, so don’t share it.</p><p role="status">${online ? "Waiting for your phone…" : "Connecting…"}</p>${btn("phoneCopy", "Copy link instead", "copy")}${btn("phoneCancel", "Cancel", "", "link")}</div></div>`
        : `<div class="quick">${btn("phoneAdd", devices.length ? "Add another phone" : "Add a phone", "smartphone", "primary")}</div>`) +
      devices.map(device).join("") +
      (devices.length && !online && !waiting
        ? '<div class="notice warn">Not connected right now. Check your internet connection. RayJobPrep keeps trying.</div>'
        : "") +
      `<p class="hint">RayJobPrep has to stay open. While a phone is added, it keeps this computer from going to sleep by itself. Messages pass through RayJobPrep’s relay, encrypted so that it cannot read them.</p>`
    );
  }
  const shown = () => ui.dialog.open && ui.dialog.querySelector("#phone");
  function open() {
    ui.modal("Phone access", `<div id="phone">${body()}</div>`);
  }
  function draw() {
    if (shown()) shown().innerHTML = body();
  }

  const current = () => ({ type: "state", state: hub.state() });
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
  const answers = {
    state: () => ({}),
    find: (m) => hub.find(text(m.request, 300)),
    stop: () => (hub.stop(), {}),
    prepare: (m) =>
      hub.prepare(
        [...new Set(Array.isArray(m.keys) ? m.keys.slice(0, 20) : [])],
        m.device,
      ),
    submit: (m) =>
      hub.submit(
        text(m.offer, 40),
        text(m.resume, 200),
        m.device,
        name(m.device),
      ),
    check: (m) => hub.check(text(m.job, 40)),
  };
  async function answer(m) {
    let reply;
    try {
      reply = await answers[m.type](m);
    } catch {
      reply = { error: "Something went wrong on your computer." };
    }
    api.phoneSend(m.from, { re: m.id, ...reply });
    api.phoneSend(m.from, current());
  }

  return {
    changed,
    button: () =>
      now.available ? btn("phone", "Use from your phone", "smartphone") : "",
    setting: (row) =>
      now.available
        ? row(
            "Phone access",
            now.devices.length
              ? `${now.devices.length === 1 ? "One phone" : now.devices.length + " phones"} can find jobs and apply through this computer.`
              : "Find jobs and approve applications from your phone. Off until you add one.",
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
      phoneRemove: (id) => api.phoneRemove(id),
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
      api.onPhone("phoneAdded", (added) => ui.notify(added + " was added"));
      now = await api.phones();
      if (now.available && ui.page() === "Apply") ui.render();
      // The code disappears when it stops working.
      setInterval(() => {
        if (now.pairing && now.pairing.until < Date.now()) api.phoneUnpair();
      }, 5000);
    },
  };
}
