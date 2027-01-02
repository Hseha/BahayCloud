# Implementation Plan: BahayCloud Core Architecture

**Branch**: `main` (feature `001-bahaycloud-core-architecture`) | **Date**: 2026-12-02 | **Updated**: 2026-12-03 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-bahaycloud-core-architecture/spec.md`

## Summary

BahayCloud will provide a self-hosted, multi-tenant PaaS control plane that prevents unsafe deployment before build or provisioning, isolates tenant runtime and network boundaries, serializes heavy work for constrained hardware, separates sensitive tenant data from administration, provisions isolated persistence, and enforces storage governance. The plan defines behavioral contracts and observable validation outcomes, plus a replaceable reference implementation chosen for the verified target host.

## Technical Context

**Language/Version**: Behavioral contracts remain language- and framework-neutral (FR-001). For this repository's implementation (see `docs/architecture/stack.md`), the selected stack is TypeScript on Node.js 22 LTS, Fastify, React + Vite (static bundle served by Caddy), SQLite WAL, AJV/Zod contract validation, and Vitest; these choices are replaceable and do not change the behavioral contracts. The reference implementation decisions below are replaceable and do not change the behavioral contracts.

**Reference Implementation Decisions**:

| Area | Decision | Rationale | Alternatives considered |
|---|---|---|---|
| Isolation engine | Rootless Podman 5.x with one network namespace per workspace | Daemonless, no root daemon, cgroup v2 limits work on the verified host, OCI ecosystem | Rootful Docker (root daemon), systemd-nspawn (manual networking), LXD (too heavy) |
| Edge and routing | Tailscale Serve for the tailnet, Tailscale Funnel for opt-in demo apps, internal Caddy router on `127.0.0.1` | Managed TLS and identity for private access; public exposure only on request; Caddy is low-memory | Public reverse proxy with a custom domain, Traefik auto-discovery |
| TLS and DNS | Tailscale-managed `*.ts.net` certificates; no custom domain in phase 1 | No DNS, port, or certificate work; reversible later | Let's Encrypt wildcard with a custom domain |
| Identity | Local accounts with Argon2 password hashing, server-side sessions, `student`/`admin` roles; Tailscale identity accepted for administrators | Works for students off-tailnet; administrators keep private access | Tailscale-only identity (students must install Tailscale) |
| Secret storage | Podman secrets plus generated per-deployment database credentials | No secret values in repository, logs, or admin views; rootless | External Vault (heavy), encrypted SQLite only |
| Database | Containerized MariaDB 11.8 on a dedicated `bahay-db` Podman network, with one database and one user per workspace | Keeps the database off host interfaces, resolves rootless-container reachability, and fits 3.7 GB; unique credentials provide logical isolation | Host MariaDB bound to a private bridge (fragile rootless reachability), per-workspace database container (memory-prohibitive), SQLite (not the `DB_*` contract) |
| Build | Dockerfile-first with buildpack fallback; serialized with a memory cap and timeout | Predictable builds on 2 cores; the queue protects the host | Concurrent builds, remote builders |
| Control plane and queue | SQLite in WAL mode for platform metadata and the heavy-task queue; MariaDB only for tenant databases | Durable, low-overhead, and independent of the tenant database server | MariaDB for everything, Redis queue |
| Storage quota | Filesystem project quotas on a dedicated workspace volume | Enforces the 20 GB ceiling at the filesystem layer | Application-only accounting (racy), per-workspace loop devices |
| Backup and recovery | Nightly database dumps plus workspace snapshots with restic/borg | Meets a 24-hour RPO and approximately 1-hour RTO | No backup (unacceptable), filesystem snapshots only |
| Telemetry | cgroup v2 and `/proc` collector with explicit live, stale, and unavailable states | Low overhead and matches the allowed administrator fields only | External monitoring stack |

**Primary Dependencies**: Rootless Podman, netavark/aardvark-dns, Caddy, Tailscale Serve/Funnel, MariaDB, SQLite, restic/borg, and cgroup v2.

**Storage**: Per-workspace persistent application data and databases, platform metadata and queue, operational telemetry, and 20 GB quota accounting. Workspace data lives under `/mnt/cloud_storage/projects` with ext4 project quotas; the FileBrowser share is isolated and is not given access to tenant project directories.

**Testing**: Contract, integration, isolation, privacy, pre-flight, quota, queue serialization, authentication, backup/restore, and low-spec host validation.

**Target Platform**: Headless Debian 13 Linux server with 2 CPU cores (Intel Celeron 1037U), approximately 3.7 GB RAM, cgroup v2, AppArmor, reachable at `nyx@100.84.115.25` over Tailscale.

**Project Type**: Self-hosted multi-tenant PaaS control plane with student and administrator interfaces.

**Performance Goals**:
- Administrative health checks remain responsive while heavy tasks run.
- Pre-flight scans and builds never overlap.
- Authorized public access resolves to the correct tenant application dynamically.

**Constraints**:
- Default 768 MB RAM, 0.5 CPU cores, 150 PIDs, 10 MB x 2 log rotation, and 20 GB storage per workspace.
- Administrator may tune resource limits within aggregate host capacity.
- Direct cross-tenant network visibility is denied.
- Generated database credentials and tenant records are not exposed by platform interfaces.
- Admission control accounts for the measured host baseline (~0.4 GB with FileBrowser stopped), control plane, router, MariaDB, build headroom, and swap safety; the target is two concurrently active demo workspaces, not the raw memory division.

**Scale/Scope**: Single home-server host and multiple independent academic tenant workspaces.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

The repository constitution defines enforceable project rules. This plan complies with its core principles:

- PASS: pre-flight safety gate (Principle I)
- PASS: tenant isolation and low-spec host protection (Principle II)
- PASS: privacy-separated administration (Principle III)
- PASS: open, language-neutral contracts (Principle IV)
- PASS: demonstrable, tested behavior and host readiness (Principle V)

## Project Structure

### Documentation

```text
specs/001-bahaycloud-core-architecture/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
└── checklists/
```

### Logical Source Components

```text
deployment/       # Submission, pre-flight, queue, and deployment workflow
workspace/        # Isolation, lifecycle, resources, and storage accounting
database/         # Persistent database provisioning and credential injection
network/          # Private workspace networks and dynamic public routing
telemetry/        # Host/workspace operational telemetry only
administration/   # Privacy-separated control and status interfaces
contracts/        # Open interface schemas
tests/            # Contract, integration, security, isolation, and quota tests
```

**Structure Decision**: Use language-neutral logical component boundaries. Concrete package layout and implementation technology are implementation decisions, not architecture-contract requirements.

## Operational Architecture

The following sections close the gaps between the behavioral specification and the verified target host. They are implementation guidance; the behavioral contracts in `spec.md` remain authoritative.

### Identity and Access

- Local accounts with Argon2 hashing, server-side sessions, and `student`/`admin` roles; every workspace has an owner.
- Accounts are invite-only for the demo; there is no open signup on the public Funnel.
- Tailscale identity is accepted for break-glass administrator access on the private tailnet.
- Administrator actions are recorded in an append-only audit log.
- Authorization is enforced at the API layer, not only in the interface.
- The portal is public at `/bahaycloud/`; the break-glass administrator surface is tailnet-only on port `10001`. FileBrowser remains tailnet-only on `10000`.

### Portal and GitHub Deployment Journey

- A signed-in user connects GitHub through a GitHub App installation, not a personal access token.
- The platform stores only the GitHub account ID and installation ID; installation tokens are minted on demand, are short-lived, and are never persisted.
- The user selects a repository, branch, and optional root directory; the platform pins the commit SHA.
- The platform reads `bahaycloud.yaml` if present, otherwise detects the stack and proposes Dockerfile-first with buildpack fallback.
- The selected commit runs through the existing preflight, admission, build, provision, and health-gated deployment pipeline.
- Optional push-to-deploy uses signed webhooks with delivery-ID deduplication.
- Repository cloning uses a token header, not a credential in the clone URL or process arguments.

### Two-Project Demo Topology

| Public route | Target | Exposure |
|---|---|---|
| `/` | omnivote (frozen for mobile and API clients) | Public Funnel `443` |
| `/bahaycloud/` | portal, including `/bahaycloud/api/*`, `/bahaycloud/auth/github/callback`, `/bahaycloud/webhooks/github` | Public Funnel `443` |
| `/classmate/` | classmate project | Public Funnel `443` |
| `8443/` | root fallback for a project that cannot run under a path prefix | Public Funnel `8443` |
| `10000/` | FileBrowser | Tailnet only |
| `10001/` | break-glass administration | Tailnet only |

- The demo supports at most two active projects: the classmate project and the migrated omnivote project.
- Omnivote keeps `/` because its mobile and API clients depend on the existing root URL.
- The portal and classmate use path prefixes owned by Caddy; a project without base-path support falls back to `8443`.
- The portal is invite-only even though its sign-in page is publicly reachable.

### Repository Ingestion

- Primary ingestion is a GitHub App: the signed-in user installs or authorizes the app, selects a repository and branch, and the platform pins the commit SHA.
- Git URL and upload remain supported for migration and admin-assisted onboarding; private sources use scoped read-only credentials.
- The platform clones into a per-submission workspace, enumerates tracked files with Git, and never places a GitHub token in the clone URL, logs, or build environment.
- Repository size, file count, archive expansion, and clone depth are bounded before scanning.

### Build Pipeline

- Dockerfile-first with buildpack fallback; base images are pinned.
- Builds run inside the capacity-one queue with a 768 MB memory cap, a 1 CPU cap, and a 30-minute timeout.
- Build logs are captured with bounded rotation; artifacts are stored and cleaned up after deployment.

### Network and Routing

- Each workspace gets its own private Podman network; no shared network between tenants; egress is restricted to required destinations.
- The tenant database runs in a container on a dedicated `bahay-db` network; project containers join only that network plus their own workspace network.
- Caddy runs on loopback as the dynamic router. Tailscale Funnel terminates TLS on `443` and `8443`; Tailscale Serve exposes tailnet-only routes on `10000` (FileBrowser) and `10001` (break-glass administration).
- Frozen root route: omnivote owns `/` to preserve its mobile and API clients. The classmate project uses `/classmate/`; `8443` is reserved as a dedicated root fallback for a project that cannot run under a path prefix.
- Routes are unique per deployment; conflicts are rejected deterministically; TLS is provided by Tailscale for `*.ts.net`.
- WebSocket upgrade and health/readiness checks are supported at the router.

### Secrets

- Generated database credentials and tenant secrets are written to the rootless secret store with `0600` permissions and injected at container start.
- Secret values are never returned by status, telemetry, or administrator APIs and never written to logs or findings.
- Secrets are included in encrypted restic backups; full-disk encryption is deferred and documented as a residual risk.
- Credentials can be rotated without rebuilding the application.

### Capacity and Admission Control

- The control plane tracks aggregate RAM and CPU and refuses new active workspaces beyond a configured budget.
- The working budget is two active projects at 768 MB each, a 768 MB serialized build, a 384 MB MariaDB container, a 128 MB control plane, a 64 MB Caddy router, and roughly 0.4 GB host baseline, leaving 300-500 MB headroom.
- Builds and workspaces share the same admission accounting so a build cannot starve running workspaces.
- FileBrowser is stopped during builds and demos to free its approximately 176 MB footprint.

### Performance Budget

- Host: 2 cores, 3.7 GiB RAM, rotational disks; build and database I/O are the bottlenecks.
- Limits: 768 MB and 0.5 CPU per project; 768 MB and 1 CPU per build; 384 MB MariaDB; 128 MB control plane; 64 MB Caddy.
- Serialize builds; use `nice`/`ionice`; cap telemetry at 15 seconds; cap logs at 10 MB x 2 and journal at 200 MB.
- Enable PHP OPcache, Laravel config/route/view caches, and Caddy compression with immutable asset caching.
- Prefer static React + Vite portal bundles served by Caddy and system fonts; avoid web fonts and continuous polling.

### Storage and Quota

- Workspace data lives under `/mnt/cloud_storage/projects` on a dedicated ext4 volume.
- `prjquota` is enabled in `/etc/fstab`; `e2fsprogs` and `quota` are installed; each project receives a project ID and a 20 GB ceiling.
- Usage is sampled continuously and snapshots are immutable for deployment decisions.
- Deleting a workspace removes its quota, data, and database namespace.
- FileBrowser is stopped during the demo; if kept, its root is restricted to `/mnt/cloud_storage/shared` and it must not be in the tenant project group. It is never a tenant file browser.

### Database

- MariaDB 11.8 runs as a rootless Podman container with a 384 MB memory limit and no published host port.
- Project containers join a dedicated `bahay-db` network; the server is not reachable from the host public interface.
- One database and one user per workspace; grants are limited to the owning database; no cross-database grants.
- `innodb_buffer_pool_size=256M`, `max_connections=50`, `innodb_log_file_size=128M`, `tmp_table_size=32M`, `max_heap_table_size=32M`, `table_open_cache=400`, and `join_buffer_size=1M`.
- Database dumps are included in backup and restored in drills.

### Runtime Hardening

- Containers run non-root with a read-only root filesystem, dropped capabilities, and seccomp defaults.
- Pre-flight inspection is defense in depth only; regex scanning is bypassable, so runtime isolation is mandatory.
- Images and dependencies are scanned; egress and rate limits apply per workspace.
- No host mounts, privileged mode, host networking, or secrets in build arguments.

### Web Security

- The portal sets HSTS, CSP with nonces or hashes, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, `frame-ancestors 'none'`, and `X-XSS-Protection: 0`.
- Session cookies use `Secure`, `HttpOnly`, `SameSite=Lax`, a unique name per app, and a `__Host-` prefix where possible.
- CSRF protection is enabled; login, GitHub callbacks, webhooks, and public APIs are rate-limited.
- GitHub webhooks are verified with HMAC SHA-256 in constant time, bounded in size, and deduplicated by delivery ID.
- Secrets are never returned by status, telemetry, or administrator APIs and never written to logs or build arguments.

### Deployment Lifecycle

- Deployments support rollback, redeploy, and cleanup of failed provisioning.
- Health and readiness gates activation; failed or cancelled deployments release resources and the queue worker.
- Idle workspaces stop after a configurable timeout and restart on request without deleting data.
- `idle` means an automatically slept deployment that wakes on inbound visitor request; `stopped` means a manual/administrative stop that requires an explicit start request.
- Auto-sleep watcher and wake-on-request flow (FR-063, FR-064):
  1. Caddy records the latest visitor inbound HTTP request timestamp (`last_accessed_at`) for each active deployment route. Internal platform health probes and control-plane checks are excluded from this timestamp.
  2. A control-plane idle watcher checks active deployments on a fixed low-frequency interval (for example every 30 seconds). When `now - last_accessed_at` reaches the configurable idle window (default 900 seconds / 15 minutes) and no request is in flight, it transitions the deployment `active -> idle`, records `idle_since`, and stops the container through rootless Podman while preserving workspace storage, route/deployment metadata, and MariaDB data.
  3. When a visitor request reaches an `idle` deployment's route, Caddy invokes the control-plane wake hook. The control plane atomically claims the wake, re-applies resource limits and isolation, verifies aggregate host capacity, transitions `idle -> active`, and starts the container via rootless Podman. Concurrent visitor requests for the same deployment share the single in-flight wake and never start duplicate containers.
  4. The request waits for container health/readiness. If ready within 5 seconds, the request is proxied normally. If startup exceeds 5 seconds, Caddy returns HTTP `503` with `Retry-After` and an auto-refreshing "Waking up workspace..." status page that retries until the deployment is active.
  5. If wake capacity is unavailable or container startup fails, the deployment is not left in a partial state: startup is cleaned up, the failure is audited and surfaced in status, and the visitor receives an actionable retryable response.
  6. `stopped` deployments are never woken by visitor requests; they require an explicit manual/administrative start action.

### Queue Durability

- The heavy-task queue is persisted in SQLite; state survives restarts.
- Stuck tasks time out; cancellation propagates to the running process; retries are bounded and idempotent.

### Observability

- Telemetry records units, sampling interval, and source state (live, stale, unavailable).
- Administrator actions and deployment outcomes are audited; alerts cover host pressure and failed backups.

### Backup and Disaster Recovery

- Nightly database dumps and workspace snapshots; retention is configurable.
- Restore drills are part of validation; host reboot recovery is documented.

### Compliance and Abuse

- RA 10173 controls cover consent, retention, breach response, and data-subject requests.
- An acceptable-use policy covers resource abuse, outbound abuse, and takedown; decommissioning removes all tenant data.

### UI and UX Implementation

- Pages: sign-in, GitHub connection, repository picker, deployment detail, runtime and database status, administrator telemetry, and account settings.
- The portal is a static React + Vite bundle served by Caddy with progressive enhancement; keep it lightweight and avoid a heavyweight runtime bundle.
- The client renders visible content first; logs are bounded and off-screen updates pause.
- Polling is low-frequency; log streaming is opt-in; reduced-motion is respected.
- Forms use labels, autocomplete, inline errors, focus management, and `aria-live` status updates.
- Destructive actions use native `<dialog>` confirmations; dark mode and reduced motion are respected; dates and numbers use `Intl`.

### Validation and CI

- Automated suites cover the pre-flight corpus, cross-tenant denial, resource limits, admission control, queue serialization, backup and restore, and low-spec responsiveness.
- The target-host smoke test runs on `nyx@100.84.115.25`.

## Vercel-Inspired UI and UX Design

The interface should follow a clean, information-dense PaaS dashboard pattern inspired by modern deployment platforms, while remaining language- and framework-neutral.

### Portal and GitHub Connection

- The public landing route is `/bahaycloud/`; sign-in is invite-only and administrator access is tailnet-only.
- After sign-in, the primary action is `Connect GitHub`, followed by repository, branch, and optional root-directory selection.
- Show installation status and a `Change repository` action; never show or accept a personal access token.
- Show the pinned commit, detected stack, manifest source, and pre-flight result before `Deploy`.
- Use an `aria-live` status region for connection, import, and deployment progress; show actionable errors near the field or stage that caused them.
- Provide a cancel action for running builds and a clear link back to the deployment detail.

### Workspace Dashboard

- Present workspaces and deployments as a responsive list or card grid; the demo caps active projects at two.
- Every deployment card MUST show one clear lifecycle state: `queued`, `preflight`, `building`, `provisioning`, `active`, `idle`, `stopped`, `failed`, or `cancelled`.
- Show dynamic route links for active deployments. Route links MUST be rendered as links only when a deployed route is available.
- Show storage usage and a clearly bounded 20 GB quota indicator for each workspace.
- At or above 20 GB, expose the mock GCash/Maya upgrade trigger while continuing to block new deployments. The trigger MUST remain clearly demonstration-only and must never solicit real payment details.

### Deployment and Pre-Flight View

- Display deployment progress as sequential stages: submission, pre-flight, build, provisioning, and active or idle/stopped outcome.
- Use a bounded, scrollable log viewer with monospace identifiers and log text. Keep active log streaming lightweight and pause or reduce updates for off-screen views.
- Render pre-flight rejection findings as structured cards with:
  - prohibited pattern category
  - tracked file path
  - redacted secret indicator
  - actionable remediation guidance
- Do not render raw secret values, credential-bearing `.env` content, or repository sections that contain sensitive values.

### Runtime Environment and Database Status

- Provide a read-only environment status view that indicates whether each standardized variable is injected: `PORT`, `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, and `DB_PASSWORD`.
- Show variable names and availability status, not secret values. Database credentials and their values MUST remain hidden in this view.
- Present database status by isolation and reachability rather than credentials: workspace-private database or namespace, private-network availability, and provisioning state.
- Do not provide repository `.env` editing or any workflow that encourages tracked environment files.

### Privacy-Safe Administrator View

- Restrict the administrator dashboard to host and workspace operational telemetry: CPU, RAM, disk, and health status.
- Exclude tenant database records, application secrets, generated database passwords, and other tenant content from the interface and client payloads.
- Present stale or unavailable telemetry explicitly instead of inventing values.
- Keep administrator actions separate from tenant data access. Root/physical host access remains governed by host operational controls outside this interface.

### UX and Performance Principles

- Use a minimalist layout with subtle borders, restrained color, clear spacing, and strong status labels.
- Use monospace styling for identifiers, routes, database names, paths, and logs.
- Preserve semantic document structure and native controls; cards, links, and actions must use interaction patterns that match their behavior.
- Adapt card layouts to the available component width rather than relying on heavyweight viewport-only breakpoints.
- Keep the initial view lightweight, render visible dashboard content first, and avoid continuous high-frequency polling.
- Use bounded log history and avoid repainting large off-screen sections. Respect reduced-motion preferences and avoid decorative animation.
- Use semantic HTML, visible labels, sensible `autocomplete`, inline errors, a focus-visible ring, and keyboard-operable controls.
- Support light and dark color schemes with sufficient contrast and no information conveyed by color alone.
- Use native `<dialog>` for destructive confirmations and `Intl` for dates and numbers.
- The interface may use any implementation technology, but must not introduce a runtime dependency or rendering model that would endanger host memory or CPU stability.

## Target Host Verification

Verified on 2027-01-02 against `nyx@100.84.115.25` (Tailscale node `debian`) via direct Tailscale/SSH checks:

| Check | Result |
|---|---|
| OS | Debian 13 (trixie), kernel `6.12.122+deb13-amd64`, headless |
| CPU | Intel Celeron 1037U, 2 cores / 2 threads @ 1.80 GHz |
| Memory | 3.7 GiB total; ~549 MiB used at verification (FileBrowser active); 3.9 GiB swap |
| Disk | `/` 454 G (423 G free); `/mnt/cloud_storage` 458 G (411 G free); both disks rotational (`ROTA=1`) |
| cgroup v2 | `cpuset cpu io memory hugetlb pids rdma misc`; user slice delegates `cpu memory pids`, not `io` |
| User namespaces | `max_user_namespaces=14991`, `unprivileged_userns_clone=1` |
| subuid/subgid | `nyx:100000:65536` present |
| Linger | `Linger=no` for `nyx` |
| AppArmor | enabled |
| Container runtime | none installed; `podman`, `uidmap`/`newuidmap`, `fuse-overlayfs`, `slirp4netns`, `passt`, `netavark`, and `aardvark-dns` missing |
| Reverse proxy | nginx `1.26.3-3+deb13u12` installed, inactive/disabled; old vhost symlinks remain in `/etc/nginx/sites-enabled`; Caddy missing |
| Database | MariaDB 11.8.9 installed, inactive/disabled; bind-address conflict remains (`50-server.cnf` `0.0.0.0` vs `99-omnivote-hardening.cnf` `127.0.0.1`) |
| Quotas | `/mnt/cloud_storage` has no active `prjquota` and `/etc/fstab` lacks it; `e2fsprogs`/`tune2fs` installed; `quota`/`repquota` missing |
| Storage layout | `/mnt/cloud_storage/projects` and `/mnt/cloud_storage/shared` absent; legacy files remain at `/mnt/cloud_storage` root |
| Logs | journal usage 109.1 MB; no `SystemMaxUse` cap configured |
| Firewall | `ufw` installed, active/enabled; `nftables` installed, service inactive/disabled, `/etc/nftables.conf` default empty chains; live UFW rules unverified without root; `fail2ban` active |
| SSH | password auth off, root login off, `MaxAuthTries 3`, `ListenAddress 0.0.0.0:22` |
| Updates | Tailscale 1.104.7 (1.106.3 available); Node 20.19.2 EOL; nginx security update `deb13u12` applied |
| PHP | PHP 8.4.29; FPM inactive/disabled; upload 2M/post 8M; cookie flags empty; OPcache JIT off; `pm.max_children=5` |
| FileBrowser | v2.0.2 active/enabled, ~105 MiB RSS; `cloud_storage` group; `10000` -> `8082`; service grants write access to `/mnt/cloud_storage`; root config unreadable by `nyx` |
| Existing services | omnivote maintenance on `8080`/`8081`; Funnel `443`/`8443`; Serve `10000`; no `10001` listener/route |
| Routes | `/` and `/bahaycloud/` -> HTTP 503 OmniVote maintenance; `8443` timed out; `10000` -> HTTP 200 FileBrowser; `10001` timed out |
| Project deployment | No BahayCloud files or systemd units found under `/home/nyx`, `/srv`, `/opt`, or `/var/www`; not deployed |
| Privileged access | `nyx` is in `sudo`, but `sudo -n` requires a password; no scoped passwordless policy verified |
| Kernel tuning | `vm.swappiness=60`; overcommit `0`; `ip_forward=0` |

During verification, `apt.systemd.daily` was running `apt-get -qq -y -d dist-upgrade` (download-only); recheck package state after it finishes.

**Readiness verdict**: the host is reachable and matches the 2-core / ~3.7 GB hardware baseline, but is not ready for safe hosting of this plan until the P0 blockers below are closed.

### Host Readiness and Pre-Approval Blockers

1. Install and verify rootless Podman, `uidmap`, `fuse-overlayfs`, `slirp4netns`, `passt`, `netavark`, and `aardvark-dns`; enable `loginctl enable-linger nyx`; verify rootless cgroup limits and private networks.
2. Enable ext4 `prjquota` on `/mnt/cloud_storage`, update `/etc/fstab`, remount or reboot, ensure `e2fsprogs` and install `quota`, create `/mnt/cloud_storage/projects` and `/mnt/cloud_storage/shared`, and verify per-project quotas with `repquota`.
3. Verify and harden the active UFW firewall or install an explicit nftables ruleset; allow SSH only from the LAN and Tailscale, allow Funnel outbound, keep `10000`/`10001` tailnet-only, remove open host-port exposure, and verify the live ruleset from root.
4. Replace host MariaDB with the rootless MariaDB container on `bahay-db`; keep the host service disabled and remove the conflicting bind-address configuration.
5. Stop FileBrowser during the demo; if retained, migrate/isolate legacy files, restrict its root to `/mnt/cloud_storage/shared`, remove access to `/mnt/cloud_storage/projects`, and keep it tailnet-only on `10000`.
6. Fix PHP FPM/nginx upload limits, secure session cookies, OPcache/JIT, and `pm.max_children`; expose the portal only through Caddy.
7. Install Caddy, remove or disable all old nginx vhosts, verify the nginx `deb13u12` update remains current, and resolve the `443` conflict before Funnel cutover.
8. Upgrade Tailscale, install restic, cap the systemd journal at 200 MB, upgrade the host control-plane runtime to Node 22 LTS or newer, and set build images to Node 22 LTS.
9. Install APK signing/scanning tools (`apksigner`, malware scanner or documented manual approval) before accepting mobile artifacts.
10. Establish and document a scoped sudo policy or manual host-operations procedure; passwordless sudo is not currently available for root-only verification and quota work.

### Up-to-Date Baseline

- Debian 13 packages refreshed; nginx security update `deb13u12` applied and current.
- Tailscale upgraded to 1.106.3 or current stable.
- Node 22 LTS or newer for the host control-plane runtime; Node 22 LTS for build images; Node 24 allowed for new projects.
- MariaDB 11.8 container image pinned and refreshed with security updates.
- Podman 5.x, Caddy, restic, UFW/nftables, and PHP 8.4 kept on current stable patch releases.
- `/mnt/cloud_storage/projects` and `/mnt/cloud_storage/shared` separated, with ext4 `prjquota` active.
- Journal capped at 200 MB; telemetry sampled at 15 seconds or slower.

## Complexity Tracking

No constitution violations are required. The reference implementation decisions above comply with the constitution and remain justified by the verified host constraints without changing the behavioral contracts.
