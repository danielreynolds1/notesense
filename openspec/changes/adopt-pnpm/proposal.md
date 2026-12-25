# Proposal

## Why

Contributors want to use pnpm and keep the web editor on the newest stable releases that work together. All 16 direct dependencies were already current on 25 December 2026, but the lockfile, setup instructions and verification script still rely on npm.

## What Changes

- **BREAKING** for contributors and build scripts using `npm ci`. Adopt a pinned pnpm release in `web/` and replace the npm lockfile with a single pnpm lockfile.
- Check direct dependencies against stable releases, the supported Node.js versions and each other's peer requirements. Upgrade compatible packages together and explain any version held back.
- Keep the current script names and check order. Use pnpm throughout, including the local Playwright command for Chromium setup.
- Document a clean, frozen install and verify formatting, linting, types, unit tests, browser tests and the production build against it.

## Capabilities

### New Capabilities

### Modified Capabilities

## Impact

The migration affects the manifest, lockfile, pnpm settings, Oxfmt exclusions and contributor instructions in `web/`. Existing checkouts need a fresh install. The editor's presentation, viewport, layers and supported Node.js range stay unchanged. This tooling change has no product spec deltas.
