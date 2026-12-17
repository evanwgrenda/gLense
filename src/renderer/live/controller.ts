import { GoogleGenAI, type ServerEvent } from '@google/genai';
import {
  MODEL_ID,
  type ActionPill,
  type CoachStep,
  type ComputerAction,
  type ComputerUseMode,
  type HighlightTarget,
  type LiveSessionState,
  type LocalEnvSnapshot,
  type PendingComputerAction,
} from '../../shared/types';
import { LiveAudioEngine } from './audio';
import { ScreenCaptureEngine } from './screen';
import {
  COMPUTER_USE_TOOL_NAMES,
  GLENSE_TOOLS,
  GlenseToolExecutor,
  parseComputerActionCall,
} from './tools';
import { locateElementOnScreen } from './visionGrounder';

export interface LiveCallbacks {
  onStateChange: (state: LiveSessionState, detail?: string) => void;
  onVolume: (inputLevel: number, outputLevel: number) => void;
  onTranscript: (role: 'user' | 'model', text: string) => void;
  onHighlights: (items: HighlightTarget[]) => void;
  onClearHighlights: () => void;
  onSteps: (steps: CoachStep[]) => void;
  onActionPill: (pill: ActionPill) => void;
  onContextUpdate: (env: LocalEnvSnapshot) => void;
  onPendingAction?: (pending: PendingComputerAction | null) => void;
  onComputerUseModeChange?: (mode: ComputerUseMode) => void;
  onComputerActionNotice?: (message: string, isError?: boolean) => void;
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
  private activeApiKey: string | null = null;
  private state: LiveSessionState = 'idle';
  private muted = false;
  private screenEnabled = true;
  private selectedSourceId: string | null = null;
  private computerUseMode: ComputerUseMode = 'coach';
  private pendingAction: PendingComputerAction | null = null;
  private pendingResolver: ((approved: boolean) => void) | null = null;
  private actionSeq = 0;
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

  getComputerUseMode(): ComputerUseMode {
    return this.computerUseMode;
  }

  setComputerUseMode(mode: ComputerUseMode): void {
    this.computerUseMode = mode;
    if (mode === 'coach' && this.pendingResolver) {
      this.resolvePendingAction(false);
    }
    this.callbacks.onComputerUseModeChange?.(mode);
  }

  approvePendingAction(actionId?: string): void {
    if (!this.pendingAction) return;
    if (actionId && this.pendingAction.id !== actionId) return;
    this.resolvePendingAction(true);
  }

  rejectPendingAction(actionId?: string): void {
    if (!this.pendingAction) return;
    if (actionId && this.pendingAction.id !== actionId) return;
    this.resolvePendingAction(false);
  }

  emergencyStopComputerUse(): void {
    this.resolvePendingAction(false);
    this.computerUseMode = 'coach';
    this.callbacks.onComputerUseModeChange?.('coach');
    this.callbacks.onClearHighlights();
    this.callbacks.onComputerActionNotice?.('Computer Use stopped — back to Coach mode.');
  }

