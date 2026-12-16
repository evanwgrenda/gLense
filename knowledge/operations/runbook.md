# Operations Runbook — Glense

## Local Run & Test
*(Add exact local start, build, and test commands here.)*

## Environment & Secrets
- Never commit `.env` or raw keys.
- Use GCP Secret Manager runtime fallback or zero-echo `.env` hydration (`neon-gcp-secret-manager`).

## Validation & Deploy
- Validate plugin schema before pushing:
  ```bash
  node ../neon-christmas/scripts/validate-plugin.mjs .
  ```
- If deploying a web app to Google Cloud Run, deploy to `us-west1` (project `neon-christmas-2026`) and include `<script src="https://neon.grenda.ai/t.js" data-site="glense" defer></script>`.
