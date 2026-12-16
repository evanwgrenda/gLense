/**
 * AudioWorkletProcessor that downsamples incoming microphone Float32 audio
 * to 16 kHz 16-bit little-endian mono PCM and emits ~100 ms chunks with RMS level.
 */
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.targetSampleRate = 16000;
    this.chunkSamples = 1600; // 100ms at 16kHz
    this.buffer = new Int16Array(this.chunkSamples);
    this.bufferIndex = 0;
    this.phase = 0;
    this.lastSample = 0;
    this.rmsSumSquares = 0;
    this.muted = false;

    this.port.onmessage = (event) => {
      if (event.data && typeof event.data.muted === 'boolean') {
        this.muted = event.data.muted;
      }
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }

    const channelData = input[0];
    if (!channelData || channelData.length === 0) {
      return true;
    }

    const ratio = sampleRate / this.targetSampleRate;
    const len = channelData.length;

    if (ratio <= 1.0001 && ratio >= 0.9999) {
      // Already at 16 kHz
      for (let i = 0; i < len; i++) {
        this._pushSample(channelData[i]);
      }
    } else {
      // Linear-interpolation resampler with continuous phase across render quanta
      while (this.phase < len) {
        const idx = Math.floor(this.phase);
        const frac = this.phase - idx;
        const s0 = idx === 0 ? this.lastSample : channelData[idx - 1];
        const s1 = channelData[idx];
        const sample = s0 + (s1 - s0) * frac;
        this._pushSample(sample);
        this.phase += ratio;
      }
      this.phase -= len;
      this.lastSample = channelData[len - 1];
    }

    return true;
  }

  _pushSample(sample) {
    const clamped = sample < -1 ? -1 : sample > 1 ? 1 : sample;
    this.rmsSumSquares += clamped * clamped;
    this.buffer[this.bufferIndex++] =
      clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);

    if (this.bufferIndex >= this.chunkSamples) {
      const rms = Math.sqrt(this.rmsSumSquares / this.chunkSamples);
      const level = this.muted ? 0 : Math.min(1, rms * 3.5);

      // Copy into an explicit little-endian ArrayBuffer to transfer
      const outBuf = new ArrayBuffer(this.chunkSamples * 2);
      const view = new DataView(outBuf);
      for (let i = 0; i < this.chunkSamples; i++) {
        view.setInt16(i * 2, this.buffer[i], true);
      }

      this.port.postMessage(
        {
          pcm: outBuf,
          level,
        },
        [outBuf]
      );

      this.bufferIndex = 0;
      this.rmsSumSquares = 0;
    }
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
