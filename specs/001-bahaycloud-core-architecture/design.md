# Core Design: BahayCloud

**Feature**: BahayCloud Core Architecture

**Source documents**:
- `specs/001-bahaycloud-core-architecture/spec.md`
- `specs/001-bahaycloud-core-architecture/data-model.md`
- `specs/001-bahaycloud-core-architecture/plan.md`

This design is an implementation-neutral behavioral specification. It does not select a programming language, framework, container engine, reverse proxy, database product, or operating-system isolation mechanism.

## 1. Product Vision & Vercel-Inspired Developer Experience

BahayCloud provides a smooth Git-to-live-URL experience for students on a self-hosted PaaS:

1. A student signs in to the public portal at `/bahaycloud/` and connects GitHub through a GitHub App.
2. The student selects a repository, branch, and optional root directory; BahayCloud pins the commit.
3. BahayCloud records the submission and starts a serialized heavy-task workflow.
4. Static pre-flight inspection completes before build or workspace provisioning.
5. A passed submission builds, provisions an isolated workspace and optional persistence, registers a route, and becomes active.
6. The student receives a live route and clear deployment status without configuring a host port or server process.

The experience follows convention over configuration:

- Repository and deployment artifacts use open, well-defined schemas.
- Persistence requirements use standardized runtime contracts rather than manual repository `.env` files.
- Applications receive runtime routing and database information from the platform.
- Deployment instructions remain behavioral and do not assume a language or framework.

### GitHub Connection and Portal

- The portal is public at `/bahaycloud/`, sign-in is invite-only, and administration stays on the tailnet at `10001`.
- `Connect GitHub` starts a GitHub App installation flow; the platform never asks for a personal access token.
- The platform stores the GitHub account ID and installation ID, and mints short-lived installation tokens on demand.
- Repository selection records the repository, branch, optional root directory, and pinned commit SHA.
- `bahaycloud.yaml` is authoritative when present; otherwise the platform detects the stack and proposes Dockerfile-first with buildpack fallback.
- Signed webhooks for push, installation, and installation-repository events may trigger deployments; delivery IDs are deduplicated and HMAC SHA-256 is verified in constant time.
- Cloning uses a token header and never puts a credential in the clone URL, command line, logs, or build environment.
- The demo accepts at most two active projects: classmate and the migrated omnivote project.

### Deployment State Progression

A deployment follows this primary state machine:

```text
queued -> preflight -> building -> provisioning -> active

Any in-progress state may transition to failed or cancelled.
Active may transition to idle or stopped.
Stopped may transition to active on request.
```

The interface presents one authoritative state badge at a time. Terminal states explain the last completed stage and provide actionable next steps. Pre-flight failures link to structured findings; build and provisioning failures link to bounded logs; resource or quota failures explain the applicable limit.

Feedback is immediate and specific:

- Pre-flight results identify the prohibited pattern, tracked file, redaction status, and remediation.
- Build and provisioning progress identifies the current stage rather than exposing unrelated host activity.
- Route availability appears only after an authorized dynamic route is registered.
- Live updates are limited and lightweight, with no continuous high-frequency polling or hidden background rendering burden.

## 2. Logical Architecture & Component Boundaries

### Component Responsibilities

