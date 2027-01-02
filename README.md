# BahayCloud

A self-hosted, multi-tenant student Platform-as-a-Service (PaaS) engine built for a low-spec headless Linux home server (2 CPU cores, ~3.7 GB RAM).

BahayCloud gives students a Git-to-live-URL deployment flow on their own hardware, while protecting the host and every tenant through pre-flight safety checks, isolated workspaces, serialized heavy-task execution, privacy-separated administration, and storage governance.

> **Status:** Architecture and specification are complete, and the implementation is underway. The pre-flight MVP and workspace-foundation slice are implemented and tested (Fastify control-plane API, React console, SQLite WAL persistence, local account/session authentication with `student`/`admin` roles and tenant ownership enforcement, workspace limit validation/enforcement plans, storage-quota deployment gating, private-network boundary model, and a durable capacity-one heavy-task queue for pre-flight execution). Container/cgroup runtime enforcement, real Podman network isolation, host provisioning, real build execution, and remaining portal features are not yet applied or verified on the target host. Direct target-host verification on 2027-01-02 confirmed the host is reachable and matches the hardware baseline but is **not yet ready** for deployment; see the [Host Readiness Audit](docs/deployment/host-readiness-audit.md) and [Workspace Foundation](docs/architecture/workspace-foundation.md) for scope and explicit limitations.

## Overview

BahayCloud is designed as a control plane plus tenant runtime:

- Students sign in to a public portal, connect GitHub through a GitHub App, select a repository, branch, and optional root directory, and deploy a pinned commit.
- The deployment is inspected by a static pre-flight gate before any build or workspace provisioning happens.
- Passing deployments are built, provisioned into an isolated tenant workspace with optional private persistence, assigned a dynamic route, and activated.
- Administrators can see host and workspace CPU, RAM, disk, and health telemetry, but the platform structurally prevents access to tenant databases, application secrets, or generated database passwords.

The architecture is language- and framework-neutral. The reference implementation is replaceable and does not change the behavioral contracts.

## Key Features

### Pre-flight safety gate

Tracked application source and deployment/configuration files are statically inspected before build or provisioning. Deployments are blocked when repositories contain:

- Hardcoded host ports
- Localhost or `127.0.0.1` database bindings
- Tracked `.env` files
- Hardcoded credentials
- Absolute local filesystem paths
- Privileged container flags
- Host volume mounts
- Host network bindings
- Unsafe system execution calls

Findings identify the prohibited pattern category, location, and remediation guidance. Secret values are redacted from rejection logs. Standard third-party dependency directories and documentation-only references are excluded where applicable.

### Isolated tenant workspaces

- Each workspace is a separately governed environment with its own private-network and resource-limit plans.
- Direct cross-tenant network visibility and reachability are denied by the defined boundary model; actual Podman network-namespace and cgroup enforcement remain pending target-host provisioning.
- Applications are routed dynamically without direct host-port binding.
- Inactive workspaces may release runtime memory and processes while preserving data and allowing restart.

### Controlled heavy-task execution

Pre-flight scans and builds share one persistent SQLite-backed queue so concurrent tenants cannot overwhelm the 2-core host. Tasks record `queued`, `running`, `succeeded`, `failed`, and `cancelled` states, with atomic capacity-one claims, worker leases and heartbeats, bounded timeouts, cancellation propagation, idempotency keys, and bounded idempotent-only retries. A single-row SQLite `capacity_lock` table enforces global mutual exclusion across all queue instances sharing the database; acquisition is an atomic conditional insert, and capacity is held until the active executor truly settles. Aborting on timeout or cancellation is only a stop request: the queue keeps the capacity-one worker slot occupied and continues renewing the task lease until the executor settles, so non-cooperative in-process work is fail-closed and cannot overlap a following task. Queue shutdown also waits for the active executor to settle, and lease loss aborts stale work and fences its completion from changing task ownership. Startup recovery marks expired running leases `failed` and never auto-succeeds or auto-retries them; capacity is not reclaimed on an expired lease alone, so a hard process crash leaves the lock held until an operator clears it. Queued tasks require a registered executor after restart and fail explicitly otherwise. Existing SQLite databases are upgraded through an idempotent transactional `heavy_tasks` schema migration at startup, and startup fails clearly if migration cannot complete. Pre-flight execution currently runs through this queue; real build execution remains unimplemented, and task list/status/cancel HTTP endpoints are not exposed.

