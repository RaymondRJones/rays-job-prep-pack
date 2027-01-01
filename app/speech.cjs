// The model that turns speech into text on this computer. It is downloaded once,
// after the person agrees, and every file must match its hash. Nothing is uploaded.
const fs = require("node:fs"),
  path = require("node:path");
const { createHash } = require("node:crypto");

// An exact revision, so the files behind these addresses cannot change.
const moonshine = {
  base: "https://huggingface.co/onnx-community/moonshine-base-ONNX/resolve/b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad/",
  files: [
    {
      name: "encoder",
      from: "onnx/encoder_model_quantized.onnx",
      size: 20513063,
      sha256:
        "1dd9ab0a7f987113d30affcba5a068d11c8f90fa0223caa3e491ade431ad9751",
    },
    {
      name: "decoder",
      from: "onnx/decoder_model_merged_quantized.onnx",
      size: 42498870,
      sha256:
        "cc9f3cd6698a369c6008b41aa60aa3fb3322e7f03c9bdf19d8e6b7200afca4f3",
    },
    {
      name: "tokenizer",
      from: "tokenizer.json",
      size: 3761754,
      sha256:
        "7b913404bdd039af4756783218af4440bc07fb7d6d8258d677e34f95b3ec416f",
    },
  ],
};
const runtime = path.join(__dirname, "vendor", "ort-wasm-simd-threaded.wasm");
const wrong =
  "A downloaded file was not the one RayJobPrep expects, so it was deleted. Try again later.";

// Automated runs name a stand-in as the source.
function speech({ dir, fetch, source = moonshine, patience = 30000 }) {
  const folder = path.join(dir, "speech-model"),
    // Files only count once all of them are here and checked.
    part = folder + ".part";
  const total = source.files.reduce((sum, file) => sum + file.size, 0);
  const drop = (place) =>
    fs.rmSync(place, { recursive: true, force: true, maxRetries: 5 });
  let getting = null;
  try {
    drop(part);
  } catch {
    // Still held by another program. The next download clears it.
  }

  const ready = () =>
    source.files.every(
      (file) =>
        fs.statSync(path.join(folder, file.name), { throwIfNoEntry: false })
          ?.size === file.size,
    );
  async function fetchFile(file, stop, count) {
    // A connection that goes quiet is given up. One that is only slow is not.
    let timer;
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => stop.abort(), patience);
    };
    const out = await fs.promises.open(path.join(part, file.name), "w");
    try {
      wait();
      const response = await fetch(source.base + file.from, {
        // The default headers would include the app and system versions.
        headers: { "user-agent": "RayJobPrep" },
        cache: "no-store",
        credentials: "omit",
        signal: stop.signal,
      });
      if (response.status !== 200) throw Error("Unavailable");
      const hash = createHash("sha256");
      let size = 0;
      for await (const chunk of response.body) {
        wait();
        size += chunk.length;
        if (size > file.size) throw Error(wrong);
        hash.update(chunk);
        await out.writeFile(chunk);
        count(chunk.length);
      }
      if (size !== file.size || hash.digest("hex") !== file.sha256)
        throw Error(wrong);
    } finally {
      clearTimeout(timer);
      await out.close();
    }
  }
  // Virus scanners hold new files for a moment, which blocks the rename.
  async function keep() {
    drop(folder);
    for (let tries = 0; ; tries++)
      try {
        return fs.renameSync(part, folder);
      } catch (e) {
        if (tries > 20) throw e;
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
  }
  async function get(show) {
    if (getting) return { error: "The speech model is already downloading." };
    const stop = (getting = new AbortController());
    let done = 0;
    try {
      drop(part);
      fs.mkdirSync(part, { recursive: true });
      for (const file of source.files)
        await fetchFile(file, stop, (n) => show((done += n) / total));
      if (stop.signal.aborted) throw Error("Stopped");
      await keep();
      return { ready: true };
    } catch (e) {
      if (stop.stopped) return { stopped: true };
      return {
        error:
          e.message === wrong
            ? wrong
            : e.code === "ENOSPC"
              ? "There is not enough free space on this disk."
              : "Couldn’t download the speech model. Check your connection and try again.",
      };
    } finally {
      // Also drops the rest of a response that was refused.
      stop.abort();
      drop(part);
      getting = null;
    }
  }
  function cancel() {
    if (!getting) return;
    getting.stopped = true;
    getting.abort();
  }
  function remove() {
    cancel();
    drop(folder);
  }
  return {
    get,
    cancel,
    remove,
    state: () => ({ ready: ready(), size: total }),
    // The page cannot read files itself, so it gets their contents.
    load() {
      if (!ready()) return { error: "Download the speech model first." };
      const found = { runtime: fs.readFileSync(runtime) };
      for (const { name, sha256 } of source.files) {
        found[name] = fs.readFileSync(path.join(folder, name));
        if (createHash("sha256").update(found[name]).digest("hex") === sha256)
          continue;
        remove();
        return {
          error:
            "The speech model was damaged, so it was deleted. Choose Speak to download it again.",
        };
      }
      return { files: found };
    },
  };
}
module.exports = { speech };
