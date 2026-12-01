# Phase 0 Research: BahayCloud Core Architecture

## Decision: Pre-flight gate as a mandatory deployment phase

**Decision**: Every repository submission must complete static inspection before build or provisioning. The scan covers tracked application source and deployment/configuration files, excludes standard third-party dependency directories and documentation-only references where applicable, and emits category plus remediation findings.

**Rationale**: A gate before resource allocation prevents unsafe patterns from consuming or damaging host resources and makes all tenants subject to the same checks.

**Alternatives considered**:
- Runtime-only enforcement: rejected because unsafe operations can occur before detection.
- Build-and-reject: rejected because the build itself can consume resources or execute unsafe calls.

## Decision: Workspace isolation with fixed defaults and administrator tuning

**Decision**: Each workspace receives a private runtime boundary, private network, and the default limits 512 MB RAM, 0.5 CPU cores, 100 PIDs, 10 MB x 2 log rotation, and 20 GB storage. Administrators may tune limits within host capacity.

**Rationale**: These defaults protect a 2-core, approximately 3.7 GB host while remaining configurable for demonstration and future growth.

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
- Enforcing quota only at deployment start: rejected because usage may grow while workspaces are active.
