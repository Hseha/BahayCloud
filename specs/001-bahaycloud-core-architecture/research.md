# Phase 0 Research: BahayCloud Core Architecture

## Decision: Pre-flight gate as a mandatory deployment phase

**Decision**: Every repository submission must complete static inspection before build or provisioning. The scan covers tracked application source and deployment/configuration files, excludes standard third-party dependency directories and documentation-only references where applicable, and emits category plus remediation findings.

**Rationale**: A gate before resource allocation prevents unsafe patterns from consuming or damaging host resources and makes all tenants subject to the same checks.

**Alternatives considered**:
- Runtime-only enforcement: rejected because unsafe operations can occur before detection.
- Build-and-reject: rejected because the build itself can consume resources or execute unsafe calls.

## Decision: Workspace isolation with fixed defaults and administrator tuning

**Decision**: Each workspace receives a private runtime boundary, private network, and the default limits 768 MB RAM, 0.5 CPU cores, 150 PIDs, 10 MB x 2 log rotation, and 20 GB storage. Administrators may tune limits within host capacity.

**Rationale**: These defaults protect a 2-core, approximately 3.7 GB host while remaining configurable for demonstration and future growth. The two-workspace demo budget leaves 300-500 MB headroom after host baseline, control plane, router, MariaDB, and build headroom.

**Alternatives considered**:
- Shared runtime: rejected due to cross-tenant visibility and resource interference.
- Fixed-unconfigurable limits: rejected because the specification requires administrator configuration.

## Decision: Serialized heavy-task execution

**Decision**: A single-worker or capacity-one queue serializes pre-flight scans and builds; task state is persisted as queued, running, succeeded, failed, or cancelled.

**Rationale**: Serialization avoids memory and CPU spikes on low-spec hardware.

**Alternatives considered**:
- Concurrent workers: rejected because it may exceed aggregate host memory and CPU capacity.
- Separate queues for each tenant: rejected because aggregate concurrency would remain uncontrolled.

## Decision: Open environment contract with generated persistence credentials

