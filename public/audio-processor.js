/**
 * AudioWorklet processor — runs in the audio thread.
 * Converts Float32 samples to Int16 PCM, batches 100 ms chunks (2400 samples
 * at 24 kHz), and posts each chunk's ArrayBuffer to the main thread.
 */
class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = [];
    this._chunkSize = 2400; // 100 ms @ 24 kHz
  }

  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;

    for (let i = 0; i < ch.length; i++) this._buf.push(ch[i]);

    while (this._buf.length >= this._chunkSize) {
      const chunk = this._buf.splice(0, this._chunkSize);
      const pcm16 = new Int16Array(this._chunkSize);
      for (let i = 0; i < this._chunkSize; i++) {
        const s = Math.max(-1, Math.min(1, chunk[i]));
        pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.port.postMessage({ type: 'chunk', buffer: pcm16.buffer }, [
        pcm16.buffer,
      ]);
    }
    return true;
  }
}

registerProcessor('audio-processor', AudioProcessor);
