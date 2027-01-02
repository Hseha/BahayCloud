# Feature Specification: BahayCloud Core Architecture

**Feature Branch**: `[001-bahaycloud-core-architecture]`

**Created**: 2026-12-02

**Status**: Draft

**Input**: User description: "Establish the core architectural principles for bahayCloud, a self-hosted, multi-tenant student PaaS engine running on a low-spec headless Linux home server (2-core CPU, ~3.7 GB RAM)."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Safe Student Deployment (Priority: P1)

A student submits a repository for deployment. Before any build or provisioning occurs, the platform automatically inspects the repository and rejects configurations that could harm the host or expose tenants to one another.

**Why this priority**: Safety is the prerequisite for every deployment and protects the host and all tenants.

**Independent Test**: Submit repositories containing each prohibited pattern and verify that none reach build or provisioning and receive actionable rejection reasons.

**Acceptance Scenarios**:

1. **Given** a repository is submitted for deployment, **When** static pre-flight inspection finds a hardcoded host port, localhost database binding, tracked environment file, credential, absolute local path, privileged container setting, host volume mount, host network binding, or unsafe system execution call, **Then** the platform blocks deployment and identifies the finding.
2. **Given** a repository passes static pre-flight inspection, **When** deployment is requested, **Then** the platform may proceed to controlled resource provisioning.

---

### User Story 2 - Isolated Tenant Workspace (Priority: P1)

An administrator or student provisions a workspace and receives an environment isolated from every other tenant, with fixed resource and network boundaries.

**Why this priority**: Isolation is required to keep a low-spec shared server stable and protect tenant workloads.

**Independent Test**: Provision two tenant workspaces and verify independent resource caps, isolation, and routing behavior.

**Acceptance Scenarios**:

1. **Given** an active workspace, **When** its workload consumes beyond an assigned memory, CPU, process, log, or disk limit, **Then** the platform restricts or pauses the workload according to the applicable limit.
2. **Given** two tenant workspaces, **When** a workload attempts direct cross-tenant network access, **Then** the request is denied and neither tenant can discover or reach the other's private services.
3. **Given** a deployed application, **When** it is accessed by an authorized user, **Then** routing is provided dynamically without requiring a binding to a direct host port.

---

### User Story 3 - Controlled Heavy-Task Execution (Priority: P2)

The platform serializes pre-flight scans and builds so that concurrent tenants cannot overwhelm the 2-core, approximately 3.7 GB home server.

**Why this priority**: A controlled queue preserves host stability and predictable tenant behavior on constrained hardware.

**Independent Test**: Submit multiple scans and builds simultaneously and verify that heavy work starts one task at a time.

**Acceptance Scenarios**:

1. **Given** multiple scans or builds are queued, **When** a prior heavy task is running, **Then** subsequent tasks remain queued until a worker is available.
2. **Given** a heavy task fails or is cancelled, **When** the worker becomes available, **Then** the platform releases it for the next queued task and records the outcome.

---

### User Story 4 - Privacy-Protected Administration (Priority: P1)

An administrator monitors overall host and workspace health while remaining unable to view tenant databases, application secrets, or generated database passwords.

**Why this priority**: This separation implements tenant privacy requirements and limits administrator exposure to sensitive records.

**Independent Test**: Inspect the administrator interface while sensitive tenant values exist and verify only operational telemetry is visible.

**Acceptance Scenarios**:

1. **Given** a signed-in administrator, **When** they view host or workspace telemetry, **Then** they can see CPU, RAM, disk, and health status.
2. **Given** tenant database records, application secrets, or generated database passwords exist, **When** an administrator uses the administration interface, **Then** those values are not displayed or accessible through the interface.

---

### User Story 5 - Storage Quota and Upgrade Demonstration (Priority: P2)

A workspace tracks storage against a 20 GB limit. Reaching or exceeding the limit blocks new deployments and presents a mock GCash/Maya upgrade flow for academic demonstration.

