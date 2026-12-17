import {
  ActionPill,
  ApiKeySource,
  CoachStep,
  ComputerUseMode,
  ContextDomain,
  DesktopSourceInfo,
  HighlightTarget,
  LiveSessionState,
  LocalEnvSnapshot,
  MODEL_ID,
  PendingComputerAction,
} from '../../shared/types';
import { GlenseLiveController } from '../live/controller';

const DOMAIN_LABELS: Record<ContextDomain, string> = {
  antigravity: 'Antigravity',
  gcp: 'GCP Console',
  aistudio: 'AI Studio',
  firebase: 'Firebase',
  general: 'Desktop',
};

const SOURCE_LABELS: Record<ApiKeySource, string> = {
  env: '.ENV',
  store: 'KEYCHAIN',
  'gcp-secret-manager': 'GCP SECRET',
  none: 'MISSING',
};

const MAX_TRANSCRIPT_ITEMS = 40;
const MAX_ACTION_PILLS = 6;

interface TranscriptItem {
  role: 'user' | 'model';
  text: string;
}

class GlenseHudApp {
  private readonly root = document.getElementById('hud-root') as HTMLDivElement;
  private readonly orbBtn = document.getElementById('orb-btn') as HTMLButtonElement;
  private readonly orbSpark = document.getElementById('orb-spark') as HTMLSpanElement;
  private readonly ctaLabel = document.getElementById('cta-label') as HTMLSpanElement;
  private readonly stateChip = document.getElementById('state-chip') as HTMLSpanElement;
  private readonly contextDomain = document.getElementById('context-domain') as HTMLSpanElement;
  private readonly contextBadge = document.getElementById('context-badge') as HTMLSpanElement;
  private readonly projectChip = document.getElementById('project-chip') as HTMLSpanElement;

  private readonly muteBtn = document.getElementById('mute-btn') as HTMLButtonElement;
  private readonly iconMicOn = this.muteBtn.querySelector('.icon-mic-on') as SVGElement;
  private readonly iconMicOff = this.muteBtn.querySelector('.icon-mic-off') as SVGElement;
  private readonly pickScreenBtn = document.getElementById('pick-screen-btn') as HTMLButtonElement;
  private readonly killScreenBtn = document.getElementById('kill-screen-btn') as HTMLButtonElement;
  private readonly clearHighlightsBtn = document.getElementById(
    'clear-highlights-btn'
  ) as HTMLButtonElement;
  private readonly settingsBtn = document.getElementById('settings-btn') as HTMLButtonElement;
  private readonly expandBtn = document.getElementById('expand-btn') as HTMLButtonElement;
  private readonly quitBtn = document.getElementById('quit-btn') as HTMLButtonElement;

  private readonly statusBanner = document.getElementById('status-banner') as HTMLDivElement;
  private readonly statusBannerText = document.getElementById(
    'status-banner-text'
  ) as HTMLSpanElement;

  private readonly drawer = document.getElementById('hud-drawer') as HTMLElement;
  private readonly pendingActionSection = document.getElementById(
    'pending-action-section'
  ) as HTMLElement;
  private readonly pendingActionSummary = document.getElementById(
    'pending-action-summary'
  ) as HTMLParagraphElement;
  private readonly approveActionBtn = document.getElementById(
    'approve-action-btn'
  ) as HTMLButtonElement;
  private readonly rejectActionBtn = document.getElementById(
    'reject-action-btn'
  ) as HTMLButtonElement;
  private readonly cuAccessBtn = document.getElementById('cu-access-btn') as HTMLButtonElement;
  private readonly cuSegBtns: HTMLButtonElement[];
  private readonly settingsPanel = document.getElementById('settings-panel') as HTMLElement;
  private readonly keySourceBadge = document.getElementById('key-source-badge') as HTMLSpanElement;
  private readonly modelBadge = document.getElementById('model-badge') as HTMLSpanElement;
  private readonly testPointerBtn = document.getElementById(
    'test-pointer-btn'
  ) as HTMLButtonElement;
  private readonly apiKeyForm = document.getElementById('api-key-form') as HTMLFormElement;
  private readonly apiKeyInput = document.getElementById('api-key-input') as HTMLInputElement;
  private readonly clearKeyBtn = document.getElementById('clear-key-btn') as HTMLButtonElement;
  private readonly keyFeedback = document.getElementById('key-feedback') as HTMLParagraphElement;