**Decision**: Persistent deployments receive a workspace-only database instance or namespace and standardized runtime variables, including `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, and `PORT`. Credentials are generated per deployment and never placed in repository source or administrator views.

**Rationale**: Zero-config injection removes manual credential handling and ensures credentials are unique and private.

**Alternatives considered**:
- Student-supplied credentials: rejected because manual values can be reused or exposed.
- Shared database namespace: rejected because it violates isolation.

## Decision: Privacy-separated operational telemetry

**Decision**: Platform, API, and administrator controls expose only CPU, RAM, disk, and health telemetry. Tenant records, secrets, and generated credentials are excluded at the data access layer and interface layer.

**Rationale**: This provides the required RA 10173 structural isolation. Root or physical server access is separately governed by host operations.

**Alternatives considered**:
- Administrator database access: rejected because it bypasses the platform privacy boundary.
- Telemetry combined with secrets: rejected because it unnecessarily exposes tenant content.

## Decision: Quota enforcement and idle lifecycle

**Decision**: Storage is measured continuously and deployments are blocked at or above 20 GB. Blocked attempts present a mock GCash/Maya flow without real payment processing. Inactive workspaces may idle or stop runtime processes while preserving persisted state.

**Rationale**: Combining quota enforcement and idle lifecycle protects disk and memory while preserving tenant data.

**Alternatives considered**:
- Deleting inactive workspace data: rejected because it is destructive.

## Decision: Automatic sleep (scale-to-zero) and wake-on-request

**Decision**: An `active` deployment with zero visitor inbound HTTP requests through Caddy for a configurable idle window (default 15 minutes) automatically becomes `idle` and stops its container via rootless Podman while preserving workspace storage, routes, metadata, and MariaDB data. Internal health probes and control-plane checks are excluded from visitor request counting. An inbound visitor request to an `idle` deployment triggers a deduplicated, health-gated wake to `active`; if startup exceeds 5 seconds, the platform returns HTTP 503 with `Retry-After` and an auto-refreshing "Waking up workspace..." status page. Wake re-checks aggregate capacity and failure leaves no partial state. `stopped` remains an explicit manual/administrative stop.

**Rationale**: On a 2-core / ~3.7 GB host, idle student demos would otherwise hold 768 MB RAM and 0.5 CPU each and crowd out active work. Automatic sleep reclaims that allocation without data loss, while wake-on-request preserves the Git-to-live-URL experience. A 5-second threshold balances normal startup against a clean, explicit waiting state.

**Alternatives considered**:
- Always-on workspaces: rejected because two or more idle deployments exhaust host memory.
- Manual stop only (`stopped`): rejected for inactive demos; retained for administrative control.
- Redirect-only wake without status page: rejected because it gives poor feedback and complicates retries.
- No health gate on wake: rejected because proxying before readiness produces avoidable errors.
- Enforcing quota only at deployment start: rejected because usage may grow while workspaces are active.

## Decision: Rootless Podman as the isolation engine

**Decision**: Run each workspace as a rootless Podman container with its own private network namespace and cgroup v2 limits.

**Rationale**: The verified host already has `nyx:100000:65536` in `/etc/subuid` and `/etc/subgid`, delegates `cpu memory pids` to `user@1000.service`, allows user namespaces, and packages Podman 5.4.2 in Debian 13. Rootless Podman avoids a root daemon and still enforces the 768 MB, 0.5 CPU, and 150 PID defaults.

**Alternatives considered**:
- Rootful Docker: rejected because `dockerd` runs as root and requires broader privileges.
- systemd-nspawn: rejected because per-workspace networking and image handling would be custom work.
- LXD/LXC: rejected because the memory and storage overhead is too high for a 3.7 GB host.

## Decision: Hybrid tailnet and Funnel routing

**Decision**: Serve applications privately over Tailscale Serve, expose only explicitly enabled demo routes through Tailscale Funnel, and place a low-memory Caddy router on `127.0.0.1` for dynamic tenant routing.

**Rationale**: Tailscale provides managed TLS and identity without opening router ports or managing DNS. Funnel is limited to fixed ports and a single hostname, so it is suitable for demos, not for the default exposure of every tenant. Caddy keeps routing logic local and consumes little memory.

**Alternatives considered**:
- Tailnet-only: rejected because some academic demonstrations require public URLs.
- Public Funnel for all tenants: rejected because it exposes every workload to the internet.
- Custom domain with a public reverse proxy: deferred because it requires DNS, router port forwarding, and certificate automation.

## Decision: Containerized MariaDB on a dedicated private network

**Decision**: Run MariaDB 11.8 as a rootless Podman container on a dedicated `bahay-db` network with one database and one generated user per workspace. The container has a 384 MB limit and no published host port. Cross-database grants are denied; tenant containers join `bahay-db` plus their own workspace network.

**Rationale**: A per-workspace MariaDB server would consume 150–300 MB each and cannot scale on a 3.7 GB host. Containerizing the shared server keeps it off host interfaces, resolves rootless reachability, avoids the host bind-address conflict, and leaves headroom for two demo workspaces. `innodb_buffer_pool_size=256M`, `max_connections=50`, `innodb_log_file_size=128M`, `tmp_table_size=32M`, `max_heap_table_size=32M`, `table_open_cache=400`, and `join_buffer_size=1M` keep the footprint safe.

**Alternatives considered**:
- Host MariaDB: rejected because it exposes the database on host interfaces and has a conflicting bind-address configuration.
- Per-workspace MariaDB container: rejected because memory limits active workspaces to one or two.
- SQLite per workspace: rejected because it does not satisfy the standardized `DB_*` contract and has weaker concurrency behavior.

## Decision: SQLite control plane and durable queue

**Decision**: Store platform metadata and the heavy-task queue in SQLite in WAL mode; use MariaDB only for tenant databases.

**Rationale**: SQLite is durable, requires no separate server, and keeps the control plane available even when the tenant database server is restarting. WAL mode supports the capacity-one queue without contention.

**Alternatives considered**:
- MariaDB for control-plane state: rejected because a database restart would block deployment control.
- Redis queue: rejected because it adds another service and memory footprint.

## Decision: Filesystem project quotas for workspace storage

**Decision**: Place workspace data on a dedicated volume and enforce the 20 GB ceiling with filesystem project quotas.

**Rationale**: Application-level accounting can race with active writes. Project quotas enforce the ceiling at the filesystem layer and produce durable usage snapshots for deployment decisions.

**Alternatives considered**:
- Application-only accounting: rejected because it is racy and can be bypassed.
- Per-workspace loop devices: rejected because of management overhead and storage fragmentation.

## Decision: Dockerfile-first builds with buildpack fallback

**Decision**: Build repositories with a pinned Dockerfile first, fall back to a buildpack when no Dockerfile exists, and run all builds in the capacity-one queue with a memory cap and timeout.

**Rationale**: A Dockerfile gives predictable, reproducible builds on 2 cores. The fallback preserves language neutrality for students without container experience.

**Alternatives considered**:
- Buildpacks only: rejected because build memory and detection vary widely.
- Remote builders: rejected because the project is self-hosted and offline-friendly.

## Decision: Rootless secret store and generated credentials

**Decision**: Store generated database credentials in the rootless Podman secret store and inject them at container start; never return values through status, telemetry, or administrator APIs.

**Rationale**: This satisfies FR-029 through FR-031 without introducing an external secret manager, and it keeps secret values out of repository source and logs.

**Alternatives considered**:
- HashiCorp Vault: rejected because it is heavy for this host.
- Encrypted files only: rejected because injection and rotation would be manual.

## Decision: restic/borg backup with restore drills

**Decision**: Run nightly database dumps and workspace snapshots with restic or borg, retain configurable history, include secrets only in encrypted backups, target a 24-hour RPO and approximately 1-hour RTO, and validate restore during quickstart testing.

**Rationale**: A single self-hosted host needs an explicit recovery path. Nightly backups meet a 24-hour RPO, and restore drills prove the approximately 1-hour RTO.

**Alternatives considered**:
- No backup: rejected because data loss is unacceptable.
- Filesystem snapshots only: rejected because they do not protect against host loss.

## Decision: Public portal and GitHub App deployment journey

**Decision**: Provide a public portal at `/bahaycloud/` with invite-only accounts. Users connect GitHub through a GitHub App installation; the platform stores only account and installation IDs and mints short-lived installation tokens on demand. Users select a repository, branch, optional root directory, and pinned commit SHA. `bahaycloud.yaml` is authoritative when present; otherwise Dockerfile-first with buildpack fallback is proposed. Signed webhooks for push/installation/installation-repository events may trigger redeployment; HMAC SHA-256 is verified in constant time and delivery IDs are deduplicated.

**Rationale**: A GitHub-based journey avoids personal access tokens, manual code copying, and insecure credential storage. Short-lived tokens and HMAC-verified webhooks reduce the blast surface of compromised credentials while supporting push-to-deploy.

**Alternatives considered**:
- OAuth App with long-lived tokens: rejected because tokens are over-scoped and long-lived.
- Personal access tokens: rejected because they persist broad repository access and are unsuitable for a multi-tenant platform.
- Git URL/upload only: retained for migration/admin onboarding but not as the primary student journey.

## Decision: FileBrowser isolation during demo

**Decision**: Stop FileBrowser during the demo. If retained, restrict its root to `/mnt/cloud_storage/shared`, remove tenant-project group access, and keep it tailnet-only on `10000`. Tenant project data lives under `/mnt/cloud_storage/projects` with `0700` directories and ext4 project quotas.

**Rationale**: FileBrowser runs as `filebrowser` in the `cloud_storage` group and currently has broad access to shared storage. It must not read tenant project directories or become a tenant file browser.

**Alternatives considered**:
- Giving FileBrowser full `/mnt/cloud_storage` access: rejected because it breaches tenant isolation.
- Removing FileBrowser entirely: possible, but stopping/restricting it preserves existing student files without endangering the PaaS demo.

## Decision: Performance budget and host readiness

**Decision**: Cap the systemd journal at 200 MB, sample telemetry at 15 seconds or slower, serialize builds at 768 MB and 1 CPU for at most 30 minutes, enable PHP OPcache and Laravel production caches, use Caddy compression/immutable caching, move the host runtime to Node 22 LTS or newer, and use Node 22 LTS build images. Close host readiness blockers: rootless Podman/user lingering, ext4 `prjquota` with separate project/shared directories, a verified UFW/nftables firewall, Caddy, restic, updated Tailscale/nginx, quota tools, and scoped privileged host access.

**Rationale**: The verified host has rotational disks, 3.7 GiB RAM, no container runtime, no quotas, an active UFW whose live ruleset could not be verified without root, missing Caddy/restic/quota tooling, EOL Node 20, outdated Tailscale, and PHP upload/session/cookie mismatches. These decisions fit the two-workspace budget and preserve headroom.

**Alternatives considered**:
- Concurrent builds: rejected because they may exceed aggregate host memory and CPU.
- Postgres/Redis: rejected because they add memory and services not required by the `DB_*` contract.
- Full-disk encryption now: deferred and documented as residual risk because encrypted restic backups and rootless secrets cover the demo scope.

## Decision: Route topology and two-project cap

**Decision**: Preserve omnivote at `/` for mobile/API clients, serve classmate at `/classmate/`, serve the portal at `/bahaycloud/`, reserve `8443` as a root fallback for projects without path-prefix support, keep FileBrowser on `10000` tailnet-only, and administration on `10001` tailnet-only. Enforce a two-active-project cap and refuse a third project before provisioning.

**Rationale**: Omnivote’s root URL/API compatibility and `APP_KEY` must survive migration. Classmate’s base-path support is unknown, so the `8443` fallback protects the demo. Tailnet-only routes keep administration and FileBrowser private while Funnel exposes only the public demo routes.
