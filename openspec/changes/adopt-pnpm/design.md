# Design

## Context

See the [proposal](proposal.md#why). The repository has one private package in `web/`. Paths and commands below are relative to that directory. The application and Chromium tests share Vite's React and Tailwind plugins. A successful install alone cannot show that both still work.

## Goals / Non-Goals

**Goals**

- Make clean installs reproduce the reviewed dependency versions across the supported Node.js lines.
- Give contributors a way to distinguish a safe update from one that would break a peer requirement or the editor checks.

**Non-goals**

- Restructuring the repository, adding update automation, changing editor behaviour or installing a repository-wide package manager.
- Forcing versions of transitive dependencies outside the ranges or bundles supplied by their parents.

## Decisions

### 1. Pin pnpm for the web package

Set [`packageManager`](https://pnpm.io/package_json#packagemanager) to `pnpm@12.30.1`, the [registry's latest release](https://registry.npmjs.org/pnpm/latest) on 25 December 2026. Recheck that channel when applying the change. The newer 12.31.0 was tagged `next-12` at review time. A floating version would let two contributors generate different lockfiles.

Keep `engines.node` at `^22.12.0 || ^24.0.0 || >=26.0.0`. Document [how to obtain the pinned version](https://pnpm.io/installation) and check `pnpm --version` inside the package. The development machine currently resolves pnpm 9.9.0, so the migration must verify which binary actually runs.

### 2. Separate lockfile conversion from upgrades

Use [`pnpm import`](https://pnpm.io/cli/import) while `package-lock.json` exists. A fresh resolution could obscure which changes came from switching package managers. Import prefers the old versions but may resolve a different tree. Compare direct versions by name and review transitive differences before removing the npm lockfile.

Set [`strictPeerDependencies: true`](https://pnpm.io/settings/peer-dependencies#strictpeerdependencies) in [`pnpm-workspace.yaml`](https://pnpm.io/settings). Omit `packages` so only `web/` participates. This makes incompatible peers fail during resolution for all contributors, including those who omit command-line flags. Verify the installed tree with [`pnpm peers check`](https://pnpm.io/cli/peers).

### 3. Select the newest compatible stable set

Use [`pnpm outdated`](https://pnpm.io/cli/outdated) and registry metadata to review runtime and development dependencies, including releases beyond the current ranges. Keep the existing caret ranges where they still fit and lock exact resolutions. Review related packages together.

| Group | Compatibility check |
| --- | --- |
| React and React DOM | Match runtime versions and check both React type packages against them. |
| Vite, its React plugin and Tailwind | Check both plugins' Vite ranges. Keep Tailwind and its Vite plugin on the same release. |
| Vitest, its Playwright provider and `vitest-browser-react` | Match the provider's exact Vitest peer. Check Vite and React support and use the installed Playwright version to provision Chromium. |
| TypeScript, Node types, Oxfmt and Oxlint | Check Node support and run strict type checking, formatting and linting with the existing rules. |

If the latest stable combination fails, select the newest combination that satisfies the constraints and passes verification. Record the blocking package, range or failing check with the update. A blanket `update --latest` can advance one side of a peer dependency independently.

### 4. Preserve the developer workflow

Use explicit `pnpm run` calls joined by `&&` in `check` so the first failure stops the sequence. Keep formatting, linting, type checking, unit tests and browser tests in that order. Keep the build separate. Use `pnpm exec playwright install chromium` so the browser revision follows the locked local CLI. Exclude the generated lockfile from Oxfmt and keep the hand-written pnpm settings under formatting checks.

## Risks / Trade-offs

- **Old modules can mask missing imports** → Verify in a clean directory with pnpm's default layout. Declare any directly imported package that is missing.
- **A dependency may request an install script** → Review the specific package and version under [pnpm's build policy](https://pnpm.io/settings/build#allowbuilds). Keep the default protections and allow only a demonstrated requirement.
- **The parallel layer change also edits the README** → Preserve its control descriptions when integrating. Translate any still-active `npm run` instructions to the equivalent `pnpm run` commands when following that checklist. Leave unrelated change records intact.

## Migration Plan

1. Establish the npm baseline, then import and compare the graph before evaluating version updates.
2. Ship the manifest, pnpm settings, lockfile replacement, formatter exclusion and README together. Existing checkouts should start with a fresh `node_modules` directory.
3. Verify a [frozen install](https://pnpm.io/cli/install#--frozen-lockfile), peer checks, Chromium setup, the full check and the production build. Confirm a second frozen install leaves the lockfile unchanged.

To roll back, revert the migration as a unit, restore the previous npm lockfile and run `npm ci` followed by `npm run check` and `npm run build`. No editor data migration is involved.