**Why this priority**: Storage governance prevents disk exhaustion and demonstrates monetization without processing real payments.

**Independent Test**: Fill a workspace near and beyond 20 GB, attempt deployment, and verify quota enforcement and mock paywall behavior.

**Acceptance Scenarios**:

1. **Given** a workspace is below 20 GB, **When** a deployment is requested, **Then** the deployment may proceed subject to the pre-flight and isolation requirements.
2. **Given** a workspace has reached or exceeded 20 GB, **When** the user requests a new deployment or when quota usage changes beyond the limit, **Then** the platform blocks the deployment and displays a mock GCash/Maya upgrade paywall.
3. **Given** the mock upgrade flow is shown, **When** the demonstration is completed, **Then** the platform does not charge or collect real payment information.

---

### User Story 6 - GitHub-Connected Deployment (Priority: P1)

A signed-in student connects GitHub through the hosted portal, selects a repository, branch, and optional root directory, and deploys the pinned commit without an administrator manually copying code or managing tokens.

**Why this priority**: This is the primary end-to-end demonstration journey and replaces manual Git/upload handling with a secure, repeatable flow.

**Independent Test**: Sign in to the public portal, connect a GitHub App installation, deploy a sample repository, then push a new commit and verify optional redeployment and duplicate-webhook handling.

**Acceptance Scenarios**:

1. **Given** a signed-in student, **When** they choose `Connect GitHub`, **Then** the platform uses a GitHub App installation and never requests or stores a personal access token.
2. **Given** a repository, branch, and optional root directory are selected, **When** deployment starts, **Then** the platform pins the commit SHA and runs pre-flight and the existing deployment pipeline against that commit.
3. **Given** a valid signed push webhook for an opted-in repository, **When** the delivery is new, **Then** a deployment may be queued; a duplicate delivery ID is ignored.
4. **Given** the portal is public at `/bahaycloud/`, **When** an unauthenticated visitor arrives, **Then** they can reach sign-in but cannot access tenant data or administrator actions.

### Edge Cases

