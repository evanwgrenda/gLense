import { BrowserWindow, screen, session } from 'electron';
import path from 'node:path';

export const HUD_COLLAPSED_SIZE = { width: 524, height: 118 } as const;
export const HUD_EXPANDED_SIZE = { width: 524, height: 560 } as const;
const HUD_MARGIN = 20;

let activeOverlayWindow: BrowserWindow | null = null;
let activeOverlayDisplayId: string | null = null;

const ALLOWED_PERMISSIONS = new Set<string>([
  'media',
  'display-capture',
  'audioCapture',
  'clipboard-sanitized-write',
]);

function getPreloadPath(): string {
  return path.join(__dirname, '..', 'preload', 'index.js');
}

function getRendererHtmlPath(target: 'overlay' | 'hud'): string {
  return path.join(__dirname, '..', 'renderer', target, 'index.html');
}

export function setupMediaPermissions(): void {
  const defaultSession = session.defaultSession;

  defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      callback(ALLOWED_PERMISSIONS.has(permission));
    }
  );

  defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return ALLOWED_PERMISSIONS.has(permission);
  });
}

export function createOverlayWindow(): BrowserWindow {
  const primaryDisplay = screen.getPrimaryDisplay();
  const { x, y, width, height } = primaryDisplay.bounds;

  const overlayWin = new BrowserWindow({
    x,
    y,
    width,
    height,
    transparent: true,
    frame: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    movable: false,
    enableLargerThanScreen: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  overlayWin.setAlwaysOnTop(
    true,
    process.platform === 'darwin' ? 'status' : 'floating',
    0
  );
  overlayWin.setIgnoreMouseEvents(true);
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Exclude overlay from desktopCapturer so Gemini sees cleanly through highlights
  overlayWin.setContentProtection(true);

  activeOverlayWindow = overlayWin;
  activeOverlayDisplayId = String(primaryDisplay.id);

  const syncBounds = () => {
    if (overlayWin.isDestroyed()) return;
    const targetDisplay = resolveOverlayDisplay(activeOverlayDisplayId);
    overlayWin.setBounds(targetDisplay.bounds);
  };

  screen.on('display-metrics-changed', syncBounds);
  overlayWin.on('closed', () => {
    screen.removeListener('display-metrics-changed', syncBounds);
    if (activeOverlayWindow === overlayWin) {
      activeOverlayWindow = null;
    }
  });

  void overlayWin.loadFile(getRendererHtmlPath('overlay'));

  return overlayWin;
}

function resolveOverlayDisplay(displayId: string | null): Electron.Display {
  if (displayId) {
    const match = screen
      .getAllDisplays()
      .find((d) => String(d.id) === String(displayId));
    if (match) return match;
  }
  return screen.getPrimaryDisplay();
}

export function moveOverlayToDisplay(displayId: string): void {
  const targetDisplay = resolveOverlayDisplay(displayId);
  activeOverlayDisplayId = String(targetDisplay.id);
  if (activeOverlayWindow && !activeOverlayWindow.isDestroyed()) {
    activeOverlayWindow.setBounds(targetDisplay.bounds);
  }
}

export function getActiveOverlayDisplayBounds(): Electron.Rectangle {
  return resolveOverlayDisplay(activeOverlayDisplayId).bounds;
}

export function createHudWindow(): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay();
  const x = workArea.x + workArea.width - HUD_COLLAPSED_SIZE.width - HUD_MARGIN;
  const y = workArea.y + workArea.height - HUD_COLLAPSED_SIZE.height - HUD_MARGIN;

  const hudWin = new BrowserWindow({
    x,
    y,
    width: HUD_COLLAPSED_SIZE.width,
    height: HUD_COLLAPSED_SIZE.height,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  hudWin.setAlwaysOnTop(
    true,
    process.platform === 'darwin' ? 'screen-saver' : 'floating',
    1
  );
  hudWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Exclude HUD from desktopCapturer so Gemini sees right behind gLense's window
  hudWin.setContentProtection(true);

  void hudWin.loadFile(getRendererHtmlPath('hud'));

  return hudWin;
}

export function resizeHudWindow(hudWin: BrowserWindow, expanded: boolean): void {
  if (hudWin.isDestroyed()) return;

  const targetSize = expanded ? HUD_EXPANDED_SIZE : HUD_COLLAPSED_SIZE;
  const currentBounds = hudWin.getBounds();
  const display = screen.getDisplayMatching(currentBounds);
  const { workArea } = display;

  // Keep the bottom-right corner anchored when expanding/collapsing
  const rightEdge = currentBounds.x + currentBounds.width;
  const bottomEdge = currentBounds.y + currentBounds.height;

  let nextX = rightEdge - targetSize.width;
  let nextY = bottomEdge - targetSize.height;

  // Clamp inside the display's workArea
  const minX = workArea.x + 8;
  const maxX = workArea.x + workArea.width - targetSize.width - 8;
  const minY = workArea.y + 8;
  const maxY = workArea.y + workArea.height - targetSize.height - 8;

  nextX = Math.max(minX, Math.min(maxX, nextX));
  nextY = Math.max(minY, Math.min(maxY, nextY));

  hudWin.setBounds(
    {
      x: Math.round(nextX),
      y: Math.round(nextY),
      width: targetSize.width,
      height: targetSize.height,
    },
    true
  );
}
