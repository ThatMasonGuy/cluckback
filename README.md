# Cluckback

A silly desktop-only 3D wave shooter built with Vite, TypeScript, and Three.js.

You start with fists, sell defeated chickens for cash, buy sharper and louder tools, then discover the chickens are keeping up with the arms race.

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

Run the **Deploy Cluckback to Play Site** GitHub Action from this repository.
It notifies `ThatMasonGuy/play-tempest-studios` through a GitHub
`repository_dispatch` event. The play-site repo then rebuilds this exact
Cluckback commit and mounts the output at `/cluckback/app/`.

Required repository secret:

- `PLAY_SITE_DISPATCH_TOKEN`: fine-grained GitHub token with access to
  `ThatMasonGuy/play-tempest-studios` and Contents read/write permission.

## Controls

- Mouse: look
- Click: attack
- WASD: move
- Shift: sprint
- Escape: release mouse
