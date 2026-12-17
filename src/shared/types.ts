export const MODEL_ID = 'gemini-live-duplex-1' as const;

export type HighlightStyle = 'arrow' | 'box' | 'pulse';

export interface HighlightTarget {
  id: string;
  /** Normalized horizontal coordinate (0..1000) */
  x: number;
  /** Normalized vertical coordinate (0..1000) */
  y: number;
  /** Normalized width (0..1000) */
  w: number;
  /** Normalized height (0..1000) */
  h: number;
  label: string;
  style: HighlightStyle;
  createdAt: number;
}

export interface CoachStep {
  id: string;
  text: string;
  done: boolean;
}

export type ActionPillKind = 'copy_cli' | 'open_url';

export interface ActionPill {
  id: string;
  kind: ActionPillKind;
  label: string;
  value: string;
  description?: string;
}

export type ContextDomain =
  | 'antigravity'
  | 'gcp'
  | 'aistudio'
  | 'firebase'
  | 'general';

export interface LocalEnvSnapshot {
  gcloudProject: string | null;
  gcloudRegion: string | null;
  gcloudAccount: string | null;
  antigravityPlugins: string[];
  activeApp: string;
  activeWindowTitle: string;
  domain: ContextDomain;
}

export type LiveSessionState = 'idle' | 'connecting' | 'live' | 'error';

export type ApiKeySource = 'env' | 'store' | 'gcp-secret-manager' | 'none';

export interface ApiKeyStatus {
  configured: boolean;
  source: ApiKeySource;
}

export type ComputerUseMode = 'coach' | 'confirm' | 'auto';

export type ComputerAction =
  | {
      kind: 'click';
      /** Normalized 0..1000 x coordinate on active shared display */
      x: number;
      /** Normalized 0..1000 y coordinate on active shared display */
      y: number;
      button?: 'left' | 'right';
      clicks?: 1 | 2;
      label?: string;
    }
  | {
      kind: 'type';
      text: string;
      label?: string;
    }
  | {
      kind: 'key';
      key: string;
      modifiers?: Array<'cmd' | 'shift' | 'alt' | 'ctrl'>;
      label?: string;
    }
  | {
      kind: 'scroll';
      x: number;
      y: number;
      deltaY: number;
      deltaX?: number;
      label?: string;
    };

export interface PendingComputerAction {
  id: string;
  callId?: string;
  toolName: string;
  action: ComputerAction;
  summary: string;
  createdAt: number;
}

export interface ComputerActionResult {
  ok: boolean;
  error?: string;
  needsAccessibility?: boolean;
}

export interface UiElementMatch {
  found: boolean;
  cx?: number;
  cy?: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  title?: string;
  role?: string;
  score?: number;
  latencyMs: number;
}

export interface DesktopSourceInfo {
  id: string;
  name: string;
  displayId?: string;
  thumbnailDataUrl?: string;
}

export const IPC_CHANNELS = {
  GET_API_KEY_STATUS: 'glense:get-api-key-status',
  GET_API_KEY: 'glense:get-api-key',
  SAVE_API_KEY: 'glense:save-api-key',
  CLEAR_API_KEY: 'glense:clear-api-key',
  GET_DESKTOP_SOURCES: 'glense:get-desktop-sources',
  GET_LOCAL_ENV: 'glense:get-local-env',
  GET_SYSTEM_PROMPT: 'glense:get-system-prompt',
  COPY_TEXT: 'glense:copy-text',
  OPEN_EXTERNAL: 'glense:open-external',
  SEND_OVERLAY_HIGHLIGHTS: 'glense:send-overlay-highlights',
  CLEAR_OVERLAY_HIGHLIGHTS: 'glense:clear-overlay-highlights',
  SEND_OVERLAY_LIVE_STATE: 'glense:send-overlay-live-state',
  OVERLAY_HIGHLIGHTS_UPDATED: 'glense:overlay-highlights-updated',
  OVERLAY_LIVE_STATE_UPDATED: 'glense:overlay-live-state-updated',
  TOGGLE_SESSION: 'glense:toggle-session',
  EMERGENCY_STOP_COMPUTER_USE: 'glense:emergency-stop-computer-use',
  CHECK_ACCESSIBILITY: 'glense:check-accessibility',
  OPEN_ACCESSIBILITY_SETTINGS: 'glense:open-accessibility-settings',
  RUN_COMPUTER_ACTION: 'glense:run-computer-action',
  FIND_UI_ELEMENT: 'glense:find-ui-element',
  LOG_SESSION_EVENT: 'glense:log-session-event',
  SET_HUD_EXPANDED: 'glense:set-hud-expanded',
  SET_OVERLAY_DISPLAY: 'glense:set-overlay-display',
  QUIT_APP: 'glense:quit-app',
} as const;

export interface GlenseBridge {
  getApiKeyStatus(): Promise<ApiKeyStatus>;
  getApiKey(): Promise<string | null>;
  saveApiKey(key: string): Promise<{ ok: boolean; error?: string }>;
  clearApiKey(): Promise<{ ok: boolean }>;
  getDesktopSources(): Promise<DesktopSourceInfo[]>;
  getLocalEnv(): Promise<LocalEnvSnapshot>;
  getSystemPrompt(env: LocalEnvSnapshot): Promise<string>;
  copyText(text: string): Promise<boolean>;
  openExternal(url: string): Promise<boolean>;
  sendOverlayHighlights(items: HighlightTarget[]): void;
  clearOverlayHighlights(): void;
  sendOverlayLiveState(isLive: boolean): void;
  onOverlayHighlights(cb: (items: HighlightTarget[]) => void): () => void;
  onOverlayLiveState(cb: (isLive: boolean) => void): () => void;
  onToggleSession(cb: () => void): () => void;
  onEmergencyStopComputerUse(cb: () => void): () => void;
  checkAccessibility(prompt?: boolean): Promise<boolean>;
  openAccessibilitySettings(): Promise<boolean>;
  runComputerAction(action: ComputerAction): Promise<ComputerActionResult>;
  findUiElement(query: string): Promise<UiElementMatch>;
  logSessionEvent(entry: {
    kind: 'session_start' | 'session_end' | 'transcript' | 'tool' | 'computer_action' | 'error';
    role?: 'user' | 'model' | 'system';
    text: string;
    meta?: Record<string, unknown>;
  }): void;
  setHudExpanded(expanded: boolean): void;
  setOverlayDisplay(displayId: string): Promise<void>;
  quitApp(): void;
}

declare global {
  interface Window {
    glense: GlenseBridge;
  }
}