  private readonly screenPickerPanel = document.getElementById(
    'screen-picker-panel'
  ) as HTMLElement;
  private readonly screenPickerGrid = document.getElementById(
    'screen-picker-grid'
  ) as HTMLDivElement;
  private readonly refreshScreensBtn = document.getElementById(
    'refresh-screens-btn'
  ) as HTMLButtonElement;

  private readonly stepsSection = document.getElementById('steps-section') as HTMLElement;
  private readonly stepsProgress = document.getElementById('steps-progress') as HTMLSpanElement;
  private readonly stepsList = document.getElementById('steps-list') as HTMLUListElement;

  private readonly actionsSection = document.getElementById('actions-section') as HTMLElement;
  private readonly actionsList = document.getElementById('actions-list') as HTMLDivElement;
  private readonly clearActionsBtn = document.getElementById(
    'clear-actions-btn'
  ) as HTMLButtonElement;

  private readonly transcriptFeed = document.getElementById('transcript-feed') as HTMLDivElement;
  private readonly transcriptEmpty = document.getElementById('transcript-empty') as HTMLDivElement;

  private readonly waveBars: HTMLSpanElement[];

  private readonly controller: GlenseLiveController;
  private sessionState: LiveSessionState = 'idle';
  private isExpanded = false;
  private isSettingsOpen = false;
  private isScreenPickerOpen = false;
  private isMuted = false;
  private isScreenEnabled = true;
  private apiKeyConfigured = false;
  private availableSources: DesktopSourceInfo[] = [];
  private selectedSourceId: string | null = null;

  private steps: CoachStep[] = [];
  private actionPills: ActionPill[] = [];
  private transcript: TranscriptItem[] = [];

  private inputLevel = 0;
  private outputLevel = 0;
  private smoothInput = 0;
  private smoothOutput = 0;
  private wavePhase = 0;
  private rafId: number | null = null;
  private testPointerTimer: number | null = null;
  private unsubscribeToggle: (() => void) | null = null;
  private unsubscribeEmergencyStop: (() => void) | null = null;
  private pendingAction: PendingComputerAction | null = null;
  private computerUseMode: ComputerUseMode = 'coach';

  constructor() {
    this.waveBars = Array.from(document.querySelectorAll<HTMLSpanElement>('#waveform .wave-bar'));
    this.cuSegBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-cu-mode]'));
    this.modelBadge.textContent = MODEL_ID;

    this.controller = new GlenseLiveController({
      onStateChange: (state, detail) => this.handleStateChange(state, detail),
      onVolume: (input, output) => {
        this.inputLevel = Math.max(0, Math.min(1, input));
        this.outputLevel = Math.max(0, Math.min(1, output));
      },
      onTranscript: (role, text) => this.handleTranscript(role, text),
      onHighlights: (items) => this.handleHighlights(items),
      onClearHighlights: () => this.handleClearHighlights(),
      onSteps: (steps) => this.handleSteps(steps),
      onActionPill: (pill) => this.handleActionPill(pill),
      onContextUpdate: (env) => this.handleContextUpdate(env),
      onPendingAction: (pending) => this.handlePendingAction(pending),
      onComputerUseModeChange: (mode) => this.syncComputerUseUi(mode),
      onComputerActionNotice: (msg) => this.showBanner(msg),
    });

