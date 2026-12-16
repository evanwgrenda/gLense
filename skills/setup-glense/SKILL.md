---
name: setup-glense
description: >-
  Interactive onboarding interviewer for anyone who clones or forks neon-glense (Glense).
  Activate when the user asks to "set this up", "customize this for me", "configure this repo",
  or "how do I run and deploy this?". Interviews the user and customizes configs, env vars, and deploy targets.
---

# `setup-glense` — Guided Fork Setup Interviewer

Help a developer who cloned or forked **Glense** (`neon-glense`) customize and run it for their own environment in under 60 seconds.

## Step 1: Interview the User (3–5 Quick Questions)

Ask concisely (using `ask_question` when available):
1. **GitHub & Attribution:** What is your GitHub handle and target repo name?
2. **Run Mode:** Do you want to run locally first, or deploy live (e.g., Google Cloud Run in `us-west1`, Vercel, or custom)?
3. **Configuration & Secrets:** Which API keys or project-specific settings from `.env.example` do you want wired? *(Never ask users to commit secrets; write to local gitignored `.env` or Cloud Secret Manager.)*
4. **Customization:** Any domain, branding, or feature preferences to tailor before first run?

## Step 2: Apply Customizations & Verify

1. Replace owner-specific references (`evanwgrenda`, `https://github.com/evanwgrenda/neon-glense`, default project IDs/domains) in `plugin.json`, `README.md`, and config files.
2. Set up `.env` from `.env.example` if present.
3. Run the repo's verification command / smoke test and confirm everything passes.
4. Offer to start locally, push to their GitHub repo, or deploy live.
