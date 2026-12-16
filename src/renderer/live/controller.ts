import { GoogleGenAI, type ServerEvent } from '@google/genai';
import {
  MODEL_ID,
  type ActionPill,
  type CoachStep,
  type HighlightTarget,
  type LiveSessionState,
  type LocalEnvSnapshot,
} from '../../shared/types';
import { LiveAudioEngine } from './audio';
import { ScreenCaptureEngine } from './screen';
import { GLENSE_TOOLS, GlenseToolExecutor } from './tools';

export interface LiveCallbacks {
  onStateChange: (state: LiveSessionState, detail?: string) => void;
  onVolume: (inputLevel: number, outputLevel: number) => void;
  onTranscript: (role: 'user' | 'model', text: string) => void;
  onHighlights: (items: HighlightTarget[]) => void;
  onClearHighlights: () => void;
  onSteps: (steps: CoachStep[]) => void;
  onActionPill: (pill: ActionPill) => void;
  onContextUpdate: (env: LocalEnvSnapshot) => void;
}

type LiveInteractionConn = Awaited<
  ReturnType<GoogleGenAI['interactions']['connect']>
>;

const API_VERSION = 'v1beta';
const CONTEXT_REFRESH_MS = 5000;
const VOLUME_POLL_MS = 60;

function envContextKey(env: LocalEnvSnapshot): string {
  return [
    env.domain,
    env.activeApp,
    env.activeWindowTitle,
    env.gcloudProject ?? '',
  ].join('|');
}

export class GlenseLiveController {
  private readonly callbacks: LiveCallbacks;
  private readonly audio = new LiveAudioEngine();
  private readonly screen = new ScreenCaptureEngine();
  private readonly toolExecutor: GlenseToolExecutor;

  private conn: LiveInteractionConn | null = null;
  private state: LiveSessionState = 'idle';
  private muted = false;
  private screenEnabled = true;
  private selectedSourceId: string | null = null;
  private lastInputLevel = 0;
  private lastEnv: LocalEnvSnapshot | null = null;
  private transcriptRoles = new Map<string, 'user' | 'model'>();

  private volumeTimer: number | null = null;
  private contextTimer: number | null = null;
  private sessionEpoch = 0;

  constructor(callbacks: LiveCallbacks) {
    this.callbacks = callbacks;
    this.toolExecutor = new GlenseToolExecutor({
      onHighlights: (items) => this.callbacks.onHighlights(items),
      onClearHighlights: () => this.callbacks.onClearHighlights(),
      onSteps: (steps) => this.callbacks.onSteps(steps),
      onActionPill: (pill) => this.callbacks.onActionPill(pill),
    });
  }

  isRunning(): boolean {
    return this.state === 'connecting' || this.state === 'live';
  }

  isScreenEnabled(): boolean {
    return this.screenEnabled;
  }

  getSelectedSourceId(): string | null {
    return this.selectedSourceId;
  }

  async setSelectedSource(sourceId: string | null): Promise<void> {
    this.selectedSourceId = sourceId;
    if (this.state === 'live' && this.conn && this.screenEnabled) {
      await this.startScreenCapture(this.sessionEpoch);
    }
  }

  async setScreenEnabled(enabled: boolean): Promise<void> {
    this.screenEnabled = enabled;
    if (!enabled) {
      this.screen.stop();
      return;
    }

    if (this.state === 'live' && this.conn) {
      const epoch = this.sessionEpoch;
      await this.startScreenCapture(epoch);
    }
  }

  async start(): Promise<void> {
    if (this.isRunning()) {
      return;
    }

    const epoch = ++this.sessionEpoch;
    this.setState('connecting', 'Connecting to Gemini Live...');

    try {
      const apiKey = await window.glense.getApiKey();
      if (epoch !== this.sessionEpoch) return;

      if (!apiKey || !apiKey.trim()) {
        this.setState(
          'error',
          'Missing GEMINI_API_KEY. Add one in Settings to start.'
        );
        return;
      }

      const env = await window.glense.getLocalEnv();
      if (epoch !== this.sessionEpoch) return;
      this.lastEnv = env;
      this.callbacks.onContextUpdate(env);

      const systemPrompt = await window.glense.getSystemPrompt(env);
      if (epoch !== this.sessionEpoch) return;

      this.toolExecutor.reset();
      this.transcriptRoles.clear();

      const ai = new GoogleGenAI({
        apiKey: apiKey.trim(),
        apiVersion: API_VERSION,
      });

      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        store: false,
        response_modalities: ['audio'],
        system_instruction: systemPrompt,
        tools: GLENSE_TOOLS,
      });
      if (epoch !== this.sessionEpoch) return;

