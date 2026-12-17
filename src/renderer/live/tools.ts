import type {
  ActionPill,
  ActionPillKind,
  CoachStep,
  ComputerAction,
  HighlightStyle,
  HighlightTarget,
} from '../../shared/types';

export interface ToolExecutionCallbacks {
  onHighlights: (items: HighlightTarget[]) => void;
  onClearHighlights: () => void;
  onSteps: (steps: CoachStep[]) => void;
  onActionPill: (pill: ActionPill) => void;
}

export interface InteractionFunctionTool {
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface InteractionGoogleSearchTool {
  type: 'google_search';
}

export type GlenseInteractionTool =
  | InteractionFunctionTool
  | InteractionGoogleSearchTool;

export interface IncomingFunctionCall {
  call_id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
}

export interface FunctionResultPayload {
  event_type: 'function_result';
  call_id?: string;
  name?: string;
  is_error?: boolean;
  result: Record<string, unknown>;
}

export const GLENSE_TOOLS: GlenseInteractionTool[] = [
  {
    type: 'function',
    name: 'highlight_target',
    description:
      'Point at a visible UI element on screen. Pass the exact visible label/description (our fast vision grounder finds exact pixels automatically; x/y are optional fallback).',
    parameters: {
      type: 'object',
      properties: {
        label: { type: 'string', description: 'Exact visible button/menu/element name on screen (2-5 words)' },
        x: { type: 'number', description: 'Optional fallback X (0..1000)' },
        y: { type: 'number', description: 'Optional fallback Y (0..1000)' },
        w: { type: 'number', description: 'Optional box width (0..1000)' },
        h: { type: 'number', description: 'Optional box height (0..1000)' },
        style: { type: 'string', enum: ['arrow', 'box', 'pulse'] },
      },
      required: ['label'],
    },
  },
  {
    type: 'function',
    name: 'clear_highlights',
    description: 'Clear all overlay callouts.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'set_steps',
    description: 'Set HUD step checklist.',
    parameters: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              text: { type: 'string' },
              done: { type: 'boolean' },
            },
            required: ['text'],
          },
        },
      },
      required: ['steps'],
    },
  },
  {
    type: 'function',
    name: 'complete_step',
    description: 'Mark checklist step done by 0-based index.',
    parameters: {
      type: 'object',
      properties: {
        index: { type: 'integer' },
      },
      required: ['index'],
    },
  },
  {
    type: 'function',
    name: 'offer_action_pill',
    description: 'Show one-click Copy CLI or Open URL pill in HUD.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['copy_cli', 'open_url'] },
        label: { type: 'string' },
        value: { type: 'string', description: 'CLI command or URL' },
        description: { type: 'string' },
      },
      required: ['kind', 'label', 'value'],
    },
  },
  {
    type: 'function',
    name: 'click_at',
    description:
      'Click a visible UI element on screen (Confirm/Auto mode). Pass the exact visible label/description — our fast vision grounder snaps to exact pixel coordinates automatically.',
    parameters: {
      type: 'object',
      properties: {
        label: { type: 'string', description: 'Exact visible text or description of the button/link/icon to click' },
        x: { type: 'number', description: 'Optional fallback X (0..1000)' },
        y: { type: 'number', description: 'Optional fallback Y (0..1000)' },
        button: { type: 'string', enum: ['left', 'right'] },
        clicks: { type: 'integer', description: '1 or 2' },
      },
      required: ['label'],
    },
  },
  {
    type: 'function',
    name: 'type_text',
    description: 'Type text into the focused input (requires Confirm or Auto mode).',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Exact text to type' },
        label: { type: 'string', description: 'Short description of what is being typed' },
      },
      required: ['text'],
    },
  },
  {
    type: 'function',
    name: 'press_key',
    description: 'Press a keyboard key or shortcut (requires Confirm or Auto mode).',
    parameters: {
      type: 'object',
      properties: {
        key: { type: 'string', description: 'Key name: enter, tab, escape, backspace, space, up, down, left, right, or a-z/0-9' },
        modifiers: {
          type: 'array',
          items: { type: 'string', enum: ['cmd', 'shift', 'alt', 'ctrl'] },
        },
        label: { type: 'string' },
      },
      required: ['key'],
    },
  },
  {
    type: 'function',
    name: 'scroll_at',
    description: 'Scroll at normalized 0..1000 coords (requires Confirm or Auto mode).',
    parameters: {
      type: 'object',
      properties: {
        x: { type: 'number' },
        y: { type: 'number' },
        deltaY: { type: 'number', description: 'Negative scrolls down, positive scrolls up (e.g. -240)' },
        deltaX: { type: 'number' },
        label: { type: 'string' },
      },
      required: ['x', 'y', 'deltaY'],
    },
  },
  {
    type: 'google_search',
  },
];

