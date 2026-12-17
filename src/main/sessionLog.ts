import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface SessionLogEntry {
  kind: 'session_start' | 'session_end' | 'transcript' | 'tool' | 'computer_action' | 'error';
  role?: 'user' | 'model' | 'system';
  text: string;
  meta?: Record<string, unknown>;
}

const TRANSCRIPTS_DIR = path.join(os.homedir(), '.glense', 'transcripts');
let currentLogPath: string | null = null;

function ensureDir(): void {
  fs.mkdirSync(TRANSCRIPTS_DIR, { recursive: true });
}

function formatStamp(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

function formatTime(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function startNewLogFile(meta?: Record<string, unknown>): string {
  ensureDir();
  const now = new Date();
  const fileName = `${formatStamp(now)}.md`;
  const filePath = path.join(TRANSCRIPTS_DIR, fileName);
  const header = [
    `# gLense Session — ${now.toISOString()}`,
    meta ? `- Context: \`${JSON.stringify(meta)}\`` : '',
    '',
  ]
    .filter(Boolean)
    .join('\n');
  fs.writeFileSync(filePath, `${header}\n`, 'utf8');

  // Update latest.md symlink/pointer for instant review
  const latestPath = path.join(TRANSCRIPTS_DIR, 'latest.md');
  try {
    if (fs.existsSync(latestPath) || fs.lstatSync(latestPath)) {
      fs.unlinkSync(latestPath);
    }
  } catch {
    // Ignore if absent
  }
  try {
    fs.symlinkSync(filePath, latestPath);
  } catch {
    // Fallback on filesystems without symlink support
  }

  currentLogPath = filePath;
  return filePath;
}

export function appendSessionLog(entry: SessionLogEntry): string | null {
  try {
    if (entry.kind === 'session_start' || !currentLogPath) {
      startNewLogFile(entry.meta);
    }
    if (!currentLogPath) return null;

    const ts = formatTime(new Date());
    let line = '';
    switch (entry.kind) {
      case 'session_start':
        line = `- **[${ts}] SESSION START** ${entry.text}`;
        break;
      case 'session_end':
        line = `- **[${ts}] SESSION END** ${entry.text}`;
        break;
      case 'transcript': {
        const who = entry.role === 'user' ? 'YOU' : 'gLense';
        line = `- **[${ts}] ${who}:** ${entry.text}`;
        break;
      }
      case 'tool':
        line = `- **[${ts}] TOOL:** ${entry.text}${entry.meta ? ` \`${JSON.stringify(entry.meta)}\`` : ''}`;
        break;
      case 'computer_action':
        line = `- **[${ts}] COMPUTER USE:** ${entry.text}${entry.meta ? ` \`${JSON.stringify(entry.meta)}\`` : ''}`;
        break;
      case 'error':
        line = `- **[${ts}] ERROR:** ${entry.text}`;
        break;
    }

    fs.appendFileSync(currentLogPath, `${line}\n`, 'utf8');
    if (entry.kind === 'session_end') {
      const donePath = currentLogPath;
      currentLogPath = null;
      return donePath;
    }
    return currentLogPath;
  } catch {
    return null;
  }
}

export function getTranscriptsDir(): string {
  ensureDir();
  return TRANSCRIPTS_DIR;
}
