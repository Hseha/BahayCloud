# Phase 1 Data Model

## Tenant Workspace

- **Purpose**: Represents one student's isolated PaaS environment.
- **Key fields**: workspace identifier, tenant identifier, lifecycle state, resource limits, private-network identifier, storage usage, database identifier, and active deployment identifiers.
- **Validation**: One workspace belongs to one tenant; storage usage cannot exceed 20 GB for a new deployment; default and configured limits must fit host capacity.
- **State transitions**: `provisioning` -> `active` -> `idle` or `stopped`; `stopped` -> `active` on request.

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
- **Key fields**: deployment identifier, workspace identifier, repository submission identifier, state, routing identifier, resource usage snapshot, and quota snapshot.
- **State transitions**: `queued` -> `preflight` -> `building` -> `provisioning` -> `active`; active deployments may become `idle` or `stopped`, and may return to `active`; failure or cancellation produces `failed` or `cancelled`.

## Heavy Task

- **Purpose**: Tracks serialized pre-flight and build work.
- **Key fields**: task identifier, task type, workspace identifier, state, created time, started time, completed time, and outcome summary.
- **Validation**: Only one heavy task may run on the host at a time.
- **State transitions**: `queued` -> `running` -> `succeeded`, `failed`, or `cancelled`.

## Resource Limit

- **Purpose**: Records enforced workspace resource boundaries.
- **Fields**: memory bytes, CPU core fraction, maximum process count, maximum log file size, retained log file count, and storage limit.
- **Defaults**: 512 MB, 0.5 CPU core, 100 PIDs, 10 MB per file, 2 files, and 20 GB storage.

## Tenant Database

- **Purpose**: Represents isolated persistence associated with a workspace deployment.
- **Fields**: database identifier, workspace identifier, private-network address, database name, username reference, credential secret reference, and lifecycle state.
- **Validation**: Database credentials must be unique; the database network must be reachable only by the owning workspace; credentials and records cannot be queried through administrator interfaces.

## Telemetry Record

- **Purpose**: Stores operational telemetry permitted for administration.
- **Fields**: host or workspace identifier, CPU usage, memory usage, disk usage, health status, timestamp, and source state.
- **Validation**: Must contain no tenant database rows, secrets, or credential values.

## Mock Upgrade

- **Purpose**: Represents a demonstration-only GCash/Maya upgrade choice.
- **Fields**: workspace identifier, provider choice, demonstration outcome, and display status.
- **Validation**: No real payment details or transaction records are accepted or created.
