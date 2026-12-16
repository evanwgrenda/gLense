# Architecture Overview — Glense

## Purpose
Always-on-top Electron desktop coach that pairs real-time screen sharing and bidirectional voice via Gemini Live (`gemini-live-duplex-1`) with a click-through on-screen highlight overlay for Antigravity, Google Cloud Console, AI Studio, and Firebase.

## Entrypoints & Key Files
- `package.json` — Electron app manifest, dependencies (`electron`, `@google/genai`, `dotenv`, `esbuild`, `typescript`), and scripts (`build`, `typecheck`, `start`, `dev`).
- `build.mjs` — `esbuild` pipeline bundling main, preload, HUD renderer, and overlay renderer into `dist/` and copying static HTML/CSS/worklet assets.
- `tsconfig.json` — Strict TypeScript config (`noEmit: true`) covering `src/**/*.ts`.
- `src/shared/types.ts` — Canonical shared contract (`MODEL_ID = 'gemini-live-duplex-1'`, `HighlightTarget`, `CoachStep`, `ActionPill`, `ContextDomain`, `LocalEnvSnapshot`, `LiveSessionState`, `IPC_CHANNELS`, and `GlenseBridge` on `window.glense`).
- `src/main/index.ts` — Electron main process: manages HUD and click-through overlay `BrowserWindow`s, global shortcuts, `desktopCapturer`, local environment inspection (`gcloud`, Antigravity plugins, active window), and API key storage/loading.
- `src/preload/index.ts` — Context-isolated preload script exposing `window.glense` (`GlenseBridge`).
- `src/renderer/hud/` — Always-on-top translucent floating HUD (session controls, live audio/screen streaming, step checklist, and action pills).
- `src/renderer/overlay/` — Full-screen transparent click-through overlay rendering normalized `0..1000` highlight targets (`arrow`, `box`, `pulse`) and live-border state.
- `src/renderer/live/pcm-worklet.js` — AudioWorklet processor for PCM audio capture/playback with Gemini Live.
- `plugin.json` — Antigravity plugin manifest.
- `skills/glense/SKILL.md` — Primary agent skill for running and troubleshooting Glense.
- `skills/setup-glense/SKILL.md` — Interactive 60-second fork setup interviewer.

## System Boundaries & Data Flow
1. **Main Process (`src/main/`)**:
   - Loads `GEMINI_API_KEY` from `.env` / environment or local store without exposing secrets to logs.
   - Probes local context (`gcloud` project/region/account, installed Antigravity plugins, active app & window title) into a `LocalEnvSnapshot` and builds domain-aware system prompts.
   - Bridges overlay commands (`HighlightTarget[]`, live state) from HUD to the click-through overlay window.
2. **Preload (`src/preload/`)**:
   - Exposes a narrow, typed `GlenseBridge` via `contextBridge.exposeInMainWorld('glense', ...)`.
3. **HUD & Live Engine (`src/renderer/hud/`, `src/renderer/live/`)**:
   - Captures microphone audio (via `pcm-worklet.js`) and desktop screen frames (via `desktopCapturer`), streaming them over the `@google/genai` Live API to `gemini-live-duplex-1`.
   - Parses structured coach tool calls to render `CoachStep`s, `ActionPill`s (`copy_cli`, `open_url`), and `HighlightTarget`s sent to the overlay.
4. **Overlay (`src/renderer/overlay/`)**:
   - Transparent, always-on-top, click-through window that maps normalized `0..1000` coordinates to display pixels and animates arrows, boxes, and pulses.