export const COMPUTER_USE_TOOL_NAMES = new Set([
  'click_at',
  'type_text',
  'press_key',
  'scroll_at',
]);

export function parseComputerActionCall(
  name: string,
  args: Record<string, unknown>
): { action: ComputerAction; summary: string } | null {
  switch (name) {
    case 'click_at': {
      const x = clampCoord(args.x, 500);
      const y = clampCoord(args.y, 500);
      const button = args.button === 'right' ? 'right' : 'left';
      const clicks = args.clicks === 2 ? 2 : 1;
      const label =
        typeof args.label === 'string' && args.label.trim()
          ? args.label.trim()
          : `(${Math.round(x)}, ${Math.round(y)})`;
      const verb = clicks === 2 ? 'Double-click' : button === 'right' ? 'Right-click' : 'Click';
      return {
        action: { kind: 'click', x, y, button, clicks, label },
        summary: `${verb} "${label}"`,
      };
    }
    case 'type_text': {
      const text = typeof args.text === 'string' ? args.text : '';
      if (!text) return null;
      const preview = text.length > 36 ? `${text.slice(0, 36)}…` : text;
      const label =
        typeof args.label === 'string' && args.label.trim() ? args.label.trim() : undefined;
      return {
        action: { kind: 'type', text, label },
        summary: `Type "${preview}"`,
      };
    }
    case 'press_key': {
      const key = typeof args.key === 'string' ? args.key.trim() : '';
      if (!key) return null;
      const validMods = new Set(['cmd', 'shift', 'alt', 'ctrl']);
      const modifiers = Array.isArray(args.modifiers)
        ? (args.modifiers.filter(
            (m): m is 'cmd' | 'shift' | 'alt' | 'ctrl' =>
              typeof m === 'string' && validMods.has(m.toLowerCase())
          ))
        : undefined;
      const combo = modifiers && modifiers.length > 0 ? `${modifiers.join('+')}+${key}` : key;
      const label =
        typeof args.label === 'string' && args.label.trim() ? args.label.trim() : undefined;
      return {
        action: { kind: 'key', key, modifiers, label },
        summary: `Press ${combo}`,
      };
    }
    case 'scroll_at': {
      const x = clampCoord(args.x, 500);
      const y = clampCoord(args.y, 500);
      const deltaY = typeof args.deltaY === 'number' && Number.isFinite(args.deltaY) ? args.deltaY : -240;
      const deltaX = typeof args.deltaX === 'number' && Number.isFinite(args.deltaX) ? args.deltaX : 0;
      const dir = deltaY < 0 ? 'down' : 'up';
      const label =
        typeof args.label === 'string' && args.label.trim() ? args.label.trim() : undefined;
      return {
        action: { kind: 'scroll', x, y, deltaY, deltaX, label },
        summary: `Scroll ${dir}${label ? ` on "${label}"` : ''}`,
      };
    }
    default:
      return null;
  }
}

const MAX_ACTIVE_HIGHLIGHTS = 5;

function clampCoord(value: unknown, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(0, Math.min(1000, n));
}

function parseHighlightStyle(value: unknown): HighlightStyle {
  if (value === 'arrow' || value === 'box' || value === 'pulse') {
    return value;
  }
  return 'box';
}

function parseActionKind(value: unknown): ActionPillKind {
  return value === 'open_url' ? 'open_url' : 'copy_cli';
}

export class GlenseToolExecutor {
  private highlights: HighlightTarget[] = [];
  private steps: CoachStep[] = [];
  private seq = 0;

  constructor(private readonly callbacks: ToolExecutionCallbacks) {}

  reset(): void {
    this.highlights = [];
    this.steps = [];
  }

