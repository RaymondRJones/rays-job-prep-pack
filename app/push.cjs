// Notifications for a phone whose page is closed, with Web Push. This computer
// sends them straight to the service of the phone's browser. Only that phone
// can read them (RFC 8291), and only this computer can send them (RFC 8292).
const crypto = require("node:crypto");

// Where the browsers on phones get their notifications from: Chrome, Safari
// and Firefox. A phone names its own address, so it must not be just any.
const services = [
  "fcm.googleapis.com",
  "push.apple.com",
  "push.services.mozilla.com",
];
const bytes = (text) => Buffer.from(text, "base64url");
const curve = "prime256v1";

const newKey = () =>
  crypto
    .generateKeyPairSync("ec", { namedCurve: curve })
    .privateKey.export({ format: "jwk" });
// What a phone subscribes with, so that nobody else can send to it.
const publicOf = ({ x, y }) =>
  Buffer.concat([Buffer.from([4]), bytes(x), bytes(y)]).toString("base64url");

// What a phone sent, when it can be used, and null otherwise.
function subscription(x, only) {
  const { endpoint, keys } = x ?? {};
  if (typeof endpoint !== "string" || endpoint.length > 2000) return null;
  const url = URL.canParse(endpoint) && new URL(endpoint);
  const known = only
    ? url.origin === only
    : url.protocol === "https:" &&
      !url.port &&
      services.some(
        (s) => url.hostname === s || url.hostname.endsWith("." + s),
      );
  const { p256dh, auth } = keys ?? {};
  return known &&
    typeof p256dh === "string" &&
    typeof auth === "string" &&
    bytes(p256dh).length === 65 &&
    bytes(auth).length === 16
    ? { endpoint, keys: { p256dh, auth } }
    : null;
}

function once() {
  const key = crypto.createECDH(curve);
  key.generateKeys();
  return key;
}
// Every message gets a new key and salt. Only a test chooses them.
function seal(
  text,
  { p256dh, auth },
  salt = crypto.randomBytes(16),
  mine = once(),
) {
  const theirs = bytes(p256dh),
    sender = mine.getPublicKey();
  const derive = (from, salted, info, size) =>
    Buffer.from(crypto.hkdfSync("sha256", from, salted, info, size));
  const shared = derive(
    mine.computeSecret(theirs),
    bytes(auth),
    Buffer.concat([Buffer.from("WebPush: info\0"), theirs, sender]),
    32,
  );
  const cipher = crypto.createCipheriv(
    "aes-128-gcm",
    derive(shared, salt, "Content-Encoding: aes128gcm\0", 16),
    derive(shared, salt, "Content-Encoding: nonce\0", 12),
  );
  // The salt, the size of a record and the key to read it with come first.
  const head = Buffer.concat([salt, Buffer.from([0, 0, 16, 0, 65]), sender]);
  return Buffer.concat([
    head,
    cipher.update(text),
    // Marks the last record.
    cipher.update(Buffer.from([2])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}

function signed(key, endpoint, contact) {
  const part = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
    sub: contact,
  };
  const text = part({ typ: "JWT", alg: "ES256" }) + "." + part(claims);
  const signature = crypto.sign("sha256", Buffer.from(text), {
    key: crypto.createPrivateKey({ key, format: "jwk" }),
    dsaEncoding: "ieee-p1363",
  });
  return `vapid t=${text}.${signature.toString("base64url")}, k=${publicOf(key)}`;
}

// "sent", "gone" when the phone no longer wants them, or "failed".
async function push({ endpoint, keys }, text, key, contact) {
  try {
    const r = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: signed(key, endpoint, contact),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(12 * 60 * 60),
        Urgency: "high",
        // A phone that was off gets only the newest one.
        Topic: "apply",
      },
      body: seal(JSON.stringify({ text }), keys),
    });
    await r.body?.cancel();
    return r.ok ? "sent" : [404, 410].includes(r.status) ? "gone" : "failed";
  } catch {
    return "failed";
  }
}
module.exports = { newKey, publicOf, subscription, seal, push };
