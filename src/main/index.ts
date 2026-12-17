import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
} from 'electron';
import {
  IPC_CHANNELS,
  type ComputerAction,
  type DesktopSourceInfo,
  type HighlightTarget,
  type LocalEnvSnapshot,
} from '../shared/types';
import {
  checkAccessibilityPermission,
  findUiElement,
  openAccessibilitySettings,
  runComputerAction,
} from './computerUse';
import { appendSessionLog, type SessionLogEntry } from './sessionLog';
import {
  clearApiKey,
  getApiKey,
  getApiKeyStatus,
  initKeyStore,
  saveApiKey,
} from './keyStore';
import { getLocalEnvSnapshot } from './localEnv';
import { buildSystemPrompt } from './playbooks';
import {
  createHudWindow,
  createOverlayWindow,
  moveOverlayToDisplay,
  resizeHudWindow,
  setupMediaPermissions,
} from './windows';

const isSmokeTest = process.argv.includes('--smoke-test');

let overlayWindow: BrowserWindow | null = null;
let hudWindow: BrowserWindow | null = null;
let tray: Tray | null = null;

function createTrayIcon(): Electron.NativeImage {
  // Minimal 16x16 monochrome SVG template icon for macOS menu bar
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">',
    '<circle cx="8" cy="8" r="6" fill="none" stroke="black" stroke-width="1.6"/>',
    '<circle cx="8" cy="8" r="2.2" fill="black"/>',
    '</svg>',
  ].join('');
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  const img = nativeImage.createFromDataURL(dataUrl);
  if (process.platform === 'darwin') {
    img.setTemplateImage(true);
  }
  return img;
}

function triggerToggleSession(): void {
  if (!hudWindow || hudWindow.isDestroyed()) return;
  if (!hudWindow.isVisible()) {
    hudWindow.show();
  }
  hudWindow.webContents.send(IPC_CHANNELS.TOGGLE_SESSION);
}

function quitCleanly(): void {
  globalShortcut.unregisterAll();
  if (tray) {
    tray.destroy();
    tray = null;
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.destroy();
    overlayWindow = null;
  }
  if (hudWindow && !hudWindow.isDestroyed()) {
    hudWindow.destroy();
    hudWindow = null;
  }
  app.quit();
}

