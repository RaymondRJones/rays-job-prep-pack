// Lets paired phones reach this app through the relay. The relay's address is
// "phoneRelay" in package.json. Nothing connects until a phone is being added.
const fs = require("node:fs"),
  path = require("node:path");
const { protect, decode, replace } = require("./storage.cjs");

const PAIRING = 10 * 60 * 1000,
  MAX_PHONES = 8;
// Everything a phone may ask for. app/phone.js answers.
const asks = ["state", "find", "stop", "prepare", "submit", "check"];
const text = (v, max) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";

function phones({ dir, relay, emit, awake }) {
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
  const store = () => replace(file, protect(JSON.stringify(kept)));
  const wanted = () => !!relay && (kept.devices.length > 0 || !!pairing);
  const changed = () => emit("phones", state());

  function state() {
    return {
      available: !!relay,
      online,
      pairing: pairing && { link: pairing.link, until: pairing.until },
      devices: kept.devices.map(({ id, name, seen }) => ({
        ...{ id, name, seen },
        connected: [...live.values()].some((x) => x.ok && x.device.id === id),
      })),
    };
  }
  const post = (message) => {
    if (socket?.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify(message));
  };
  function end(from) {
    live.delete(from);
    post({ to: from, end: true });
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
      if (message.from) receive(message.from, message.data);
      else if (message.gone) {
        live.delete(message.gone);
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
      if (!link.ok) welcome(link, message);
      // It may have been removed while this message was on its way.
      if (!kept.devices.includes(link.device)) return end(from);
      if (message?.type === "hello") return send(from, { type: "welcome" });
      const { type, id } = message;
      if (!asks.includes(type) || !/^[\w-]{1,40}$/.test(id))
        throw Error("Not allowed.");
      emit("phoneAsk", { ...message, from, device: link.device.id });
    });
  }
  // The first message is not sealed yet. It says which key to use.
  async function greet(from, link, data) {
    const c = await crypt;
    const nonce = c.encode(c.random());
    const open = async (key) =>
      c.channel(await c.keyFrom(key), data.nonce, nonce, "computer");
    if (data.pair) {
      if (!pairing || Date.now() > pairing.until || data.pair !== pairing.id)
        return refuse(from);
      const mine = await c.newPair();
      const key = await c.deviceKey(mine, data.key, pairing.code, "computer");
      link.pairing = pairing;
      link.device = { id: c.encode(c.random(16)), key: c.encode(key) };
      link.channel = await open(key);
      const { id } = link.device;
      return post({ to: from, data: { nonce, key: mine.raw, device: id } });
    }
    link.device = kept.devices.find((x) => x.id === data.device);
    if (!link.device) return refuse(from);
    link.channel = await open(c.decode(link.device.key, 32));
    post({ to: from, data: { nonce } });
  }
  function refuse(from) {
    post({ to: from, data: { refused: true } });
    end(from);
  }
  // Only a phone that holds the right key gets a sealed message this far.
  function welcome(link, message) {
    link.device.seen = Date.now();
    if (link.pairing) {
      if (link.pairing !== pairing || Date.now() > pairing.until)
        throw Error("That code was already used.");
      link.device.name = text(message?.name, 60) || "Phone";
      kept.devices.push(link.device);
      pairing = null;
      emit("phoneAdded", link.device.name);
    }
    link.ok = true;
    store();
    changed();
  }
  function send(from, message) {
    const link = live.get(from);
    if (!link?.ok) return;
    link.out(async () => {
      const data = await link.channel.seal(message);
      if (live.get(from) === link) post({ to: from, data });
    });
  }

  if (relay) connect();
  return {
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
    unpair() {
      pairing = null;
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
