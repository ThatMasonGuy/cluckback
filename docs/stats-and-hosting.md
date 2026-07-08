# Stats and Hosting

Cluckback has four in-app routes:

- `/`: in-game home page with global totals.
- `/game`: the Three.js arena.
- `/stats`: current player stats.
- `/leaderboard`: highest-wave account leaderboard.

When the game is deployed by `play-tempest-studios`, these routes live under `/cluckback/app/`, for example `/cluckback/app/stats`.

## Firebase Auth

The mounted game uses the same Firebase project as `play-tempest-studios`.
When the play-site build composes external games, it passes the portal `VITE_FIREBASE_*` variables into the Cluckback build. Because the app is served from the same production origin, Firebase Auth can see the existing Tempest Studios account session.

If Firebase env values are missing, Cluckback enters local development mode:

- guest stats are saved in local storage
- global totals use a local mock total
- the leaderboard page renders from local/mock data only
- the game still builds and plays

Copy `.env.example` to `.env.local` only when you want Cluckback standalone dev to talk to the real Firebase project. Do not commit real Firebase env files.

## Firestore Data

Cluckback writes these documents:

- `cluckback_global/summary`: public global totals. Signed-in and guest gameplay can contribute.
- `users/{uid}/cluckback/stats`: private per-account totals for signed-in users.
- `cluckback_leaderboard/{uid}`: public leaderboard row for signed-in users only.

Guest players never write leaderboard rows. Guest play still contributes to global totals when Firestore is configured.

Tracked fields:

- `playTimeSeconds`
- `runsStarted`
- `runsFinished`
- `deaths`
- `wavesCleared`
- `chickensKilled`
- `cashEarned`
- `attacksMade`
- `damageDealt`
- `bestWaveReached`
- `bestWaveCleared`

The play-site repo owns the Firestore rules that make these browser writes legal. Its deploy workflow deploys Hosting and Firestore rules together.

## Local Smoke Test

```bash
npm run build
npm run dev
```

Open the Vite URL, enter `/game`, start Wave 1, then open `/stats`. In local mode, the page should show at least one run started and active play time after the wave has been running briefly.
