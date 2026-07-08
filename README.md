# Cluckback

A silly 3D wave shooter built with Vite, TypeScript, and Three.js.

You start with fists, sell defeated chickens for cash, buy sharper and louder tools, then discover the chickens are keeping up with the arms race.

## Runtime

Use Node.js 24.x and npm 11.x. The repo includes both `.node-version` and
`.nvmrc` so local shells and GitHub Actions use the same major version.

## Run It

```bash
npm install
npm run dev
```

Open the local Vite URL, enter **Play**, and click **Start Wave 1**.

In local standalone development without Firebase env values, Cluckback uses local storage for guest stats and local mock global totals. To test against the real Tempest Studios Firebase project, copy `.env.example` to `.env.local` and fill the `VITE_FIREBASE_*` values.

## Request Changes

Cluckback development is driven by public GitHub issues. Open a feature request or gameplay tuning issue before adding new work so the request has a clear player-facing goal, acceptance notes, and room for maintainer triage.

AI-assisted implementation follows the issue thread: the accepted issue is implemented in this repo, verified locally, committed, and then closed with a short summary of what changed. Keep secrets, private service keys, and account-specific data out of issues.

## In-Game Routes

- `/`: game home page with global stat banners
- `/game`: playable Three.js arena
- `/stats`: current guest or account stats
- `/leaderboard`: highest-wave account leaderboard

## Build For Hosting

```bash
npm run build
```

Upload the generated `dist/` folder to any static website host.

## Deploy To Play Site

To update the live game on [play.tempeststudios.com.au](https://play.tempeststudios.com.au):

1. Finish the Cluckback change in this repo.
2. Run `npm run build`.
3. Commit and push `main`.
4. In GitHub Actions, run **Deploy Cluckback to Play Site**.

The workflow lives at `.github/workflows/deploy-cluckback-to-play-site.yml`.
It validates the Cluckback build with Node.js 24, then notifies
`ThatMasonGuy/play-tempest-studios` through a GitHub `repository_dispatch`
event. The play-site repo rebuilds this exact Cluckback commit and mounts the
output at `/cluckback/app/`.

The play-site build injects the shared Firebase Web App env into this build so
the mounted game can reuse Tempest Studios Auth and write Firestore stats.
See [`docs/stats-and-hosting.md`](docs/stats-and-hosting.md) for the data model,
local fallback behavior, and Firestore paths.

Required repository secret:

- `PLAY_SITE_DISPATCH_TOKEN`: fine-grained GitHub token with access to
  `ThatMasonGuy/play-tempest-studios` and Contents read/write permission.

## Controls

- Mouse: look
- Click: attack
- WASD: move
- Shift: sprint
- Escape: release mouse
- Touch: left stick moves, right stick looks, action buttons attack, jump, and reload
