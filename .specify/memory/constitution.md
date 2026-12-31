# BahayCloud Constitution

## Core Principles

### I. Pre-Flight Safety Gate (Non-Negotiable)

Every repository submission MUST complete static pre-flight inspection of tracked application source and deployment/configuration files before any build or workspace provisioning begins. Prohibited patterns include hardcoded host ports, localhost/127.0.0.1 database bindings, tracked `.env` files, hardcoded credentials, absolute local filesystem paths, privileged container flags, host volume mounts, host network bindings, and unsafe system execution calls. Findings MUST identify a category and actionable remediation, and secret values MUST be redacted. Runtime isolation remains mandatory defense in depth because static inspection is bypassable.

### II. Tenant Isolation and Low-Spec Host Protection

Every tenant workspace MUST run with private runtime and network boundaries, enforced resource limits (default 768 MB RAM, 0.5 CPU cores, 150 PIDs, 10 MB x 2 log rotation, 20 GB storage), and no direct cross-tenant reachability. Heavy work (pre-flight scans and builds) MUST be serialized through a persistent capacity-one queue. Admission control MUST refuse workloads that exceed aggregate host capacity on the 2-core / approximately 3.7 GB headless Linux target host. Inactive deployments sleep automatically after a configurable idle window (default 15 minutes) and wake on visitor request while preserving data.

### III. Privacy-Separated Administration

The administrator interface and platform APIs MUST expose only operational telemetry (host and workspace CPU, RAM, disk, and health). Tenant database records, application secrets, and generated database credentials MUST NOT be readable through platform interfaces. RA 10173 controls govern consent, retention, breach response, and data-subject requests. Secrets MUST be stored outside repository source and logs, with `0600` permissions and encrypted backups only.

### IV. Open, Language-Neutral Contracts

Deployment behavior, data schemas, and environment contracts MUST remain independent of any specific programming language, application framework, or runtime stack. Standard runtime variables such as `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, and `PORT` MUST be injected by the platform. Generated credentials MUST be unique per persistent workspace deployment. Contracts are defined by JSON Schema and are the source of truth for validation.

### V. Demonstrable, Tested Behavior

Every behavioral requirement MUST have an independent validation path (contract, unit, integration, isolation, privacy, quota, queue, backup/restore, or low-spec responsiveness tests). Storage quota enforcement MUST block deployments at or above 20 GB and present only a demonstration mock GCash/Maya flow with no real payment processing. Host readiness checks must pass before deployment is considered ready. Changes are developed on feature branches and merged via pull request.

## Additional Constraints

- Target host: headless Debian 13 Linux server, 2 CPU cores, ~3.7 GB RAM, cgroup v2, AppArmor.
- Reference infrastructure: rootless Podman 5.x, netavark/aardvark-dns, Caddy on loopback, Tailscale Serve/Funnel, MariaDB 11.8 on a private `bahay-db` container network, SQLite WAL control plane/queue, ext4 project quotas, restic/borg backups.
- Application implementation: TypeScript on Node.js 22 LTS with Fastify, React + Vite static frontend, Zod/AJV contract validation, Vitest, ESLint and Prettier. The reference implementation is replaceable without changing behavioral contracts.
- Portal is public at `/bahaycloud/`; administration (`10001`) and FileBrowser (`10000`) remain tailnet-only.
- All documentation and agent policy follow `AGENTS.md`.

## Governance

This constitution supersedes ad-hoc practice. Amendments require a documented change in this file with version and date updates. All feature work must verify compliance with these principles, and complexity must be justified. Specifications, plans, tasks, and contracts in `specs/` must stay synchronized with this document.

**Version**: 1.0.0 | **Ratified**: 2026-12-31 | **Last Amended**: 2026-12-31
