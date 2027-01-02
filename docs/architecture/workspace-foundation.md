# Workspace Foundation (Slice Summary)

- **Date**: 2026-01-02
- **Feature**: `001-bahaycloud-core-architecture`
- **Related requirements**: FR-014, FR-015, FR-024, FR-033, FR-038, FR-041, FR-048

## What this does in plain language

- **Login and permissions:** users sign in with a local account and get a server-side session. Accounts have a `student` or `admin` role. Every workspace belongs to a tenant and an owner, and workspace, submission, and deployment API calls are limited to the signed-in user's own tenant and workspaces. Anonymous API calls are rejected.
- **Resource limits:** workspace memory, CPU, process, log, and storage limits are checked before being saved and are **applied at the rootless Podman runtime boundary** when a workspace container is created (`--memory`, `--cpus`, `--pids-limit`, log rotation defaults of 10 MB per file and 2 retained files). Configured values are respected; deployment creation is blocked once workspace storage reaches its ceiling. Pre-flight rejection still blocks deployment first. Real cgroup enforcement depends on rootless Podman being provisioned on the target host and is **not yet verified** in this environment (T061).
- **Private workspace networks:** each workspace is provisioned its own internal bridge network with **no published host ports** (`--internal`, no `--publish`), and containers attach to their workspace-specific network only (plus the shared `bahay-db` network only when the workspace has a provisioned database). Direct cross-workspace reachability is denied by separate network namespaces. Real network-namespace packet denial depends on rootless Podman being provisioned on the target host and is **not yet verified** in this environment (T061/T086).
- **Safety and review:** administrator-only actions are separated from student actions, and tests cover login/logout, role denial, cross-tenant denial, pre-flight blocking, limit validation, storage blocking, and the network boundary model.

## Implemented in this slice

- **API authentication and sessions**: local accounts, scrypt password hashes, opaque server-side sessions stored as SHA-256 token hashes, login/logout/me endpoints, and `HttpOnly`/`SameSite=Lax` session cookies (marked `Secure` over HTTPS or in production). The password-hashing target in the plan remains Argon2 for the full identity milestone.
- **Roles and tenant ownership**: `student` and `admin` roles; administrator-only account creation (`POST /api/admin/users`) and workspace limit updates (`PATCH /api/admin/workspaces/:workspaceId/limits`); all workspace, pre-flight submission, and deployment endpoints require an authenticated session and enforce tenant/workspace ownership. Anonymous API access returns structured `401` envelopes.
- **Workspace creation**: pre-flight-created workspaces inherit the authenticated user's tenant and owner, receive unique private network identifiers, and store validated default limits.
- **Resource limits**: workspace limit validation is enforced when workspaces are created or updated. A deterministic enforcement plan (`workspace/enforcement.ts`) maps memory, CPU, PIDs, and log rotation to Podman arguments and records ext4 project-quota storage mode. Deployment creation is blocked with `409 STORAGE_QUOTA_EXCEEDED` at or above the workspace storage ceiling while pre-flight rejection continues to block deployment first.
- **Bootstrap**: set `BAHAY_ADMIN_EMAIL`, `BAHAY_ADMIN_PASSWORD`, and optionally `BAHAY_ADMIN_TENANT_NAME` when starting the server to create the initial administrator account; no default credentials are embedded.
- **Private network boundary**: `network/workspace-network.ts` plus the `workspace/podman-runtime.ts` adapter provision one internal bridge network per workspace via rootless Podman, publish no host ports, and attach each container only to its own workspace network (adding `bahay-db` only when a workspace database is provisioned). The `workspace/provisioner.ts` lifecycle applies resource limits at container creation, cleans up partial provisioning on failure, and surfaces cleanup errors alongside the original failure. Host-level packet isolation and cgroup enforcement require rootless Podman on the target host and are **not yet verified** (T061/T086).

## Explicit limitations and non-claims

- The enforcement specs and network plans are now **applied at the rootless Podman runtime boundary** (`workspace/podman-runtime.ts`, `workspace/provisioner.ts`) rather than being control-plane only. Resource limits (`--memory`, `--cpus`, `--pids-limit`, log rotation) are passed to `podman container create`; each workspace gets its own `--internal` bridge network and no host ports are published.
- Real kernel-level enforcement — cgroup memory/CPU/PID limits and cross-tenant packet denial between network namespaces — **depends on rootless Podman being installed and provisioned on the target host** (`nyx@100.84.115.25`, tasks T061/T086). Target-host verification on 2027-01-02 confirmed rootless Podman is still not installed there, and no host packages or firewall/system configuration were modified. It has **not** been verified in this environment. Adapter-command tests prove the configured limits and `--internal`/`--network` arguments reach the runtime; they do **not** prove host-level isolation.
- The React console does not yet include a sign-in screen; it shares the same API and will require an authenticated session or bearer token once login UI work is scheduled.
- Administrator actions are not yet written to an append-only audit log (T064).

## Validation

- `tests/integration/workspace-foundation.test.ts` covers anonymous rejection, login/logout/session handling, role checks, cross-tenant denial for workspace/submission/deployment endpoints, pre-flight rejection blocking, admin limit validation, and storage-ceiling deployment blocking.
- `tests/unit/podman-runtime.test.ts` covers the real Podman command boundary: resource limits, `--internal` network creation, and absence of `--publish`.
- `tests/unit/workspace-runtime.test.ts` covers the provisioner lifecycle: limits passed to the runtime, separate network/container per workspace, invalid-input rejection before any runtime call, explicit failure with partial cleanup, and deprovisioning.
- `tests/integration/test_workspace_isolation.test.ts` covers real Podman provisioning of two workspaces, container config inspection (limits, no port bindings, separate networks), and cross-workspace packet denial. It is gated on rootless Podman and workspace image availability (`BAHAY_WORKSPACE_IMAGE`, default `bahaycloud/workspace:latest`), so it **skips in this environment** (Podman/image not installed); host-level isolation remains unverified.
- `tests/unit/workspace.test.ts` covers enforcement argument generation, storage quota decisions, and invalid-limit rejection.
- `tests/unit/network.test.ts` covers the distinct internal-network plan, no published host ports, and denied cross-workspace reachability at the boundary-model layer.
- Repository checks passing for this slice: `npm run lint`, `npm run typecheck`, `npm test` (77 tests passed across 13 files; 2 Podman integration tests skipped where Podman is unavailable), `npm run build`, and `npm run format:check`.