### Privacy-separated administration

The administrator interface exposes only operational telemetry (host and workspace CPU, RAM, disk, and health). Tenant database records, application secrets, and generated database passwords are not exposed through the interface or platform APIs. Administrator actions are recorded in an append-only audit log.

### Storage governance and mock upgrade

- Each workspace has a 20 GB storage ceiling enforced through filesystem-level quotas (ext4 project quotas on `/mnt/cloud_storage/projects`).
- New deployments are blocked at or above the ceiling.
- A demonstration-only GCash/Maya upgrade flow is presented; it never collects real payment details or performs real transactions.

### GitHub-connected deployment

- Uses a GitHub App installation; no personal access token is requested or stored.
- Stores only GitHub account and installation identifiers; installation tokens are short-lived and minted on demand.
- Pins the selected commit SHA.
- Reads `bahaycloud.yaml` when present, otherwise detects the stack and proposes Dockerfile-first with buildpack fallback.
- Supports signed push webhooks with constant-time HMAC SHA-256 verification, bounded request size, and delivery-ID deduplication.

### Isolated persistence

- One database and one user per persistent workspace on a containerized MariaDB instance running on the private `bahay-db` Podman network, with no published host port.
- Unique credentials are generated per deployment and stored in the secret store.
- Runtime variables such as `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, and `PORT` are injected automatically, so repositories do not need a manual configuration file.

### Security and privacy

- Roles: `student` and `admin`; invite-only local accounts; server-side sessions; API-layer authorization and tenant-ownership checks. The current slice uses scrypt password hashing; Argon2 remains the target for the full identity milestone.
- Administrator-only actions cover account creation and workspace limit configuration.
- Portal responses include HSTS, nonce/hash-based CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP, CORP, `frame-ancestors 'none'`, and `X-XSS-Protection: 0`.
- Session cookies are `Secure`, `HttpOnly`, `SameSite=Lax`, and uniquely named.
- Secrets are stored with `0600` permissions and included only in encrypted backups.
- Privacy separation follows the Philippine Data Privacy Act of 2012 (RA 10173). Full-disk encryption is deferred and documented as a residual risk.

## Default Per-Workspace Limits

| Resource | Default limit |
|---|---|
| Memory | 768 MB |
| CPU | 0.5 cores |
| Processes (PIDs) | 150 |
| Log rotation | 10 MB per file, 2 retained files |
| Storage ceiling | 20 GB |
| Active demo projects | 2 (third project refused before provisioning) |
| Build cap | 768 MB memory, 1 CPU, 30 minutes maximum |
| Telemetry sampling | 15 seconds or slower |
| Journal cap | 200 MB |

Administrators may tune workspace limits within aggregate host capacity. Admission control refuses new workspaces or builds that would exceed host capacity.

## Reference Implementation Stack

| Area | Choice |
|---|---|
| Isolation engine | Rootless Podman 5.x with one network namespace per workspace |
| Networking | netavark / aardvark-dns |
| Edge and routing | Tailscale Serve (tailnet) and Tailscale Funnel (opt-in public demo apps), internal Caddy router on `127.0.0.1` |
| TLS and DNS | Tailscale-managed `*.ts.net` certificates; no custom domain in phase 1 |
| Identity | Local accounts with Argon2 hashing, server-side sessions, `student`/`admin` roles; Tailscale identity accepted for break-glass admin access |
| Secret storage | Podman secrets plus generated per-deployment database credentials |
| Tenant database | Containerized MariaDB 11.8 on dedicated `bahay-db` network, one database and user per workspace |
| Build | Dockerfile-first with buildpack fallback; serialized with a memory cap and timeout |
| Control plane and queue | SQLite in WAL mode for platform metadata and the heavy-task queue |
| Storage quota | ext4 project quotas on a dedicated workspace volume |
| Backup and recovery | Nightly database dumps plus workspace snapshots with restic/borg (24-hour RPO, ~1-hour RTO target) |
| Telemetry | cgroup v2 and `/proc` collector with explicit live, stale, and unavailable states |
| Target host | Headless Debian 13 Linux server, 2 CPU cores (Intel Celeron 1037U), ~3.7 GB RAM, cgroup v2, AppArmor |

## Roles and Access Surfaces

| Surface | Access |
|---|---|
| Public portal | `/bahaycloud/` (Tailscale Funnel), invite-only accounts |
| Administration | Tailnet-only, port `10001` |
| FileBrowser | Tailnet-only, port `10000`; stopped for the demo or restricted to `/mnt/cloud_storage/shared` |
| Preserved existing apps | `omnivote` at `/`, `classmate` at `/classmate/` |
| Root fallback | Dedicated port `8443` for apps that cannot run under a path prefix |

The demo uses a GitHub App with access to the `classmate` and `omnivote` repositories and a scheduled `omnivote` cutover window.

## Deployment Lifecycle

```text
queued -> preflight -> building -> provisioning -> active

