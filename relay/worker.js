// Passes sealed messages between a phone and the computer it belongs to, and
// serves the phone page. It keeps nothing and cannot read what it passes on.
import { DurableObject } from "cloudflare:workers";

const MAX_MESSAGE = 256 * 1024,
  MAX_SOCKETS = 16;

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
    if (env.CONNECTS && !(await env.CONNECTS.limit({ key: ip })).success)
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
  async fetch(request) {
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS)
      return new Response("Room is full", { status: 429 });
    const url = new URL(request.url);
    const phone = url.searchParams.get("as") === "phone";
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      role: phone ? "phone" : "unproven",
      room: url.pathname.slice("/room/".length),
      id: crypto.randomUUID(),
    });
    if (phone) this.send(server, { online: this.all("computer").length > 0 });
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, text) {
    const { role, room, id } = ws.deserializeAttachment();
    let message;
    try {
      if (typeof text !== "string" || text.length > MAX_MESSAGE) throw Error();
      message = JSON.parse(text);
    } catch {
      return this.end(ws, 1008, "Invalid message");
    }
    if (role === "phone")
      return this.tell("computer", { from: id, data: message?.data });
    if (role === "unproven") {
      if ((await roomOf(message?.secret)) !== room)
        return this.end(ws, 1008, "Wrong secret");
      // A computer that lost its connection may still look connected.
      for (const old of this.all("computer")) this.end(old, 4001, "Replaced");
      ws.serializeAttachment({ role: "computer", room, id });
      this.send(ws, { ready: true });
      return this.tell("phone", { online: true });
    }
    if (role !== "computer") return;
    const phone = this.all("phone").find(
      (x) => x.deserializeAttachment().id === message?.to,
    );
    if (!phone) return;
    if (message.end) this.end(phone, 4000, "Closed by the computer");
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
