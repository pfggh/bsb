/* Teshrij Desk — microphone capture for "Talk to the team" (js/talk.js). Runs on the audio thread: takes the microphone
 * at whatever rate the device gives (44.1 or 48 kHz), brings it down to `rate` (16 kHz, plenty for a voice) by averaging
 * the samples that fall into each output sample, and hands the page pieces of `chunk` samples. */
class TalkCapture extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const p = (o && o.processorOptions) || {};
    this.step = sampleRate / (p.rate || 16000);   // input samples per output sample
    this.size = p.chunk || 3200;
    this.out = new Float32Array(this.size);
    this.n = 0; this.acc = 0; this.cnt = 0; this.pos = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.acc += ch[i]; this.cnt++; this.pos++;
      if (this.pos >= this.step) {
        this.pos -= this.step;
        this.out[this.n++] = this.acc / this.cnt;
        this.acc = 0; this.cnt = 0;
        if (this.n === this.size) { this.port.postMessage(this.out, [this.out.buffer]); this.out = new Float32Array(this.size); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor('talk-capture', TalkCapture);
