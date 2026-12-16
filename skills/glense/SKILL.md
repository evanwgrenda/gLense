---
name: glense
description: >-
  Launch, configure, build, and troubleshoot gLense — an always-on-top Electron
  Gemini Live voice and screen-sharing coach for Antigravity, Google Cloud
  Console, AI Studio, and Firebase, hard-locked to gemini-live-duplex-1.
---

# `glense` — gLense Live Screen Coach

> Part of [Neon Christmas](https://github.com/evanwgrenda/neon-christmas) — Repo: [`evanwgrenda/gLense`](https://github.com/evanwgrenda/gLense).

## When to Use

Activate this skill when the user wants to clone, set up, configure, launch, build, typecheck, or troubleshoot **gLense**, the always-on-top Gemini Live desktop screen coach.

## Antigravity Guided Setup

1. **Clone & install**:
   ```bash
   git clone https://github.com/evanwgrenda/gLense.git
   cd gLense
   npm install
   ```
2. **Configure `GEMINI_API_KEY`** (never print, echo, or commit the key):
   - **Option A — GCP Secret Manager (zero-echo hydration)**:
     ```bash
     ~/.gemini/config/skills/gcp-secret-manager/scripts/hydrate-env.sh --env-file .env
     ```
   - **Option B — Google AI Studio key**: Guide the user to create a key at `https://aistudio.google.com/apikey` and either write `GEMINI_API_KEY=<key>` into gitignored `.env` (`chmod 600 .env`) or paste it directly into the **Settings / API Key** drawer inside gLense (encrypted via macOS Keychain / Electron `safeStorage`).
3. **Typecheck, build & launch**:
   ```bash
   npm run typecheck
   npm run build
   npm start
   ```
4. **macOS Permissions**: Remind the user to grant **Screen Recording** and **Microphone** access to Electron (or their terminal host) in **System Settings → Privacy & Security**.

## Controls & Architecture Constraints

- **Model**: Hard-locked to `gemini-live-duplex-1` (`MODEL_ID` in `src/shared/types.ts`) over `@google/genai` Live Interactions API (`v1beta`).
- **HUD Controls (`492x100` collapsed / `492x520` expanded)**: `Share` / `✦ Stop` (`⌥Space`), `Mic` mute, `Choose Screen` (opens the multi-display Screen Picker with live thumbnails to switch monitors even mid-session and moves the click-through neon overlay onto that display), `Kill Screen` (stops screen capture & amber edge glow while keeping voice live), `Clear Highlights`, `Settings / API Key` (includes `✦ Test Pointer`), `Expand / Collapse` (Steps, Action Pills, Transcript), and `Close / Quit` (`✕`).
- **Windows**: Always-on-top translucent HUD (`src/renderer/hud`) + click-through fullscreen highlight overlay (`src/renderer/overlay`).
- **IPC Contract**: Canonical types and `window.glense` bridge live in `src/shared/types.ts`.