| Component | Responsibility | Interaction contract |
|---|---|---|
| `deployment` | Repository submission, pre-flight orchestration, serialized heavy tasks, deployment lifecycle, and audit outcomes | Accepts submissions; refuses build/provision before pre-flight pass; publishes deployment and task state |
| `workspace` | Tenant runtime boundaries, resource limits, lifecycle, storage usage, and idle reclamation | Creates and governs isolated workspaces; reports quota and lifecycle state; never exposes tenant records or secrets |
| `database` | Isolated persistent database provisioning and credential injection | Creates a workspace-private persistence resource; returns variable availability, never credential values through public/admin interfaces |
| `network` | Private workspace networks, tenant separation, and dynamic application routing | Enforces no cross-tenant reachability and resolves authorized routes without direct host-port bindings |
| `telemetry` | Host/workspace CPU, RAM, disk, and health measurement | Returns only operational telemetry and explicitly marked stale or unavailable values |
| `administration` | Student and administrator interface behavior, status views, and privacy filtering | Exposes allowed workflow and operational views; cannot access tenant records or secrets |
| `contracts` | Open schemas and environment/deployment interface definitions | Defines stable, language-neutral inputs and outputs for submissions, deployments, findings, telemetry, and runtime variables |
| `tests` | Contract, integration, isolation, privacy, security, quota, queue, and low-spec validation | Proves behavior independently and records measurable acceptance results |

### Pre-Flight-to-Provisioning Flow

The deployment component owns the mandatory gate:

```text
Repository submission
  -> repository and configuration artifact collection
  -> tracked-file pre-flight static inspection
  -> pass: enqueue/build eligibility
  -> reject: immutable redacted finding set, no build or provisioning
  -> pass: workspace/resource/quota approval
  -> serialized build
  -> isolated workspace provisioning
  -> optional private database provisioning
  -> runtime variable injection
  -> dynamic route registration
  -> active
```

No build or workspace provisioning may start before pre-flight inspection completes successfully. The static scanner reads tracked application source and deployment/configuration files. Exclusion behavior applies only to standard third-party dependency directories and documentation-only references where applicable; it must not allow unsafe tracked application or deployment content to bypass review.

### Serialized Heavy-Task Queue

Pre-flight scans and builds are heavy tasks. BahayCloud executes them through one host-wide capacity-one queue:

- Maximum active heavy tasks: `1`.
- Queue states: `queued`, `running`, `succeeded`, `failed`, or `cancelled`.
- A running task prevents another pre-flight scan or build from starting.
- Failure or cancellation releases the worker for the next queued task.
- Queue execution is independent of tenant count so aggregate concurrency cannot overwhelm the host.
- Cancellation and interruption preserve an immutable outcome and do not continue provisioning implicitly.

This queue protects a headless server with 2 CPU cores and approximately 3.7 GB RAM while administrative health checks remain responsive.

## 3. Workspace Isolation, Lifecycle & Zero-Config Persistence

### Default Resource Contract

Every tenant workspace receives administrator-configurable hard limits. Defaults are:

| Resource | Default |
|---|---|
| Memory | 768 MB RAM |
| CPU | 0.5 CPU cores |
| Processes | 150 maximum PIDs |
| Logs | 10 MB maximum per file × 2 retained files |
| Storage | 20 GB total per workspace |

Administrator overrides may tune limits, but must keep aggregate configuration within host capacity. Reaching or exceeding storage quota blocks new deployments regardless of other resource availability.

### Isolation and Routing

Each workspace has:

- An isolated runtime boundary.
- A private internal network.
- No direct network visibility or reachability to another workspace.
- Deployment/runtime and storage accounting limited to that workspace.
- Dynamic authorized routing to an application.

Public traffic reaches applications through registered routes; applications are not required to bind directly to a fixed host port. Host routing metadata and tenant route identity are managed by the network component.

Demo routes:

| Public route | Target |
|---|---|
| `/` | omnivote, frozen to preserve mobile and API clients |
| `/bahaycloud/` | portal, API, GitHub callback, and webhook |
| `/classmate/` | classmate project |
| `8443/` | root fallback for a project without path-prefix support |
| `10000/` | FileBrowser, tailnet only |
| `10001/` | break-glass administration, tailnet only |

The tenant database runs in a container on a dedicated private network; project containers join that network plus their own workspace network. No database host port is published.

### Workspace Lifecycle

```text
provisioning -> active -> idle
                       -> stopped
idle   -> active automatically on inbound visitor request
active <- stopped on explicit activation/request
```