    this.bindEvents();
    this.startWaveformLoop();
    void this.bootstrap();
  }

  private bindEvents(): void {
    this.orbBtn.addEventListener('click', () => {
      void this.toggleSession();
    });

    this.muteBtn.addEventListener('click', () => {
      this.setMuted(!this.isMuted);
    });

    this.pickScreenBtn.addEventListener('click', () => {
      void this.toggleScreenPicker();
    });

    this.refreshScreensBtn.addEventListener('click', () => {
      void this.refreshScreens();
    });

    this.killScreenBtn.addEventListener('click', () => {
      void this.toggleScreenEnabled();
    });

    this.clearHighlightsBtn.addEventListener('click', () => {
      this.cancelTestPointerTimer();
      window.glense.clearOverlayHighlights();
      this.clearHighlightsBtn.classList.remove('is-active');
    });

    this.testPointerBtn.addEventListener('click', () => {
      this.triggerTestPointer();
    });

    this.settingsBtn.addEventListener('click', () => {
      this.toggleSettings();
    });

    this.expandBtn.addEventListener('click', () => {
      this.setExpanded(!this.isExpanded);
    });

    this.quitBtn.addEventListener('click', () => {
      window.glense.quitApp();
    });

    this.apiKeyForm.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.saveApiKey();
    });

    this.clearKeyBtn.addEventListener('click', () => {
      void this.clearApiKey();
    });

    this.clearActionsBtn.addEventListener('click', () => {
      this.actionPills = [];
      this.renderActionPills();
    });

    for (const btn of this.cuSegBtns) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.cuMode as ComputerUseMode | undefined;
        if (mode === 'coach' || mode === 'confirm' || mode === 'auto') {
          void this.selectComputerUseMode(mode);
        }
      });
    }

    this.approveActionBtn.addEventListener('click', () => {
      if (this.pendingAction) {
        this.controller.approvePendingAction(this.pendingAction.id);
      }
    });

    this.rejectActionBtn.addEventListener('click', () => {
      if (this.pendingAction) {
        this.controller.rejectPendingAction(this.pendingAction.id);
      }
    });

    this.cuAccessBtn.addEventListener('click', () => {
      void window.glense.openAccessibilitySettings();
    });

    this.unsubscribeToggle = window.glense.onToggleSession(() => {
      void this.toggleSession();
    });

    this.unsubscribeEmergencyStop = window.glense.onEmergencyStopComputerUse(() => {
      this.controller.emergencyStopComputerUse();
    });

    window.addEventListener('beforeunload', () => {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
      }
      if (this.unsubscribeToggle) {
        this.unsubscribeToggle();
      }
      if (this.unsubscribeEmergencyStop) {
        this.unsubscribeEmergencyStop();
      }
    });
  }

  private async bootstrap(): Promise<void> {
    await Promise.all([this.refreshApiKeyStatus(), this.refreshInitialContext()]);
  }

  private async refreshApiKeyStatus(): Promise<void> {
    try {
      const status = await window.glense.getApiKeyStatus();
      this.apiKeyConfigured = status.configured;
      this.keySourceBadge.textContent = SOURCE_LABELS[status.source] ?? 'UNKNOWN';
      this.keySourceBadge.classList.toggle('is-ok', status.configured);
      this.keySourceBadge.classList.toggle('is-missing', !status.configured);
      this.settingsBtn.classList.toggle('has-alert', !status.configured);

      if (!status.configured) {
        this.isSettingsOpen = true;
        this.settingsPanel.classList.remove('hidden');
        this.settingsBtn.classList.add('is-active');
        this.settingsBtn.setAttribute('aria-pressed', 'true');
        this.setExpanded(true);
      }
    } catch {
      this.keySourceBadge.textContent = 'UNAVAILABLE';
      this.keySourceBadge.classList.add('is-missing');
    }
  }

  private async refreshInitialContext(): Promise<void> {
    try {
      const env = await window.glense.getLocalEnv();
      this.handleContextUpdate(env);
    } catch {
      // Ignore if environment probe isn't ready yet
    }
  }

  private async toggleSession(): Promise<void> {
    if (this.controller.isRunning() || this.sessionState === 'connecting') {
      await this.controller.stop();
      return;
    }

    if (!this.apiKeyConfigured) {
      await this.refreshApiKeyStatus();
      if (!this.apiKeyConfigured) {
        this.isSettingsOpen = true;
        this.settingsPanel.classList.remove('hidden');
        this.settingsBtn.classList.add('is-active');
        this.settingsBtn.setAttribute('aria-pressed', 'true');
        this.setExpanded(true);
        this.showBanner('Add a GEMINI_API_KEY to start a gLense Live session.');
        this.apiKeyInput.focus();
        return;
      }
    }

    this.hideBanner();
    this.isScreenEnabled = true;
    this.syncKillScreenUi();
    try {
      await this.controller.start();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.handleStateChange('error', msg);
    }
  }

  private async toggleScreenEnabled(): Promise<void> {
    const nextEnabled = !this.isScreenEnabled;
    this.isScreenEnabled = nextEnabled;
    this.syncKillScreenUi();

    try {
      await this.controller.setScreenEnabled(nextEnabled);
    } catch (err) {
      this.isScreenEnabled = !nextEnabled;
      this.syncKillScreenUi();
      const msg = err instanceof Error ? err.message : String(err);
      this.showBanner(`Could not toggle screen capture: ${msg}`);
      return;
    }

    const isLive = this.sessionState === 'live';
    window.glense.sendOverlayLiveState(isLive && this.isScreenEnabled);
    if (!nextEnabled) {
      window.glense.clearOverlayHighlights();
      this.clearHighlightsBtn.classList.remove('is-active');
    }
    if (isLive) {
      this.stateChip.textContent = this.isScreenEnabled ? 'SHARING' : 'VOICE';
    }
  }

  private syncKillScreenUi(): void {
    const killed = !this.isScreenEnabled;
    this.killScreenBtn.classList.toggle('is-killed', killed);
    this.killScreenBtn.setAttribute('aria-pressed', String(killed));
    this.killScreenBtn.title = killed
      ? 'Resume Screen Share'
      : 'Kill Screen Share (stop sending screen)';
  }

  private setMuted(muted: boolean): void {
    this.isMuted = muted;
    this.controller.setMuted(muted);
    this.muteBtn.classList.toggle('is-muted', muted);
    this.muteBtn.setAttribute('aria-pressed', String(muted));
    this.muteBtn.title = muted ? 'Unmute Microphone' : 'Mute Microphone';
    this.iconMicOn.classList.toggle('hidden', muted);
    this.iconMicOff.classList.toggle('hidden', !muted);
  }

  private async toggleScreenPicker(): Promise<void> {
    this.isScreenPickerOpen = !this.isScreenPickerOpen;
    this.screenPickerPanel.classList.toggle('hidden', !this.isScreenPickerOpen);
    this.pickScreenBtn.classList.toggle('is-active', this.isScreenPickerOpen);
    this.pickScreenBtn.setAttribute('aria-pressed', String(this.isScreenPickerOpen));

    if (this.isScreenPickerOpen) {
      this.setExpanded(true);
      await this.refreshScreens();
    }
  }

  private async refreshScreens(): Promise<void> {
    this.screenPickerGrid.replaceChildren();
    const loading = document.createElement('div');
    loading.className = 'screen-picker-empty';
    loading.textContent = 'Scanning connected displays…';
    this.screenPickerGrid.append(loading);

    try {
      const sources = await window.glense.getDesktopSources();
      this.availableSources = Array.isArray(sources) ? sources : [];
      const currentFromController = this.controller.getSelectedSourceId();
      if (currentFromController) {
        this.selectedSourceId = currentFromController;
      } else if (
        this.availableSources.length > 0 &&
        (!this.selectedSourceId ||
          !this.availableSources.some((s) => s.id === this.selectedSourceId))
      ) {
        this.selectedSourceId = this.availableSources[0].id;
      }
      this.renderScreenPicker();
    } catch {
      this.screenPickerGrid.replaceChildren();
      const errEl = document.createElement('div');
      errEl.className = 'screen-picker-empty';
      errEl.textContent =
        'Could not list displays. Check macOS Screen Recording permission in System Settings.';
      this.screenPickerGrid.append(errEl);
    }
  }

  private renderScreenPicker(): void {
    this.screenPickerGrid.replaceChildren();

    if (this.availableSources.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'screen-picker-empty';
      empty.textContent = 'No displays detected. Click Refresh to re-scan.';
      this.screenPickerGrid.append(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const source of this.availableSources) {
      const isSelected = source.id === this.selectedSourceId;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `screen-card no-drag${isSelected ? ' is-selected' : ''}`;
      card.title = `Share ${source.name}`;

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'screen-thumb-wrap';

      if (source.thumbnailDataUrl) {
        const img = document.createElement('img');
        img.className = 'screen-thumb';
        img.src = source.thumbnailDataUrl;
        img.alt = source.name;
        thumbWrap.append(img);
      } else {
        const fallback = document.createElement('span');
        fallback.className = 'screen-thumb-fallback';
        fallback.textContent = source.name;
        thumbWrap.append(fallback);
      }

      const footer = document.createElement('div');
      footer.className = 'screen-card-footer';

      const name = document.createElement('span');
      name.className = 'screen-card-name';
      name.textContent = source.name;
      footer.append(name);

      if (isSelected) {
        const badge = document.createElement('span');
        badge.className = 'screen-active-badge';
        badge.textContent = 'Active';
        footer.append(badge);
      }

      card.append(thumbWrap, footer);

      card.addEventListener('click', () => {
        void this.selectScreen(source);
      });

      fragment.append(card);
    }

    this.screenPickerGrid.append(fragment);
  }

  private async selectScreen(source: DesktopSourceInfo): Promise<void> {
    this.selectedSourceId = source.id;
    this.renderScreenPicker();

    try {
      await this.controller.setSelectedSource(source.id);
      if (source.displayId) {
        await window.glense.setOverlayDisplay(source.displayId);
      }
      this.hideBanner();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.showBanner(`Could not switch display: ${msg}`);
    }
  }

  private toggleSettings(): void {
    this.isSettingsOpen = !this.isSettingsOpen;
    this.settingsPanel.classList.toggle('hidden', !this.isSettingsOpen);
    this.settingsBtn.classList.toggle('is-active', this.isSettingsOpen);
    this.settingsBtn.setAttribute('aria-pressed', String(this.isSettingsOpen));

    if (this.isSettingsOpen) {
      this.setExpanded(true);
      void this.refreshApiKeyStatus();
    }
  }

  private setExpanded(expanded: boolean): void {
    if (this.isExpanded === expanded) return;
    this.isExpanded = expanded;
    this.root.dataset.expanded = String(expanded);
    this.drawer.classList.toggle('hidden', !expanded);
    this.expandBtn.setAttribute('aria-expanded', String(expanded));
    window.glense.setHudExpanded(expanded);
  }

  private handleStateChange(state: LiveSessionState, detail?: string): void {
    this.sessionState = state;
    this.root.dataset.state = state;

    const labelMap: Record<LiveSessionState, string> = {
      idle: 'IDLE',
      connecting: 'LINKING',
      live: this.isScreenEnabled ? 'SHARING' : 'VOICE',
      error: 'ERROR',
    };
    const ctaMap: Record<LiveSessionState, string> = {
      idle: 'Share',
      connecting: 'Linking…',
      live: 'Stop',
      error: 'Retry',
    };
    this.stateChip.textContent = labelMap[state];
    this.ctaLabel.textContent = ctaMap[state];
    this.orbSpark.textContent = '✦';
    this.orbBtn.title =
      state === 'live'
        ? 'Stop Live Voice & Screen Share (⌥Space)'
        : 'Start Live Voice & Screen Share (⌥Space)';

    if (state === 'idle') {
      this.isScreenEnabled = true;
      this.syncKillScreenUi();
    }

    window.glense.sendOverlayLiveState(state === 'live' && this.isScreenEnabled);

    if (state === 'idle') {
      this.inputLevel = 0;
      this.outputLevel = 0;
      this.clearHighlightsBtn.classList.remove('is-active');
      if (!detail) {
        this.hideBanner();
      }
    } else if (state === 'live') {
      this.hideBanner();
    } else if (state === 'error') {
      this.showBanner(detail || 'Live session encountered an error.');
      this.setExpanded(true);
    } else if (detail) {
      this.showBanner(detail);
    }
  }

  private handleContextUpdate(env: LocalEnvSnapshot): void {
    const domainLabel = DOMAIN_LABELS[env.domain] ?? 'Desktop';
    this.contextDomain.textContent = domainLabel;
    this.contextBadge.title = env.activeWindowTitle
      ? `${env.activeApp} — ${env.activeWindowTitle}`
      : env.activeApp || domainLabel;

    if (env.gcloudProject) {
      this.projectChip.textContent = env.gcloudProject;
      this.projectChip.title = `gcloud project: ${env.gcloudProject}${
        env.gcloudRegion ? ` (${env.gcloudRegion})` : ''
      }`;
      this.projectChip.classList.remove('hidden');
    } else {
      this.projectChip.classList.add('hidden');
    }
  }

  private triggerTestPointer(): void {
    this.cancelTestPointerTimer();
    const now = Date.now();
    const sampleTargets: HighlightTarget[] = [
      {
        id: `test-arrow-${now}`,
        x: 420,
        y: 340,
        w: 0,
        h: 0,
        label: 'Glense Pointer Ready',
        style: 'arrow',
        createdAt: now,
      },
      {
        id: `test-box-${now}`,
        x: 520,
        y: 280,
        w: 180,
        h: 96,
        label: 'Target Highlight Zone',
        style: 'box',
        createdAt: now,
      },
    ];

    window.glense.sendOverlayHighlights(sampleTargets);
    this.clearHighlightsBtn.classList.add('is-active');
    this.testPointerBtn.textContent = '✦ Showing…';

    this.testPointerTimer = window.setTimeout(() => {
      this.testPointerTimer = null;
      this.testPointerBtn.textContent = '✦ Test Pointer';
      window.glense.clearOverlayHighlights();
      this.clearHighlightsBtn.classList.remove('is-active');
    }, 4000);
  }

  private cancelTestPointerTimer(): void {
    if (this.testPointerTimer !== null) {
      window.clearTimeout(this.testPointerTimer);
      this.testPointerTimer = null;
      this.testPointerBtn.textContent = '✦ Test Pointer';
    }
  }

  private handleHighlights(items: HighlightTarget[]): void {
    window.glense.sendOverlayHighlights(items);
    this.clearHighlightsBtn.classList.toggle('is-active', items.length > 0);
  }

  private handleClearHighlights(): void {
    window.glense.clearOverlayHighlights();
    this.clearHighlightsBtn.classList.remove('is-active');
  }

  private handleSteps(steps: CoachStep[]): void {
    this.steps = steps;
    this.renderSteps();
    if (steps.length > 0) {
      this.setExpanded(true);
    }
  }

  private renderSteps(): void {
    if (this.steps.length === 0) {
      this.stepsSection.classList.add('hidden');
      this.stepsList.replaceChildren();
      return;
    }

    this.stepsSection.classList.remove('hidden');
    const doneCount = this.steps.filter((s) => s.done).length;
    this.stepsProgress.textContent = `${doneCount} / ${this.steps.length}`;
    this.stepsProgress.classList.toggle('is-ok', doneCount === this.steps.length);

    const fragment = document.createDocumentFragment();
    for (const step of this.steps) {
      const li = document.createElement('li');
      li.className = `step-item${step.done ? ' is-done' : ''}`;

      const mark = document.createElement('span');
      mark.className = 'step-mark';
      mark.textContent = step.done ? '✦' : '✧';

      const text = document.createElement('span');
      text.className = 'step-text';
      text.textContent = step.text;

      li.append(mark, text);
      fragment.append(li);
    }

    this.stepsList.replaceChildren(fragment);
  }

  private handleActionPill(pill: ActionPill): void {
    const existingIdx = this.actionPills.findIndex(
      (item) => item.id === pill.id || (item.kind === pill.kind && item.value === pill.value)
    );
    if (existingIdx >= 0) {
      this.actionPills.splice(existingIdx, 1);
    }
    this.actionPills.unshift(pill);
    if (this.actionPills.length > MAX_ACTION_PILLS) {
      this.actionPills.length = MAX_ACTION_PILLS;
    }
    this.renderActionPills();
    this.setExpanded(true);
  }

  private renderActionPills(): void {
    if (this.actionPills.length === 0) {
      this.actionsSection.classList.add('hidden');
      this.actionsList.replaceChildren();
      return;
    }

    this.actionsSection.classList.remove('hidden');
    const fragment = document.createDocumentFragment();

    for (const pill of this.actionPills) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'action-pill';

      const top = document.createElement('div');
      top.className = 'action-pill-top';

      const label = document.createElement('span');
      label.className = 'action-pill-label';
      label.textContent = pill.label;

      const tag = document.createElement('span');
      tag.className = 'action-pill-tag';
      tag.textContent = pill.kind === 'copy_cli' ? 'COPY CLI' : 'OPEN URL ↗';

      top.append(label, tag);

      const val = document.createElement('div');
      val.className = 'action-pill-value';
      val.textContent = pill.value;

      btn.append(top, val);

      if (pill.description) {
        const desc = document.createElement('div');
        desc.className = 'action-pill-desc';
        desc.textContent = pill.description;
        btn.append(desc);
      }

      btn.addEventListener('click', async () => {
        if (pill.kind === 'copy_cli') {
          const ok = await window.glense.copyText(pill.value);
          if (ok) {
            btn.classList.add('is-copied');
            tag.textContent = 'Copied ✦';
            window.setTimeout(() => {
              btn.classList.remove('is-copied');
              tag.textContent = 'COPY CLI';
            }, 1800);
          }
        } else {
          await window.glense.openExternal(pill.value);
        }
      });

      fragment.append(btn);
    }

    this.actionsList.replaceChildren(fragment);
  }

  private handleTranscript(role: 'user' | 'model', text: string): void {
    if (!text || !text.trim()) return;

    const last = this.transcript[this.transcript.length - 1];
    const trimmed = text.trim();

    if (last && last.role === role) {
      // Handle cumulative transcript updates if the API ever sends full prefixes
      if (trimmed.startsWith(last.text)) {
        last.text = trimmed;
      } else if (/[.!?]["')\]]*$/.test(last.text) && /^[A-Z0-9"'(]/.test(trimmed)) {
        // Persist completed sentence to local session log before starting next sentence
        window.glense.logSessionEvent({
          kind: 'transcript',
          role: last.role,
          text: last.text,
        });
        this.transcript.push({ role, text: trimmed });
        if (this.transcript.length > MAX_TRANSCRIPT_ITEMS) {
          this.transcript.shift();
        }
      } else {
        // Preserve leading space from model/STT delta tokens (fixes word blending!)
        const hasLeadingSpace = /^\s/.test(text);
        const startsWithPunct = /^[.,!?;:)'"\]]/.test(trimmed);
        const endsWithOpenOrSpace = /[\s\-/'("]$/.test(last.text);
        const needsSpace =
          last.text.length > 0 &&
          !endsWithOpenOrSpace &&
          (hasLeadingSpace || (!startsWithPunct && /[a-zA-Z0-9.,!?;:)]$/.test(last.text) && text === trimmed && text.length > 2));
        last.text = `${last.text}${needsSpace ? ' ' : ''}${trimmed}`.replace(/\s+/g, ' ');
      }
    } else {
      // Flush previous speaker's completed turn to local session log
      if (last) {
        window.glense.logSessionEvent({
          kind: 'transcript',
          role: last.role,
          text: last.text,
        });
      }
      this.transcript.push({ role, text: trimmed });
      if (this.transcript.length > MAX_TRANSCRIPT_ITEMS) {
        this.transcript.shift();
      }
    }

    this.renderTranscript();
  }

  private renderTranscript(): void {
    if (this.transcript.length === 0) {
      this.transcriptEmpty.classList.remove('hidden');
      return;
    }

    this.transcriptEmpty.classList.add('hidden');
    const fragment = document.createDocumentFragment();

    for (const item of this.transcript) {
      const row = document.createElement('div');
      row.className = `transcript-entry ${item.role === 'model' ? 'is-model' : 'is-user'}`;

      const roleEl = document.createElement('span');
      roleEl.className = 'transcript-role';
      roleEl.textContent = item.role === 'model' ? '✦ gLense' : 'YOU';

      const textEl = document.createElement('div');
      textEl.className = 'transcript-text';
      textEl.textContent = item.text;

      row.append(roleEl, textEl);
      fragment.append(row);
    }

    this.transcriptFeed.replaceChildren(fragment);
    this.transcriptFeed.scrollTop = this.transcriptFeed.scrollHeight;
  }

  private async saveApiKey(): Promise<void> {
    const rawKey = this.apiKeyInput.value.trim();
    if (!rawKey) {
      this.showKeyFeedback('Paste a valid GEMINI_API_KEY first.', true);
      return;
    }

    const res = await window.glense.saveApiKey(rawKey);
    if (res.ok) {
      this.apiKeyInput.value = '';
      this.showKeyFeedback('Saved to Keychain ✦', false);
      this.hideBanner();
      await this.refreshApiKeyStatus();
    } else {
      this.showKeyFeedback(res.error || 'Could not save API key.', true);
    }
  }

  private async clearApiKey(): Promise<void> {
    await window.glense.clearApiKey();
    this.apiKeyInput.value = '';
    this.showKeyFeedback('Cleared saved Keychain key.', false);
    await this.refreshApiKeyStatus();
  }

  private async selectComputerUseMode(mode: ComputerUseMode): Promise<void> {
    this.controller.setComputerUseMode(mode);
    if (mode !== 'coach') {
      const trusted = await window.glense.checkAccessibility(false);
      this.cuAccessBtn.classList.toggle('hidden', trusted);
      if (!trusted) {
        this.showBanner('Grant macOS Accessibility permission to allow Computer Use.');
        this.setExpanded(true);
      }
    } else {
      this.cuAccessBtn.classList.add('hidden');
    }
  }

  private syncComputerUseUi(mode: ComputerUseMode): void {
    this.computerUseMode = mode;
    for (const btn of this.cuSegBtns) {
      btn.classList.toggle('is-active', btn.dataset.cuMode === mode);
    }
  }

  private handlePendingAction(pending: PendingComputerAction | null): void {
    this.pendingAction = pending;
    if (!pending) {
      this.pendingActionSection.classList.add('hidden');
      this.pendingActionSummary.textContent = '';
      return;
    }

    this.pendingActionSummary.textContent = pending.summary;
    this.pendingActionSection.classList.remove('hidden');
    this.setExpanded(true);
  }

  private showKeyFeedback(message: string, isError: boolean): void {
    this.keyFeedback.textContent = message;
    this.keyFeedback.classList.toggle('is-error', isError);
    this.keyFeedback.classList.remove('hidden');
  }

  private showBanner(message: string): void {
    this.statusBannerText.textContent = message;
    this.statusBanner.classList.remove('hidden');
  }

  private hideBanner(): void {
    this.statusBanner.classList.add('hidden');
    this.statusBannerText.textContent = '';
  }

  private startWaveformLoop(): void {
    const center = (this.waveBars.length - 1) / 2;

    const tick = () => {
      this.wavePhase += 0.14;
      this.smoothInput += (this.inputLevel - this.smoothInput) * 0.28;
      this.smoothOutput += (this.outputLevel - this.smoothOutput) * 0.28;

      const modelActive = this.smoothOutput > this.smoothInput && this.smoothOutput > 0.03;
      const energy = Math.max(this.smoothInput, this.smoothOutput);
      const isLive = this.sessionState === 'live';

      for (let i = 0; i < this.waveBars.length; i += 1) {
        const bar = this.waveBars[i];
        const distFromCenter = Math.abs(i - center) / Math.max(1, center);
        const envelope = 1 - distFromCenter * 0.55;

        let heightPx = 3;
        if (isLive) {
          const wave = 0.55 + 0.45 * Math.sin(this.wavePhase + i * 0.85);
          const idleRipple = 2.5 + wave * 2.2;
          heightPx = Math.min(16, Math.max(3, idleRipple + energy * 15 * envelope * wave));
        } else if (this.sessionState === 'connecting') {
          const scan = 0.5 + 0.5 * Math.sin(this.wavePhase * 1.1 - i * 0.65);
          heightPx = 3 + scan * 5;
        }

        bar.style.height = `${heightPx.toFixed(1)}px`;
        bar.classList.toggle('is-model', isLive && modelActive);
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new GlenseHudApp();
});
