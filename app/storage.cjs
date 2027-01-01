const fs = require("node:fs");
const path = require("node:path");
const { safeStorage } = require("electron");

const prefix = Buffer.from("RayJobPrep:v1\n");
const protectedFile = (bytes) =>
  bytes.subarray(0, prefix.length).equals(prefix);
const protect = (text) =>
  Buffer.concat([prefix, safeStorage.encryptString(text)]);
const decode = (bytes) =>
  JSON.parse(
    protectedFile(bytes)
      ? safeStorage.decryptString(bytes.subarray(prefix.length))
      : bytes.toString("utf8"),
  );

// Synchronous writes keep overlapping draft saves and the last save before
// window close in order. Never fall back to writing cleartext on a key error.
function replace(file, bytes) {
  fs.writeFileSync(file + ".tmp", bytes);
  fs.renameSync(file + ".tmp", file);
}
// Windows gets its key from Chromium, which writes a new one to disk only some
// ten seconds later. A crash before that would leave files nobody can open. So
// whether something from an earlier start can be read shows the key is safe.
function keySaved(dir) {
  const check = path.join(dir, "key-check.rjp");
  for (const file of [check, path.join(dir, "workspace.json")])
    try {
      const bytes = fs.readFileSync(file);
      if (!protectedFile(bytes)) continue;
      safeStorage.decryptString(bytes.subarray(prefix.length));
      return true;
    } catch {
      // Missing, or written with a key that was lost.
    }
  replace(check, protect("saved"));
  return false;
}
function workspace(dir) {
  if (!safeStorage.isEncryptionAvailable())
    throw Error("Encryption unavailable");
  const file = path.join(dir, "workspace.json");
  const previous = path.join(dir, "workspace.previous.json");
  const checkpoint = path.join(dir, "before-restore.rjp");
  // The original PDF, kept apart so typing does not rewrite it every time.
  const resume = path.join(dir, "resume.rjp");
  // What Chrome showed when an application was sent, one file for each role.
  const shots = path.join(dir, "screenshots");
  const shotsOf = (id) => {
    if (!/^[a-f0-9-]{36}$/.test(id)) throw Error("Invalid role.");
    return path.join(shots, id + ".rjp");
  };
  let kept = false;
  function read(name) {
    if (!fs.existsSync(name)) return null;
    const bytes = fs.readFileSync(name);
    if (!protectedFile(bytes)) {
      // Migrate the recovery copy as well, even if the JSON needs repair.
      replace(name, protect(bytes.toString("utf8")));
    }
    try {
      return decode(bytes);
    } catch {
      return null;
    }
  }
  return {
    load() {
      return {
        exists: fs.existsSync(file),
        current: read(file),
        previous: read(previous),
        canUndoRestore: fs.existsSync(checkpoint),
      };
    },
    saveResume(value) {
      if (value === null) return fs.rmSync(resume, { force: true });
      const { id, name, bytes } = value;
      if (
        typeof id !== "string" ||
        typeof name !== "string" ||
        !(bytes instanceof Uint8Array) ||
        bytes.length > 12000000
      )
        throw Error("Invalid resume file.");
      const data = Buffer.from(bytes).toString("base64");
      replace(resume, protect(JSON.stringify({ id, name, data })));
    },
    loadResume() {
      if (!fs.existsSync(resume)) return null;
      const { id, name, data } = decode(fs.readFileSync(resume));
      return { id, name, bytes: new Uint8Array(Buffer.from(data, "base64")) };
    },
    saveShots(id, images) {
      const file = shotsOf(id);
      if (
        !Array.isArray(images) ||
        images.length > 16 ||
        !images.every(
          (x) =>
            typeof x === "string" &&
            x.length < 4000100 &&
            /^data:image\/(png|jpeg|webp);base64,[\w+/]+=*$/.test(x),
        )
      )
        throw Error("Invalid screenshots.");
      fs.mkdirSync(shots, { recursive: true });
      replace(file, protect(JSON.stringify(images)));
    },
    loadShots(id) {
      const file = shotsOf(id);
      return fs.existsSync(file) ? decode(fs.readFileSync(file)) : [];
    },
    // Roles can come back with Undo, so their screenshots go at the next start,
    // and only when no copy of the workspace has the role.
    tidyShots(...copies) {
      if (!copies[0] || !fs.existsSync(shots)) return;
      const kept = new Set(
        copies.flatMap((x) => (x?.real?.jobs ?? []).map((job) => job.id)),
      );
      for (const name of fs.readdirSync(shots))
        if (!kept.has(name.split(".")[0]))
          fs.rmSync(path.join(shots, name), { force: true });
    },
    quarantine() {
      const name = "workspace-damaged-" + Date.now() + ".json";
      fs.renameSync(file, path.join(dir, name));
      return name;
    },
    save(data) {
      const encrypted = protect(JSON.stringify(data));
      if (!kept && fs.existsSync(file))
        replace(previous, fs.readFileSync(file));
      kept = true;
      replace(file, encrypted);
    },
    replaceWorkspace(current, replacement) {
      // Include the most recent in-memory drafts, even between autosaves.
      const bytes = protect(
        JSON.stringify({ real: current.real, config: current.config }),
      );
      if (bytes.length > MAX_BACKUP)
        throw Error("Workspace exceeds backup limit.");
      replace(checkpoint, bytes);
      this.save({ ...current, real: replacement });
    },
    beforeRestore() {
      return restore(fs.readFileSync(checkpoint));
    },
    exportTo(target, data, portable) {
      if (
        [
          file,
          previous,
          checkpoint,
          checkpoint + ".tmp",
          resume,
          resume + ".tmp",
          file + ".tmp",
          previous + ".tmp",
        ].some((x) => path.relative(x, target) === "")
      )
        throw Error("Choose a different backup location.");
      const text = JSON.stringify(data);
      const bytes = portable ? Buffer.from(text) : protect(text);
      if (bytes.length > MAX_BACKUP) throw Error("Backup exceeds 64 MiB.");
      fs.writeFileSync(target, bytes);
    },
  };
}
const MAX_BACKUP = 64 * 1024 * 1024;
function restore(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > MAX_BACKUP)
    throw Error("Invalid backup size.");
  return decode(Buffer.from(bytes));
}
module.exports = {
  workspace,
  restore,
  protect,
  decode,
  replace,
  keySaved,
};