`idle` denotes an automatically slept deployment that wakes on inbound visitor request (Caddy + control-plane wake hook, health-gated, 503 waking page after 5 seconds); `stopped` denotes a manual/administrative stop requiring explicit start. Visitor inbound HTTP request timestamps exclude internal health probes and control-plane checks. Idle watcher stops the container via rootless Podman after the configurable idle window (default 15 minutes) while preserving workspace storage, route/deployment metadata, and MariaDB data. Inactive workspaces may transition to idle or stopped to release runtime memory and processes. The transition must preserve:

- Workspace storage and persistent application data.
- Database or namespace state.
- Quota and resource-limit configuration.
- Route and deployment metadata needed for controlled restart.

Idle handling must not delete tenant data. Restarts return the workspace to active state and reapply resource boundaries and private network isolation.

### Zero-Config Persistence

When a deployment requires persistence, database provisioning occurs before the application becomes active:

1. Create an isolated database and user namespace on the rootless MariaDB container.
2. Generate a unique username and credential set for the deployment.
3. Join the project only to the dedicated `bahay-db` network and its own workspace network.
4. Inject standardized runtime variables into the application environment.
5. Start the application only after the variable contract is available.

The MariaDB container has a 384 MB limit, no published host port, `innodb_buffer_pool_size=256M`, `max_connections=50`, `innodb_log_file_size=128M`, `tmp_table_size=32M`, `max_heap_table_size=32M`, `table_open_cache=400`, and `join_buffer_size=1M`. Grants are limited to the owning database; cross-database grants are denied.

The standard variable contract is:

| Variable | Purpose |
|---|---|
| `DB_HOST` | Workspace-private database reachability identifier |
| `DB_PORT` | Database service port |
| `DB_DATABASE` | Database or namespace name |
| `DB_USERNAME` | Deployment-specific database username |
| `DB_PASSWORD` | Generated secret, never exposed through repository or admin views |
| `PORT` | Platform-assigned application listening contract |

Credentials remain outside repository source and administrator-facing telemetry/status payloads. The platform UI shows variable names and availability only; it must not display `DB_PASSWORD` or encourage creating tracked `.env` files.

## 4. Pre-Flight Security Contract, Quota Enforcement & Mock Paywall

### Pre-Flight Rejection Contract

Static pre-flight inspection rejects tracked application source and deployment/configuration files containing:

- Hardcoded host ports (`FR-004`).
- `localhost` or `127.0.0.1` database bindings (`FR-005`).
- Tracked `.env` files (`FR-006`).
- Hardcoded credentials (`FR-007`).
- Absolute local filesystem paths (`FR-008`).
- Privileged container or equivalent elevated-runtime configuration (`FR-009`).
- Host volume mounts (`FR-010`).
- Host network bindings (`FR-011`).
- Unsafe system execution calls (`FR-012`).

The scanner returns one or more structured findings under `FR-013`:

- Pattern category.
- Tracked file path or configuration identifier.
- Redaction status.
- Severity.
- Actionable remediation guidance.

Detected secret values must never appear in persisted findings, rejection responses, or logs. Standard third-party dependency directories, ignored/generated paths, and documentation-only references are excluded where applicable, while tracked source and deployment content remain inspectable.

### Storage Quota

The workspace storage ceiling is 20 GB. Storage usage is measured continuously enough to prevent a race at deployment time:

- Workspace data lives under `/mnt/cloud_storage/projects` with ext4 `prjquota`.
- Each project receives a project ID and a 20 GB quota that survives restarts.
- Below 20 GB: deployment may proceed after pre-flight, isolation, and resource checks pass.
- At or above 20 GB: new deployments are blocked.
- The workspace dashboard and deployment workflow show usage against the 20 GB limit.
- A quota block produces a mock upgrade flow.
- FileBrowser is stopped for the demo; if retained, it is restricted to `/mnt/cloud_storage/shared` and cannot read tenant project directories.