  private resolvePendingAction(approved: boolean): void {
    const resolver = this.pendingResolver;
    this.pendingResolver = null;
    this.pendingAction = null;
    this.callbacks.onPendingAction?.(null);
    if (resolver) {
      resolver(approved);
    }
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
      this.activeApiKey = apiKey.trim();

      window.glense.logSessionEvent({
        kind: 'session_start',
        text: `Model=${MODEL_ID} Mode=${this.computerUseMode}`,
        meta: {
          domain: env.domain,
          activeApp: env.activeApp,
          gcloudProject: env.gcloudProject,
        },
      });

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
        maxWidth: 1024,
        quality: 0.6,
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
        const toolName = ev.name ?? '';
        const rawArgs = (ev.arguments ?? {}) as Record<string, unknown>;
        if (COMPUTER_USE_TOOL_NAMES.has(toolName)) {
          void this.handleComputerUseCall(conn, {
            call_id: ev.call_id,
            name: toolName,
            arguments: rawArgs,
          });
          break;
        }
        if (toolName === 'highlight_target') {
          void this.handleGroundedHighlightCall(conn, {
            call_id: ev.call_id,
            name: toolName,
            arguments: rawArgs,
          });
          break;
        }
        const resultEvent = this.toolExecutor.handleFunctionCall({
          call_id: ev.call_id,
          name: toolName,
          arguments: rawArgs,
        });
        window.glense.logSessionEvent({
          kind: 'tool',
          text: toolName,
          meta: rawArgs,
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

  private async handleGroundedHighlightCall(
    conn: LiveInteractionConn,
    call: { call_id?: string; name: string; arguments: Record<string, unknown> }
  ): Promise<void> {
    const args = { ...call.arguments };
    const label = typeof args.label === 'string' ? args.label.trim() : '';
    let groundedMeta: Record<string, unknown> = { label };

    if (label && this.activeApiKey && this.screenEnabled) {
      const snapshot = this.screen.captureSnapshotNow(1280, 0.72);
      if (snapshot) {
        const box = await locateElementOnScreen(this.activeApiKey, snapshot, label);
        if (box?.found) {
          const style = args.style === 'box' || args.style === 'pulse' ? args.style : 'arrow';
          args.style = style;
          if (style === 'box') {
            args.x = box.x;
            args.y = box.y;
            args.w = box.w;
            args.h = box.h;
          } else {
            args.x = box.cx;
            args.y = box.cy;
          }
          groundedMeta = {
            label,
            grounded: true,
            latencyMs: box.latencyMs,
            cx: Math.round(box.cx),
            cy: Math.round(box.cy),
          };
        }
      }
    }

    const resultEvent = this.toolExecutor.handleFunctionCall({
      call_id: call.call_id,
      name: call.name,
      arguments: args,
    });
    window.glense.logSessionEvent({
      kind: 'tool',
      text: 'highlight_target',
      meta: groundedMeta,
    });
    void conn.send(resultEvent).catch(() => {
      // Ignore if socket closed
    });
  }

  private async handleComputerUseCall(
    conn: LiveInteractionConn,
    call: { call_id?: string; name: string; arguments: Record<string, unknown> }
  ): Promise<void> {
    const args = { ...call.arguments };

    // Fast Flash vision-grounding snap for click_at / scroll_at when a label is provided
    let groundedInfo: Record<string, unknown> = {};
    const label = typeof args.label === 'string' ? args.label.trim() : '';
    if (
      (call.name === 'click_at' || call.name === 'scroll_at') &&
      label &&
      this.activeApiKey &&
      this.screenEnabled
    ) {
      const snapshot = this.screen.captureSnapshotNow(1280, 0.72);
      if (snapshot) {
        const box = await locateElementOnScreen(this.activeApiKey, snapshot, label);
        if (box?.found) {
          args.x = box.cx;
          args.y = box.cy;
          groundedInfo = {
            grounded: true,
            latencyMs: box.latencyMs,
            x: Math.round(box.cx),
            y: Math.round(box.cy),
          };
        }
      }
    }

    const parsed = parseComputerActionCall(call.name, args);
    const sendResult = (result: Record<string, unknown>, isError = false) => {
      void conn
        .send({
          event_type: 'function_result',
          call_id: call.call_id,
          name: call.name,
          is_error: isError,
          result,
        })
        .catch(() => {
          // Ignore if socket closed
        });
    };

    if (!parsed) {
      sendResult({ error: `Invalid arguments for ${call.name}` }, true);
      return;
    }

    const { action, summary } = parsed;

    const previewHighlight = (act: ComputerAction, labelSuffix = '') => {
      if (act.kind === 'click' || act.kind === 'scroll') {
        this.callbacks.onHighlights([
          {
            id: `cu-${Date.now()}`,
            x: act.x,
            y: act.y,
            w: 60,
            h: 60,
            label: `${act.label || summary}${labelSuffix}`.trim(),
            style: 'arrow',
            createdAt: Date.now(),
          },
        ]);
      }
    };

    // 1. Coach mode (default): never touch mouse/keyboard; point visually instead
    if (this.computerUseMode === 'coach') {
      previewHighlight(action);
      this.callbacks.onComputerActionNotice?.(
        `Blocked "${summary}" — switch mode to Confirm or Auto to allow Computer Use.`
      );
      sendResult({
        ok: false,
        blocked: true,
        reason:
          'Computer Use is currently in Coach mode. Highlighted target visually; ask user to switch gLense to Confirm or Auto mode.',
      });
      return;
    }

    // 2. Confirm mode: highlight target & wait for user Approve / Skip in HUD
    if (this.computerUseMode === 'confirm') {
      previewHighlight(action);
      // Cancel any superseded pending action
      if (this.pendingResolver) {
        this.resolvePendingAction(false);
      }
      this.actionSeq += 1;
      const pending: PendingComputerAction = {
        id: `act-${Date.now()}-${this.actionSeq}`,
        callId: call.call_id,
        toolName: call.name,
        action,
        summary,
        createdAt: Date.now(),
      };
      this.pendingAction = pending;
      this.callbacks.onPendingAction?.(pending);

      const approved = await new Promise<boolean>((resolve) => {
        this.pendingResolver = resolve;
      });

      if (!approved) {
        this.callbacks.onClearHighlights();
        sendResult({ ok: false, cancelledByUser: true });
        return;
      }
    } else {
      // 3. Autopilot mode: show brief visual indicator before executing
      previewHighlight(action);
    }

    const execResult = await window.glense.runComputerAction(action);
    window.glense.logSessionEvent({
      kind: 'computer_action',
      text: `${execResult.ok ? 'OK' : 'FAIL'} ${summary}`,
      meta: { mode: this.computerUseMode, ...groundedInfo, error: execResult.error },
    });
    if (execResult.ok) {
      this.callbacks.onComputerActionNotice?.(`✦ Executed: ${summary}`, false);
      sendResult({ ok: true, executed: true, summary });
    } else {
      this.callbacks.onComputerActionNotice?.(
        execResult.error || `Failed: ${summary}`,
        true
      );
      sendResult(
        {
          ok: false,
          error: execResult.error || 'Action failed',
          needsAccessibility: Boolean(execResult.needsAccessibility),
        },
        true
      );
    }
  }

  private async teardown(completeServer: boolean): Promise<void> {
    if (this.conn) {
      window.glense.logSessionEvent({
        kind: 'session_end',
        text: completeServer ? 'User stopped session' : 'Session ended',
      });
    }
    this.activeApiKey = null;
    this.resolvePendingAction(false);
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
