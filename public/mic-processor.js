// Emit mono 16 kHz PCM in 200 ms frames, regardless of the device sample rate.
class MicrophoneProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(3200);
    this.index = this.phase = this.sum = this.count = 0;
  }
  process(inputs) {
    for (const sample of inputs[0]?.[0] || []) {
      this.sum += sample;
      this.count++;
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      this.frame[this.index++] = this.sum / this.count;
      this.sum = this.count = 0;
      if (this.index === this.frame.length) {
        this.port.postMessage(this.frame, [this.frame.buffer]);
        this.frame = new Float32Array(3200);
        this.index = 0;
      }
    }
    return true;
  }
}
registerProcessor("vanii-mic", MicrophoneProcessor);