The mock GCash/Maya flow is an academic demonstration only:

- It shows GCash and Maya as choices.
- It accepts no real payment details.
- It creates no real monetary transaction.
- It does not imply a live payment provider connection.
- Completion changes no real account billing or payment state.

## 5. RA 10173 Privacy Governance & Vercel-Like UI Design

### Privacy Boundaries

RA 10173 isolation is enforced at three platform boundaries:

- Platform data access: tenant database records and secrets are held in private components.
- API responses: administrator and telemetry endpoints exclude tenant database records, application secrets, and generated credentials.
- Administrative interface: the interface presents no records or secret values and provides no secret-retrieval action.

Administrators may view:

- Host CPU, RAM, disk, and health.
- Workspace CPU, RAM, disk, and health.
- Lifecycle, deployment, route, and quota status where those fields contain no tenant secret content.

Administrators may not view:

- Tenant database records.
- Application secrets.
- Generated database passwords.
- Secret-bearing environment values.

Physical or root OS access on the self-hosted server is outside the platform authorization boundary and is governed separately by host operational controls, secure host administration, and organizational procedure.

### Portal Security Headers and Sessions

- HSTS, a nonce- or hash-based CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP, CORP, and `frame-ancestors 'none'` are required.
- `X-XSS-Protection: 0` is sent deliberately; CSP is the primary control.
- Session cookies use `Secure`, `HttpOnly`, `SameSite=Lax`, a unique name, and a `__Host-` prefix where possible.
- CSRF protection, rate limits, and constant-time webhook verification apply to authentication and public endpoints.
- Secrets never appear in HTML, `localStorage`, status payloads, telemetry, logs, or build arguments.

### Workspace Dashboard

The dashboard presents workspaces and deployments as clean cards or rows:

- Clear lifecycle badge: `queued`, `preflight`, `building`, `provisioning`, `active`, `idle`, `stopped`, `failed`, or `cancelled`.
- Dynamic route link only when an authorized route is available.
- Storage usage and a bounded 20 GB quota indicator.
- Mock GCash/Maya upgrade trigger at or above 20 GB.
- Monospace identifiers and routes.
- Minimal borders and restrained status color.

### Deployment and Pre-Flight Inspector

The deployment detail view shows sequential stages and the current/terminal state:

```text
Submission -> Pre-flight -> Build -> Provisioning -> Active
                                      -> Idle / Stopped / Failed / Cancelled
```

The log viewer is bounded and scrollable. It supports explicit stage filters and pauses or reduces updates while off-screen. Raw credential-bearing content is excluded or redacted.

A pre-flight rejection renders structured cards rather than a single opaque error:

- Category.
- Tracked file path.
- Redacted secret indicator.
- Remediation guidance.

### Runtime, Database, and Administrator Views

The runtime/database view shows:

- Variable-name availability for `PORT`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, and `DB_PASSWORD`.
- Database/private-network/provisioning state.
- No database credential values.
- No repository `.env` editing workflow.

The administrator view shows:

- Host and workspace CPU, RAM, disk, and health.
- Explicit degraded, unavailable, or stale state.
- No tenant database records or secret-bearing fields.

### Lightweight Rendering Principles

The interface should use a minimalist, Vercel-inspired visual hierarchy:

- Subtle borders and restrained surfaces.
- High-contrast text and clearly differentiated status states.
- Monospace styling for identifiers, routes, paths, database names, and logs.
- Container-aware layout that adapts to available width.
- Visible content rendered first.
- Bounded log history and no continuous repaint of off-screen sections.
- Low-frequency telemetry updates and no high-frequency polling by default.
- Reduced-motion behavior and no decorative animation required for status feedback.

These principles describe outcomes and interface contracts. They do not prescribe a framework or client rendering implementation.

## 6. Verification & Readiness Criteria

The design is ready only when the following checks pass:

