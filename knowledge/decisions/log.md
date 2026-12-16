# Architectural Decisions — Glense

*(Record durable "why" decisions here so future sessions never undo intentional trade-offs.)*

## 2026-12-16 — Initial Architecture
- **Decision:** Packaged as a standalone Antigravity plugin (`neon-glense`) with zero-duplication `.agents/skills.json` wiring and repo-local progressive context disclosure (`knowledge/index.yaml`).
- **Why:** Keeps installation one-command (`agy plugin install https://github.com/evanwgrenda/neon-glense`) and makes durable context portable across any AI coding tool.
