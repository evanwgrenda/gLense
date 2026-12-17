/**
 * Desktop screen capture engine for Gemini Live:
 * Uses Electron desktopCapturer sourceId + getUserMedia and renders ~1 FPS JPEG frames.
 */

export interface ScreenCaptureOptions {
  fps?: number;
  maxWidth?: number;
  quality?: number;
  sourceId?: string | null;
  /** Minimum fraction of sampled thumbnail pixels that must differ to trigger a frame send (0..1). */
  diffRatioThreshold?: number;
  /** Force a keepalive frame after this many ms even if screen is static. */
  keepaliveMs?: number;
}

export type ScreenFrameCallback = (base64Jpeg: string) => void;

const DIFF_W = 48;
const DIFF_H = 27;
const PIXEL_LUMA_DELTA = 12;

export class ScreenCaptureEngine {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private diffCanvas: HTMLCanvasElement | null = null;
  private diffCtx: CanvasRenderingContext2D | null = null;
  private prevLuma: Uint8Array | null = null;
  private lastSentAt = 0;
  private lastMaxWidth = 1024;
  private lastQuality = 0.6;
  private timer: number | null = null;

  /**
   * Immediately capture a fresh JPEG frame from the active desktop video stream
   * (used by the fast vision-grounding sidecar for pixel-accurate clicks/highlights).
   */
  captureSnapshotNow(maxWidth = 1280, quality = 0.72): string | null {
    if (!this.video || !this.canvas || !this.ctx) return null;
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    if (!vw || !vh) return null;

    const scale = vw > maxWidth ? maxWidth / vw : 1;
    const targetW = Math.max(1, Math.round(vw * scale));
    const targetH = Math.max(1, Math.round(vh * scale));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    this.ctx.drawImage(this.video, 0, 0, targetW, targetH);
    const dataUrl = this.canvas.toDataURL('image/jpeg', quality);
    const commaIdx = dataUrl.indexOf(',');
    // Restore default capture dimensions on next regular tick
    void this.lastMaxWidth;
    void this.lastQuality;
    return commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : null;
  }

  async start(
    onFrame: ScreenFrameCallback,
    options: ScreenCaptureOptions = {}
  ): Promise<void> {
    this.stop();

    const fps = options.fps ?? 1;
    const maxWidth = options.maxWidth ?? 1024;
    const quality = options.quality ?? 0.6;
    const diffRatioThreshold = options.diffRatioThreshold ?? 0.006;
    const keepaliveMs = options.keepaliveMs ?? 12000;

    const sources = await window.glense.getDesktopSources();
    if (!sources || sources.length === 0) {
      throw new Error(
        'No screen sources available. Check macOS Screen Recording permission.'
      );
    }

    const primary =
      (options.sourceId
        ? sources.find((s) => s.id === options.sourceId)
        : undefined) ??
      sources.find((s) => /entire screen|screen 1/i.test(s.name)) ??
      sources[0];

    const constraints = {
      audio: false,
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: primary.id,
          maxWidth: 1280,
          maxHeight: 720,
          maxFrameRate: 2,
        },
      },
    } as unknown as MediaStreamConstraints;

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.stream = stream;

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    this.video = video;

    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Failed to load desktop capture video stream.'));
      };
      const cleanup = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onError);
      };
      video.addEventListener('loadedmetadata', onLoaded);
      video.addEventListener('error', onError);
    });

    await video.play();

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      this.stop();
      throw new Error('Could not initialize 2D canvas for screen capture.');
    }
    this.canvas = canvas;
    this.ctx = ctx;

    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = DIFF_W;
    diffCanvas.height = DIFF_H;
    const diffCtx = diffCanvas.getContext('2d', {
      alpha: false,
      willReadFrequently: true,
    });
    this.diffCanvas = diffCanvas;
    this.diffCtx = diffCtx;
    this.prevLuma = null;
    this.lastSentAt = 0;

    const totalSamples = DIFF_W * DIFF_H;
    const changedPixelsNeeded = Math.max(
      1,
      Math.round(totalSamples * diffRatioThreshold)
    );

    const hasVisualChange = (now: number): boolean => {
      if (!this.video || !this.diffCtx) return true;
      this.diffCtx.drawImage(this.video, 0, 0, DIFF_W, DIFF_H);
      const rgba = this.diffCtx.getImageData(0, 0, DIFF_W, DIFF_H).data;

      if (!this.prevLuma) {
        const luma = new Uint8Array(totalSamples);
        for (let i = 0, p = 0; i < totalSamples; i++, p += 4) {
          luma[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
        }
        this.prevLuma = luma;
        return true;
      }

      const prev = this.prevLuma;
      const keepaliveDue = keepaliveMs > 0 && now - this.lastSentAt >= keepaliveMs;
      let changed = 0;

      // First pass: check if enough sampled pixels changed
      if (!keepaliveDue) {
        for (let i = 0, p = 0; i < totalSamples; i++, p += 4) {
          const cur =
            (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
          if (Math.abs(cur - prev[i]) >= PIXEL_LUMA_DELTA) {
            changed += 1;
            if (changed >= changedPixelsNeeded) break;
          }
        }
        if (changed < changedPixelsNeeded) {
          return false;
        }
      }

      // Commit updated luma snapshot for the frame we are about to send
      for (let i = 0, p = 0; i < totalSamples; i++, p += 4) {
        prev[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
      }
      return true;
    };

    const captureFrame = () => {
      if (!this.video || !this.canvas || !this.ctx) return;
      const vw = this.video.videoWidth;
      const vh = this.video.videoHeight;
      if (!vw || !vh) return;

      const now = Date.now();
      if (!hasVisualChange(now)) {
        return;
      }

      const scale = vw > maxWidth ? maxWidth / vw : 1;
      const targetW = Math.max(1, Math.round(vw * scale));
      const targetH = Math.max(1, Math.round(vh * scale));

      if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
        this.canvas.width = targetW;
        this.canvas.height = targetH;
      }

      this.ctx.drawImage(this.video, 0, 0, targetW, targetH);
      const dataUrl = this.canvas.toDataURL('image/jpeg', quality);
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx !== -1) {
        this.lastSentAt = now;
        onFrame(dataUrl.slice(commaIdx + 1));
      }
    };

    // Send an immediate first frame so the model sees the screen right away
    captureFrame();

    const intervalMs = Math.max(250, Math.round(1000 / fps));
    this.timer = window.setInterval(captureFrame, intervalMs);
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }

    if (this.video) {
      try {
        this.video.pause();
        this.video.srcObject = null;
      } catch {
        // Ignore
      }
      this.video = null;
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }

    this.ctx = null;
    this.canvas = null;
    this.diffCtx = null;
    this.diffCanvas = null;
    this.prevLuma = null;
    this.lastSentAt = 0;
  }
}
