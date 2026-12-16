/**
 * Full-duplex Web Audio engine for Gemini Live:
 * - Captures microphone audio via AudioWorkletNode -> 16kHz 16-bit LE mono PCM
 * - Plays back 24kHz 16-bit LE mono PCM with gapless scheduling & instant barge-in flush
 */

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;

export type PcmChunkCallback = (base64Pcm: string, inputLevel: number) => void;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(''));
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export class LiveAudioEngine {
  // Capture state
  private micStream: MediaStream | null = null;
  private captureCtx: AudioContext | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private silentGainNode: GainNode | null = null;
  private muted = false;

  // Playback state
  private playbackCtx: AudioContext | null = null;
  private playbackAnalyser: AnalyserNode | null = null;
  private analyserData: Float32Array<ArrayBuffer> | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;

  async startCapture(onPcmChunk: PcmChunkCallback): Promise<void> {
    if (this.captureCtx) {
      return;
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
      video: false,
    });
    this.micStream = stream;

    const ctx = new AudioContext();
    this.captureCtx = ctx;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const workletUrl = new URL('../live/pcm-worklet.js', window.location.href).href;
    await ctx.audioWorklet.addModule(workletUrl);

    const source = ctx.createMediaStreamSource(stream);
    const worklet = new AudioWorkletNode(ctx, 'pcm-capture-processor', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
    });

    // Keep the worklet pulling audio without echoing mic to speakers
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;

    worklet.port.postMessage({ muted: this.muted });
    worklet.port.onmessage = (event: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
      if (!event.data || !event.data.pcm) return;
      const level = this.muted ? 0 : event.data.level;
      if (this.muted) {
        onPcmChunk('', 0);
        return;
      }
      const base64 = arrayBufferToBase64(event.data.pcm);
      onPcmChunk(base64, level);
    };

    source.connect(worklet);
    worklet.connect(silentGain);
    silentGain.connect(ctx.destination);

    this.sourceNode = source;
    this.workletNode = worklet;
    this.silentGainNode = silentGain;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.workletNode) {
      this.workletNode.port.postMessage({ muted });
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  private ensurePlaybackContext(): AudioContext {
    if (!this.playbackCtx) {
      const ctx = new AudioContext({ sampleRate: OUTPUT_SAMPLE_RATE });
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.5;
      analyser.connect(ctx.destination);

      this.playbackCtx = ctx;
      this.playbackAnalyser = analyser;
      this.analyserData = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      this.nextPlayTime = 0;
    }

    if (this.playbackCtx.state === 'suspended') {
      void this.playbackCtx.resume();
    }

    return this.playbackCtx;
  }

  enqueuePlayback(base64Pcm24k: string): void {
    if (!base64Pcm24k) return;

    const bytes = base64ToUint8Array(base64Pcm24k);
    const numSamples = Math.floor(bytes.byteLength / 2);
    if (numSamples === 0) return;

    const ctx = this.ensurePlaybackContext();
    const audioBuffer = ctx.createBuffer(1, numSamples, OUTPUT_SAMPLE_RATE);
    const channel = audioBuffer.getChannelData(0);

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < numSamples; i++) {
      channel[i] = view.getInt16(i * 2, true) / 0x8000;
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(this.playbackAnalyser ?? ctx.destination);

    const now = ctx.currentTime;
    const startTime = Math.max(now + 0.008, this.nextPlayTime);
    this.nextPlayTime = startTime + audioBuffer.duration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      try {
        source.disconnect();
      } catch {
        // Ignore disconnect errors on already-stopped nodes
      }
    };

    source.start(startTime);
  }

  interruptPlayback(): void {
    for (const source of this.activeSources) {
      source.onended = null;
      try {
        source.stop(0);
      } catch {
        // Ignore if already stopped
      }
      try {
        source.disconnect();
      } catch {
        // Ignore disconnect errors
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;
  }

  getOutputLevel(): number {
    if (
      this.activeSources.size === 0 ||
      !this.playbackAnalyser ||
      !this.analyserData
    ) {
      return 0;
    }

    this.playbackAnalyser.getFloatTimeDomainData(this.analyserData);
    let sumSquares = 0;
    for (let i = 0; i < this.analyserData.length; i++) {
      const s = this.analyserData[i];
      sumSquares += s * s;
    }
    const rms = Math.sqrt(sumSquares / this.analyserData.length);
    return Math.min(1, rms * 3.2);
  }

  async stop(): Promise<void> {
    this.interruptPlayback();

    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      try {
        this.workletNode.disconnect();
      } catch {
        // Ignore
      }
      this.workletNode = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore
      }
      this.sourceNode = null;
    }

    if (this.silentGainNode) {
      try {
        this.silentGainNode.disconnect();
      } catch {
        // Ignore
      }
      this.silentGainNode = null;
    }

    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }

    if (this.captureCtx) {
      const ctx = this.captureCtx;
      this.captureCtx = null;
      try {
        await ctx.close();
      } catch {
        // Ignore close errors
      }
    }

    if (this.playbackAnalyser) {
      try {
        this.playbackAnalyser.disconnect();
      } catch {
        // Ignore
      }
      this.playbackAnalyser = null;
      this.analyserData = null;
    }

    if (this.playbackCtx) {
      const ctx = this.playbackCtx;
      this.playbackCtx = null;
      try {
        await ctx.close();
      } catch {
        // Ignore close errors
      }
    }

    this.nextPlayTime = 0;
  }
}

export const AUDIO_INPUT_MIME = `audio/pcm;rate=${INPUT_SAMPLE_RATE}` as const;