Any in-progress state may transition to failed or cancelled.
Active may transition to idle or stopped.
Stopped may transition to active on request.
```

Pre-flight failures link to structured findings; build and provisioning failures link to bounded logs; resource or quota failures explain the applicable limit. Deployment rollback, redeploy, failed-provisioning cleanup, and health/readiness gating are required behaviors.

## Repository Layout

```text
.
├── AGENTS.md                              # Graphify rules and multi-agent jurisdiction/concurrency policy
├── README.md                              # This file
├── docs/
│   └── README.md                          # Documentation index and contributing guidance
├── specs/
│   └── 001-bahaycloud-core-architecture/
│       ├── spec.md                        # Behavioral specification (64 FRs, 23 success criteria)
│       ├── plan.md                        # Implementation plan and reference decisions
│       ├── design.md                      # Core design and component boundaries
│       ├── data-model.md                  # Key entities and relationships
│       ├── quickstart.md                  # Phase 1 validation quickstart
│       ├── tasks.md                       # Task breakdown
│       ├── research.md                    # Research findings
│       ├── checklists/
│       │   └── requirements.md            # Requirements quality checklist
│       └── contracts/                     # 17 JSON schemas for open interfaces
├── .specify/                              # Spec-Kit templates, scripts, and workflows
├── .github/skills/                        # Spec-Kit agent skills
├── .copilot/skills/                       # Copilot skill configuration
└── graphify-out/                          # Generated knowledge graph (git-ignored)
```

## Architecture Contracts

The open interface schemas live in `specs/001-bahaycloud-core-architecture/contracts/`:

- `api.schema.json`
- `deployment.schema.json`
- `deployment-trigger.schema.json`
- `github-connection.schema.json`
- `migration.schema.json`
- `mobile-artifact.schema.json`
- `preflight-result.schema.json`
- `project-env-var.schema.json`
- `project-manifest.schema.json`
- `project.schema.json`
- `repository-source.schema.json`
- `runtime-availability.schema.json`
- `runtime-injection.schema.json`
- `service-route.schema.json`
- `service.schema.json`
- `telemetry.schema.json`
- `webhook-delivery.schema.json`

## Documentation

- [Feature specification](specs/001-bahaycloud-core-architecture/spec.md)
- [Implementation plan](specs/001-bahaycloud-core-architecture/plan.md)
- [Core design](specs/001-bahaycloud-core-architecture/design.md)
- [Data model](specs/001-bahaycloud-core-architecture/data-model.md)
- [Validation quickstart](specs/001-bahaycloud-core-architecture/quickstart.md)
- [Tasks](specs/001-bahaycloud-core-architecture/tasks.md)
- [Research](specs/001-bahaycloud-core-architecture/research.md)
- [Documentation index](docs/README.md)
- [Agent policy](docs/agent-policy.md)
- [Agent instructions](AGENTS.md)

## Scope and Assumptions

- Single self-hosted home-server host; headless Linux with no graphical desktop assumed.
- Academic demonstration environment, not a commercial service.
- The GCash/Maya upgrade flow is a mock paywall and performs no real payment processing.
- The platform is expected to handle at most two concurrently active demo workspaces on the target hardware.
- Existing data-protection obligations follow RA 10173 and require structural separation of administrative telemetry from tenant content.
- Physical and root OS access on the self-hosted server is governed separately by host operational controls and is outside the platform authorization boundary.
- Repositories may use any language or runtime if they conform to the deployment, environment, and security contracts.