function initTray(): void {
  try {
    tray = new Tray(createTrayIcon());
    tray.setToolTip('gLense — Live Screen Coach');
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Toggle Live (⌥Space)',
        click: () => triggerToggleSession(),
      },
      {
        label: 'Show HUD',
        click: () => {
          if (hudWindow && !hudWindow.isDestroyed()) {
            hudWindow.show();
            hudWindow.focus();
          }
        },
      },
      { type: 'separator' },
      {
        label: 'Quit gLense',
        click: () => quitCleanly(),
      },
    ]);
    tray.setContextMenu(contextMenu);
  } catch {
    // Tray is optional; fail gracefully on headless or unsupported setups
    tray = null;
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.GET_API_KEY_STATUS, () => {
    return getApiKeyStatus();
  });

  ipcMain.handle(IPC_CHANNELS.GET_API_KEY, () => {
    return getApiKey();
  });

  ipcMain.handle(IPC_CHANNELS.SAVE_API_KEY, (_event, key: string) => {
    return saveApiKey(key);
  });

  ipcMain.handle(IPC_CHANNELS.CLEAR_API_KEY, () => {
    return clearApiKey();
  });

  ipcMain.handle(
    IPC_CHANNELS.GET_DESKTOP_SOURCES,
    async (): Promise<DesktopSourceInfo[]> => {
      try {
        const sources = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: 240, height: 135 },
        });
        return sources.map((source) => ({
          id: source.id,
          name: source.name,
          displayId: source.display_id || undefined,
          thumbnailDataUrl: source.thumbnail.isEmpty()
            ? undefined
            : source.thumbnail.toDataURL(),
        }));
      } catch {
        return [];
      }
    }
  );

  ipcMain.handle(IPC_CHANNELS.GET_LOCAL_ENV, async () => {
    return getLocalEnvSnapshot();
  });

  ipcMain.handle(
    IPC_CHANNELS.GET_SYSTEM_PROMPT,
    (_event, env: LocalEnvSnapshot) => {
      return buildSystemPrompt(env);
    }
  );

  ipcMain.handle(IPC_CHANNELS.COPY_TEXT, (_event, text: string) => {
    try {
      clipboard.writeText(typeof text === 'string' ? text : String(text ?? ''));
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle(IPC_CHANNELS.OPEN_EXTERNAL, async (_event, rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return false;
      }
      await shell.openExternal(parsed.toString());
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.on(
    IPC_CHANNELS.SEND_OVERLAY_HIGHLIGHTS,
    (_event, items: HighlightTarget[]) => {
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send(
          IPC_CHANNELS.OVERLAY_HIGHLIGHTS_UPDATED,
          Array.isArray(items) ? items : []
        );
      }
    }
  );

  ipcMain.on(IPC_CHANNELS.CLEAR_OVERLAY_HIGHLIGHTS, () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send(
        IPC_CHANNELS.OVERLAY_HIGHLIGHTS_UPDATED,
        []
      );
    }
  });

  ipcMain.on(
    IPC_CHANNELS.SEND_OVERLAY_LIVE_STATE,
    (_event, isLive: boolean) => {
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send(
          IPC_CHANNELS.OVERLAY_LIVE_STATE_UPDATED,
          Boolean(isLive)
        );
      }
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.SET_OVERLAY_DISPLAY,
    (_event, displayId: string) => {
      moveOverlayToDisplay(displayId);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.CHECK_ACCESSIBILITY,
    (_event, prompt?: boolean) => {
      return checkAccessibilityPermission(Boolean(prompt));
    }
  );

  ipcMain.handle(IPC_CHANNELS.OPEN_ACCESSIBILITY_SETTINGS, () => {
    return openAccessibilitySettings();
  });

  ipcMain.handle(
    IPC_CHANNELS.RUN_COMPUTER_ACTION,
    (_event, action: ComputerAction) => {
      return runComputerAction(action);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.FIND_UI_ELEMENT,
    (_event, query: string) => {
      return findUiElement(query);
    }
  );

  ipcMain.on(IPC_CHANNELS.LOG_SESSION_EVENT, (_event, entry: SessionLogEntry) => {
    if (entry && typeof entry.text === 'string') {
      appendSessionLog(entry);
    }
  });

  ipcMain.on(IPC_CHANNELS.SET_HUD_EXPANDED, (_event, expanded: boolean) => {
    if (hudWindow && !hudWindow.isDestroyed()) {
      resizeHudWindow(hudWindow, Boolean(expanded));
    }
  });

  ipcMain.on(IPC_CHANNELS.QUIT_APP, () => {
    quitCleanly();
  });
}

function registerShortcuts(): void {
  try {
    globalShortcut.register('Alt+Space', () => {
      triggerToggleSession();
    });
    globalShortcut.register('Alt+Escape', () => {
      if (hudWindow && !hudWindow.isDestroyed()) {
        hudWindow.webContents.send(IPC_CHANNELS.EMERGENCY_STOP_COMPUTER_USE);
      }
    });
  } catch {
    // Ignore shortcut registration failures
  }
}

function startSmokeTestTimer(): void {
  setTimeout(() => {
    const status = {
      overlay: overlayWindow
        ? {
            created: true,
            destroyed: overlayWindow.isDestroyed(),
            visible: !overlayWindow.isDestroyed() && overlayWindow.isVisible(),
            bounds: !overlayWindow.isDestroyed() ? overlayWindow.getBounds() : null,
          }
        : { created: false },
      hud: hudWindow
        ? {
            created: true,
            destroyed: hudWindow.isDestroyed(),
            visible: !hudWindow.isDestroyed() && hudWindow.isVisible(),
            bounds: !hudWindow.isDestroyed() ? hudWindow.getBounds() : null,
          }
        : { created: false },
      apiKeyStatus: getApiKeyStatus(),
    };

    console.log(`GLENSE_SMOKE_OK ${JSON.stringify(status)}`);
    globalShortcut.unregisterAll();
    if (tray) {
      tray.destroy();
      tray = null;
    }
    app.exit(0);
  }, 3000);
}

if (!isSmokeTest) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      if (hudWindow && !hudWindow.isDestroyed()) {
        hudWindow.show();
        hudWindow.focus();
      }
    });
  }
}

app.whenReady().then(() => {
  initKeyStore();
  setupMediaPermissions();
  registerIpcHandlers();

  overlayWindow = createOverlayWindow();
  hudWindow = createHudWindow();

  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });
  hudWindow.on('closed', () => {
    hudWindow = null;
  });

  if (!isSmokeTest) {
    initTray();
    registerShortcuts();
  } else {
    startSmokeTestTimer();
  }
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (tray) {
    tray.destroy();
    tray = null;
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
