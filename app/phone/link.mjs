// The encrypted link between a phone and this computer. Both sides load this
// file. The relay in between only ever sees sealed text.
const { subtle } = crypto;
const bytes = (text) => new TextEncoder().encode(text);
export const random = (size = 32) =>
  crypto.getRandomValues(new Uint8Array(size));
export const encode = (data) =>
  btoa(Array.from(new Uint8Array(data), (n) => String.fromCharCode(n)).join(""))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
export function decode(text, size) {
  const data = Uint8Array.from(
    atob(String(text).replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
  if (size && data.length !== size) throw Error("Unexpected length.");
  return data;
}
const hash = async (text) =>
  encode(await subtle.digest("SHA-256", bytes(text)));

// A computer proves it owns a room with the secret the room is named after.
export const roomOf = (secret) => hash("rayjobprep room " + secret);
// Names a pairing code without giving it away.
export const pairOf = (code) => hash("rayjobprep pair " + code);

export const keyFrom = (data) =>
  subtle.importKey("raw", data, "HKDF", false, ["deriveBits", "deriveKey"]);

const curve = { name: "ECDH", namedCurve: "P-256" };
export async function newPair() {
  const pair = await subtle.generateKey(curve, false, ["deriveBits"]);
  const raw = encode(await subtle.exportKey("raw", pair.publicKey));
  return { secret: pair.privateKey, raw };
}
async function agreed(mine, theirs) {
  const other = await subtle.importKey(
    "raw",
    decode(theirs, 65),
    curve,
    false,
    [],
  );
  return subtle.deriveBits({ name: "ECDH", public: other }, mine.secret, 256);
}
// The code from the QR is mixed in, so nobody in between can take part.
export async function deviceKey(mine, theirs, code, side) {
  const both = side === "phone" ? [mine.raw, theirs] : [theirs, mine.raw];
  const derived = await subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: decode(code, 32),
      info: bytes("rayjobprep device " + both.join(" ")),
    },
    await keyFrom(await agreed(mine, theirs)),
    256,
  );
  return new Uint8Array(derived);
}
// A short number both screens show, so a person can tell it is their phone.
export async function numberOf(key) {
  const check = await subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(32),
      info: bytes("rayjobprep number"),
    },
    key,
    32,
  );
  const n = new DataView(check).getUint32(0) % 1000000;
  return String(n).padStart(6, "0").replace(/^.../, "$& ");
}

// Goes up when the messages change. A computer refuses versions it does not
// know, and the phone then asks for an update.
export const VERSION = 1;
// Every connection gets new keys, one for each direction, from the device key
// and a fresh exchange. Someone who gets the device key later still cannot
// read old messages. Messages are numbered, so a repeated, missing or
// reordered one cannot be opened.
export async function channel(key, mine, hello, reply, side) {
  for (const nonce of [hello.nonce, reply.nonce]) decode(nonce, 32);
  const salt = await agreed(mine, side === "phone" ? reply.key : hello.key);
  const about = [VERSION, hello.key, hello.nonce, reply.key, reply.nonce];
  const derive = (to, use) =>
    subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-256",
        salt,
        info: bytes("rayjobprep to " + to + " " + about.join(" ")),
      },
      key,
      { name: "AES-GCM", length: 256 },
      false,
      [use],
    );
  const [out, back] = await Promise.all([
    derive(side === "phone" ? "computer" : "phone", "encrypt"),
    derive(side, "decrypt"),
  ]);
  const counter = () => {
    let n = 0;
    return () => {
      const iv = new Uint8Array(12);
      new DataView(iv.buffer).setUint32(8, ++n);
      return { name: "AES-GCM", iv };
    };
  };
  const sent = counter(),
    received = counter();
  return {
    seal: async (value) =>
      encode(await subtle.encrypt(sent(), out, bytes(JSON.stringify(value)))),
    open: async (text) =>
      JSON.parse(
        new TextDecoder().decode(
          await subtle.decrypt(received(), back, decode(text)),
        ),
      ),
  };
}
// Runs steps one after another, so messages keep their order.
export function inOrder(failed) {
  let last = Promise.resolve();
  return (step) => (last = last.then(step).catch(failed));
}
