// Asks GitHub which releases exist. It only reports a version number, and never
// downloads, opens or runs anything. The page decides whether to ask.
const releases =
  "https://api.github.com/repos/RaymondRJones/rays-job-prep-pack/releases?per_page=20";
const limit = 1024 * 1024;
const daily = 24 * 60 * 60 * 1000;

const number = "(0|[1-9]\\d{0,5})";
const format = new RegExp(
  `^v?${number}\\.${number}\\.${number}(?:-([0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*))?$`,
);
// Returns null for anything that is not a plain version, such as "v1.2" or a link.
function parse(text) {
  if (typeof text !== "string" || text.length > 40) return null;
  const match = format.exec(text);
  if (!match) return null;
  const pre = match[4]?.split(".") ?? [];
  if (pre.some((part) => /^(0\d+|\d{7,})$/.test(part))) return null;
  return { main: match.slice(1, 4).map(Number), pre };
}
// Above zero when a is newer. Follows semver, so alpha.10 is newer than alpha.9
// and a finished version is newer than its own alphas.
function compare(a, b) {
  for (let i = 0; i < 3; i++)
    if (a.main[i] !== b.main[i]) return a.main[i] - b.main[i];
  if (!a.pre.length || !b.pre.length) return b.pre.length - a.pre.length;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    const [x, y] = [a.pre[i], b.pre[i]];
    if (x === y) continue;
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const [m, n] = [x, y].map((part) => /^\d+$/.test(part));
    if (m && n) return x - y;
    if (m !== n) return m ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}
// The newest published version after the current one, or an empty string.
function newest(list, current) {
  let best = parse(current),
    found = "";
  if (!best || !Array.isArray(list)) return "";
  for (const release of list.slice(0, 100)) {
    if (release?.draft !== false) continue;
    const version = parse(release.tag_name);
    if (!version || compare(version, best) <= 0) continue;
    best = version;
    found = release.tag_name.replace(/^v/, "");
  }
  return found;
}
async function read(response) {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw Error("Response too large.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
function updater({
  fetch,
  version,
  online = () => true,
  url = releases,
  timeout = 10000,
}) {
  let asked = 0;
  const ready = () =>
    !!url && Math.abs(Date.now() - asked) >= daily && online() === true;
  return {
    ready,
    // Null means nobody knows. Being offline is normal, so it is not an error.
    async check() {
      if (!ready()) return null;
      asked = Date.now();
      const stop = new AbortController();
      const timer = setTimeout(() => stop.abort(), timeout);
      try {
        const response = await fetch(url, {
          // The default headers would include the app and Windows versions.
          headers: {
            accept: "application/vnd.github+json",
            "accept-language": "en",
            "user-agent": "RayJobPrep",
          },
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          signal: stop.signal,
        });
        if (response.status !== 200) return null;
        return newest(await read(response), version);
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
        // Also drops the rest of a response that was too large or refused.
        stop.abort();
      }
    },
  };
}
module.exports = { updater, newest, parse, compare };
