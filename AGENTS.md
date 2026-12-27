# Cubing.cc Workspace Rules

This file stands on its own. The shared rules and practices for all of Kiran's apps are in the parent folder, where it is present: [`../AGENTS.md`](../AGENTS.md), [`../PROJECTS.md`](../PROJECTS.md) and [`../practices/`](../practices/). In a separate git worktree, look for them in `~/sources/projects/`.

**Stage: established.** `main` changes only with Kiran's approval.

## Git & Deployment Workflow

- Always work on a feature branch created from `main` (e.g., `feat/<short-name>` or `fix/<short-name>`). Never commit directly to `main` or `dev`, and **always merge — never rebase**. Never force-push `main` or `dev`.
- Before merging, verify changes with `npm test` and `npm run build` (and `npm run test:e2e` / `npm run verify` for UI/behavioral changes).
- Only stage files belonging to the completed task (never commit unrelated untracked files, secrets, or `.env`). This repository is public.
- **Review before `dev`:** Open a pull request against `dev` and have the code reviewed, by a different model than the one that wrote it. Fix first whatever can lose or damage data, or tells the user something untrue. List the rest in the pull request as follow-up.
- **Preview / Dev (no approval required):** Once the review passes, merge the feature branch into `dev` and push `origin dev` to deploy to `https://cubing.kiranjoshi.dev`. Commit fixes on the feature branch and merge it into `dev` again.
- **Production (explicit verbal approval required):** Never merge or push to `main` without Kiran's explicit verbal approval after testing on `dev`. When approved, merge the **feature branch** directly into `main` (never merge `dev` into `main`) and push `origin main` to update `cubing.cc` and `https://cubing.kiranjoshi.com`.
- Never run `gh auth switch`, and never print a token. If you have no access to push, finish on the feature branch and list the remaining steps.

## This App

- Workers `cubing` (production) and `cubing-dev`, configured in `wrangler.jsonc`. The Worker code is `worker/google.mjs`, for Google sign-in only.
- `npm install`, then `npm run dev` for <http://localhost:5173>. `npm run build` writes `dist/`.
- `npm run verify` runs the unit tests, the build and the browser tests. They need `npx playwright install chromium webkit` once. GitHub Actions runs the same on pull requests and pushes to `dev` and `main`.
- App updates: `src/features/pwa/appUpdates.js`. A new version waits until it is safe to reload; do not interrupt a solve, a drill or a sync. About a minute after a deployment, `npm run check:deployed -- <site>` checks that every stored file is there and that those with a plain name are as built; if not, no device can take that version. Drive sync: `docs/drive-sync.md`. Interface: `docs/UI_STYLE_GUIDE.md`.

## Lessons

If you learn something here that the other apps should have, add it to `../LEARNINGS.md`, which says what else to update.
