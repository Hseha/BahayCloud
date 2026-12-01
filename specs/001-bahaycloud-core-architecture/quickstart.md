# Phase 1 Validation Quickstart

## Prerequisites

- The specification and checklist are present.
- The validation host matches or is representative of 2 CPU cores and approximately 3.7 GB RAM.
- Test workspaces can be created and isolated from one another.
- A test route can be assigned for dynamic application routing.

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
- Each workspace is limited to 512 MB RAM, 0.5 CPU core, 100 PIDs, 10 MB x 2 log retention, and 20 GB storage.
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

## 7. Validate the dashboard and privacy-safe UI

Inspect the workspace dashboard, deployment detail, runtime environment status, and administrator telemetry views.

**Expected**:
- Deployment cards show lifecycle state, dynamic route availability, and storage usage against 20 GB.
- At or above 20 GB, the mock GCash/Maya trigger appears and no real payment flow is offered.
- The deployment view shows stages, bounded logs, and structured redacted pre-flight findings.
- Runtime status shows the standardized variable names and their availability without credential values.
- Administrator views show only CPU, RAM, disk, and health status for the host and workspaces.
- The interface remains usable on the constrained host without continuous layout churn or high-frequency updates.