| Design area | Readiness check |
|---|---|
| Pre-flight gate | 100% of test submissions with FR-004–FR-012 patterns are rejected before build or provisioning; findings include category, path, redacted-secret status, and remediation |
| Pre-flight scope | Standard third-party dependency directories and documentation-only references are excluded where applicable; ignored/generated paths do not produce false host-risk escalation |
| Secret redaction | Rejection responses and persisted findings contain no detected secret value |
| Two-workspace isolation | Direct network requests between two test workspaces fail 100% of the time; each workspace enforces 768 MB RAM, 0.5 CPU, 150 PIDs, 10 MB × 2 logs, and administrator-configurable limits within host capacity |
| Dynamic routing | Authorized users receive a live route for active deployments without direct host-port binding |
| Route topology | `/` serves omnivote, `/bahaycloud/` serves the portal, `/classmate/` serves classmate, `8443` is the root fallback, and `10000`/`10001` are tailnet-only |
| GitHub flow | A signed-in student connects a GitHub App, selects a repository, pins a commit, and deploys without a personal access token |
| Webhook security | Invalid signatures are rejected and duplicate delivery IDs do not create duplicate deployments |
| Database provisioning | Persistent deployments receive a workspace-only database/namespace and unique credentials on a containerized MariaDB with no host port |
| Database isolation | No cross-database grants or host-interface access are possible |
| Zero-config environment | `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, and `PORT` are available at runtime without tracked repository `.env` configuration |
| Serialized queue | With concurrent submissions on reference hardware, exactly one pre-flight/build heavy task runs at a time and queued work resumes after success, failure, or cancellation |
| Low-spec responsiveness | Administrative health checks remain responsive while heavy work is queued or running on 2-core/~3.7 GB reference hardware |
| Admin privacy | Administrator UI and APIs expose only permitted host/workspace telemetry and no tenant database rows, application secrets, or generated passwords |
| 20 GB quota | 100% of new deployment attempts are blocked at or above 20 GB, with filesystem project quotas enabled |
| Mock paywall | GCash/Maya options appear for quota blocks without collecting real payment details or executing transactions |
| Idle reclamation | Inactive workspaces can release runtime memory/processes and restart without deleting persistent data |
| Portal security | All portal responses carry the required headers, cookies carry the required flags, and secrets are absent from client storage and logs |
| Two-project cap | A third active project is refused before provisioning |
| FileBrowser isolation | FileBrowser is stopped or restricted to the shared directory and cannot read tenant project data |

## Traceability

- `FR-001`–`FR-002`: language-neutral open schemas and environment contracts.
- `FR-003`–`FR-013`: mandatory pre-flight inspection, prohibited patterns, scope, redaction, and remediation.
- `FR-014`–`FR-016`: workspace resource and network isolation and dynamic routing.
- `FR-017`–`FR-018`: serialized heavy-task execution and lifecycle outcomes.
- `FR-019`–`FR-022`: operational telemetry and structural administrator privacy.
- `FR-023`–`FR-026`: storage quota and demonstration-only paywall.
- `FR-027`: 2-core/~3.7 GB host operability.
- `FR-028`–`FR-031`: isolated persistence, unique credentials, environment injection, and credential secrecy.
- `FR-032`: inactive workspace memory/process reclamation with data preservation.
- `FR-033`–`FR-048`: architecture clarifications for identity, submission, build, routes, secrets, admission, quotas, database, hardening, lifecycle, queue, telemetry, backup, privacy, and validation.
- `FR-049`–`FR-062`: public portal, GitHub App flow, signed webhooks, containerized MariaDB, project quotas, host readiness, portal security, encrypted secrets, FileBrowser isolation, route topology, two-project cap, mobile artifacts, and performance limits.
- `SC-015`–`SC-022`: end-to-end GitHub flow, pinned commits, webhook safety, no PATs, two-project cap, database isolation, security headers, and host readiness.
