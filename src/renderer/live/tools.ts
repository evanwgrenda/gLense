import type {
  ActionPill,
  ActionPillKind,
  CoachStep,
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
    description: 'Draw overlay callout at normalized 0..1000 screen coords.',
    parameters: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'X (0..1000)' },
        y: { type: 'number', description: 'Y (0..1000)' },
        w: { type: 'number', description: 'Box width (0..1000)' },
        h: { type: 'number', description: 'Box height (0..1000)' },
        label: { type: 'string', description: '2-5 word callout label' },
        style: { type: 'string', enum: ['arrow', 'box', 'pulse'] },
      },
      required: ['x', 'y', 'label'],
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
    type: 'google_search',
  },
];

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
