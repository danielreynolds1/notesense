# Tasks

Work in `web/`. Follow the [migration decisions](design.md#decisions) and preserve the editor behaviour covered by the existing tests.

## 1. Establish the baseline and convert the lockfile

- [ ] 1.1 In a disposable copy of the original package, run `npm ci`, `npx playwright install chromium`, `npm run check` and `npm run build`. Record the resolved direct versions with `npm ls --depth=0`, test counts and any existing failures.
- [ ] 1.2 Recheck the [pnpm release channel](design.md#1-pin-pnpm-for-the-web-package), pin the latest compatible stable version in `package.json` and preserve `engines.node`. Add `strictPeerDependencies: true` to `pnpm-workspace.yaml`. Verify `pnpm --version` matches the pin and `pnpm config get strictPeerDependencies` reports true.
- [ ] 1.3 Run `pnpm import` while `package-lock.json` is present. Install from the resulting `pnpm-lock.yaml` with `pnpm install --frozen-lockfile`. Compare `pnpm list --depth=0` with the baseline, explain any resolution changes and verify `pnpm peers check` passes before removing `package-lock.json`.
- [ ] 1.4 Document the pnpm prerequisite, switching an existing checkout and clean installation in `README.md`. Follow the instructions in a clean copy and confirm a second frozen install leaves the sole lockfile unchanged.

## 2. Run the existing developer commands through pnpm

- [ ] 2.1 In `package.json`, switch the `check` script to sequential `pnpm run` calls. Replace the `package-lock.json` exclusion in `.oxfmtrc.json` with `pnpm-lock.yaml`. In a disposable copy, verify a formatting error stops `pnpm run check` before linting and `pnpm run format` fixes it without changing the lockfile.
- [ ] 2.2 Update the development, styling and verification examples in `README.md`. Run `pnpm exec playwright install chromium`, then `pnpm run check`. Verify formatting, lint, type checking, unit tests and Chromium tests run in order and compare the results with the baseline.
- [ ] 2.3 Exercise the documented `pnpm run dev`, `pnpm run build` and `pnpm run preview` commands. Confirm both servers show the styled blank editor, the build emits CSS and the servers stop cleanly. Check the README and scripts for remaining standalone `npm` or `npx` commands.

## 3. Review compatible releases

- [ ] 3.1 Compare `pnpm outdated` and registry release tags with the installed runtime and development packages. Check the [related package groups](design.md#3-select-the-newest-compatible-stable-set) against peer ranges and Node.js support. Record any newer stable candidate and the constraint behind each holdback.
- [ ] 3.2 Apply supported updates in related groups, keeping already-current versions intact. If Playwright changes, reinstall Chromium with the local CLI before testing. For each changed group, run `pnpm peers check`, `pnpm run check` and `pnpm run build`. Verify the final `pnpm list --depth=0` matches the reviewed choices.
- [ ] 3.3 Add a short dependency update procedure to `README.md`. Verify it distinguishes reviewing available releases from installing the committed lockfile and includes the peer, test and build commands used above.

## 4. Verify the complete migration

- [ ] 4.1 From a fresh copy without `node_modules` or build output, follow the final README through frozen install, peer checks, Chromium setup, `pnpm run check` and `pnpm run build`. Confirm both test projects pass, the lockfile and tracked sources are unchanged and no npm lockfile appears.
- [ ] 4.2 In a disposable copy, set `vitest` to `5.1.1` and `@vitest/browser-playwright` to `5.1.2` without updating the lockfile. Verify `pnpm install --frozen-lockfile` rejects the stale lockfile without rewriting it. Then verify `pnpm install --no-frozen-lockfile` fails on the provider's exact Vitest peer requirement. Discard the copy.
