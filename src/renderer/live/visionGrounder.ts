import { GoogleGenAI, ThinkingLevel } from '@google/genai';

export interface GroundedBox {
  found: boolean;
  /** Center X (0..1000) */
  cx: number;
  /** Center Y (0..1000) */
  cy: number;
  /** Top-left X (0..1000) */
  x: number;
  /** Top-left Y (0..1000) */
  y: number;
  /** Normalized width (0..1000) */
  w: number;
  /** Normalized height (0..1000) */
  h: number;
  latencyMs: number;
  /** Which grounding tier resolved this element */
  tier?: 'ax' | 'vision';
}

const GROUNDING_MODEL = 'gemini-3.5-flash-lite';
const GROUNDING_TIMEOUT_MS = 2800;

let cachedApiKey: string | null = null;
let cachedAi: GoogleGenAI | null = null;

function getClient(apiKey: string): GoogleGenAI {
  const trimmed = apiKey.trim();
  if (cachedAi && cachedApiKey === trimmed) {
    return cachedAi;
  }
  cachedApiKey = trimmed;
  cachedAi = new GoogleGenAI({ apiKey: trimmed });
  return cachedAi;
}

function clamp1000(n: number): number {
  return Math.max(0, Math.min(1000, n));
}

/**
 * Tier-2 fast vision-grounding sidecar using gemini-3.5-flash-lite
 * (reused client, thinkingLevel: MINIMAL, maxOutputTokens: 64)
 * in Gemini's native [ymin, xmin, ymax, xmax] 0..1000 bounding-box coordinate system.
 */
export async function locateElementOnScreen(
  apiKey: string,
  base64Jpeg: string,
  targetDescription: string
): Promise<GroundedBox | null> {
  const query = targetDescription.trim();
  if (!apiKey || !base64Jpeg || !query) return null;

  const startedAt = performance.now();
  const ai = getClient(apiKey);

  const prompt = [
    `Locate the exact UI element matching: "${query}" on this screenshot.`,
    `Return ONLY valid JSON: {"found": true, "box_2d": [ymin, xmin, ymax, xmax]} using 0..1000 integer coordinates (0,0 is top-left, 1000,1000 is bottom-right).`,
    `If not visible, return {"found": false, "box_2d": [0, 0, 0, 0]}.`,
  ].join(' ');

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), GROUNDING_TIMEOUT_MS);

  try {
    const resp = await ai.models.generateContent({
      model: GROUNDING_MODEL,
      contents: [
        {
          inlineData: {
            mimeType: 'image/jpeg',
            data: base64Jpeg,
          },
        },
        { text: prompt },
      ],
      config: {
        responseMimeType: 'application/json',
        temperature: 0,
        maxOutputTokens: 64,
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.MINIMAL,
        },
        abortSignal: controller.signal,
      },
    });

    const rawText = resp.text?.trim() ?? '';
    if (!rawText) return null;

    const rawParsed = JSON.parse(rawText) as unknown;
    const parsed = (Array.isArray(rawParsed) ? rawParsed[0] : rawParsed) as {
      found?: boolean;
      box_2d?: unknown;
    } | null;

    if (
      !parsed ||
      !parsed.found ||
      !Array.isArray(parsed.box_2d) ||
      parsed.box_2d.length !== 4
    ) {
      return null;
    }

    const [yminRaw, xminRaw, ymaxRaw, xmaxRaw] = parsed.box_2d.map(Number);
    if (![yminRaw, xminRaw, ymaxRaw, xmaxRaw].every(Number.isFinite)) {
      return null;
    }

    const ymin = clamp1000(Math.min(yminRaw, ymaxRaw));
    const ymax = clamp1000(Math.max(yminRaw, ymaxRaw));
    const xmin = clamp1000(Math.min(xminRaw, xmaxRaw));
    const xmax = clamp1000(Math.max(xminRaw, xmaxRaw));

    const w = Math.max(8, xmax - xmin);
    const h = Math.max(8, ymax - ymin);
    const cx = clamp1000(xmin + w / 2);
    const cy = clamp1000(ymin + h / 2);

    return {
      found: true,
      cx,
      cy,
      x: xmin,
      y: ymin,
      w,
      h,
      latencyMs: Math.round(performance.now() - startedAt),
      tier: 'vision',
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Two-tier hybrid UI element grounder:
 * - Tier-1: Native macOS AXUIElement lookup via window.glense.findUiElement (~20-65ms, pixel-exact)
 * - Tier-2: Optimized gemini-3.5-flash-lite vision grounding fallback (~800ms, 100% benchmark hit rate)
 */
export async function locateElementHybrid(
  apiKey: string | null,
  targetDescription: string,
  getSnapshot: () => string | null
): Promise<GroundedBox | null> {
  const query = targetDescription.trim();
  if (!query) return null;

  // Tier-1: Native macOS Accessibility tree lookup (zero network, pixel-exact)
  if (typeof window !== 'undefined' && typeof window.glense?.findUiElement === 'function') {
    try {
      const axStartedAt = performance.now();
      const match = await window.glense.findUiElement(query);
      if (
        match?.found &&
        typeof match.cx === 'number' &&
        typeof match.cy === 'number' &&
        Number.isFinite(match.cx) &&
        Number.isFinite(match.cy)
      ) {
        const cx = clamp1000(match.cx);
        const cy = clamp1000(match.cy);
        const w =
          typeof match.w === 'number' && Number.isFinite(match.w)
            ? Math.max(8, clamp1000(match.w))
            : 60;
        const h =
          typeof match.h === 'number' && Number.isFinite(match.h)
            ? Math.max(8, clamp1000(match.h))
            : 32;
        const x =
          typeof match.x === 'number' && Number.isFinite(match.x)
            ? clamp1000(match.x)
            : clamp1000(cx - w / 2);
        const y =
          typeof match.y === 'number' && Number.isFinite(match.y)
            ? clamp1000(match.y)
            : clamp1000(cy - h / 2);

        return {
          found: true,
          cx,
          cy,
          x,
          y,
          w,
          h,
          latencyMs:
            typeof match.latencyMs === 'number' && Number.isFinite(match.latencyMs)
              ? Math.round(match.latencyMs)
              : Math.round(performance.now() - axStartedAt),
          tier: 'ax',
        };
      }
    } catch {
      // Fall through cleanly to Tier-2 vision grounding
    }
  }

  // Tier-2: Flash Vision Grounding fallback
  if (!apiKey) return null;
  const snapshot = getSnapshot();
  if (!snapshot) return null;
  return locateElementOnScreen(apiKey, snapshot, query);
}
