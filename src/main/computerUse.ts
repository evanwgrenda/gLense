import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { shell } from 'electron';
import type { ComputerAction, ComputerActionResult } from '../shared/types';
import { getActiveOverlayDisplayBounds } from './windows';

function getHelperBinaryPath(): string {
  return path.join(__dirname, '..', 'bin', 'glense-input');
}

function clampCoord(v: number): number {
  if (!Number.isFinite(v)) return 500;
  return Math.max(0, Math.min(1000, v));
}

function execHelper(args: string[]): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise((resolve) => {
    const binPath = getHelperBinaryPath();
    if (process.platform !== 'darwin' || !fs.existsSync(binPath)) {
      resolve({
        stdout: '',
        stderr: 'Computer Use native helper is only available on macOS (run npm run build).',
        code: 1,
      });
      return;
    }

    execFile(binPath, args, { timeout: 6000 }, (err, stdout, stderr) => {
      if (err) {
        const code = typeof (err as { code?: unknown }).code === 'number'
          ? Number((err as { code?: unknown }).code)
          : 1;
        resolve({
          stdout: String(stdout ?? ''),
          stderr: String(stderr || err.message || ''),
          code,
        });
        return;
      }
      resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), code: 0 });
    });
  });
}

export async function checkAccessibilityPermission(prompt = false): Promise<boolean> {
  const args = prompt ? ['check-permission', '--prompt'] : ['check-permission'];
  const res = await execHelper(args);
  return res.code === 0 && res.stdout.trim() === 'TRUSTED';
}

export async function openAccessibilitySettings(): Promise<boolean> {
  if (process.platform !== 'darwin') return false;
  try {
    await shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
    );
    return true;
  } catch {
    return false;
  }
}

export async function runComputerAction(
  action: ComputerAction
): Promise<ComputerActionResult> {
  const bounds = getActiveOverlayDisplayBounds();
  const toScreenX = (nx: number) =>
    Math.round(bounds.x + (clampCoord(nx) / 1000) * bounds.width);
  const toScreenY = (ny: number) =>
    Math.round(bounds.y + (clampCoord(ny) / 1000) * bounds.height);

  let args: string[];
  switch (action.kind) {
    case 'click': {
      const sx = toScreenX(action.x);
      const sy = toScreenY(action.y);
      const btn = action.button === 'right' ? 'right' : 'left';
      const clicks = action.clicks === 2 ? '2' : '1';
      args = ['click', String(sx), String(sy), btn, clicks];
      break;
    }
    case 'type': {
      const text = typeof action.text === 'string' ? action.text.slice(0, 2000) : '';
      if (!text) {
        return { ok: false, error: 'Text to type cannot be empty.' };
      }
      const b64 = Buffer.from(text, 'utf8').toString('base64');
      args = ['type', b64];
      break;
    }
    case 'key': {
      const key = typeof action.key === 'string' ? action.key.trim() : '';
      if (!key) {
        return { ok: false, error: 'Key name cannot be empty.' };
      }
      const mods = Array.isArray(action.modifiers)
        ? action.modifiers.filter(Boolean).join(',')
        : '';
      args = mods ? ['key', key, mods] : ['key', key];
      break;
    }
    case 'scroll': {
      const sx = toScreenX(action.x);
      const sy = toScreenY(action.y);
      const dy = Math.max(-1200, Math.min(1200, Math.round(action.deltaY || 0)));
      const dx = Math.max(-1200, Math.min(1200, Math.round(action.deltaX || 0)));
      args = ['scroll', String(sx), String(sy), String(dy), String(dx)];
      break;
    }
    default:
      return { ok: false, error: 'Unsupported computer action.' };
  }

  const res = await execHelper(args);
  if (res.code === 3 || res.stderr.includes('ACCESSIBILITY_DENIED')) {
    return {
      ok: false,
      needsAccessibility: true,
      error:
        'macOS Accessibility permission required. Click "Open Settings" in gLense to allow control.',
    };
  }
  if (res.code !== 0) {
    return {
      ok: false,
      error: res.stderr.trim() || `Computer action failed (exit ${res.code}).`,
    };
  }
  return { ok: true };
}
