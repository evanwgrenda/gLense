import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ContextDomain, LocalEnvSnapshot } from '../shared/types';

const EXEC_TIMEOUT_MS = 2000;

function runExecFile(command: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(
        command,
        args,
        { timeout: EXEC_TIMEOUT_MS, maxBuffer: 64 * 1024 },
        (err, stdout) => {
          if (err || typeof stdout !== 'string') {
            resolve(null);
            return;
          }
          const cleaned = stdout.trim();
          if (!cleaned || cleaned === '(unset)') {
            resolve(null);
            return;
          }
          resolve(cleaned);
        }
      );
    } catch {
      resolve(null);
    }
  });
}

async function getGcloudValue(key: string): Promise<string | null> {
  const val = await runExecFile('gcloud', ['config', 'get-value', key]);
  if (!val) return null;
  // Filter out gcloud warning lines if any slipped into stdout
  const lines = val
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('Your active configuration'));
  const value = lines[lines.length - 1] ?? '';
  if (!value || value === '(unset)') return null;
  return value;
}

async function getAntigravityPlugins(): Promise<string[]> {
  const pluginsDir = path.join(os.homedir(), '.gemini', 'config', 'plugins');
  try {
    const entries = await fs.readdir(pluginsDir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

async function getActiveWindowInfo(): Promise<{
  activeApp: string;
  activeWindowTitle: string;
}> {
  if (process.platform !== 'darwin') {
    return { activeApp: '', activeWindowTitle: '' };
  }

  const script = [
    'tell application "System Events"',
    '  set frontApp to first application process whose frontmost is true',
    '  set appName to name of frontApp',
    '  set winTitle to ""',
    '  try',
    '    set winTitle to name of front window of frontApp',
    '  end try',
    '  return appName & linefeed & winTitle',
    'end tell',
  ].join('\n');

  const raw = await runExecFile('osascript', ['-e', script]);
  if (!raw) {
    return { activeApp: '', activeWindowTitle: '' };
  }

  const [firstLine = '', ...rest] = raw.split(/\r?\n/);
  return {
    activeApp: firstLine.trim(),
    activeWindowTitle: rest.join(' ').trim(),
  };
}

export function classifyContextDomain(
  activeApp: string,
  activeWindowTitle: string
): ContextDomain {
  const haystack = `${activeApp} ${activeWindowTitle}`.toLowerCase();

  if (
    haystack.includes('antigravity') ||
    /\bagy\b/.test(haystack)
  ) {
    return 'antigravity';
  }

  if (
    haystack.includes('firebase') ||
    haystack.includes('console.firebase')
  ) {
    return 'firebase';
  }

  if (
    haystack.includes('ai studio') ||
    haystack.includes('aistudio') ||
    haystack.includes('makersuite') ||
    haystack.includes('gemini api')
  ) {
    return 'aistudio';
  }

  if (
    haystack.includes('google cloud') ||
    haystack.includes('console.cloud.google') ||
    haystack.includes('cloud run') ||
    haystack.includes('secret manager') ||
    haystack.includes('cloud dns') ||
    haystack.includes('iam & admin') ||
    haystack.includes('bigquery') ||
    haystack.includes('kubernetes engine') ||
    /\bgcp\b/.test(haystack)
  ) {
    return 'gcp';
  }

  return 'general';
}

export async function getLocalEnvSnapshot(): Promise<LocalEnvSnapshot> {
  const [gcloudProject, gcloudRegion, gcloudAccount, antigravityPlugins, activeWin] =
    await Promise.all([
      getGcloudValue('project'),
      getGcloudValue('compute/region'),
      getGcloudValue('account'),
      getAntigravityPlugins(),
      getActiveWindowInfo(),
    ]);

  const domain = classifyContextDomain(
    activeWin.activeApp,
    activeWin.activeWindowTitle
  );

  return {
    gcloudProject,
    gcloudRegion,
    gcloudAccount,
    antigravityPlugins,
    activeApp: activeWin.activeApp,
    activeWindowTitle: activeWin.activeWindowTitle,
    domain,
  };
}
