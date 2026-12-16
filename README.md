<p align="center">
  <img src="./assets/logo.svg" alt="gLense Spark" width="72" height="72" />
</p>

<h1 align="center">✦ gLense</h1>

<p align="center">
  <strong>Always-on-top Gemini Live voice &amp; screen-sharing coach for Antigravity, Google Cloud Console, AI Studio, and Firebase</strong><br />
  <em>Hard-locked to <code>gemini-live-duplex-1</code> · Part of <a href="https://github.com/evanwgrenda/neon-christmas">Neon Christmas</a></em>
</p>

<p align="center">
  <img src="./docs/screenshots/hud-collapsed.png" alt="gLense collapsed floating HUD pill" width="492" />
</p>

---

## ✦ What gLense Does

**gLense** is a Clicky-style always-on-top Electron desktop coach powered by **`gemini-live-duplex-1`** over the Gemini Live Interactions API (`v1beta`):

- **Full-Duplex Live Voice + Screen Sharing**: Streams your active screen (~1 FPS) and microphone (16 kHz PCM) to `gemini-live-duplex-1` with instant barge-in audio playback (24 kHz PCM).
- **Click-Through On-Screen Highlights**: Paints animated warm-amber neon arrows, bounding boxes, and radar pulses (`0..1000` normalized coordinates) directly over your display without stealing clicks.
- **Context-Aware Cloud & Antigravity Coaching**: Automatically detects your active `gcloud` project, region, account, installed Antigravity plugins, and active window domain (`antigravity`, `gcp`, `aistudio`, `firebase`, `general`) to surface live step-by-step checklists and one-click CLI / URL action pills.

<p align="center">
  <img src="./docs/screenshots/hud-expanded.png" alt="gLense expanded HUD drawer with screen picker, steps, and action pills" width="492" />
</p>

<p align="center">
  <img src="./docs/screenshots/overlay-highlights.png" alt="gLense fullscreen click-through highlight overlay" width="720" />
</p>

---

## ✦ What Every Button Does

| Control | Shortcut / Icon | What It Does |
| --- | --- | --- |
| **Share / ✦ Stop** | `⌥Space` | Starts or stops a full-duplex live voice + screen-sharing session with `gemini-live-duplex-1`. |
| **Mic** | `🎤` | Mutes or unmutes your microphone while live without stopping screen capture. |
| **Choose Screen** | Dual-monitor | Opens the **Screen Picker** drawer with live display thumbnails to pick or switch which monitor to share (even mid-session) and automatically moves the click-through neon overlay onto that exact display. |
| **Kill Screen** | Monitor-slash | Immediately cuts screen capture and stops sending screen frames (and turns off the amber screen-edge glow) while keeping voice live; click again to resume screen sharing. |
| **Clear Highlights** | `⊗` | Clears all on-screen neon arrows, boxes, pulses, and callout badges immediately. |
| **Settings / API Key** | Key icon | Opens the Settings drawer to view `.env` / Keychain status, paste/save/clear `GEMINI_API_KEY`, verify the locked `gemini-live-duplex-1` model, or click **`✦ Test Pointer`** to preview live click-through arrows on screen. |
| **Expand / Collapse** | `⌄` | Toggles the drawer showing the live **Step Checklist**, one-click **`Copy CLI` / `Open URL` Action Pills**, and live voice transcript. |
| **Close / Quit** | `✕` | Exits gLense cleanly (closes both the HUD and click-through Overlay windows and unregisters global shortcuts). |

---

## ✦ Set Up with Antigravity (or Any AI Coding Harness)

Paste this prompt into **Google Antigravity** (or any AI coding agent with terminal access) for a zero-friction setup:

```text
Clone https://github.com/evanwgrenda/gLense, install its dependencies (`npm install`), and help me set up my Gemini API key. Walk me through grabbing a key from https://aistudio.google.com/apikey and either write it safely to a gitignored `.env` (`GEMINI_API_KEY=...`, chmod 600, never print the key) or let me paste it into the gLense in-app Key Settings drawer. Then run `npm run typecheck && npm run build && npm start` and remind me to allow macOS Screen Recording and Microphone permissions.
```

### Manual 3-Step Terminal Quickstart

```bash
git clone https://github.com/evanwgrenda/gLense.git
cd gLense
npm install
```

Add your Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey) either by creating `.env` (`GEMINI_API_KEY=your_key_here`, gitignored) or by launching the app and pasting it into the **Settings / API Key** drawer (stored securely in macOS Keychain via Electron `safeStorage`):

```bash
npm start
```

> **macOS Permissions**: On first launch, grant **Screen Recording** and **Microphone** access to Electron (or your terminal host) in **System Settings → Privacy & Security**, then restart gLense if prompted.

---

## ✦ Install as an Antigravity Plugin

```bash
agy plugin install https://github.com/evanwgrenda/gLense
```

Or open the cloned repo directly in Antigravity — `.agents/skills.json` automatically discovers `./skills/glense` and `./skills/setup-glense`.

---

## ✦ Project Layout

- `src/shared/types.ts` — Canonical shared contract (`MODEL_ID = 'gemini-live-duplex-1'`, `HighlightTarget`, `CoachStep`, `ActionPill`, `LocalEnvSnapshot`, `IPC_CHANNELS`, `GlenseBridge`).
- `src/main/` — Electron main process, HUD & click-through overlay windows, `safeStorage` key store, local `gcloud` / Antigravity environment detection, and domain playbooks.
- `src/preload/` — Context-isolated `window.glense` bridge.
- `src/renderer/live/` — `@google/genai` Live Interactions API (`v1beta`) duplex controller, `pcm-worklet.js` audio pipeline, 1 FPS desktop screen capture, and non-blocking tool executor.
- `src/renderer/hud/` — Always-on-top translucent dark-glass HUD pill & expandable drawer.
- `src/renderer/overlay/` — Fullscreen transparent click-through highlight & live-border overlay.
- `build.mjs` — `esbuild` bundler for main, preload, HUD, and overlay targets.

---

## ✦ Part of the 25-Day Factory

Track all drops, the public Obsidian Second Brain, and Mission Control at [`evanwgrenda/neon-christmas`](https://github.com/evanwgrenda/neon-christmas).

---

> *Personal creative sprint built on my own time. Code, opinions, and neon choices are my own.*
