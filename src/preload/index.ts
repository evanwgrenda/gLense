import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import {
  IPC_CHANNELS,
  type ComputerAction,
  type GlenseBridge,
  type HighlightTarget,
  type LocalEnvSnapshot,
} from '../shared/types';

const glenseBridge: GlenseBridge = {
  getApiKeyStatus: () => ipcRenderer.invoke(IPC_CHANNELS.GET_API_KEY_STATUS),

  getApiKey: () => ipcRenderer.invoke(IPC_CHANNELS.GET_API_KEY),

  saveApiKey: (key: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SAVE_API_KEY, key),

  clearApiKey: () => ipcRenderer.invoke(IPC_CHANNELS.CLEAR_API_KEY),

  getDesktopSources: () => ipcRenderer.invoke(IPC_CHANNELS.GET_DESKTOP_SOURCES),

  getLocalEnv: () => ipcRenderer.invoke(IPC_CHANNELS.GET_LOCAL_ENV),

  getSystemPrompt: (env: LocalEnvSnapshot) =>
    ipcRenderer.invoke(IPC_CHANNELS.GET_SYSTEM_PROMPT, env),

  copyText: (text: string) => ipcRenderer.invoke(IPC_CHANNELS.COPY_TEXT, text),

  openExternal: (url: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.OPEN_EXTERNAL, url),

  sendOverlayHighlights: (items: HighlightTarget[]) => {
    ipcRenderer.send(IPC_CHANNELS.SEND_OVERLAY_HIGHLIGHTS, items);
  },

  clearOverlayHighlights: () => {
    ipcRenderer.send(IPC_CHANNELS.CLEAR_OVERLAY_HIGHLIGHTS);
  },

  sendOverlayLiveState: (isLive: boolean) => {
    ipcRenderer.send(IPC_CHANNELS.SEND_OVERLAY_LIVE_STATE, isLive);
  },

  onOverlayHighlights: (cb: (items: HighlightTarget[]) => void) => {
    const listener = (_event: IpcRendererEvent, items: HighlightTarget[]) => {
      cb(items);
    };
    ipcRenderer.on(IPC_CHANNELS.OVERLAY_HIGHLIGHTS_UPDATED, listener);
    return () => {
      ipcRenderer.removeListener(
        IPC_CHANNELS.OVERLAY_HIGHLIGHTS_UPDATED,
        listener
      );
    };
  },

  onOverlayLiveState: (cb: (isLive: boolean) => void) => {
    const listener = (_event: IpcRendererEvent, isLive: boolean) => {
      cb(isLive);
    };
    ipcRenderer.on(IPC_CHANNELS.OVERLAY_LIVE_STATE_UPDATED, listener);
    return () => {
      ipcRenderer.removeListener(
        IPC_CHANNELS.OVERLAY_LIVE_STATE_UPDATED,
        listener
      );
    };
  },

  onToggleSession: (cb: () => void) => {
    const listener = () => {
      cb();
    };
    ipcRenderer.on(IPC_CHANNELS.TOGGLE_SESSION, listener);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.TOGGLE_SESSION, listener);
    };
  },

  onEmergencyStopComputerUse: (cb: () => void) => {
    const listener = () => {
      cb();
    };
    ipcRenderer.on(IPC_CHANNELS.EMERGENCY_STOP_COMPUTER_USE, listener);
    return () => {
      ipcRenderer.removeListener(
        IPC_CHANNELS.EMERGENCY_STOP_COMPUTER_USE,
        listener
      );
    };
  },

  checkAccessibility: (prompt?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.CHECK_ACCESSIBILITY, Boolean(prompt)),

  openAccessibilitySettings: () =>
    ipcRenderer.invoke(IPC_CHANNELS.OPEN_ACCESSIBILITY_SETTINGS),

  runComputerAction: (action: ComputerAction) =>
    ipcRenderer.invoke(IPC_CHANNELS.RUN_COMPUTER_ACTION, action),

  findUiElement: (query: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.FIND_UI_ELEMENT, query),

  logSessionEvent: (entry) => {
    ipcRenderer.send(IPC_CHANNELS.LOG_SESSION_EVENT, entry);
  },

  setHudExpanded: (expanded: boolean) => {
    ipcRenderer.send(IPC_CHANNELS.SET_HUD_EXPANDED, expanded);
  },

  setOverlayDisplay: (displayId: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_OVERLAY_DISPLAY, displayId),

  quitApp: () => {
    ipcRenderer.send(IPC_CHANNELS.QUIT_APP);
  },
};

contextBridge.exposeInMainWorld('glense', glenseBridge);
