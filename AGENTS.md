# Agent Instructions — Progressive Context Disclosure

This repository maintains its durable project knowledge inside [`knowledge/`](./knowledge/).

## Mandatory Context Protocol (Works With Any Tool)
1. **Always read [`knowledge/index.yaml`](./knowledge/index.yaml) FIRST** before exploring source code or making changes.
2. **Load selectively:** Open **only** the specific `.md` files listed in `knowledge/index.yaml` that are relevant to your current task — do not bulk-load unrelated docs.
3. **Keep knowledge durable & current:** After significant architectural changes, new deploy targets, or hard-won bug fixes, update the matching file in `knowledge/` and keep `knowledge/index.yaml` accurate (supersede or prune stale notes — never append-only bloat).
4. **Never store secrets** in `knowledge/` (use GCP Secret Manager or gitignored `.env`).
