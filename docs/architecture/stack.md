# ADR-0001: Implementation Stack for BahayCloud

- **Status**: Accepted
- **Date**: 2026-12-31
- **Feature**: 002-preflight-mvp / 001-bahaycloud-core-architecture

## Context

BahayCloud's behavioral contracts are language-neutral (FR-001), but the team needs a concrete implementation stack to build the pre-flight gate and control plane. The target host is a 2-core, ~3.7 GB headless Debian 13 server, and the repository already states a React UI convention in `AGENTS.md`.

## Decision

- **Language/runtime**: TypeScript on Node.js 22 LTS for the control-plane host runtime and student build images; the host must satisfy `package.json` `engines.node` (`>=22`).
- **Control-plane API**: Fastify.
- **Validation**: Zod plus AJV against the JSON Schemas in `specs/001-bahaycloud-core-architecture/contracts/`.
- **Platform database**: SQLite in WAL mode for metadata, pre-flight audit outcomes, deployment state, and the heavy-task queue.
- **Frontend**: static React + Vite bundle served by Caddy; separate portal (`/bahaycloud/`) and tailnet-only admin entry builds share one component codebase.
- **Tests**: Vitest for unit and contract tests; integration harness (shelling out to Podman/Caddy where required) for isolation and routing behavior.
- **Quality**: ESLint and Prettier.
- **Runtime control (later milestone)**: rootless Podman CLI wrapped by control-plane modules.

## Rationale

TypeScript gives one language across API, contract validation, and UI, and maps directly to the existing JSON contracts. Fastify keeps memory overhead low on the constrained host. React + Vite produces a small static bundle served by Caddy, matching the existing UI domain convention. SQLite WAL avoids an extra service for platform metadata and the queue. Vitest keeps the feedback loop fast for the 100-task specification.

## Alternatives considered

- **Python + FastAPI**: viable and keeps SQLite/React/Vite, but splits the team across two languages and loses direct reuse of the TypeScript contract layer.
- **Server-rendered portal without a SPA**: earlier plan wording, rejected in favor of a lightweight static React + Vite bundle; `plan.md` has been updated to match.
- **NestJS / Next.js SSR**: rejected as heavier than needed for the 2-core host.
- **Redis or MariaDB for platform queue**: rejected; SQLite WAL is durable and lighter.

## Consequences

- The TypeScript build, test, and lint toolchain becomes the repository's default.
- Behavioral contracts remain authoritative and language-neutral; replacing this stack does not change `spec.md`.
- The target host must run Node 22 LTS or newer for the control plane, and student build images remain Node 22 LTS per `plan.md`; student applications may use any language or runtime that conforms to the deployment contracts.
