# AGENTS.md

## Project

Cluckback is a desktop-only 3D browser game built with Vite, TypeScript, and Three.js.

## Workflow Rules

- After every major change, requested change batch, or completed playtest-fix batch, create a git checkpoint commit.
- Before starting a new requested change batch, commit any completed uncommitted work first.
- Keep changes scoped to the current gameplay request unless the user asks for broader refactoring.
- Verify gameplay changes with `npm run build` before committing.
- When browser behavior matters, smoke test the local Vite app after the build.
