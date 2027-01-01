// Turns one phrase of audio into text with the Moonshine model. It runs in a
// worker so the page stays responsive, and gets everything it needs from voice.js.
import { env, InferenceSession, Tensor } from "./vendor/ort.js";

const rate = 16000;
// Fixed by the model: attention heads, values per head, and the start and end marks.
const heads = 8,
  width = 52,
  start = 1,
  end = 2;
// More threads need shared memory, which a page opened from a file does not get.
env.wasm.numThreads = 1;
let encoder, decoder, pieces;

async function load(files) {
  env.wasm.wasmBinary = files.runtime;
  encoder = await InferenceSession.create(files.encoder);
  decoder = await InferenceSession.create(files.decoder);
  const { model, added_tokens: marks } = JSON.parse(
    new TextDecoder().decode(files.tokenizer),
  );
  pieces = [];
  for (const [piece, id] of Object.entries(model.vocab)) pieces[id] = piece;
  for (const { id, special } of marks) if (special) pieces[id] = "";
}
// Rare characters come as single bytes, written like <0xE2>.
function spell(ids) {
  const bytes = ids.flatMap((id) => {
    const piece = pieces[id] ?? "",
      byte = /^<0x([0-9A-F]{2})>$/.exec(piece);
    return byte
      ? [parseInt(byte[1], 16)]
      : [...new TextEncoder().encode(piece.replaceAll("▁", " "))];
  });
  return new TextDecoder().decode(new Uint8Array(bytes)).trim();
}
async function hear(audio) {
  const { last_hidden_state: heard } = await encoder.run({
    input_values: new Tensor("float32", audio, [1, audio.length]),
  });
  const past = {};
  for (const name of decoder.inputNames)
    if (name.startsWith("past_key_values"))
      past[name] = new Tensor("float32", new Float32Array(), [
        1,
        heads,
        0,
        width,
      ]);
  const ids = [];
  let id = start;
  // Nobody says more than about six pieces a second. Without a limit, noise can
  // make the model repeat itself.
  const limit = Math.ceil((audio.length / rate) * 6.5);
  while (ids.length < limit) {
    const first = !ids.length;
    const out = await decoder.run({
      input_ids: new Tensor("int64", [BigInt(id)], [1, 1]),
      encoder_hidden_states: heard,
      use_cache_branch: new Tensor("bool", [!first], [1]),
      ...past,
    });
    for (const name of Object.keys(past))
      if (first || name.includes(".decoder."))
        past[name] = out[name.replace("past_key_values", "present")];
    const scores = out.logits.data;
    id = 0;
    for (let i = 1; i < scores.length; i++) if (scores[i] > scores[id]) id = i;
    if (id === end) break;
    ids.push(id);
  }
  return spell(ids);
}
self.onmessage = async ({ data }) => {
  try {
    if (data.files) await load(data.files);
    self.postMessage({ text: data.audio ? await hear(data.audio) : "" });
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
};
