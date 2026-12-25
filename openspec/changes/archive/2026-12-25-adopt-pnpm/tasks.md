# Tasks

Work in `web/`. Follow the [migration decisions](design.md#decisions) and preserve the editor behaviour covered by the existing tests.

## 1. Establish the baseline and convert the lockfile

- [x] 1.1 In a disposable copy of the original package, run `npm ci`, `npx playwright install chromium`, `npm run check` and `npm run build`. Record the resolved direct versions with `npm ls --depth=0`, test counts and any existing failures.
- [x] 1.2 Recheck the [pnpm release channel](design.md#1-pin-pnpm-for-the-web-package), pin the latest compatible stable version in `package.json` and preserve `engines.node`. Add `strictPeerDependencies: true` to `pnpm-workspace.yaml`. Verify `pnpm --version` matches the pin and `pnpm config get strictPeerDependencies` reports true.
- [x] 1.3 Run `pnpm import` while `package-lock.json` is present. Install from the resulting `pnpm-lock.yaml` with `pnpm install --frozen-lockfile`. Compare `pnpm list --depth=0` with the baseline, explain any resolution changes and verify `pnpm peers check` passes before removing `package-lock.json`.
- [x] 1.4 Document the pnpm prerequisite, switching an existing checkout and clean installation in `README.md`. Follow the instructions in a clean copy and confirm a second frozen install leaves the sole lockfile unchanged.

## 2. Run the existing developer commands through pnpm

- [x] 2.1 In `package.json`, switch the `check` script to sequential `pnpm run` calls. Replace the `package-lock.json` exclusion in `.oxfmtrc.json` with `pnpm-lock.yaml`. In a disposable copy, verify a formatting error stops `pnpm run check` before linting and `pnpm run format` fixes it without changing the lockfile.
- [x] 2.2 Update the development, styling and verification examples in `README.md`. Run `pnpm exec playwright install chromium`, then `pnpm run check`. Verify formatting, lint, type checking, unit tests and Chromium tests run in order and compare the results with the baseline.
- [x] 2.3 Exercise the documented `pnpm run dev`, `pnpm run build` and `pnpm run preview` commands. Confirm both servers show the styled blank editor, the build emits CSS and the servers stop cleanly. Check the README and scripts for remaining standalone `npm` or `npx` commands.

## 3. Review compatible releases

- [x] 3.1 Compare `pnpm outdated` and registry release tags with the installed runtime and development packages. Check the [related package groups](design.md#3-select-the-newest-compatible-stable-set) against peer ranges and Node.js support. Record any newer stable candidate and the constraint behind each holdback.
- [x] 3.2 Apply supported updates in related groups, keeping already-current versions intact. If Playwright changes, reinstall Chromium with the local CLI before testing. For each changed group, run `pnpm peers check`, `pnpm run check` and `pnpm run build`. Verify the final `pnpm list --depth=0` matches the reviewed choices.
- [x] 3.3 Add a short dependency update procedure to `README.md`. Verify it distinguishes reviewing available releases from installing the committed lockfile and includes the peer, test and build commands used above.

## 4. Verify the complete migration

- [x] 4.1 From a fresh copy without `node_modules` or build output, follow the final README through frozen install, peer checks, Chromium setup, `pnpm run check` and `pnpm run build`. Confirm both test projects pass, the lockfile and tracked sources are unchanged and no npm lockfile appears.
- [x] 4.2 In a disposable copy, set `vitest` to `5.1.1` and `@vitest/browser-playwright` to `5.1.2` without updating the lockfile. Verify `pnpm install --frozen-lockfile` rejects the stale lockfile without rewriting it. Then verify `pnpm install --no-frozen-lockfile` fails on the provider's exact Vitest peer requirement. Discard the copy.

## Verification notes

The npm baseline at `63d7928` passed formatting, lint, type checking, 28 unit tests, 25 Chromium tests and the production build on Node.js 26.15.1. The following direct versions matched after importing the lockfile with pnpm 12.30.1.

| Packages | Resolved versions |
| --- | --- |
| React, React DOM | 19.3.1 each |
| Tailwind CSS, `@tailwindcss/vite` | 4.3.5 each |
| Vite, `@vitejs/plugin-react` | 8.4.6, 6.4.0 |
| Vitest, `@vitest/browser-playwright` | 5.1.2 each |
| Playwright, `vitest-browser-react` | 1.66.1, 2.3.0 |
| TypeScript, `@types/node` | 7.1.2, 26.6.12 |
| `@types/react`, `@types/react-dom` | 19.3.4, 19.3.0 |
| Oxfmt, Oxlint | 0.84.0, 1.99.0 |

All 176 independently resolved packages kept their versions and integrity values. The other six npm entries are bundled in Tailwind's optional WebAssembly package. The pnpm lockfile records the package manager and its platform binaries separately. The frozen install and peer check passed.

On 25 December 2026, `pnpm outdated` reported no updates. All 16 direct versions matched the registry's latest stable releases, supported the declared Node.js range and satisfied all 15 applicable peer constraints. No direct upgrade was held back. The registry tagged pnpm 12.31.0 as `next-12` and 12.30.1 as `latest`.

Clean installs on Node.js 22.16.0, 24.19.0 and 26.15.1 each passed all 53 tests. Production files matched the npm baseline byte for byte. Development and preview showed the same layout at 1120 by 760 and 320 by 700 CSS pixels.

The formatting probe stopped verification before linting. The Vitest mismatch produced `ERR_PNPM_OUTDATED_LOCKFILE` on frozen install and `ERR_PNPM_PEER_DEP_ISSUES` on fresh resolution. Both failures preserved the lockfile.
