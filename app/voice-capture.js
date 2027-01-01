// Hands what the microphone hears to voice.js in blocks of 32 ms.
class Capture extends AudioWorkletProcessor {
  block = new Float32Array(512);
  at = 0;
  process([[sound]]) {
    for (const sample of sound ?? []) {
      this.block[this.at++] = sample;
      if (this.at < this.block.length) continue;
      this.port.postMessage(this.block);
      this.at = 0;
    }
    return true;
  }
}
registerProcessor("capture", Capture);
