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
- **FR-014**: Every tenant workspace MUST enforce administrator-configurable hard limits for memory, CPU, process count, log size, and disk usage. Defaults MUST be 512 MB RAM, 0.5 CPU cores, 100 maximum processes (PIDs), log rotation capped at 10 MB per file and 2 retained files, and a 20 GB storage ceiling.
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
- **FR-032**: When a workspace is inactive, the platform SHOULD release or idle runtime memory and processes while preserving workspace data and allowing the workspace to restart when requested.

### Key Entities *(include if feature involves data)*

- **Tenant Workspace**: A separately governed student environment with resource limits, network isolation, storage usage, deployed applications, and task history.
- **Repository Submission**: Source or configuration input undergoing static pre-flight inspection and deployment.
- **Pre-flight Finding**: A prohibited pattern category, location or identifier, severity, and remediation guidance.
- **Deployment**: A tenant-requested application state that may proceed only after pre-flight success and resource/quota approval.
- **Heavy Task**: A pre-flight scan or build managed by the serialized execution queue.
- **Resource Limit**: The approved memory, CPU, process, log, and disk boundaries assigned to a workspace.
- **Telemetry Record**: Operational host or workspace CPU, RAM, disk, and health data available to administration.
- **Mock Upgrade**: A demonstration-only GCash/Maya upgrade option with no real payment processing.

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

## Assumptions

- The target users are students submitting workloads and administrators responsible for host health and demonstrations.
- The server is the only deployment host and is headless; no graphical desktop or direct host console is assumed.
- Resource limits are expressed per workspace and may be tuned by administrators within overall host capacity.
- The mock GCash/Maya flow is for academic demonstration only and is not an actual commercial payment integration.
- Existing data-protection obligations follow the Philippine Data Privacy Act of 2012 and require structural separation of administrative telemetry from tenant content.
- RA 10173 privacy isolation is enforced at the platform, API, and administrative interface layers: administrators cannot view tenant database records, application secrets, or generated credentials through the platform. Physical and root OS access on the self-hosted server is governed separately by host operational controls and is outside the platform authorization boundary.
- A repository may use any language or runtime if it conforms to the behavioral deployment, environment, and security contracts.
- Pre-flight inspection covers tracked application source and deployment/configuration artifacts relevant to the prohibited patterns, while excluding standard third-party dependency directories and documentation-only references where applicable.
- Inactive workspaces are eligible for idle or stopped runtime state to preserve low-spec host memory; storage and recovery state remain governed by the workspace's 20 GB ceiling and tenant permissions.
