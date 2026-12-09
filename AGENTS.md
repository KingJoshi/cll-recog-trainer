# Cubing.cc Workspace Rules

## Git Workflow (Auto-Deploy to cubing.cc)

- After completing any set of code changes in this repository, always verify with `npm test`, `npm run build`, and `npm run test:e2e` (or `npm run verify`), then `git add`, `git commit`, and `git push origin master` automatically so updates deploy to `cubing.cc` without waiting for a separate user prompt.
- Only stage files belonging to the completed task (never commit unrelated untracked files, secrets, or `.env`).
- If tests, the build, or E2E checks fail, fix them before committing and pushing.
- Skip committing/pushing only if the user explicitly asks to review locally first or keep changes uncommitted.