  handleFunctionCall(call: IncomingFunctionCall): FunctionResultPayload {
    const name = call.name ?? '';
    const args = (call.arguments ?? {}) as Record<string, unknown>;

    switch (name) {
      case 'highlight_target': {
        const style = parseHighlightStyle(args.style);
        const defaultW = style === 'box' ? 140 : 60;
        const defaultH = style === 'box' ? 52 : 60;
        const target: HighlightTarget = {
          id: this.nextId('hl'),
          x: clampCoord(args.x, 500),
          y: clampCoord(args.y, 500),
          w: clampCoord(args.w, defaultW),
          h: clampCoord(args.h, defaultH),
          label:
            typeof args.label === 'string' && args.label.trim().length > 0
              ? args.label.trim()
              : 'Look here',
          style,
          createdAt: Date.now(),
        };

        const targetCx = style === 'box' ? target.x + target.w / 2 : target.x;
        const targetCy = style === 'box' ? target.y + target.h / 2 : target.y;

        // Deduplicate/replace nearby highlights so box + arrow never stack on the same button
        const filtered = this.highlights.filter((existing) => {
          const exCx = existing.style === 'box' ? existing.x + existing.w / 2 : existing.x;
          const exCy = existing.style === 'box' ? existing.y + existing.h / 2 : existing.y;
          const dist = Math.hypot(targetCx - exCx, targetCy - exCy);
          return dist > 140;
        });

        this.highlights = [...filtered, target].slice(-MAX_ACTIVE_HIGHLIGHTS);
        this.callbacks.onHighlights([...this.highlights]);

        return {
          event_type: 'function_result',
          call_id: call.call_id,
          name,
          result: {
            ok: true,
            id: target.id,
            activeCount: this.highlights.length,
          },
        };
      }

      case 'clear_highlights': {
        this.highlights = [];
        this.callbacks.onClearHighlights();
        return {
          event_type: 'function_result',
          call_id: call.call_id,
          name,
          result: { ok: true },
        };
      }

      case 'set_steps': {
        const rawSteps = Array.isArray(args.steps) ? args.steps : [];
        this.steps = rawSteps
          .filter(
            (item): item is Record<string, unknown> =>
              typeof item === 'object' && item !== null
          )
          .map((item, idx) => ({
            id:
              typeof item.id === 'string' && item.id.trim().length > 0
                ? item.id.trim()
                : this.nextId(`step-${idx}`),
            text:
              typeof item.text === 'string' && item.text.trim().length > 0
                ? item.text.trim()
                : `Step ${idx + 1}`,
            done: Boolean(item.done),
          }));

        this.callbacks.onSteps([...this.steps]);
        return {
          event_type: 'function_result',
          call_id: call.call_id,
          name,
          result: {
            ok: true,
            count: this.steps.length,
          },
        };
      }

      case 'complete_step': {
        const index =
          typeof args.index === 'number' && Number.isInteger(args.index)
            ? args.index
            : -1;
        if (index < 0 || index >= this.steps.length) {
          return {
            event_type: 'function_result',
            call_id: call.call_id,
            name,
            is_error: true,
            result: {
              error: `Step index ${index} out of range (0..${Math.max(0, this.steps.length - 1)}).`,
            },
          };
        }

        this.steps = this.steps.map((step, idx) =>
          idx === index ? { ...step, done: true } : step
        );
        this.callbacks.onSteps([...this.steps]);
        return {
          event_type: 'function_result',
          call_id: call.call_id,
          name,
          result: {
            ok: true,
            index,
            completedText: this.steps[index].text,
          },
        };
      }

      case 'offer_action_pill': {
        const kind = parseActionKind(args.kind);
        const label =
          typeof args.label === 'string' && args.label.trim().length > 0
            ? args.label.trim()
            : kind === 'copy_cli'
              ? 'Copy command'
              : 'Open link';
        const value = typeof args.value === 'string' ? args.value.trim() : '';
        const description =
          typeof args.description === 'string' && args.description.trim().length > 0
            ? args.description.trim()
            : undefined;

        if (!value) {
          return {
            event_type: 'function_result',
            call_id: call.call_id,
            name,
            is_error: true,
            result: { error: 'Action pill value must be non-empty.' },
          };
        }

        const pill: ActionPill = {
          id: this.nextId('pill'),
          kind,
          label,
          value,
          description,
        };
        this.callbacks.onActionPill(pill);
        return {
          event_type: 'function_result',
          call_id: call.call_id,
          name,
          result: {
            ok: true,
            id: pill.id,
          },
        };
      }

      default:
        return {
          event_type: 'function_result',
          call_id: call.call_id,
          name,
          is_error: true,
          result: { error: `Unknown tool: ${name}` },
        };
    }
  }

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}-${Date.now()}-${this.seq}`;
  }
}
