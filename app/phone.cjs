// Lets paired phones reach this app through the relay. The relay's address is
// "phoneRelay" in package.json. Nothing connects until a phone is being added.
const fs = require("node:fs"),
  path = require("node:path");
const { protect, decode, replace } = require("./storage.cjs");
const { newKey, publicOf, subscription, push } = require("./push.cjs");

const PAIRING = 10 * 60 * 1000,
  MAX_PHONES = 8,
  // A phone nobody used for this long has to be added again.
  UNUSED = 60 * 24 * 60 * 60 * 1000;
// Everything a phone may ask for. app/phone.js answers.
const asks = [
  ...["state", "find", "stop", "pick", "unpick", "applied", "alerts"],
  // Only after "Apply from my phone" was turned on here.
  ...["apply", "review", "answer", "submit", "skip", "again", "resume"],
];
const text = (v, max) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

// "here" tells whether someone is looking at the app on this computer, and
// "pushOnly" is the one place a test sends notifications to.
function phones({ dir, relay, emit, awake, here, pushOnly }) {
  const file = path.join(dir, "phones.rjp");
  const crypt = import("./phone/link.mjs");
  const live = new Map();
  let socket = null,
    online = false,
    pairing = null,
    wait = 1000,
    retry,
    beat;
  let kept = { secret: "", devices: [] };
  try {
    if (fs.existsSync(file)) kept = decode(fs.readFileSync(file));
  } catch {
    // Unreadable keys cannot be recovered. Phones have to be added again.
  }
  const current = (x) => Date.now() - x.seen < UNUSED;
  kept.devices = kept.devices.filter(current);
  const store = () => replace(file, protect(JSON.stringify(kept)));
  const wanted = () => !!relay && (kept.devices.length > 0 || !!pairing);
  const changed = () => emit("phones", state());

  function state() {
    return {
      available: !!relay,
      online,
      pairing: pairing && {
        link: pairing.link,
        until: pairing.until,
        // A phone that has the code and waits for a yes.
        asking: pairing.claim && {
          name: pairing.claim.device.name,
          number: pairing.claim.number,
        },
      },
      devices: kept.devices.map(({ id, name, seen, alerts }) => ({
        ...{ id, name, seen, alerts: !!alerts },
        connected: [...live.values()].some((x) => x.ok && x.device.id === id),
      })),
    };
  }
  const post = (message) => {
    if (socket?.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify(message));
  };
  function end(from) {
    gone(from);
    post({ to: from, end: true });
  }
  function gone(from) {
    const link = live.get(from);
    live.delete(from);
    if (link && pairing?.claim === link) {
      pairing.claim = null;
      changed();
    }
  }
  async function connect() {
    clearTimeout(retry);
    if (!wanted() || socket) return;
    const { secret } = kept;
    const room = await (await crypt).roomOf(secret);
    if (!wanted() || socket || secret !== kept.secret) return;
    const url = new URL("/room/" + room, relay);
    url.protocol = url.protocol.replace("http", "ws");
    const ws = (socket = new WebSocket(url));
    let heard = Date.now();
    const lost = () => {
      if (ws !== socket) return;
      drop();
      retry = setTimeout(connect, wait);
      wait = Math.min(wait * 2, 60000);
      changed();
    };
    ws.onclose = ws.onerror = lost;
    ws.onopen = () => ws.send(JSON.stringify({ secret }));
    ws.onmessage = ({ data }) => {
      heard = Date.now();
      if (data === "pong" || ws !== socket) return;
      let message;
      try {
        message = JSON.parse(data);
      } catch {
        return;
      }
      if (!message || typeof message !== "object") return;
      if (message.from) receive(message.from, message.data);
      else if (message.gone) {
        gone(message.gone);
        changed();
      } else if (message.ready) {
        online = true;
        wait = 1000;
        clearInterval(beat);
        // Keeps the connection open, and notices when it no longer is.
        beat = setInterval(() => {
          if (Date.now() - heard > 200000) lost();
          else ws.send("ping");
        }, 90000);
        awake(true);
        changed();
      }
    };
  }
  function drop() {
    const ws = socket;
    socket = null;
    online = false;
    live.clear();
    if (pairing) pairing.claim = null;
    clearInterval(beat);
    clearTimeout(retry);
    awake(false);
    ws?.close();
  }
  function settle() {
    if (wanted()) connect();
    else drop();
    changed();
  }

  async function receive(from, data) {
    const { inOrder } = await crypt;
    if (!live.has(from)) {
      const failed = () => end(from);
      live.set(from, { in: inOrder(failed), out: inOrder(failed) });
    }
    const link = live.get(from);
    link.in(async () => {
      if (live.get(from) !== link) return;
      if (!link.channel) return greet(from, link, data);
      const message = await link.channel.open(data);
      if (!link.ok && link.pairing) return claim(from, link, message);
      if (!link.ok) welcome(from, link);
      // It may have been removed while this message was on its way.
      if (!kept.devices.includes(link.device)) return end(from);
      if (message?.type === "hello") return;
      const { type, id } = message;
      if (!asks.includes(type) || !/^[\w-]{1,40}$/.test(id))
        throw Error("Not allowed.");
      // Not awaited, since a slow service must not hold up what comes next.
      if (type === "alerts") return void alerts(from, link.device, message);
      emit("phoneAsk", { ...message, from, device: link.device.id });
    });
  }
  // The first message is not sealed yet. It says which key to use.
  async function greet(from, link, data) {
    const c = await crypt;
    if (data.v !== c.VERSION) return refuse(from, "version");
    const mine = await c.newPair();
    const reply = { nonce: c.encode(c.random()), key: mine.raw };
    const open = async (key) =>
      c.channel(await c.keyFrom(key), mine, data, reply, "computer");
    if (data.pair) {
      if (
        !pairing ||
        pairing.claim ||
        Date.now() > pairing.until ||
        data.pair !== pairing.id
      )
        return refuse(from);
      const key = await c.deviceKey(mine, data.key, pairing.code, "computer");
      link.pairing = pairing;
      link.number = await c.numberOf(await c.keyFrom(key));
      link.device = { id: c.encode(c.random(16)), key: c.encode(key) };
      link.channel = await open(key);
      reply.device = link.device.id;
    } else {
      link.device = kept.devices.find((x) => x.id === data.device);
      if (!link.device || !current(link.device)) return refuse(from);
      link.channel = await open(c.decode(link.device.key, 32));
    }
    post({ to: from, data: reply });
  }
  function refuse(from, why = true) {
    post({ to: from, data: { refused: why } });
    end(from);
  }
  // Only a phone that read the code gets a sealed message this far. The
  // person at the computer still has to say that it is theirs.
  function claim(from, link, message) {
    if (link.pairing !== pairing || pairing.claim || Date.now() > pairing.until)
      throw Error("That code was already used.");
    link.device.name = text(message?.name, 60) || "Phone";
    link.from = from;
    pairing.claim = link;
    // It had the code, so strangers must not push it out while it waits.
    post({ to: from, ok: true });
    changed();
  }
  function welcome(from, link) {
    link.device.seen = Date.now();
    link.ok = true;
    // Kept, since phones that turned notifications on are tied to this key.
    kept.push ??= newKey();
    store();
    // Lets the relay keep this connection when strangers crowd the room.
    post({ to: from, ok: true });
    // Two open pages for each phone are enough. Close the older ones.
    const same = [...live].filter(([, x]) => x.ok && x.device === link.device);
    for (const [old] of same.slice(0, -2)) refuse(old, "elsewhere");
    send(from, {
      type: "welcome",
      push: publicOf(kept.push),
      alerts: !!link.device.alerts,
    });
    changed();
  }
  async function notify(device, to, text) {
    const result = await push(to, text, kept.push, relay);
    // Turned off in the phone's settings, or its browser was removed.
    if (result === "gone" && device.alerts === to) {
      delete device.alerts;
      store();
      changed();
    }
    return result === "sent";
  }
  // Turns notifications on with the phone's address for them, or off. The
  // first one is sent right away, so the person sees that it works.
  async function alerts(from, device, { id, to }) {
    const address = to ? subscription(to, pushOnly) : null;
    let error = "";
    if (to && !address)
      error = "This phone’s browser cannot get notifications from RayJobPrep.";
    else if (
      to &&
      !(await notify(
        device,
        address,
        "Notifications are on. You hear from RayJobPrep when an application needs you.",
      ))
    )
      error = "Your computer could not send a notification. Try again.";
    else if (address) device.alerts = address;
    else delete device.alerts;
    store();
    changed();
    send(from, { re: id, error, alerts: !!address && !error });
  }
  function send(from, message) {
    const link = live.get(from);
    if (!link?.ok) return;
    link.out(async () => {
      const data = await link.channel.seal(message);
      // The relay would close this computer's connection for a longer one.
      if (data.length > 200000) throw Error("Too long.");
      if (live.get(from) === link) post({ to: from, data });
    });
  }

  let started = false;
  return {
    // The page asks for this first, once it is ready to answer phones.
    start() {
      if (!started) connect();
      started = true;
      return state();
    },
    state,
    async pair() {
      if (!relay) throw Error("Phone access is not available in this version.");
      if (kept.devices.length >= MAX_PHONES)
        throw Error("Remove a phone before you add another.");
      const c = await crypt;
      if (!kept.secret) {
        kept.secret = c.encode(c.random());
        store();
      }
      const code = c.encode(c.random());
      const room = await c.roomOf(kept.secret);
      // What follows # stays in the phone's browser. Servers never see it.
      const link = new URL("/#" + room + "." + code, relay).href;
      const until = Date.now() + PAIRING;
      pairing = { code, id: await c.pairOf(code), link, until };
      settle();
      return state();
    },
    // The answer to "is this your phone?", with the number that was shown.
    approve(number) {
      const link = pairing?.claim;
      if (!link || link.number !== number || Date.now() > pairing.until)
        return false;
      kept.devices.push(link.device);
      pairing = null;
      welcome(link.from, link);
      return true;
    },
    unpair() {
      const link = pairing?.claim;
      pairing = null;
      if (link) refuse(link.from);
      settle();
    },
    remove(id) {
      kept.devices = kept.devices.filter((x) => x.id !== id);
      for (const [from, link] of live) if (link.device?.id === id) end(from);
      // Start over in a new room, which removed phones know nothing about.
      if (!kept.devices.length) {
        kept.secret = "";
        pairing = null;
      }
      store();
      settle();
    },
    // Something needs the person. Not when they are at this computer anyway.
    alert(text) {
      if (typeof text !== "string" || here()) return;
      for (const device of kept.devices)
        if (device.alerts) notify(device, device.alerts, text.slice(0, 200));
    },
    // To one phone, or to all of them.
    send(from, message) {
      for (const to of from ? [from] : live.keys()) send(to, message);
    },
    // After sleep the old connection is usually dead without saying so.
    wake() {
      if (!socket) return;
      drop();
      wait = 1000;
      settle();
    },
    close: drop,
  };
}
module.exports = { phones };
