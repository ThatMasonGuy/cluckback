# Cluckback

A silly desktop-only 3D wave shooter built with Vite, TypeScript, and Three.js.

You start with fists, sell defeated chickens for cash, buy sharper and louder tools, then discover the chickens are keeping up with the arms race.

## Runtime

Use Node.js 24.x and npm 11.x. The repo includes both `.node-version` and
`.nvmrc` so local shells and GitHub Actions use the same major version.

## Run It

```bash
npm install
npm run dev
```

Open the local Vite URL and click **Start Wave 1**.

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

Required repository secret:

- `PLAY_SITE_DISPATCH_TOKEN`: fine-grained GitHub token with access to
  `ThatMasonGuy/play-tempest-studios` and Contents read/write permission.

## Controls

- Mouse: look
- Click: attack
- WASD: move
- Shift: sprint
- Escape: release mouse
