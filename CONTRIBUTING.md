# Contributing to Cluckback

Cluckback work starts in GitHub issues. Public feature requests, balance notes, bug reports, and polish ideas should be opened as issues before implementation begins.

## Issue-Led Workflow

1. Open an issue that describes the player-facing change.
2. Include the current behavior, desired behavior, and any acceptance checks that would prove the change worked.
3. A maintainer triages the issue and may ask clarifying questions before implementation.
4. AI-assisted implementation follows the accepted issue, stays scoped to that request, and records verification before the issue is closed.

Good issues are specific enough to test. Prefer "make Wave 4 ranged chickens miss more often at long distance" over "make combat better."

## Safety

Do not include private tokens, Firebase credentials, account data, or unpublished business details in public issues. Use `.env.example` for configuration shape only.

## Local Verification

Use the repo source-of-truth runtime files:

```bash
npm ci
npm run build
```

When browser behavior changes, also smoke test the local Vite app.
