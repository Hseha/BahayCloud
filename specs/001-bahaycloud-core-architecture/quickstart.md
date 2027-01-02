# Phase 1 Validation Quickstart

## Prerequisites

- The specification and checklist are present.
- The validation host matches or is representative of 2 CPU cores and approximately 3.7 GB RAM.
- Test workspaces can be created and isolated from one another.
- A test route can be assigned for dynamic application routing.
- The target host (`nyx@100.84.115.25`) has rootless Podman, `uidmap`, `fuse-overlayfs`, `slirp4netns`, `passt`, `netavark`, `aardvark-dns`, Caddy, restic, quota tooling, and Node.js 22 LTS or newer for the control-plane runtime installed, with user lingering enabled.
- A rootless MariaDB container runs on the `bahay-db` network with one test database and user, no published host port, and Tailscale Serve/Funnel is available for route validation.
- ext4 project quotas are enabled on `/mnt/cloud_storage` with separate `/mnt/cloud_storage/projects` and `/mnt/cloud_storage/shared` directories; a verified UFW or nftables firewall restricts SSH and admin routes; and a verified scoped sudo policy or documented manual host-operations procedure exists for host-level install and quota operations.

## 1. Validate the pre-flight gate

Submit test repositories containing each prohibited pattern: host ports, localhost database bindings, tracked `.env` files, credentials, absolute local paths, privileged flags, host mounts, host-network bindings, and unsafe execution calls.

**Expected**:
- Every unsafe repository is rejected before build or provisioning.
- Each finding identifies a category and remediation.
- Secret values are absent from rejection output and logs.
- Generated ignored, vendor/dependency, and documentation-only references are excluded where applicable.

## 2. Validate workspace isolation

Provision two workspaces and apply the default limits.

**Expected**:
- Each workspace is limited to 768 MB RAM, 0.5 CPU core, 150 PIDs, 10 MB x 2 log retention, and 20 GB storage.
- Direct network requests between workspaces fail.
- Application traffic routes dynamically without direct host port binding.

## 3. Validate database provisioning

Deploy a persistence-requiring application and inspect its runtime environment contract.

