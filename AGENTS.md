# AGENTS.md

## Project

Cluckback is a desktop-only 3D browser game built with Vite, TypeScript, and Three.js.

## Runtime

- Use Node.js 24.x and npm 11.x.
- `.node-version` and `.nvmrc` are the source of truth for local and GitHub Actions Node selection.
- Do not introduce a different Node major in workflows, docs, package metadata, or ad-hoc commands.

## Workflow Rules

- After every major change, requested change batch, or completed playtest-fix batch, create a git checkpoint commit.
- Before starting a new requested change batch, commit any completed uncommitted work first.
- Keep changes scoped to the current gameplay request unless the user asks for broader refactoring.
- Verify gameplay changes with `npm run build` before committing.
- When browser behavior matters, smoke test the local Vite app after the build.

## Live Update Pipeline

- Cluckback owns its source code and release trigger; `play-tempest-studios` owns the portal, SEO landing page, Firebase Hosting deploy, and the final mounted `/cluckback/app/` build.
- To update the live game, finish the Cluckback work, run `npm run build`, commit, push `main`, then run the **Deploy Cluckback to Play Site** workflow in this repo's GitHub Actions tab.
- The workflow file is `.github/workflows/deploy-cluckback-to-play-site.yml`.
- The workflow uses Node.js 24, runs `npm ci`, runs `npm run build`, then sends a `repository_dispatch` event to `ThatMasonGuy/play-tempest-studios`.
- The dispatch payload includes the exact Cluckback commit SHA. The play-site repo must build that exact commit, not just whatever `main` points at later.
- The Cluckback repo requires the `PLAY_SITE_DISPATCH_TOKEN` Actions secret. Do not print, commit, or move that token into source files.
- Do not vendor Cluckback build output into this repo for live deploys. The play-site deployment pipeline clones and builds it.
