import { GoogleGenAI } from '@google/genai';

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
}

const GROUNDING_MODEL = 'gemini-3.5-flash-lite';
const GROUNDING_TIMEOUT_MS = 3200;

function clamp1000(n: number): number {
  return Math.max(0, Math.min(1000, n));
}

/**
 * Sub-second vision-grounding sidecar using gemini-2.5-flash (thinkingBudget: 0)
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
  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });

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

    if (!parsed || !parsed.found || !Array.isArray(parsed.box_2d) || parsed.box_2d.length !== 4) {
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
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}
