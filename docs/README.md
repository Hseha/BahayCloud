# BahayCloud Documentation

Documentation for BahayCloud, a self-hosted, multi-tenant student PaaS engine. See the [main README](../README.md) for the system overview and the [feature specification](../specs/001-bahaycloud-core-architecture/spec.md) for the authoritative behavioral requirements.

## Structure

| Path | Purpose |
|------|---------|
| `architecture/` | System design and architecture docs (including [workspace foundation](architecture/workspace-foundation.md)) |
| `api/` | API reference documentation |
| `deployment/` | Deployment and operations guides |
| `milestones/` | Milestone summaries and delivery records |
| `user-guide/` | End-user documentation |
| [`agent-policy.md`](agent-policy.md) | Mirror of the repository's agent policy (`AGENTS.md`) |

## Related Documents

- [Main README](../README.md)
- [Dependency security maintenance](dependency-security-maintenance.md)
- [Host readiness audit](deployment/host-readiness-audit.md)
- [Milestone 01: Pre-Flight MVP](milestones/milestone-01-preflight-mvp.md)
- [Feature specification](../specs/001-bahaycloud-core-architecture/spec.md)
- [Implementation plan](../specs/001-bahaycloud-core-architecture/plan.md)
- [Core design](../specs/001-bahaycloud-core-architecture/design.md)
- [Data model](../specs/001-bahaycloud-core-architecture/data-model.md)
- [Validation quickstart](../specs/001-bahaycloud-core-architecture/quickstart.md)
- [Agent instructions](../AGENTS.md)

## Contributing

When adding documentation:

1. Use Markdown (`.md`) format.
2. Keep filenames lowercase with hyphens.
3. Cross-reference related docs with relative links.
4. Update this table when adding a new documentation area.