- A repository includes a prohibited pattern only in a generated, ignored, standard third-party dependency, or documentation-only location.
- A pre-flight inspection is interrupted before completion.
- A tenant requests resources that would exceed aggregate host capacity.
- A quota or log-limit check races with an active deployment or log write.
- A deployment is cancelled while queued or while heavy work is executing.
- Two workspaces attempt to use the same application route or name.
- Administrator telemetry is unavailable or partially stale.
- A workspace contains secrets, but the administrator has elevated host privileges outside the application interface.
- A workspace becomes inactive for an extended period while host memory is needed for active workloads or host operations.
- A GitHub App installation is revoked, suspended, or missing repository access while a deployment is pending.
- A webhook is replayed, duplicated, oversized, or signed with the wrong secret.
- A repository is too large or exceeds clone-depth and file-count bounds.
- A project cannot run under a path prefix and must fall back to the dedicated `8443` root route.
- A mobile artifact fails checksum, MIME/size, malware, or signing validation.
- A visitor request arrives concurrently while an active workspace is entering the idle transition.
- Multiple concurrent visitor requests arrive for an idle deployment and trigger duplicate wake attempts.
- An idle deployment receives a visitor request while aggregate host capacity is insufficient to start it.
- A waking container fails health/readiness or exceeds the 5-second startup threshold before becoming active.
- Platform health probes and control-plane checks arrive while a deployment has no visitor traffic.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The platform MUST define deployment behavior independently of any specific programming language, application framework, or runtime stack.
- **FR-002**: The platform MUST expose open data schemas and environment contracts for repositories and deployments.
- **FR-003**: The platform MUST complete static pre-flight inspection of tracked application source and deployment or configuration files before repository build or workspace provisioning begins.
- **FR-004**: The platform MUST reject tracked application source or deployment/configuration files containing hardcoded host ports.
- **FR-005**: The platform MUST reject tracked application source or deployment/configuration files containing localhost or 127.0.0.1 database bindings.
- **FR-006**: The platform MUST reject repositories that track `.env` files.
- **FR-007**: The platform MUST reject tracked application source or deployment/configuration files containing hardcoded credentials.
- **FR-008**: The platform MUST reject tracked application source or deployment/configuration files containing absolute local filesystem paths.
- **FR-009**: The platform MUST reject deployment configurations that request privileged container flags.
- **FR-010**: The platform MUST reject deployment configurations that request host volume mounts.
- **FR-011**: The platform MUST reject deployment configurations that request host network bindings.
- **FR-012**: The platform MUST reject tracked application source or deployment/configuration files containing unsafe system execution calls.
- **FR-013**: Static pre-flight inspection MUST exclude standard third-party dependency directories and documentation-only references where applicable, and MUST redact all detected secret values from rejection logs. A rejection MUST identify the prohibited pattern category and provide actionable remediation guidance.
- **FR-014**: Every tenant workspace MUST enforce administrator-configurable hard limits for memory, CPU, process count, log size, and disk usage. Defaults MUST be 768 MB RAM, 0.5 CPU cores, 150 maximum processes (PIDs), log rotation capped at 10 MB per file and 2 retained files, and a 20 GB storage ceiling.
- **FR-015**: The platform MUST prevent direct network visibility or reachability between tenant workspaces.
- **FR-016**: The platform MUST route authorized traffic to deployed applications dynamically rather than by direct host port binding.
- **FR-017**: The platform MUST execute pre-flight scans and builds sequentially through a controlled queue.
- **FR-018**: The platform MUST record queued, running, succeeded, failed, and cancelled states for heavy tasks.
- **FR-019**: The administrator interface MUST expose host and workspace CPU, RAM, disk, and health telemetry.
- **FR-020**: The administrator interface MUST structurally prevent viewing tenant database records.
- **FR-021**: The administrator interface MUST structurally prevent viewing application secrets.
- **FR-022**: The administrator interface MUST structurally prevent viewing generated database passwords.
- **FR-023**: The platform MUST enforce a 20 GB storage ceiling per tenant workspace.
- **FR-024**: The platform MUST block new deployments when a workspace reaches or exceeds its 20 GB storage ceiling.
- **FR-025**: The platform MUST present mock GCash/Maya upgrade choices when a quota-blocked deployment is attempted.
- **FR-026**: The mock upgrade flow MUST not collect real payment details or perform real monetary transactions.
- **FR-027**: The platform MUST remain operable on a headless Linux server with 2 CPU cores and approximately 3.7 GB RAM.
- **FR-028**: Each workspace deployment that requires persistence MUST receive an isolated database instance or namespace that is reachable only over that workspace's private internal network.
- **FR-029**: The platform MUST generate unique database credentials for each persistent workspace deployment.
- **FR-030**: The platform MUST automatically inject database connection and runtime variables into the application runtime, including standardized names such as `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, and `PORT`, without requiring a manual configuration file in the repository.
- **FR-031**: Generated database credentials MUST remain outside repository source and administrator-facing telemetry and status views.
- **FR-032**: When a workspace is inactive, the platform MUST release or idle runtime memory and processes while preserving workspace data and allowing the workspace to restart as defined by FR-063 and FR-064.

### Architecture Clarifications (2026-12-03)

These requirements close gaps between the original behavioral specification and the verified target host. They remain technology-neutral.

- **FR-033**: The platform MUST authenticate users, authorize actions by role (`student` or `admin`), and associate every workspace with an owning tenant.
- **FR-034**: The platform MUST accept repository submissions by reference or upload, pin a branch and commit, and inspect only tracked files during pre-flight.
- **FR-035**: The platform MUST build with a declared or detected build method and enforce a build resource cap and timeout.
- **FR-036**: The platform MUST assign unique per-deployment routes, provide TLS for authorized access, resolve route conflicts deterministically, and support both private and explicitly enabled public exposure.
- **FR-037**: The platform MUST store generated credentials in a secret store and MUST NOT expose secret values through status, telemetry, or administrator interfaces.
- **FR-038**: The platform MUST enforce aggregate admission control so new workspaces and builds cannot exceed host capacity.
- **FR-039**: The platform MUST measure workspace storage with a filesystem-level quota mechanism and block deployments at or above 20 GB.
- **FR-040**: The platform MUST provision a workspace-private database namespace with unique credentials on a shared database server.
- **FR-041**: The platform MUST apply runtime isolation and least-privilege hardening in addition to static pre-flight inspection.
- **FR-042**: The platform MUST support deployment rollback, redeploy, cleanup of failed provisioning, and health/readiness gating.
- **FR-043**: The platform MUST persist heavy-task queue state across restarts and enforce task timeouts, cancellation, and bounded retries.
- **FR-044**: The platform MUST collect telemetry with explicit units, sampling, retention, and live/stale/unavailable state, and MUST audit administrator actions.
- **FR-045**: The platform MUST back up workspace data and databases nightly, meet a 24-hour RPO and approximately 1-hour RTO with configurable retention, and MUST provide a tested restore path.
- **FR-046**: The platform MUST apply RA 10173 controls for consent, retention, breach response, and data-subject requests.
- **FR-047**: The platform MUST define acceptable-use, abuse-response, takedown, and workspace decommissioning behavior.
- **FR-048**: The platform MUST provide automated validation for pre-flight coverage, cross-tenant denial, resource limits, admission control, queue serialization, backup and restore, and low-spec responsiveness.
- **FR-049**: The platform MUST provide a public portal at `/bahaycloud/` with invite-only accounts, server-side sessions, and a GitHub connection entry point; administrator access MUST remain tailnet-only on `10001`.
- **FR-050**: The platform MUST integrate with GitHub through a GitHub App, MUST NOT require or persist a personal access token, and MUST mint short-lived installation tokens on demand while storing only the GitHub account and installation identifiers.
- **FR-051**: The platform MUST let a signed-in user select a repository, branch, and optional root directory, MUST pin the commit SHA, and MUST read `bahaycloud.yaml` when present or detect the stack with Dockerfile-first and buildpack fallback.
- **FR-052**: The platform MUST receive signed GitHub webhooks for push, installation, and installation-repository events, MUST verify HMAC SHA-256 in constant time, MUST bound request size, and MUST deduplicate by delivery ID.
- **FR-053**: The tenant database MUST run as a containerized MariaDB instance on a dedicated private network, MUST not publish a host port, MUST provide one database and one user per workspace, and MUST NOT grant cross-database access.
- **FR-054**: The platform MUST enforce the 20 GB workspace ceiling through ext4 project quotas on `/mnt/cloud_storage/projects`, with project IDs and quota accounting that survive restarts.
- **FR-055**: The host MUST provide rootless Podman with lingering, a verified inbound host firewall (nftables rules or UFW with the nftables backend), Caddy, restic, quota tooling, Node.js 22 LTS or newer for the control-plane runtime, and current security patches before the platform is considered deployable.
- **FR-056**: The portal MUST send HSTS, a nonce- or hash-based CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, COOP, CORP, `frame-ancestors 'none'`, and `X-XSS-Protection: 0`; session cookies MUST be `Secure`, `HttpOnly`, `SameSite=Lax`, and uniquely named.
- **FR-057**: The platform MUST store secrets with `0600` permissions and MUST include them only in encrypted backups; full-disk encryption is deferred and MUST be documented as a residual risk.
- **FR-058**: FileBrowser MUST be stopped for the demo or restricted to `/mnt/cloud_storage/shared` with no access to tenant project directories, and MUST remain tailnet-only.
- **FR-059**: The platform MUST preserve omnivote at `/`, classmate at `/classmate/`, the portal at `/bahaycloud/`, a dedicated `8443` root fallback, FileBrowser on `10000`, and administration on `10001`; the omnivote migration MUST preserve its root URL, `APP_KEY`, and API compatibility.
- **FR-060**: The platform MUST enforce a two-active-project demo cap and MUST refuse a third project before provisioning.
- **FR-061**: The platform MUST validate mobile artifacts by size, MIME type, checksum, malware scan or documented manual approval, and signature; accepted artifacts MUST be served as attachments.
- **FR-062**: The platform MUST cap the journal at 200 MB, sample telemetry at 15 seconds or slower, serialize builds at 768 MB and 1 CPU for at most 30 minutes, and enable PHP OPcache plus Laravel production caches.
- **FR-063**: An `active` deployment whose route receives zero visitor inbound HTTP requests through Caddy for a configurable idle window (default 15 minutes) MUST automatically transition to `idle`, stopping its container via rootless Podman while preserving persistent workspace storage, route and deployment metadata, and MariaDB data. Internal platform health probes and control-plane checks MUST NOT count as visitor requests. This requirement operationalizes FR-032 for automatic sleep.
- **FR-064**: When a visitor request arrives for an `idle` deployment, the control plane and Caddy MUST wake it by transitioning `idle` to `active` and starting the container, MUST deduplicate concurrent wake attempts, and MUST serve the request after health and readiness succeed. If startup exceeds a 5-second threshold, the platform MUST return HTTP `503` with a `Retry-After` header and an auto-refreshing "Waking up workspace..." status page. Wake MUST re-apply configured resource limits and isolation and MUST verify aggregate host capacity before starting. This requirement operationalizes FR-032 for on-demand restart.

### Key Entities *(include if feature involves data)*

- **Tenant Workspace**: A separately governed student environment with resource limits, network isolation, storage usage, deployed applications, and task history.
- **Repository Submission**: Source or configuration input undergoing static pre-flight inspection and deployment.
- **Pre-flight Finding**: A prohibited pattern category, location or identifier, severity, and remediation guidance.
- **Deployment**: A tenant-requested application state that may proceed only after pre-flight success and resource/quota approval.
- **Heavy Task**: A pre-flight scan or build managed by the serialized execution queue.
- **Resource Limit**: The approved memory, CPU, process, log, and disk boundaries assigned to a workspace.
- **Telemetry Record**: Operational host or workspace CPU, RAM, disk, and health data available to administration.
- **Mock Upgrade**: A demonstration-only GCash/Maya upgrade option with no real payment processing.
- **GitHub Connection**: A GitHub App installation linked to a signed-in account without a personal access token.
- **Repository Source**: The selected repository, branch, optional root directory, and pinned commit SHA.
- **Deployment Trigger**: A manual or webhook-initiated request to deploy a pinned commit.
- **Webhook Delivery**: A signed GitHub event identified by delivery ID for deduplication.
- **Project Environment Variable**: A named, non-secret or secret-backed setting injected into a project runtime.
- **Project**: A tenant-owned deployable application with services, routes, data, and quotas.
- **Service**: A runnable process within a project, such as a web process, worker, or scheduled task.
- **Service Route**: The path- or host-based mapping from public or tailnet traffic to a service.
- **Mobile Artifact**: A validated APK or related binary served as a download attachment.
- **Migration Run**: A tracked import of an existing application, including its database and storage.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In validation testing, 100% of repositories containing a specified prohibited pattern are blocked before build or provisioning starts.
- **SC-002**: Administrators can identify host or workspace CPU, RAM, disk, and health status within 30 seconds of accessing the administration interface.
- **SC-003**: In isolation testing, 100% of attempted direct cross-tenant network requests are denied.
- **SC-004**: During two concurrent scan/build submissions on reference low-spec hardware, heavy task execution remains serialized with no overlap.
- **SC-005**: 100% of new deployment attempts are blocked once workspace storage usage reaches or exceeds 20 GB.
- **SC-006**: 95% of users complete the primary mock upgrade/paywall interaction on a first attempt.
- **SC-007**: The platform remains responsive for administrative health checks while heavy tasks are queued or running.
- **SC-008**: In privacy testing, no tenant database record, application secret, or generated database password is exposed through administrator telemetry or status views.
- **SC-009**: 90% of students receive a clear, actionable pre-flight rejection and can correct the identified issue without administrator help.
- **SC-010**: 100% of unauthenticated or unauthorized requests to tenant data and administrator actions are denied in validation testing.
- **SC-011**: 100% of route conflicts are rejected deterministically and never serve the wrong tenant.
- **SC-012**: 100% of attempted deployments beyond the configured aggregate capacity are refused before provisioning.
- **SC-013**: A documented restore drill restores a workspace and its database within the stated RTO.
- **SC-014**: No generated credential or secret value appears in any status, telemetry, administrator payload, or log during privacy testing.
- **SC-015**: At least 95% of signed-in students complete GitHub connection, repository selection, and deployment without administrator intervention.
- **SC-016**: 100% of deployments record and build the pinned commit SHA selected by the user.
- **SC-017**: 100% of invalid webhook signatures are rejected and 100% of duplicate delivery IDs are ignored without a second deployment.
- **SC-018**: No personal access token is requested, persisted, logged, or exposed in repository clone URLs or process arguments during validation.
- **SC-019**: 100% of attempts to activate a third project are refused before provisioning.
- **SC-020**: 100% of attempts to reach MariaDB from the host public interface or another tenant's database are denied.
- **SC-021**: 100% of portal responses include the required security headers and session cookies include the required flags.
- **SC-022**: The host readiness audit passes every P0 check before the demo, including rootless Podman, lingering, quotas, firewall, Caddy, restic, updated packages, and journal limits.
- **SC-023**: In validation testing, idle containers release their RAM and CPU allocation within the configured idle timeout and wake cleanly on the next visitor request with application and database data preserved; platform health probes and control-plane checks do not prevent a deployment from becoming idle.

## Assumptions

- The target users are students submitting workloads and administrators responsible for host health and demonstrations.
- The server is the only deployment host and is headless; no graphical desktop or direct host console is assumed.
- Resource limits are expressed per workspace and may be tuned by administrators within overall host capacity.
- The mock GCash/Maya flow is for academic demonstration only and is not an actual commercial payment integration.
- Existing data-protection obligations follow the Philippine Data Privacy Act of 2012 and require structural separation of administrative telemetry from tenant content.
- RA 10173 privacy isolation is enforced at the platform, API, and administrative interface layers: administrators cannot view tenant database records, application secrets, or generated credentials through the platform. Physical and root OS access on the self-hosted server is governed separately by host operational controls and is outside the platform authorization boundary.
- A repository may use any language or runtime if it conforms to the behavioral deployment, environment, and security contracts.
- Pre-flight inspection covers tracked application source and deployment/configuration artifacts relevant to the prohibited patterns, while excluding standard third-party dependency directories and documentation-only references where applicable.
- Inactive workspaces are eligible for idle or stopped runtime state to preserve low-spec host memory; storage and recovery state remain governed by the workspace's 20 GB ceiling and tenant permissions. `idle` denotes an automatically slept deployment that wakes on inbound visitor request per FR-063 and FR-064; `stopped` denotes an explicitly or administratively stopped deployment that requires an explicit start request.
- The demo uses a GitHub App with access to the classmate and omnivote repositories and a scheduled omnivote cutover window.
- The public portal is reachable through Tailscale Funnel, while administration and FileBrowser remain on the tailnet.
- The classmate stack is not yet known; Dockerfile-first with buildpack fallback and the `8443` root fallback cover its base-path and runtime uncertainty.
