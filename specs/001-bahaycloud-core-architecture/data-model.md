# Phase 1 Data Model

## Tenant Workspace

- **Purpose**: Represents one student's isolated PaaS environment.
- **Key fields**: workspace identifier, tenant identifier, lifecycle state, resource limits, private-network identifier, storage usage, database identifier, and active deployment identifiers.
- **Validation**: One workspace belongs to one tenant; storage usage cannot exceed 20 GB for a new deployment; default and configured limits must fit host capacity.
- **State transitions**: `provisioning` -> `active` -> `idle` or `stopped`; `idle` -> `active` automatically on inbound visitor request; `stopped` -> `active` only on explicit start request. `idle` denotes an automatically slept deployment; `stopped` denotes a manual/administrative stop.

## Repository Submission

- **Purpose**: Represents a repository and deployment request undergoing validation.
- **Key fields**: submission identifier, workspace identifier, repository reference, scan status, scan findings, and immutable audit outcome.
- **Validation**: No build or provisioning begins before a completed pre-flight pass.

## Pre-flight Finding

- **Purpose**: Describes a prohibited pattern found during static inspection.
- **Key fields**: category, tracked file or configuration path, remediation guidance, redaction status, and severity.
- **Validation**: Secret values must be absent or redacted from persisted and returned finding data.

## Deployment

- **Purpose**: Represents the requested runtime state of an application.
- **Key fields**: deployment identifier, workspace identifier, repository submission identifier, state, routing identifier, resource usage snapshot, quota snapshot, `last_accessed_at` (timestamp of the most recent visitor inbound HTTP request through Caddy, excluding internal health probes and control-plane checks), `idle_since` (timestamp when the deployment entered `idle`, nullable), and `idle_timeout_seconds` (configurable idle window, default 900 seconds / 15 minutes).
- **State transitions**: `queued` -> `preflight` -> `building` -> `provisioning` -> `active`; `active` -> `idle` automatically after the configured idle window with zero visitor requests; `idle` -> `active` automatically on inbound visitor request (health-gated wake); `active` -> `stopped` and `stopped` -> `active` only by explicit manual/administrative start; failure or cancellation produces `failed` or `cancelled` from in-progress states. The container is stopped via rootless Podman on `active` -> `idle` and `active` -> `stopped` while persistent workspace storage, routes, metadata, and MariaDB data are preserved.

## Heavy Task

- **Purpose**: Tracks serialized pre-flight and build work.
- **Key fields**: task identifier, task type (`preflight` or `build`), workspace identifier, state, created time, started time, completed time, outcome summary, attempt, maximum attempts, idempotency key, worker identifier, lease expiry, cancellation request time, timeout, and idempotency flag.
- **Validation**: Only one heavy task may run on the host at a time, enforced by an atomic SQLite claim transaction, a partial unique index on running tasks, and a single-row `capacity_lock` table acquired through an atomic conditional insert. Idempotency keys are unique and must match the original task type and workspace. Timeouts and retries are bounded; only tasks marked idempotent may retry up to `max_attempts`. Timeout or cancellation only requests abort; the queue holds the capacity-one worker slot and lease until the executor settles and fails closed if non-cooperative in-process work remains pending. Lease loss aborts stale work and stale completion cannot overwrite a task claimed by another worker.
- **State transitions**: `queued` -> `running` or `cancelled`; `running` -> `succeeded`, `failed`, `cancelled`, or `queued` (bounded idempotent retry only). Terminal states are immutable.
- **Recovery policy**: An expired running lease is marked `failed` with an interrupted outcome and is never auto-succeeded or auto-retried. Capacity is not reclaimed on lease expiry alone: the `capacity_lock` remains held until the executor confirms settlement, so a hard process crash leaves capacity blocked until an operator clears the lock row (operator recovery). Queued tasks resume only when a registered executor accepts the task type; otherwise they fail explicitly because in-memory operation closures are not persisted. Existing SQLite databases migrate the `heavy_tasks` table incrementally inside a transaction at startup, preserving existing rows and defaults; initialization fails clearly if migration cannot complete. The queue exposes no task HTTP endpoints yet.

## Resource Limit

- **Purpose**: Records enforced workspace resource boundaries.
- **Fields**: memory bytes, CPU core fraction, maximum process count, maximum log file size, retained log file count, and storage limit.
- **Defaults**: 768 MB, 0.5 CPU core, 150 PIDs, 10 MB per file, 2 files, and 20 GB storage.

## Tenant Database

- **Purpose**: Represents isolated persistence associated with a workspace deployment.
- **Fields**: database identifier, workspace identifier, private-network identifier (`bahay-db`), database name, username reference, credential secret reference, and lifecycle state.
- **Validation**: Database credentials must be unique; the database runs in a container with no published host port; the database network is reachable only by the owning workspace; cross-database grants are denied; credentials and records cannot be queried through administrator interfaces.

## Telemetry Record

- **Purpose**: Stores operational telemetry permitted for administration.
- **Fields**: host or workspace identifier, CPU usage, memory usage, disk usage, health status, timestamp, and source state.
- **Validation**: Must contain no tenant database rows, secrets, or credential values.

## Mock Upgrade

- **Purpose**: Represents a demonstration-only GCash/Maya upgrade choice.
- **Fields**: workspace identifier, provider choice, demonstration outcome, and display status.
- **Validation**: No real payment details or transaction records are accepted or created.

## Tenant

- **Purpose**: Represents an academic organization or account group that owns workspaces.
- **Key fields**: tenant identifier, display name, lifecycle state, and creation time.
- **Validation**: A tenant owns zero or more workspaces; workspace ownership is explicit and unique.

## User and Role

