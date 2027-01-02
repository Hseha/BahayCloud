# Dependency Security Maintenance

## Dependency Advisory Remediation

Commit `46e0ad8` (`fix(deps): remediate dependency security advisories`) upgraded these direct dependencies:

| Package           | Previous range | Updated range |
| ----------------- | -------------- | ------------- |
| `@fastify/static` | `^8.3.0`       | `^11.0.0`     |
| `zod`             | `^3.24.1`      | `^4.6.7`      |
| `vite`            | `^6.0.7`       | `^6.4.6`      |
| `vitest`          | `^2.1.8`       | `^4.1.12`     |

The `package-lock.json` was refreshed, including deduplication and removal of old nested packages. No application source files changed. The two moderate `glob` advisories (#25 and #26) remain accepted; no overrides were added.

Validation passed:

- `npm run typecheck`
- `npm run lint`
- `npm run format:check`
- `npm test` — 12 files passed and 1 skipped; 77 tests passed and 2 skipped
- `npm run build`
- HTTP smoke checks passed for `/health`, `/bahaycloud/`, and path-traversal rejection

This was dependency security maintenance with no related functional requirement or user story. The root dependency configuration (`package.json` and `package-lock.json`) changed under explicit request; no frontend/UI or backend source changes were made.
