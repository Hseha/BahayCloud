# Milestone 01 — Pre-Flight MVP

**Status**: Completed and merged
**Milestone**: 01 — Pre-Flight MVP
**Merged PRs**: [#1](https://github.com/Hseha/BahayCloud/pull/1) (implementation) and [#2](https://github.com/Hseha/BahayCloud/pull/2) (governance policy)

## Project Summary

BahayCloud is a self-hosted, multi-tenant student PaaS engine designed to run isolated student web applications on a small host while keeping tenant data, secrets, and compute resources separated. The project is currently at **finalized architecture + the Pre-Flight MVP**: the specification and contracts are complete, and the first vertical slice (safe repository pre-flight plus the administrative control-plane foundation) is implemented, tested, and merged.

The key safety property delivered by this milestone is that repository submissions are inspected for prohibited deployment patterns, findings are returned in redacted form, and build or workspace provisioning is blocked until the pre-flight outcome passes.

## Completed Specs & Architecture

- **Project constitution**: `.specify/memory/constitution.md` defines the project principles and governance baseline.
- **Architecture stack ADR**: [`docs/architecture/stack.md`](../architecture/stack.md) records the selected TypeScript/Node.js, Fastify, React/Vite, SQLite WAL, and validation tooling stack.
- **Host readiness audit**: [`docs/deployment/host-readiness-audit.md`](../deployment/host-readiness-audit.md) documents the local audit and the gaps relative to the Debian 13 target host.
- **Automatic scale-to-zero architecture**: `FR-063`, `FR-064`, and `SC-023` define idle auto-sleep (`idle` state) and automatic wake-on-request, including idle tracking fields, page/API behavior, and validation criteria.
- **Contract schemas**: all 17 JSON contracts under [`specs/001-bahaycloud-core-architecture/contracts/`](../../specs/001-bahaycloud-core-architecture/contracts/) are in place, including deployment idle fields and the strict pre-flight result contract.
- **Deferred auto-sleep tasks**: Phase 11 adds `T101`–`T106` for post-MVP idle monitoring, wake handling, 503 waking responses, Caddy integration, capacity admission, and auto-sleep tests.

Authoritative references:

- [Feature specification](../../specs/001-bahaycloud-core-architecture/spec.md)
- [Implementation plan](../../specs/001-bahaycloud-core-architecture/plan.md)
- [Task list](../../specs/001-bahaycloud-core-architecture/tasks.md)
- [Data model](../../specs/001-bahaycloud-core-architecture/data-model.md)
- [Quickstart validation](../../specs/001-bahaycloud-core-architecture/quickstart.md)

## Completed Implementation (`T001`–`T020`)

### Phase 1 — Setup (`T001`–`T004`)

- Created logical component directories: `deployment/`, `workspace/`, `database/`, `network/`, `telemetry/`, `administration/`, `contracts/`, and `tests/`.
- Defined configuration schemas in `contracts/config.ts` for host limits, workspace defaults, and feature paths.
- Added shared fixtures for the 2-core / ~3.7 GB host assumptions and all prohibited pre-flight patterns in `tests/fixtures/`.
- Added the AJV 2020-12 contract validation entry point in `contracts/validator.ts`.

### Phase 2 — Foundational Infrastructure (`T005`–`T012`)

- **Shared models and identifiers**: tenant workspace, repository submission, deployment, heavy task, and resource-limit types in `workspace/`, `deployment/`, and `database/`.
- **Deployment state machine**: build flow plus `active <-> idle` auto-sleep/wake transitions in `deployment/state.ts`.
- **Workspace lifecycle**: `provisioning`, `active`, `idle`, `stopped`, and restart transitions in `workspace/lifecycle.ts`.
- **Bounded operational logging**: 10 MB per file and 2 retained rotated log files with secret redaction in `telemetry/logger.ts`.
- **Resource limits and quotas**: 768 MB RAM, 0.5 CPU, 150 PIDs, 10 MB x 2 logs, and 20 GB storage validation in `workspace/limits.ts`, plus storage measurement and immutable quota snapshots in `workspace/quota.ts`.
- **Privacy-safe telemetry**: allowlisted administrative telemetry filtering in `telemetry/filter.ts`.
- **Secret redaction**: shared redaction utility for credentials, connection URIs, private keys, and token prefixes in `deployment/redaction.ts`.
- **Persistence**: SQLite WAL schema, `PlatformStore`, immutable pre-flight audit and quota-snapshot triggers in `database/`.

### Phase 3 & 4 — Safe Student Deployment (`T013`–`T020`)

- **Tracked-file discovery**: `git ls-files` discovery with traversal protection and exclusion of third-party dependency directories and documentation-only paths (`deployment/preflight/discovery.ts`).
- **All 9 prohibited-pattern detectors** (`deployment/preflight/detectors.ts`):
  - `host-port`
  - `localhost-database-binding`
  - `tracked-env-file`
  - `hardcoded-credential`
  - `absolute-local-path`
  - `privileged-config`
  - `host-volume-mount`
  - `host-network-binding`
  - `unsafe-system-execution`
- **Pre-flight findings**: category, tracked path, severity, remediation, and `redacted: true` output, validated against the pre-flight contract.
- **Pre-flight gate**: `runPreflight`, `preflightGate`, and `assertPreflightGate` block build/provisioning until the outcome passes.
- **Immutable audit logs**: rejected and passed outcomes are persisted in SQLite with update/delete triggers that prevent mutation.
- **Fastify API** (`administration/app.ts`):
  - `GET /health`
  - `POST /api/preflight`
  - `GET /api/submissions/:submissionId`
  - `POST /api/deployments` (returns `409 PREFLIGHT_REJECTED` for rejected submissions)
  - `GET /api/deployments`
  - `GET /api/deployments/:deploymentId`
- **React/Vite console** (`administration/ui/`): `App`, `PreflightForm`, `PreflightFindingCard`, and `DeploymentCard`, with redacted rejection cards and pre-flight gated deployment creation.
- **Tests and CI**: contract, unit, and integration suites plus `.github/workflows/ci.yml`.

## Validation Evidence

- `npm run lint` — passed
- `npm run typecheck` — passed (server and UI TypeScript projects)
- `npm run format:check` — passed
- `npm test` — **49 passing tests across 9 test files**
  - `tests/contract/contracts.test.ts`
  - `tests/integration/administration.test.ts`
  - `tests/integration/store.test.ts`
  - `tests/unit/deployment-state.test.ts`
  - `tests/unit/network.test.ts`
  - `tests/unit/preflight.test.ts`
  - `tests/unit/redaction.test.ts`
  - `tests/unit/telemetry-logger.test.ts`
  - `tests/unit/workspace.test.ts`
- `npm run build` — produced the UI bundle and compiled server output
- **Server smoke test** — `/health` returned OK, `/bahaycloud/` served the built UI, and `POST /api/preflight` accepted a clean submission on the built server
- **Merged PRs**:
  - PR #1 — pre-flight MVP implementation (`f9d1861`)
  - PR #2 — mandatory policy and Git workflow hygiene documentation (`b9eb76b`)

## Deferred Scope (86 Remaining Tasks)

The task list currently has **20 completed and 86 remaining** tasks:

- **User Stories 2–5 (`T021`–`T060`)**: isolated tenant workspaces, database/runtime injection, serialized heavy tasks, privacy-safe administration views, quota/paywall behavior, and remaining user-story validations.
- **Operational, security, and host readiness (`T061`–`T085`)**: Podman and rootless tooling installation, authentication/sessions, authorization, audit logging, repository ingestion, builds, routing/TLS, secrets, admission control, MariaDB provisioning, runtime hardening, rollback, queues, telemetry states, backups, and host validation.
- **Portal, GitHub, MariaDB, and FileBrowser (`T086`–`T100`)**: target-host provisioning, firewall, database isolation, FileBrowser restrictions, performance hardening, portal accounts, GitHub App/webhooks, Caddy routing, security headers, demo caps, and validation.
- **Phase 11 auto-sleep implementation (`T101`–`T106`)**: idle monitor, wake handler, 5-second waking response, Caddy access tracking, capacity admission, and auto-sleep integration tests.

## References

- [BahayCloud feature specification](../../specs/001-bahaycloud-core-architecture/spec.md)
- [Implementation plan](../../specs/001-bahaycloud-core-architecture/plan.md)
- [Task list](../../specs/001-bahaycloud-core-architecture/tasks.md)
- [Architecture stack ADR](../architecture/stack.md)
- [Host readiness audit](../deployment/host-readiness-audit.md)
- [Documentation index](../README.md)
- [Agent and contributor policy](../../AGENTS.md)
