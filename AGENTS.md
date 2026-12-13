# Cubing.cc Workspace Rules

Follow the parent workspace rules in [`../AGENTS.md`](../AGENTS.md) and [`../PROJECTS.md`](../PROJECTS.md).

## Git & Deployment Workflow

- Always work on a feature branch created from `main` (e.g., `feat/<short-name>` or `fix/<short-name>`). Never commit directly to `main` or `dev`, and **always merge — never rebase**.
- Before merging, verify changes with `npm test` and `npm run build` (and `npm run test:e2e` / `npm run verify` for UI/behavioral changes).
- Only stage files belonging to the completed task (never commit unrelated untracked files, secrets, or `.env`).
- **Preview / Dev (no approval required):** Merge the feature branch into `dev` and push `origin dev` to deploy to `https://cubing.kiranjoshi.dev`.
- **Production (explicit verbal approval required):** Never merge or push to `main` without Kiran's explicit verbal approval after testing on `dev`. When approved, merge the **feature branch** directly into `main` (never merge `dev` into `main`) and push `origin main` to update `cubing.cc` and `https://cubing.kiranjoshi.com`.
