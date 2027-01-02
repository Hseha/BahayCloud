# Tasks: BahayCloud Core Architecture

**Input**: Design documents from `/specs/001-bahaycloud-core-architecture/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/, quickstart.md

**Organization**: Tasks are grouped by user story to enable independent implementation and testing.

## Phase 1: Setup (Shared Infrastructure)

- [x] T001 Create logical BahayCloud component directories in deployment/, workspace/, database/, network/, telemetry/, administration/, contracts/, and tests/ from specs/001-bahaycloud-core-architecture/plan.md
- [x] T002 [P] Define implementation-neutral configuration schemas for host limits, workspace defaults, and feature paths in contracts/
- [x] T003 [P] Establish shared validation fixtures for 2-core/3.7 GB host assumptions and prohibited pre-flight patterns in tests/fixtures/
- [x] T004 [P] Add open contract validation tooling entry points for specs/001-bahaycloud-core-architecture/contracts/*.json in tests/contract/

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before any user story can be implemented.

- [x] T005 Implement shared state and identifier models for Tenant Workspace, Repository Submission, Deployment, Heavy Task, and Resource Limit in workspace/, deployment/, and database/
- [x] T006 [P] Implement deployment state transitions from specs/001-bahaycloud-core-architecture/data-model.md in deployment/
- [x] T007 [P] Implement workspace lifecycle states, including provisioning, active, idle, stopped, and restart in workspace/
- [x] T008 [P] Implement bounded operational logging and log rotation defaults of 10 MB per file and 2 retained files in telemetry/
- [x] T009 Implement resource limit validation for 768 MB RAM, 0.5 CPU cores, 150 PIDs, 10 MB x 2 logs, and 20 GB storage in workspace/
- [x] T010 [P] Implement storage usage measurement and immutable 20 GB quota snapshots in workspace/
- [x] T011 [P] Add privacy-safe API response filtering that permits only operational telemetry fields in telemetry/
- [x] T012 [P] Implement shared redaction utility that removes secret values and marks findings as redacted in deployment/

**Checkpoint**: Foundation ready; user story implementation can begin.

## Phase 3: User Story 1 - Safe Student Deployment (Priority: P1) 🎯 MVP

**Goal**: Reject unsafe repositories before build or provisioning and provide actionable redacted findings.

**Independent Test**: Submit repositories containing each prohibited pattern and verify that none reach build or provisioning and no secret value reaches rejection output.

### Tests for User Story 1

- [x] T013 [P] [US1] Add contract tests for specs/001-bahaycloud-core-architecture/contracts/preflight-result.schema.json in tests/contract/test_preflight_contract.*
- [x] T014 [P] [US1] Add integration tests for all prohibited patterns and pass-before-build behavior in tests/integration/test_preflight_gate.*

### Implementation for User Story 1

- [x] T015 [P] [US1] Implement tracked-file source discovery that excludes standard third-party dependency directories and documentation-only references in deployment/
- [x] T016 [US1] Implement host-port, localhost binding, tracked .env, hardcoded credential, and absolute-path detectors in deployment/
- [x] T017 [US1] Implement privileged configuration, host-volume, host-network, and unsafe-system-execution detectors in deployment/
- [x] T018 [US1] Implement Pre-flight Finding output with category, tracked path, redacted indicator, and remediation in deployment/
- [x] T019 [US1] Gate repository build and workspace provisioning until pre-flight outcome is passed in deployment/
- [x] T020 [US1] Persist immutable pre-flight audit outcomes and expose redacted rejection cards in administration/

**Checkpoint**: User Story 1 is independently testable and blocks unsafe repositories before any build or provisioning.

## Phase 4: User Story 2 - Isolated Tenant Workspace (Priority: P1)

**Goal**: Provision resource-capped, privately networked workspaces with dynamic routing and database injection.

**Independent Test**: Provision two workspaces and verify independent limits, denied cross-tenant traffic, dynamic routing, and injected database variables.

### Tests for User Story 2

- [ ] T021 [P] [US2] Add contract tests for specs/001-bahaycloud-core-architecture/contracts/deployment.schema.json in tests/contract/test_deployment_contract.*
- [x] T022 [P] [US2] Add integration tests for workspace resource limits and denied cross-tenant network access in tests/integration/test_workspace_isolation.*
  - **Status**: implemented and passing at the application/runtime-configuration boundary. Host-level packet isolation (cgroup limits, network-namespace denial) remains unverified pending rootless Podman provisioning on `nyx@100.84.115.25` (T061/T086).
- [ ] T023 [P] [US2] Add integration tests for dynamic route availability and database runtime variable injection in tests/integration/test_database_routing.*

### Implementation for User Story 2

- [x] T024 [P] [US2] Implement private workspace runtime boundaries and default 768 MB RAM, 0.5 CPU, 150 PIDs limits in workspace/
  - **Status**: implemented via `workspace/runtime.ts`, `workspace/podman-runtime.ts`, `workspace/provisioner.ts`; limits passed to rootless Podman at container creation. Real cgroup enforcement unverified on target host (T061).
- [x] T025 [P] [US2] Implement private tenant network boundaries that deny direct cross-workspace visibility in network/
  - **Status**: implemented via `workspace/podman-runtime.ts` (`--internal` bridge network per workspace, no `--publish`) and `workspace/provisioner.ts`; separate network per workspace. Real network-namespace packet denial unverified on target host (T061/T086).
- [ ] T026 [US2] Implement dynamic route registration and lookup without direct host-port binding in network/
- [ ] T027 [P] [US2] Implement isolated database or namespace provisioning for persistence-requiring deployments in database/
- [ ] T028 [US2] Implement unique credential generation and secure credential secret storage in database/
- [ ] T029 [US2] Implement runtime environment injection for PORT, DB_HOST, DB_PORT, DB_DATABASE, DB_USERNAME, and DB_PASSWORD in database/
- [ ] T030 [US2] Prevent credential values and tenant database records from workspace status and administration responses in administration/
- [ ] T031 [US2] Implement idle and stopped lifecycle handling that preserves persistent state and releases runtime memory/processes in workspace/

**Checkpoint**: User Story 2 provides independent tenant isolation, persistence, routing, and idle behavior.

## Phase 5: User Story 3 - Controlled Heavy-Task Execution (Priority: P2)

**Goal**: Serialize pre-flight scans and builds to preserve low-spec host stability.

**Independent Test**: Submit two heavy tasks concurrently and verify only one runs and failures/cancellations release the worker.

### Tests for User Story 3

- [x] T032 [P] [US3] Add integration tests proving one-worker serialization, durable recovery, idempotency, timeouts, cancellation, and queue state transitions in tests/integration/heavy-task-queue.test.ts and tests/unit/heavy-task-state.test.ts

### Implementation for User Story 3

- [x] T033 [P] [US3] Implement capacity-one Heavy Task queue for pre-flight and build work in deployment/
- [x] T034 [US3] Implement queued, running, succeeded, failed, and cancelled task transitions in deployment/
- [x] T035 [US3] Implement failure and cancellation worker-release behavior in deployment/
- [ ] T036 [US3] Apply serialized execution to both pre-flight and build phases without exceeding 2-core/3.7 GB host assumptions in deployment/ (pre-flight is serialized; real build execution remains pending T066)

**Checkpoint**: User Story 3 independently proves serialized heavy-task execution.

## Phase 6: User Story 4 - Privacy-Protected Administration (Priority: P1)

**Goal**: Expose only operational telemetry and structurally exclude tenant sensitive data.

**Independent Test**: Inspect administrator UI and APIs while tenant records, secrets, and credentials exist and verify only CPU, RAM, disk, and health appear.

### Tests for User Story 4

- [ ] T037 [P] [US4] Add contract tests for specs/001-bahaycloud-core-architecture/contracts/telemetry.schema.json in tests/contract/test_telemetry_contract.*
- [ ] T038 [P] [US4] Add privacy integration tests covering tenant records, application secrets, and generated passwords in tests/integration/test_administration_privacy.*

### Implementation for User Story 4

- [ ] T039 [P] [US4] Implement Telemetry Record collection for host/workspace CPU, RAM, disk, and health only in telemetry/
- [ ] T040 [US4] Implement administrator API allowlist that structurally excludes database rows, secrets, and credential values in administration/
- [ ] T041 [US4] Implement privacy-safe administrator dashboard states for healthy, degraded, unavailable, and paused in administration/
- [ ] T042 [US4] Implement stale/unavailable telemetry presentation without fabricated values in administration/
- [ ] T043 [US4] Build read-only runtime environment status UI showing variable availability without secret values in administration/
- [ ] T044 [US4] Build privacy-safe deployment and log views with bounded history and redacted pre-flight findings in administration/

**Checkpoint**: User Story 4 exposes only permitted operational telemetry through UI and API.

## Phase 7: User Story 5 - Storage Quota and Upgrade Demonstration (Priority: P2)

**Goal**: Block deployments at 20 GB and provide a demonstration-only GCash/Maya upgrade flow.

**Independent Test**: Reach 20 GB, attempt deployment, verify blocking and mock-only paywall behavior.

### Tests for User Story 5

- [ ] T045 [P] [US5] Add integration tests for below-limit, at-limit, and above-limit deployment decisions in tests/integration/test_storage_quota.*
- [ ] T046 [P] [US5] Add UI contract tests that the mock GCash/Maya flow never accepts real payment data in tests/contract/test_mock_upgrade.*

### Implementation for User Story 5

- [ ] T047 [P] [US5] Implement continuous storage usage snapshots and 20 GB workspace quota enforcement in workspace/
- [ ] T048 [US5] Block new deployment requests when workspace usage is greater than or equal to 20 GB in deployment/
- [ ] T049 [P] [US5] Implement mock GCash/Maya upgrade choice state with no payment or transaction processing in administration/
- [ ] T050 [US5] Add 20 GB quota indicator and mock upgrade trigger to the workspace dashboard in administration/
- [ ] T051 [US5] Implement dynamic route links only for deployments with an available active route in administration/
- [ ] T052 [US5] Implement bounded, lightweight lifecycle status cards for queued through active, idle, stopped, failed, and cancelled states in administration/

**Checkpoint**: User Story 5 independently proves quota blocking and mock-only monetization.

## Phase 8: Polish & Cross-Cutting UI and Validation

- [ ] T053 [P] Apply minimalist subtle-border Vercel-inspired dashboard styling and semantic status components in administration/
- [ ] T054 [P] Apply monospace identifiers and logs while preserving accessible text and native controls in administration/
- [ ] T055 [P] Implement lightweight card layout based on available component width, avoiding heavy viewport-only breakpoints in administration/
- [ ] T056 [P] Ensure bounded log rendering, off-screen update pausing, reduced-motion behavior, and low-frequency polling in administration/
- [ ] T057 [P] Add redacted secret indicators and no-raw-secret behavior to deployment log/pre-flight UI components in administration/
- [ ] T058 Run quickstart validation from specs/001-bahaycloud-core-architecture/quickstart.md
- [ ] T059 Run privacy, isolation, quota, queue, low-spec resource, and contract validation suites in tests/
- [ ] T060 Update feature documentation with implemented interfaces and validation results in specs/001-bahaycloud-core-architecture/

## Phase 9: Operational, Security, and Host Readiness (Architecture Clarifications)

**Purpose**: Close the gaps identified between the behavioral specification and the verified target host (`nyx@100.84.115.25`). These tasks implement FR-033 through FR-062.

- [ ] T061 Install `podman uidmap fuse-overlayfs slirp4netns passt netavark aardvark-dns` on the target host, enable user lingering, and verify rootless cgroup limits and per-network isolation with a smoke test (FR-027, FR-038)
- [ ] T062 Implement local accounts, Argon2 password hashing, server-side sessions, and `student`/`admin` roles in administration/ (FR-033)
- [x] T063 Enforce tenant ownership and API-layer authorization for every workspace and administrative action in administration/ (FR-033)
- [ ] T064 Implement an append-only administrator and security audit log with redacted context in telemetry/ (FR-044)
- [ ] T065 Implement repository ingestion by URL or upload with branch/commit pinning, tracked-file enumeration, and size/archive limits in deployment/ (FR-034)
- [ ] T066 Implement Dockerfile-first builds with buildpack fallback, memory/CPU caps, and timeouts in deployment/ (FR-035)
- [ ] T067 Implement artifact storage and cleanup for successful and failed builds in deployment/ (FR-035)
- [ ] T068 Implement dynamic routing through an internal loopback router and Tailscale Serve/Funnel exposure modes with deterministic route-conflict rejection in network/ (FR-036)
- [ ] T069 Implement TLS and exposure policy, including edge authentication for Funnel demo routes in network/ (FR-036)
- [ ] T070 Implement the rootless secret store, per-deployment credential generation, injection, and rotation in database/ (FR-037)
- [ ] T071 Implement aggregate capacity budgeting and admission control for workspaces and builds in workspace/ (FR-038)
- [ ] T072 Provision a dedicated workspace volume and enforce 20 GB filesystem project quotas in workspace/ (FR-039)
- [ ] T073 Implement rootless MariaDB container provisioning on the dedicated `bahay-db` network with one database and one user per workspace, grants restricted to the owning database, no published host port, and MariaDB tuning (FR-040, FR-053)
- [ ] T074 Implement runtime hardening: non-root containers, read-only root filesystem, dropped capabilities, seccomp defaults, egress policy, and rate limits in workspace/ (FR-041)
- [ ] T075 Implement deployment rollback, redeploy, failed-provisioning cleanup, and health/readiness gating in deployment/ (FR-042)
- [ ] T076 Implement idle-stop and wake-on-request behavior that preserves data in workspace/ (FR-032, FR-042; see FR-063/FR-064 auto-sleep tasks T101–T106)
- [x] T077 Implement durable SQLite queue state, crash recovery, task timeouts, cancellation propagation, idempotency, and bounded retries in deployment/ (FR-043)
- [ ] T078 Implement telemetry units, sampling, retention, and live/stale/unavailable states in telemetry/ (FR-044)
- [ ] T079 Implement nightly database dumps and workspace snapshots with restic/borg and a documented restore drill in workspace/ (FR-045)
- [ ] T080 Implement RA 10173 consent, retention, breach-response, and data-subject controls in administration/ (FR-046)
- [ ] T081 Implement acceptable-use, abuse-response, takedown, and workspace decommissioning behavior in administration/ (FR-047)
- [ ] T082 Add automated validation for authentication, cross-tenant denial, resource limits, admission control, queue serialization, backup/restore, and low-spec responsiveness in tests/ (FR-048)
- [ ] T083 Fix contracts: pre-flight severity, runtime-availability/runtime-injection split, telemetry units and source state, and API envelope in contracts/ (FR-013, FR-031, FR-044)
- [ ] T084 Update spec, plan, research, data-model, quickstart, and checklist artifacts with the clarified decisions (FR-033–FR-048)
- [ ] T085 Run the updated quickstart validation on `nyx@100.84.115.25` and record results (FR-048)

## Phase 10: Portal, GitHub Integration, Database Containerization, FileBrowser Isolation, and Performance Hardening

**Purpose**: Implement the approved demo topology and host-readiness decisions for FR-049 through FR-062 on `nyx@100.84.115.25`.

- [ ] T086 Confirm the scoped sudo or manual host-operations procedure, install rootless Podman, `uidmap`, `fuse-overlayfs`, `slirp4netns`, `passt`, `netavark`, `aardvark-dns`, and Caddy; enable user lingering for `nyx`; verify rootless cgroup limits, private networks, and container isolation with a smoke test (FR-055)
- [ ] T087 Enable ext4 `prjquota` on `/mnt/cloud_storage`, update `/etc/fstab`, remount or reboot, ensure `e2fsprogs` and install `quota`, create `/mnt/cloud_storage/projects` and `/mnt/cloud_storage/shared`, and verify per-project quotas with `repquota` (FR-054, FR-058)
- [ ] T088 Verify and harden the active UFW firewall or install an explicit nftables ruleset allowing SSH only from LAN/Tailscale, Funnel outbound only, and tailnet-only access to `10000`/`10001`; remove open host port exposure and verify live rules from root (FR-055)
- [ ] T089 Disable host MariaDB, remove the conflicting bind-address configuration, deploy the rootless MariaDB container on `bahay-db` with a 384 MB limit and tuned buffer pool/connections/log/table cache, and verify per-project database/user isolation (FR-040, FR-053)
- [ ] T090 Stop FileBrowser during the demo or migrate legacy files and restrict its root to `/mnt/cloud_storage/shared` with no access to `/mnt/cloud_storage/projects`; keep it tailnet-only on `10000` (FR-058)
- [ ] T091 Fix PHP FPM/nginx upload limits, secure session cookies, OPcache/JIT, and `pm.max_children`; cap systemd journal at 200 MB; verify nginx `deb13u12` remains current; upgrade Tailscale, host control-plane runtime to Node 22 LTS or newer, and build images to Node 22 LTS (FR-055, FR-062)
- [ ] T092 Install restic, create encrypted backup schedule for nightly database dumps and workspace snapshots, and run a restore drill within the 1-hour RTO and 24-hour RPO (FR-045, FR-057)
- [ ] T093 Implement the public portal at `/bahaycloud/` with invite-only accounts, server-side sessions, GitHub App connection, no personal access tokens, and short-lived installation tokens (FR-049, FR-050)
- [ ] T094 Implement repository/branch/root-directory selection, commit SHA pinning, `bahaycloud.yaml` detection, Dockerfile-first/buildpack fallback, and signed GitHub webhook handling with HMAC constant-time verification, body bounds, and delivery-ID deduplication (FR-051, FR-052)
- [ ] T095 Configure Caddy dynamic routing: omnivote `/`, portal `/bahaycloud/`, classmate `/classmate/`, `8443` root fallback, FileBrowser `10000` tailnet-only, administration `10001` tailnet-only; reject route conflicts deterministically (FR-059)
- [ ] T096 Apply portal security headers, CSRF protection, rate limiting, and `Secure`/`HttpOnly`/`SameSite=Lax` session cookies (FR-056)
- [ ] T097 Enforce the two-active-project demo cap and refuse a third project before provisioning (FR-060)
- [ ] T098 Apply performance budget: 15-second telemetry sampling, serialized 768 MB/1 CPU/30-minute builds, PHP OPcache, Laravel config/route/view caches, Caddy compression, and journal cap (FR-062)
- [ ] T099 Add validation tests for GitHub flow, portal security, FileBrowser isolation, MariaDB isolation, host readiness, quota, and two-project cap in tests/ (FR-048, FR-062)
- [ ] T100 Run the updated quickstart validation on `nyx@100.84.115.25` and record results (FR-048)

## Phase 11: Workspace Runtime & Auto-Sleep Lifecycle (post-MVP)

**Purpose**: Implement automatic scale-to-zero idling and wake-on-request for inactive student deployments on the 2-CPU / ~3.7 GB host (FR-063, FR-064, SC-023). This phase follows the T001–T020 pre-flight MVP slice; the MVP keeps only the Phase 2 Deployment model and `active <-> idle` state-machine support.

- [ ] T101 Implement the idle-timeout monitor in workspace/ using Caddy visitor request timestamps (`last_accessed_at`), excluding internal health probes and control-plane checks, with a configurable idle window defaulting to 900 seconds (15 minutes); transition `active -> idle`, record `idle_since`, stop the container via rootless Podman while preserving workspace storage, routes, metadata, and MariaDB data (FR-063)
- [ ] T102 Implement the wake-on-request handler in workspace/ and network/: atomic `idle -> active` claim from the Caddy wake hook, concurrent wake deduplication, health/readiness gating, and re-application of resource limits and isolation (FR-064)
- [ ] T103 Implement the 5-second startup threshold response in administration/ and network/: return HTTP 503 with `Retry-After` and an auto-refreshing "Waking up workspace..." status page when wake startup exceeds 5 seconds (FR-064)
- [ ] T104 Integrate Caddy routing with last-access tracking, wake interception, and platform health-probe/control-plane request exclusion in network/ (FR-063, FR-064)
- [ ] T105 Implement wake capacity admission and failure handling in workspace/: verify aggregate RAM/CPU capacity before starting, return a retryable busy/waking response when unavailable, clean up failed startup, and audit the outcome (FR-038, FR-063, FR-064)
- [ ] T106 Add integration tests for idle-timeout RAM/CPU release, default and overridden idle windows, data and MariaDB preservation across sleep/wake, concurrent wake deduplication, the 503 waking status page, health-probe exclusion from idle counting, and capacity refusal in tests/ (SC-023, FR-063, FR-064)

## Dependencies & Execution Order

### Phase Dependencies

- Phase 1 setup has no dependencies and can start immediately.
- Phase 2 foundational work depends on Phase 1 and blocks every user story.
- User Stories 1-5 depend on Phase 2. They may proceed in parallel after foundation completion.
- Phase 8 depends on all selected user stories completing.
- Phase 9 depends on Phase 2 and the selected user stories; host readiness task T061 can start immediately.
- Phase 10 depends on Phase 9 and implements the approved demo topology and host-readiness decisions.
- Phase 11 auto-sleep tasks T101–T106 follow the T001–T020 pre-flight MVP and depend on Phase 2 lifecycle/state models and the US2 workspace runtime; they must not add Podman start/stop runtime logic to the T001–T020 MVP slice.

### User Story Dependencies

- **US1 (P1)**: Independent after Phase 2; also provides findings consumed by dashboard and log views.
- **US2 (P1)**: Independent after Phase 2; depends on foundational resource and network models.
- **US3 (P2)**: Independent after Phase 2; gates build and pre-flight operations through US1/US2 deployment flow.
- **US4 (P1)**: Independent after Phase 2; uses telemetry and privacy filters from foundational work.
- **US5 (P2)**: Independent after Phase 2; integrates workspace storage models and dashboard components.

### Within Each User Story

- Contract and integration tests are written before implementation.
- Models and state data precede services.
- Services and isolation behavior precede interface integration.
- Story completion is verified before moving to Phase 8.

## Parallel Opportunities

- T002-T004 can run in parallel with setup model decisions.
- T006-T012 are independent foundational implementation tasks with separate component files.
- US1 tests T013-T014 can run in parallel.
- US2 model, network, and database tasks T024-T028 can run in parallel after shared state models exist.
- US3 queue implementation tasks can proceed independently after foundational task state exists.
- US4 telemetry and privacy tests can run in parallel.
- US5 quota and mock paywall tasks can proceed in parallel after workspace storage models exist.

## Parallel Example: User Story 1

```text
T013 Contract test for preflight-result.schema.json
T014 Integration tests for prohibited pre-flight patterns
T015 Tracked-file source discovery
T016 Source/configuration pattern detectors
T017 Privileged/runtime host-risk detectors
```

## Parallel Example: User Story 2

```text
T021 Deployment contract test
T022 Workspace isolation integration test
T023 Database/routing integration test
T024 [P] Workspace resource limits
T025 [P] Private tenant network
T027 [P] Database provisioning
```

## Implementation Strategy

### MVP First (User Story 1)

1. Complete Phase 1 setup.
2. Complete Phase 2 foundational infrastructure.
3. Implement and validate User Story 1.
4. Stop and verify unsafe submissions are blocked before build or provisioning.

### Incremental Delivery

1. Complete setup and foundation.
2. Add US1 and validate pre-flight safety.
3. Add US2 and validate isolated workspaces and persistence.
4. Add US3 and validate serialized heavy tasks.
5. Add US4 and validate privacy-safe administration.
6. Add US5 and validate quota and mock monetization.

### Parallel Team Strategy

1. One team completes setup and foundation.
2. Separate teams implement US1, US2, US3, US4, and US5 after Phase 2.
3. Final integration and validation run after all desired stories complete.

## Notes

- [P] tasks affect separate files or independent components.
- [Story] labels map implementation work to spec.md user stories.
- Every implementation task includes a component path.
- Contract and integration tests are included because the specification defines independently testable validation behavior.
