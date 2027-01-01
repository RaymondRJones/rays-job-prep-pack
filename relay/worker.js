// Passes sealed messages between a phone and the computer it belongs to, and
// serves the phone page. It keeps nothing and cannot read what it passes on.
import { DurableObject } from "cloudflare:workers";

const MAX_MESSAGE = 256 * 1024,
  MAX_SOCKETS = 24,
  // Messages in ten seconds. Normal use is far below this.
  BUDGET = { phone: 100, unproven: 5, computer: 2000 },
  // Messages in total from a phone the computer has not accepted.
  HELLOS = 6;

// One household often shares an IPv6 range, and one person can have all of it.
function network(ip) {
  if (!ip.includes(":")) return ip;
  const [start, end] = ip.split("::").map((x) => x.split(":").filter(Boolean));
  const zeros = end ? Array(8 - start.length - end.length).fill("0") : [];
  return [...start, ...zeros, ...(end ?? [])].slice(0, 4).join(":");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/room/")) return env.ASSETS.fetch(request);
    const room = url.pathname.match(/^\/room\/([\w-]{43})$/)?.[1];
    if (!room) return new Response("Not found", { status: 404 });
    if (request.headers.get("Upgrade") !== "websocket")
      return new Response("Expected a WebSocket", { status: 426 });
    // Browsers always say which site they are on. The desktop app has none.
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin)
      return new Response("Wrong site", { status: 403 });
    const ip = request.headers.get("CF-Connecting-IP") ?? "";
    if (
      env.CONNECTS &&
      !(await env.CONNECTS.limit({ key: network(ip) })).success
    )
      return new Response("Too many connections", { status: 429 });
    return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(request);
  },
};

// The same name the app works out in app/phone/link.mjs.
async function roomOf(secret) {
  const text = new TextEncoder().encode("rayjobprep room " + secret);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", text));
  return btoa(String.fromCharCode(...hash))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

// One room for each computer. It sleeps between messages, so what it needs to
// know about a connection is attached to that connection.
export class Room extends DurableObject {
  // Starting over after a sleep is fine, since a flood keeps it awake.
  counts = new WeakMap();
  constructor(ctx, env) {
    super(ctx, env);
    // Answers keep-alive checks without waking up.
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
  }
  all(role) {
    return this.ctx
      .getWebSockets()
      .filter((ws) => ws.deserializeAttachment()?.role === role);
  }
  tell(role, message) {
    for (const ws of this.all(role)) this.send(ws, message);
  }
  send(ws, message) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // It closed in the meantime.
    }
  }
  // Strangers make way, so they can never keep the computer or a phone it
  // accepted out of the room.
  full() {
    const open = this.ctx
      .getWebSockets()
      .map((ws) => ({ ws, ...ws.deserializeAttachment() }))
      .filter((x) => x.role !== "gone");
    if (open.length < MAX_SOCKETS) return false;
    const [oldest] = open
      .filter((x) => x.role === "unproven" || (x.role === "phone" && !x.ok))
      .sort((a, b) => a.at - b.at);
    if (oldest) this.end(oldest.ws, 4002, "Room is full");
    return !oldest;
  }
  spent(ws, role) {
    const now = Date.now();
    let count = this.counts.get(ws);
    if (!count || now - count.from > 10000) count = { from: now, n: 0 };
    count.n++;
    this.counts.set(ws, count);
    return count.n > BUDGET[role];
  }
  async fetch(request) {
    if (this.full()) return new Response("Room is full", { status: 429 });
    const url = new URL(request.url);
    const phone = url.searchParams.get("as") === "phone";
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      role: phone ? "phone" : "unproven",
      room: url.pathname.slice("/room/".length),
      id: crypto.randomUUID(),
      at: Date.now(),
    });
    if (phone) this.send(server, { online: this.all("computer").length > 0 });
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, text) {
    const about = ws.deserializeAttachment();
    const { role, room, id } = about;
    if (role === "gone") return;
    if (this.spent(ws, role)) return this.end(ws, 1008, "Too many messages");
    let message;
    try {
      if (typeof text !== "string" || text.length > MAX_MESSAGE) throw Error();
      message = JSON.parse(text);
    } catch {
      return this.end(ws, 1008, "Invalid message");
    }
    if (role === "phone" && !about.ok) {
      about.said = (about.said ?? 0) + 1;
      if (about.said > HELLOS) return this.end(ws, 1008, "Not accepted");
      ws.serializeAttachment(about);
    }
    if (role === "phone")
      return this.tell("computer", { from: id, data: message?.data });
    if (role === "unproven") {
      if ((await roomOf(message?.secret)) !== room)
        return this.end(ws, 1008, "Wrong secret");
      // A computer that lost its connection may still look connected.
      for (const old of this.all("computer")) this.end(old, 4001, "Replaced");
      ws.serializeAttachment({ role: "computer", room, id });
      // Phones say hello to it again, and it decides again which it accepts.
      for (const phone of this.all("phone"))
        phone.serializeAttachment({
          ...phone.deserializeAttachment(),
          ok: false,
          said: 0,
        });
      this.send(ws, { ready: true });
      return this.tell("phone", { online: true });
    }
    if (role !== "computer") return;
    const phone = this.all("phone").find(
      (x) => x.deserializeAttachment().id === message?.to,
    );
    if (!phone) return;
    if (message.ok)
      phone.serializeAttachment({ ...phone.deserializeAttachment(), ok: true });
    else if (message.end) this.end(phone, 4000, "Closed by the computer");
    else this.send(phone, { data: message.data });
  }
  end(ws, code, reason) {
    this.left(ws);
    ws.close(code, reason);
  }
  left(ws) {
    const was = ws.deserializeAttachment();
    ws.serializeAttachment({ ...was, role: "gone" });
    if (was.role === "phone") this.tell("computer", { gone: was.id });
    if (was.role === "computer" && !this.all("computer").length)
      this.tell("phone", { online: false });
  }
  webSocketClose(ws) {
    this.left(ws);
  }
  webSocketError(ws) {
    this.left(ws);
  }
}
