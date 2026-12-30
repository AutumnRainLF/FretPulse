/**
 * FretPulse real-time mono microphone capture AudioWorkletProcessor.
 * Maintains a fixed-size ring buffer and emits overlapping PCM frames
 * using zero-copy ArrayBuffer transfer.
 */
class FretPulseCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.frameSize = typeof opts.frameSize === 'number' && opts.frameSize > 0 ? opts.frameSize : 2048;
    this.hopSize = typeof opts.hopSize === 'number' && opts.hopSize > 0 ? opts.hopSize : 512;
    this.ring = new Float32Array(this.frameSize);
    this.writeIndex = 0;
    this.samplesSinceEmit = 0;
    this.totalSamplesWritten = 0;
  }

  process(inputs) {
    const input = inputs && inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const channel = input[0];
    if (!channel || channel.length === 0) {
      return true;
    }

    const len = channel.length;
    const frameSize = this.frameSize;
    const ring = this.ring;

    for (let i = 0; i < len; i += 1) {
      ring[this.writeIndex] = channel[i];
      this.writeIndex += 1;
      if (this.writeIndex >= frameSize) {
        this.writeIndex = 0;
      }

      this.totalSamplesWritten += 1;
      this.samplesSinceEmit += 1;

      if (this.samplesSinceEmit >= this.hopSize && this.totalSamplesWritten >= frameSize) {
        this.samplesSinceEmit = 0;

        const out = new Float32Array(frameSize);
        const start = this.writeIndex;
        let sumSq = 0;
        let peak = 0;

        for (let j = 0; j < frameSize; j += 1) {
          const idx = start + j;
          const v = ring[idx >= frameSize ? idx - frameSize : idx];
          out[j] = v;
          sumSq += v * v;
          const absV = v < 0 ? -v : v;
          if (absV > peak) peak = absV;
        }

        const rms = Math.sqrt(sumSq / frameSize);
        const audioTimeSec = currentTime + (i + 1) / sampleRate;

        this.port.postMessage(
          {
            type: 'frame',
            samples: out,
            audioTimeSec,
            rms,
            peak,
            sampleRate,
          },
          [out.buffer],
        );
      }
    }

    return true;
  }
}

registerProcessor('fretpulse-capture-processor', FretPulseCaptureProcessor);