- **Purpose**: Represents an authenticated student or administrator.
- **Key fields**: user identifier, tenant identifier, credential hash reference, role (`student` or `admin`), session references, and account state.
- **Validation**: Passwords are stored only as Argon2 hashes; sessions are server-side; authorization is enforced by role and tenant ownership.

## Route

- **Purpose**: Represents an authorized public or tailnet route to a deployment.
- **Key fields**: route identifier, deployment identifier, hostname or path, exposure mode (`tailnet` or `funnel`), TLS state, and lifecycle state.
- **Validation**: Routes are unique per deployment and hostname; conflicting routes are rejected deterministically; a route is available only after registration.

## Secret Reference

- **Purpose**: Represents a pointer to a generated credential held in the secret store.
- **Key fields**: secret identifier, workspace identifier, purpose, storage reference, rotation time, and lifecycle state.
- **Validation**: The record never contains the secret value; values are resolved only at injection time.

## Build and Artifact

- **Purpose**: Represents a serialized build and its produced artifact.
- **Key fields**: build identifier, submission identifier, build method (`dockerfile` or `buildpack`), state, resource cap, start and completion times, artifact reference, and log reference.
- **Validation**: Only one build runs at a time; builds are bounded by memory, CPU, and timeout; artifacts are cleaned up after deployment or failure.

## Audit Event

- **Purpose**: Records security-relevant and administrative actions.
- **Key fields**: event identifier, actor identifier, action, target, outcome, timestamp, and redacted context.
- **Validation**: Append-only; contains no tenant database rows, secrets, or credential values.

## Backup and Retention

- **Purpose**: Records backup runs and retention state.
- **Key fields**: backup identifier, scope (host, workspace, database), state, started and completed times, storage location, and retention expiry.
- **Validation**: Restore must be possible for every successful backup within the documented RTO; retention never silently deletes the only copy.

## Capacity Budget

- **Purpose**: Records the aggregate host capacity reserved for admission control.
- **Key fields**: host baseline memory, reserved build headroom (768 MB), active workspace count (max two), aggregate limits, MariaDB reservation (384 MB), control-plane reservation (128 MB), Caddy reservation (64 MB), and swap safety margin.
- **Validation**: New active workspaces are refused when the budget would be exceeded; the budget accounts for existing host services and leaves 300-500 MB headroom.

## GitHub Connection

- **Purpose**: Links a signed-in user to a GitHub App installation.
- **Key fields**: connection identifier, user identifier, GitHub account identifier, installation identifier, installation state, repository selection scope, and timestamps.
- **Validation**: No personal access token is stored; the installation must be active and authorized for the selected repository; tokens are minted on demand and never persisted.

## Repository Source

- **Purpose**: Records the selected repository, branch, root directory, and pinned commit for a project.
- **Key fields**: source identifier, project identifier, installation identifier, repository identifier and full name, branch, optional root directory, pinned commit SHA, manifest source (`bahaycloud.yaml` or detected), detected stack, and state.
- **Validation**: The commit SHA is immutable for a deployment; the repository must be accessible to the installation; clone URL and token header are separated.

## Deployment Trigger

- **Purpose**: Records why a deployment was requested.
- **Key fields**: trigger identifier, project identifier, repository source identifier, trigger type (`manual`, `webhook`, `redeploy`), commit SHA, actor, state, and created time.
- **Validation**: Manual and webhook triggers share the same pre-flight and admission pipeline; duplicate webhook deliveries do not create duplicate triggers.

## Webhook Delivery

- **Purpose**: Tracks signed GitHub webhook processing.
- **Key fields**: delivery identifier, event type, action, repository, installation, signature status, received time, and processing state.
- **Validation**: HMAC SHA-256 is verified in constant time; the body is bounded; a delivery identifier is unique and deduplicated.

## Project Environment Variable

- **Purpose**: Represents a named setting injected into a project runtime.
- **Key fields**: variable identifier, project identifier, name, source (`platform`, `manual`, `secret`), secret reference, availability state, and timestamps.
- **Validation**: Secret values are never stored in this record; names are unique per project and unavailable variables block activation when required.

## Project

- **Purpose**: Represents a tenant-owned deployable application.
- **Key fields**: project identifier, tenant/workspace identifier, owner identifier, name, slug, lifecycle state, repository source, resource limits, storage quota, service set, and route set.
- **Validation**: One owner; at most two active projects in the demo; limits and quota must fit host capacity.

## Service

- **Purpose**: Represents a runnable process within a project.
- **Key fields**: service identifier, project identifier, name, kind (`web`, `worker`, `scheduler`), artifact or image reference, command, port, health check, replica count, and state.
- **Validation**: Only one web service may own a base route; workers and schedulers do not receive public routes.

## Service Route

- **Purpose**: Maps traffic to a service.
- **Key fields**: route identifier, project identifier, service identifier, hostname or path, exposure (`funnel`, `tailnet`, `internal`), priority, TLS state, and lifecycle state.
- **Validation**: Paths and hostnames are unique; the portal prefix `/bahaycloud/` is reserved; conflicts are rejected deterministically.

## Mobile Artifact

- **Purpose**: Represents a validated mobile binary offered for download.
- **Key fields**: artifact identifier, project identifier, filename, size, MIME type, checksum, malware scan status, signature status, storage reference, and state.
- **Validation**: Size, MIME, checksum, and scan or manual approval are required; signed artifacts are served as attachments.

## Migration Run

- **Purpose**: Tracks an import of an existing application, database, and storage.
- **Key fields**: run identifier, project identifier, source kind, source reference, database dump reference, storage reference, start and completion times, validation state, and rollback state.
- **Validation**: Import is transactional where possible; a failed migration leaves the source intact; restore is tested before cutover.
