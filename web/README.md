# NoteSense web editor

This package runs on its own. No note service or account is required.

## Development

Use Node.js 22.12+ on the 22.x line, 24.x, or 26+ with npm. Run the following from `web/`.

```sh
npm ci
npx playwright install chromium
npm run dev
```

Open the local URL printed by Vite. Stop the server with Ctrl+C.

## Verification

`npm run check` runs the read-only checks in order and stops on failure. Use `npm run build` to generate static assets in `dist/`, then `npm run preview` to serve them locally.

| Command                | Effect                                                   |
| ---------------------- | -------------------------------------------------------- |
| `npm run format:check` | Check formatting with Oxfmt                              |
| `npm run lint`         | Check Oxlint rules and fail on warnings                  |
| `npm run typecheck`    | Type-check the source, tests and tooling with TypeScript |
| `npm run format`       | Rewrite files with Oxfmt                                 |
| `npm run lint:fix`     | Apply Oxlint's automatic fixes                           |
