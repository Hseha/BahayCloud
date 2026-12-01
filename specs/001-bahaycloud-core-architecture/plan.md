# Implementation Plan: BahayCloud Core Architecture

**Branch**: `001-bahaycloud-core-architecture` | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-bahaycloud-core-architecture/spec.md`

## Summary

BahayCloud will provide a self-hosted, multi-tenant PaaS control plane that prevents unsafe deployment before build or provisioning, isolates tenant runtime and network boundaries, serializes heavy work for constrained hardware, separates sensitive tenant data from administration, provisions isolated persistence, and enforces storage governance. Implementation technology is intentionally unspecified; the plan defines behavioral contracts and observable validation outcomes.

## Technical Context

**Language/Version**: Implementation language and runtime are intentionally unspecified.

**Primary Dependencies**: An isolation mechanism, private workspace networking, dynamic reverse routing, static repository inspection, persistent storage accounting, and serialized task execution.

**Storage**: Per-workspace persistent application data and databases, platform metadata, operational telemetry, and 20 GB quota accounting.

**Testing**: Contract, integration, isolation, privacy, pre-flight, quota, queue serialization, and low-spec host validation.

**Target Platform**: Headless Linux server with 2 CPU cores and approximately 3.7 GB RAM.

**Project Type**: Self-hosted multi-tenant PaaS control plane with student and administrator interfaces.

**Performance Goals**:
- Administrative health checks remain responsive while heavy tasks run.
- Pre-flight scans and builds never overlap.
- Authorized public access resolves to the correct tenant application dynamically.

**Constraints**:
- Default 512 MB RAM, 0.5 CPU cores, 100 PIDs, 10 MB x 2 log rotation, and 20 GB storage per workspace.
- Administrator may tune resource limits within aggregate host capacity.
- Direct cross-tenant network visibility is denied.
- Generated database credentials and tenant records are not exposed by platform interfaces.

**Scale/Scope**: Single home-server host and multiple independent academic tenant workspaces.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

The repository constitution contains unresolved template placeholders and defines no enforceable project rules. This plan applies the feature specification as its gate:

- PASS: language and framework neutrality
- PASS: pre-flight before build or provisioning
- PASS: tenant runtime, network, storage, and privacy isolation
- PASS: serialized heavy-task execution
- PASS: 20 GB quota and demonstration-only monetization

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

## Vercel-Inspired UI and UX Design

The interface should follow a clean, information-dense PaaS dashboard pattern inspired by modern deployment platforms, while remaining language- and framework-neutral.

### Workspace Dashboard

- Present workspaces and deployments as a responsive list or card grid.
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
- The interface may use any implementation technology, but must not introduce a runtime dependency or rendering model that would endanger host memory or CPU stability.

## Complexity Tracking

No constitution violations are applicable because the constitution is unresolved template content. No justified complexity exceptions are required.