      // Mint ephemeral auth token for browser WebSocket authentication
      const tokenResp = await ai.interactions.authTokens.create(interaction.id, {
        api_version: API_VERSION,
      });
      if (epoch !== this.sessionEpoch) return;

      const wsAi = new GoogleGenAI({
        apiKey: tokenResp.auth_token,
        apiVersion: API_VERSION,
      });

      const conn = await wsAi.interactions.connect(interaction.id, {
        transport: 'websocket',
        api_version: API_VERSION,
      });

      if (epoch !== this.sessionEpoch) {
        try {
          await conn.complete();
        } catch {
          // Ignore
        }
        conn.detach();
        return;
      }

      this.conn = conn;
      this.screenEnabled = true;
      this.audio.setMuted(this.muted);

      // Start background receive loop before streaming media
      void this.runReceiveLoop(conn, epoch);

      await this.audio.startCapture((base64Pcm, inputLevel) => {
        if (epoch !== this.sessionEpoch) return;
        this.lastInputLevel = inputLevel;
        if (!this.muted && base64Pcm && this.conn) {
          void this.conn
            .send({
              event_type: 'input.audio.append',
              data: base64Pcm,
            })
            .catch(() => {
              // Socket may have closed mid-chunk
            });
        }
      });

      if (epoch !== this.sessionEpoch) {
        await this.teardown(true);
        return;
      }

      if (this.screenEnabled) {
        await this.startScreenCapture(epoch);
      }

      if (epoch !== this.sessionEpoch) {
        await this.teardown(true);
        return;
      }

