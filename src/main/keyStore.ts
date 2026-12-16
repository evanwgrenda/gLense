import { app, safeStorage } from 'electron';
import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import type { ApiKeyStatus } from '../shared/types';

const KEY_FILENAME = 'glense-key.enc';
const ENC_PREFIX = Buffer.from('GLENSE_ENC_V1:');
const PLAIN_PREFIX = Buffer.from('GLENSE_PLAIN_V1:');

let envLoaded = false;

export function initKeyStore(): void {
  if (envLoaded) return;
  envLoaded = true;

  const candidatePaths = [
    path.join(app.getAppPath(), '.env'),
    path.resolve(__dirname, '..', '..', '.env'),
    path.join(process.cwd(), '.env'),
  ];

  const seen = new Set<string>();
  for (const envPath of candidatePaths) {
    if (seen.has(envPath)) continue;
    seen.add(envPath);
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath });
      break;
    }
  }
}

function getKeyFilePath(): string {
  return path.join(app.getPath('userData'), KEY_FILENAME);
}

function readStoredApiKey(): string | null {
  const filePath = getKeyFilePath();
  if (!fs.existsSync(filePath)) return null;

  try {
    const raw = fs.readFileSync(filePath);
    if (raw.length === 0) return null;

    if (raw.subarray(0, ENC_PREFIX.length).equals(ENC_PREFIX)) {
      if (!safeStorage.isEncryptionAvailable()) {
        return null;
      }
      const ciphertext = raw.subarray(ENC_PREFIX.length);
      const decrypted = safeStorage.decryptString(ciphertext).trim();
      return decrypted.length > 0 ? decrypted : null;
    }

    if (raw.subarray(0, PLAIN_PREFIX.length).equals(PLAIN_PREFIX)) {
      const plain = raw.subarray(PLAIN_PREFIX.length).toString('utf8').trim();
      return plain.length > 0 ? plain : null;
    }

    // Legacy / raw fallback
    if (safeStorage.isEncryptionAvailable()) {
      try {
        const decrypted = safeStorage.decryptString(raw).trim();
        return decrypted.length > 0 ? decrypted : null;
      } catch {
        // Fall through to utf8
      }
    }
    const fallback = raw.toString('utf8').trim();
    return fallback.length > 0 ? fallback : null;
  } catch {
    return null;
  }
}

export function getApiKeyStatus(): ApiKeyStatus {
  initKeyStore();

  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey && envKey.length > 0) {
    return { configured: true, source: 'env' };
  }

  const stored = readStoredApiKey();
  if (stored) {
    return { configured: true, source: 'store' };
  }

  return { configured: false, source: 'none' };
}

export function getApiKey(): string | null {
  initKeyStore();

  const envKey = process.env.GEMINI_API_KEY?.trim();
  if (envKey && envKey.length > 0) {
    return envKey;
  }

  return readStoredApiKey();
}

export function saveApiKey(key: string): { ok: boolean; error?: string } {
  const trimmed = typeof key === 'string' ? key.trim() : '';
  if (!trimmed) {
    return { ok: false, error: 'API key cannot be empty.' };
  }

  try {
    const filePath = getKeyFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });

    let payload: Buffer;
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(trimmed);
      payload = Buffer.concat([ENC_PREFIX, encrypted]);
    } else {
      payload = Buffer.concat([PLAIN_PREFIX, Buffer.from(trimmed, 'utf8')]);
    }

    fs.writeFileSync(filePath, payload, { mode: 0o600 });
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save API key.';
    return { ok: false, error: message };
  }
}

export function clearApiKey(): { ok: boolean } {
  const filePath = getKeyFilePath();
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
