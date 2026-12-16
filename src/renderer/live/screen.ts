/**
 * Desktop screen capture engine for Gemini Live:
 * Uses Electron desktopCapturer sourceId + getUserMedia and renders ~1 FPS JPEG frames.
 */

export interface ScreenCaptureOptions {
  fps?: number;
  maxWidth?: number;
  quality?: number;
  sourceId?: string | null;
}

export type ScreenFrameCallback = (base64Jpeg: string) => void;

export class ScreenCaptureEngine {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private timer: number | null = null;

  async start(
    onFrame: ScreenFrameCallback,
    options: ScreenCaptureOptions = {}
  ): Promise<void> {
    this.stop();

    const fps = options.fps ?? 1;
    const maxWidth = options.maxWidth ?? 1280;
    const quality = options.quality ?? 0.72;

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

    const captureFrame = () => {
      if (!this.video || !this.canvas || !this.ctx) return;
      const vw = this.video.videoWidth;
      const vh = this.video.videoHeight;
      if (!vw || !vh) return;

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
  }
}