      this.startTimers(epoch);
      this.setState('live');
    } catch (err) {
      if (epoch !== this.sessionEpoch) return;
      const message =
        err instanceof Error ? err.message : 'Failed to start live session.';
      await this.teardown(true);
      this.setState('error', message);
    }
  }

  async stop(): Promise<void> {
    this.sessionEpoch += 1;
    await this.teardown(true);
    this.setState('idle');
  }

  setMuted(muted: boolean): void {
    const wasMuted = this.muted;
    this.muted = muted;
    this.audio.setMuted(muted);

    if (muted) {
      this.lastInputLevel = 0;
      if (!wasMuted && this.conn && this.state === 'live') {
        void this.conn
          .send({ event_type: 'input.audio.stop' })
          .catch(() => {
            // Ignore if socket closed
          });
      }
    }
  }

  private async startScreenCapture(epoch: number): Promise<void> {
    await this.screen.start(
      (base64Jpeg) => {
        if (epoch !== this.sessionEpoch || !this.conn || !this.screenEnabled) {
          return;
        }
        void this.conn
          .send({
            event_type: 'input.video.append',
            data: base64Jpeg,
            mime_type: 'image/jpeg',
          })
          .catch(() => {
            // Socket may have closed mid-frame
          });
      },
      {
        fps: 1,
        maxWidth: 1280,
        quality: 0.72,
        sourceId: this.selectedSourceId,
      }
    );

    if (epoch !== this.sessionEpoch || !this.screenEnabled) {
      this.screen.stop();
    }
  }

  private setState(state: LiveSessionState, detail?: string): void {
    this.state = state;
    this.callbacks.onStateChange(state, detail);
  }

  private async runReceiveLoop(
    conn: LiveInteractionConn,
    epoch: number
  ): Promise<void> {
    try {
      for await (const ev of conn.receive()) {
        if (epoch !== this.sessionEpoch) return;
        this.handleServerEvent(conn, ev);
      }

      if (epoch === this.sessionEpoch && this.isRunning()) {
        await this.teardown(false);
        this.setState('idle');
      }
    } catch (err) {
      if (epoch !== this.sessionEpoch) return;
      const message =
        err instanceof Error ? err.message : 'Live session connection error.';
      await this.teardown(false);
      this.setState('error', message);
    }
  }

  private handleServerEvent(conn: LiveInteractionConn, ev: ServerEvent): void {
    switch (ev.event_type) {
      case 'output.audio.append': {
        if (ev.data) {
          this.audio.enqueuePlayback(ev.data);
        }
        break;
      }

      case 'output.interrupted': {
        this.audio.interruptPlayback();
        break;
      }

      case 'output.transcript.start': {
        if (ev.transcript_id) {
          const role: 'user' | 'model' =
            ev.source === 'user' ? 'user' : 'model';
          this.transcriptRoles.set(ev.transcript_id, role);
        }
        break;
      }

      case 'output.transcript.delta': {
        if (ev.text) {
          const role =
            (ev.transcript_id
              ? this.transcriptRoles.get(ev.transcript_id)
              : undefined) ?? 'model';
          this.callbacks.onTranscript(role, ev.text);
        }
        break;
      }

      case 'output.transcript.stop': {
        if (ev.transcript_id) {
          this.transcriptRoles.delete(ev.transcript_id);
        }
        break;
      }

      case 'function_call': {
        const resultEvent = this.toolExecutor.handleFunctionCall({
          call_id: ev.call_id,
          name: ev.name,
          arguments: ev.arguments,
        });
        void conn.send(resultEvent).catch(() => {
          // Socket may have closed before tool response could be sent
        });
        break;
      }

      case 'error': {
        const detail = ev.error?.message || 'Live session error.';
        void this.teardown(false);
        this.setState('error', detail);
        break;
      }

      case 'interaction.completed':
      case 'interaction.cancelled': {
        if (this.state !== 'error') {
          void this.teardown(false);
          this.setState('idle');
        }
        break;
      }

      default:
        break;
    }
  }

  private startTimers(epoch: number): void {
    this.clearTimers();

    this.volumeTimer = window.setInterval(() => {
      if (epoch !== this.sessionEpoch) return;
      const inputLevel = this.muted ? 0 : this.lastInputLevel;
      const outputLevel = this.audio.getOutputLevel();
      this.callbacks.onVolume(inputLevel, outputLevel);
    }, VOLUME_POLL_MS);

    this.contextTimer = window.setInterval(() => {
      void this.refreshContext(epoch);
    }, CONTEXT_REFRESH_MS);
  }

  private async refreshContext(epoch: number): Promise<void> {
    if (epoch !== this.sessionEpoch || this.state !== 'live' || !this.conn) {
      return;
    }
    try {
      const nextEnv = await window.glense.getLocalEnv();
      if (epoch !== this.sessionEpoch || this.state !== 'live' || !this.conn) {
        return;
      }

      const prevKey = this.lastEnv ? envContextKey(this.lastEnv) : '';
      const nextKey = envContextKey(nextEnv);
      if (nextKey !== prevKey) {
        this.lastEnv = nextEnv;
        this.callbacks.onContextUpdate(nextEnv);
      }
    } catch {
      // Non-fatal; retry on next tick
    }
  }

  private clearTimers(): void {
    if (this.volumeTimer !== null) {
      window.clearInterval(this.volumeTimer);
      this.volumeTimer = null;
    }
    if (this.contextTimer !== null) {
      window.clearInterval(this.contextTimer);
      this.contextTimer = null;
    }
  }

  private async teardown(completeServer: boolean): Promise<void> {
    this.clearTimers();
    this.screen.stop();

    const conn = this.conn;
    this.conn = null;
    if (conn) {
      if (completeServer) {
        try {
          await conn.complete();
        } catch {
          // Ignore close errors
        }
      }
      try {
        conn.detach();
      } catch {
        // Ignore
      }
    }

    await this.audio.stop();
    this.lastInputLevel = 0;
    this.transcriptRoles.clear();
    this.toolExecutor.reset();
    this.callbacks.onClearHighlights();
    this.callbacks.onVolume(0, 0);
  }
}