**Expected**:
- A unique workspace-only database or namespace is created.
- Unique credentials are generated.
- `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, and `PORT` are available at runtime.
- No manual repository credential file is required.
- Administrator APIs expose neither credentials nor database records.

## 4. Validate serialized execution

Submit at least two pre-flight/build tasks concurrently.

**Expected**:
- Only one heavy task executes.
- Remaining tasks remain queued.
- Cancelled or failed tasks release the worker for the next task.

## 5. Validate privacy and telemetry

Open host and workspace telemetry as an administrator.

**Expected**:
- CPU, RAM, disk, and health status are visible.
- Tenant database records, secrets, and generated credentials are absent.
- The result is the same through the user interface and platform APIs.

## 6. Validate quota and idle behavior

Increase test workspace storage to 20 GB, then attempt a deployment.

**Expected**:
- The deployment is blocked.
- Mock GCash/Maya choices are displayed.
- No real payment information or transaction occurs.
- Inactive runtime memory/processes may be released while persistent data remains recoverable.
- With zero visitor requests for the configurable idle window (default 15 minutes), the deployment transitions to `idle` and releases its RAM/CPU allocation; internal health probes and control-plane checks do not reset the idle timer.
- A new visitor request wakes the deployment (`idle -> active`), preserves application and MariaDB data, and either serves the response or returns HTTP 503 with `Retry-After` and an auto-refreshing "Waking up workspace..." page if startup exceeds 5 seconds.

## 7. Validate the dashboard and privacy-safe UI

Inspect the workspace dashboard, deployment detail, runtime environment status, and administrator telemetry views.

**Expected**:
- Deployment cards show lifecycle state, dynamic route availability, and storage usage against 20 GB.
- At or above 20 GB, the mock GCash/Maya trigger appears and no real payment flow is offered.
- The deployment view shows stages, bounded logs, and structured redacted pre-flight findings.
- Runtime status shows the standardized variable names and their availability without credential values.
- Administrator views show only CPU, RAM, disk, and health status for the host and workspaces.
- The interface remains usable on the constrained host without continuous layout churn or high-frequency updates.

## 8. Validate authentication and authorization

Create a student account and an administrator account, then attempt cross-role and cross-tenant actions.

**Expected**:
- Unauthenticated requests are rejected.
- Students cannot access another tenant's workspace or administrator actions.
- Administrator actions are recorded in the audit log.

## 9. Validate routing, TLS, and exposure modes

Register a tailnet route and an explicitly enabled Funnel demo route.

**Expected**:
- Tailnet routes are reachable only from the tailnet.
- Funnel demo routes are reachable publicly only after explicit enablement.
- TLS is valid for the assigned `*.ts.net` hostname.
- Duplicate or conflicting routes are rejected deterministically.

## 10. Validate secrets and credential isolation

Deploy a persistence-requiring application and inspect runtime availability, telemetry, and administrator responses.

**Expected**:
- Runtime availability shows variable names and booleans only.
- `DB_PASSWORD` and other secret values never appear in responses, logs, or findings.
- Each workspace receives a unique database and user.

## 11. Validate capacity, quota, and durability

Fill a workspace to 20 GB, attempt deployment, restart the platform, and inspect the queue.

**Expected**:
- Deployment is blocked at or above 20 GB.
- New workspaces are refused when the aggregate capacity budget is exhausted.
- Queue state survives a restart, and stuck tasks time out.

## 12. Validate backup and restore

Run a backup, then restore a workspace and its database into a clean state.

**Expected**:
- The restored workspace and database match the backup.
- Restore completes within the 1-hour RTO; the backup schedule meets a 24-hour RPO.
- Retention does not delete the only copy.

## 13. Validate GitHub-connected deployment journey

Sign in to the public portal at `/bahaycloud/`, connect a GitHub App installation, select a repository, branch, and optional root directory, then deploy.

**Expected**:
- The GitHub App flow completes without requesting or storing a personal access token.
- The pinned commit SHA is recorded and deployed.
- `bahaycloud.yaml` is read when present; otherwise Dockerfile-first/buildpack fallback is proposed.
- Pre-flight, serialized build, provisioning, route registration, and health gating run as normal.
- Optional push webhook with valid HMAC triggers redeployment; duplicate delivery IDs are ignored.

## 14. Validate host readiness, FileBrowser isolation, and portal security

Run the host readiness audit on `nyx@100.84.115.25`.

**Expected**:
- Rootless Podman, lingering, Caddy, restic, quota tooling, Node.js 22 LTS or newer, and a verified UFW/nftables firewall are installed/configured.
- ext4 `prjquota` is active on `/mnt/cloud_storage`; `/mnt/cloud_storage/projects` and `/mnt/cloud_storage/shared` are separate; `repquota` shows project quotas.
- FileBrowser is stopped or restricted to `/mnt/cloud_storage/shared` and cannot read `/mnt/cloud_storage/projects`.
- SSH is LAN/Tailscale only; `10000`/`10001` are tailnet-only; the live firewall ruleset has been verified from root.
- Portal responses include required security headers; cookies are `Secure`, `HttpOnly`, `SameSite=Lax`.

## 15. Validate performance, backup, and two-project cap

**Expected**:
- Journal usage is capped at 200 MB; telemetry samples at 15 seconds or slower.
- Builds serialize at 768 MB and 1 CPU for at most 30 minutes; PHP OPcache and Laravel production caches are enabled.
- Nightly database dumps and workspace snapshots run with restic; restore drill completes within the 1-hour RTO and the schedule meets a 24-hour RPO.
- Attempting a third active project is refused before provisioning.
- Restored workspace and database match the backup.
