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
  behavior: 'non_blocking';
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
      'Draw a visual callout on the user screen overlay at normalized 0..1000 coordinates to point out a UI element, button, menu, or panel.',
    behavior: 'non_blocking',
    parameters: {
      type: 'object',
      properties: {
        x: {
          type: 'number',
          description: 'Normalized horizontal coordinate (0..1000, left to right).',
        },
        y: {
          type: 'number',
          description: 'Normalized vertical coordinate (0..1000, top to bottom).',
        },
        w: {
          type: 'number',
          description: 'Optional normalized box width (0..1000).',
        },
        h: {
          type: 'number',
          description: 'Optional normalized box height (0..1000).',
        },
        label: {
          type: 'string',
          description: 'Short label displayed next to the callout.',
        },
        style: {
          type: 'string',
          enum: ['arrow', 'box', 'pulse'],
          description: 'Visual callout style: arrow, box, or pulse.',
        },
      },
      required: ['x', 'y', 'label'],
    },
  },
  {
    type: 'function',
    name: 'clear_highlights',
    description: 'Remove all active visual callouts from the screen overlay.',
    behavior: 'non_blocking',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
  {
    type: 'function',
    name: 'set_steps',
    description:
      'Set or replace the step-by-step coaching checklist displayed in the HUD.',
    behavior: 'non_blocking',
    parameters: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          description: 'Ordered list of concise actionable steps.',
          items: {
            type: 'object',
            properties: {
              id: {
                type: 'string',
                description: 'Optional unique identifier for the step.',
              },
              text: {
                type: 'string',
                description: 'Short description of the step.',
              },
              done: {
                type: 'boolean',
                description: 'Whether the step is already completed.',
              },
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
    description:
      'Mark a step in the coaching checklist as completed by its 0-based index.',
    behavior: 'non_blocking',
    parameters: {
      type: 'object',
      properties: {
        index: {
          type: 'integer',
          description: 'Zero-based index of the step to mark done.',
        },
      },
      required: ['index'],
    },
  },
  {
    type: 'function',
    name: 'offer_action_pill',
    description:
      'Show a one-click action pill in the HUD to copy a CLI command or open a documentation/console URL.',
    behavior: 'non_blocking',
    parameters: {
      type: 'object',
      properties: {
        kind: {
          type: 'string',
          enum: ['copy_cli', 'open_url'],
          description: 'Action type: copy_cli or open_url.',
        },
        label: {
          type: 'string',
          description: 'Short button label for the pill.',
        },
        value: {
          type: 'string',
          description: 'The CLI command to copy or the URL to open.',
        },
        description: {
          type: 'string',
          description: 'Optional brief explanation of what the action does.',
        },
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

        this.highlights = [...this.highlights, target].slice(-MAX_ACTIVE_HIGHLIGHTS);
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
