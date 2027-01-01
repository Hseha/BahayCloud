# Workspace Foundation (Slice Summary)

- **Date**: 2026-01-02
- **Feature**: `001-bahaycloud-core-architecture`
- **Related requirements**: FR-014, FR-015, FR-024, FR-033, FR-038, FR-041, FR-048

## What this does in plain language

- **Login and permissions:** users sign in with a local account and get a server-side session. Accounts have a `student` or `admin` role. Every workspace belongs to a tenant and an owner, and workspace, submission, and deployment API calls are limited to the signed-in user's own tenant and workspaces. Anonymous API calls are rejected.
- **Resource limits:** workspace memory, CPU, process, log, and storage limits are checked before being saved. The platform produces concrete Podman/runtime instructions for memory, CPU, PIDs, and log rotation, and blocks new deployments once workspace storage reaches its ceiling. Pre-flight rejection still blocks deployment first.
- **Private workspace networks:** each workspace gets a model for its own internal network with no published host ports, and the model denies direct reachability between different workspaces.
- **Safety and review:** administrator-only actions are separated from student actions, and tests cover login/logout, role denial, cross-tenant denial, pre-flight blocking, limit validation, storage blocking, and the network boundary model.

## Implemented in this slice

- **API authentication and sessions**: local accounts, scrypt password hashes, opaque server-side sessions stored as SHA-256 token hashes, login/logout/me endpoints, and `HttpOnly`/`SameSite=Lax` session cookies (marked `Secure` over HTTPS or in production). The password-hashing target in the plan remains Argon2 for the full identity milestone.
- **Roles and tenant ownership**: `student` and `admin` roles; administrator-only account creation (`POST /api/admin/users`) and workspace limit updates (`PATCH /api/admin/workspaces/:workspaceId/limits`); all workspace, pre-flight submission, and deployment endpoints require an authenticated session and enforce tenant/workspace ownership. Anonymous API access returns structured `401` envelopes.
- **Workspace creation**: pre-flight-created workspaces inherit the authenticated user's tenant and owner, receive unique private network identifiers, and store validated default limits.
- **Resource limits**: workspace limit validation is enforced when workspaces are created or updated. A deterministic enforcement plan (`workspace/enforcement.ts`) maps memory, CPU, PIDs, and log rotation to Podman arguments and records ext4 project-quota storage mode. Deployment creation is blocked with `409 STORAGE_QUOTA_EXCEEDED` at or above the workspace storage ceiling while pre-flight rejection continues to block deployment first.
- **Bootstrap**: set `BAHAY_ADMIN_EMAIL`, `BAHAY_ADMIN_PASSWORD`, and optionally `BAHAY_ADMIN_TENANT_NAME` when starting the server to create the initial administrator account; no default credentials are embedded.
- **Private network boundary model**: `network/workspace-network.ts` defines one internal bridge network per workspace, no published host ports, loopback-only routing expectations, and a policy check denying direct reachability between different workspaces.

## Explicit limitations and non-claims

- The enforcement specs and network plans are **model/control-plane boundaries only**. Podman/cgroup runtime application, real network namespace isolation, ext4 project quotas, and cross-tenant packet-level denial require the host provisioning and runtime tasks (T061, T072, T074, T086, T089) and the target host `nyx@100.84.115.25`. They have not been applied or verified in this environment, and no model-level check is represented as real runtime network isolation.
- The React console does not yet include a sign-in screen; it shares the same API and will require an authenticated session or bearer token once login UI work is scheduled.
- Administrator actions are not yet written to an append-only audit log (T064).

## Validation

- `tests/integration/workspace-foundation.test.ts` covers anonymous rejection, login/logout/session handling, role checks, cross-tenant denial for workspace/submission/deployment endpoints, pre-flight rejection blocking, admin limit validation, and storage-ceiling deployment blocking.
- `tests/unit/workspace.test.ts` covers enforcement argument generation, storage quota decisions, and invalid-limit rejection.
- `tests/unit/network.test.ts` covers the distinct internal-network plan, no published host ports, and denied cross-workspace reachability at the boundary-model layer.
- Repository checks passing for this slice: `npm run lint`, `npm run typecheck`, `npm test` (58 tests across 10 files), `npm run build`, and `npm run format:check`.
