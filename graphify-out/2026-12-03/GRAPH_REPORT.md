# Graph Report - BahayCloud  (2026-12-02)

## Corpus Check
- Corpus is ~38,679 words - fits in a single context window. You may not need a graph.

## Summary
- 122 nodes · 184 edges · 11 communities
- Extraction: 97% EXTRACTED · 3% INFERRED · 0% AMBIGUOUS · INFERRED: 5 edges (avg confidence: 0.5)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Shell Infrastructure
- BahayCloud Architecture
- Workflow Schema
- Feature Branch Scripts
- Workflow Steps
- Planning and Task Workflows
- Tenant Isolation
- Pre-flight Governance
- Checklist Templates
- Project Constitution
- Feature Specification

## God Nodes (most connected - your core abstractions)
1. `BahayCloud core architecture specification` - 15 edges
2. `create-new-feature.sh script` - 14 edges
3. `steps` - 9 edges
4. `BahayCloud implementation plan` - 9 edges
5. `get_repo_root()` - 8 edges
6. `get_feature_paths()` - 8 edges
7. `setup-tasks.sh script` - 8 edges
8. `check-prerequisites.sh script` - 7 edges
9. `json_escape()` - 7 edges
10. `resolve_template_content()` - 7 edges

## Surprising Connections (you probably didn't know these)
- `Unfilled project constitution template` --references--> `BahayCloud implementation plan`  [EXTRACTED]
  .specify/memory/constitution.md → specs/001-bahaycloud-core-architecture/plan.md
- `/speckit-clarify` --references--> `BahayCloud core architecture specification`  [EXTRACTED]
  .github/skills/speckit-clarify/SKILL.md → specs/001-bahaycloud-core-architecture/spec.md
- `/speckit-analyze` --references--> `BahayCloud implementation plan`  [EXTRACTED]
  .github/skills/speckit-analyze/SKILL.md → specs/001-bahaycloud-core-architecture/plan.md
- `/speckit-analyze` --references--> `BahayCloud core architecture specification`  [EXTRACTED]
  .github/skills/speckit-analyze/SKILL.md → specs/001-bahaycloud-core-architecture/spec.md
- `/speckit-analyze` --references--> `BahayCloud implementation tasks`  [EXTRACTED]
  .github/skills/speckit-analyze/SKILL.md → specs/001-bahaycloud-core-architecture/tasks.md

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **BahayCloud deployment safety and isolation flow** — specs_001_bahaycloud_core_architecture_spec_pre_flight_inspection_gate, specs_001_bahaycloud_core_architecture_data_model_deployment, specs_001_bahaycloud_core_architecture_spec_tenant_workspace_isolation, specs_001_bahaycloud_core_architecture_design_dynamic_application_routing [EXTRACTED 1.00]

## Communities (11 total, 0 thin omitted)

### Community 0 - "Shell Infrastructure"
Cohesion: 0.17
Nodes (21): check-prerequisites.sh script, check_dir(), check_file(), find_specify_root(), format_speckit_command(), get_current_branch(), get_feature_paths(), get_invoke_separator() (+13 more)

### Community 1 - "BahayCloud Architecture"
Cohesion: 0.14
Nodes (22): Cross-artifact consistency analysis, /speckit-analyze, Implementation convergence assessment, /speckit-converge, /speckit-implement, Task-driven implementation, Specification quality checklist, BahayCloud phase 1 data model (+14 more)

### Community 2 - "Workflow Schema"
Cohesion: 0.10
Nodes (20): inputs, integration, spec, default, prompt, type, any, requires (+12 more)

### Community 3 - "Feature Branch Scripts"
Cohesion: 0.41
Nodes (11): branch_byte_count(), clean_branch_name(), contains_non_ascii(), fit_branch_name(), generate_branch_name(), get_highest_from_specs(), is_feature_number_in_range(), create-new-feature.sh script (+3 more)

### Community 4 - "Workflow Steps"
Cohesion: 0.20
Nodes (10): args, steps, command, id, input, integration, message, on_reject (+2 more)

### Community 5 - "Planning and Task Workflows"
Cohesion: 0.22
Nodes (9): Specification clarification workflow, /speckit-clarify, Implementation planning workflow, /speckit-plan, Dependency-ordered task generation, /speckit-tasks, Unfilled project constitution template, Implementation plan template (+1 more)

### Community 6 - "Tenant Isolation"
Cohesion: 0.25
Nodes (8): Deployment, Resource Limit, Tenant Database, Tenant Workspace, Dynamic application routing, Zero-config persistence, Idle workspace lifecycle, Tenant workspace isolation

### Community 7 - "Pre-flight Governance"
Cohesion: 0.50
Nodes (4): Pre-flight Finding, Repository Submission, Open deployment contracts, Pre-flight inspection gate

### Community 8 - "Checklist Templates"
Cohesion: 0.67
Nodes (3): Requirements-quality checklist generation, /speckit-checklist, Requirements-quality checklist template

### Community 9 - "Project Constitution"
Cohesion: 0.67
Nodes (3): Project constitution governance, /speckit-constitution, Project constitution template

### Community 10 - "Feature Specification"
Cohesion: 0.67
Nodes (3): Feature specification workflow, /speckit-specify, Feature specification template

## Knowledge Gaps
- **27 isolated node(s):** `Cross-artifact consistency analysis`, `Requirements-quality checklist generation`, `Specification clarification workflow`, `Project constitution governance`, `Implementation convergence assessment` (+22 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 51 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `BahayCloud core architecture specification` connect `BahayCloud Architecture` to `Planning and Task Workflows`, `Tenant Isolation`, `Pre-flight Governance`?**
  _High betweenness centrality (0.091) - this node is a cross-community bridge._
- **What connects `Cross-artifact consistency analysis`, `Requirements-quality checklist generation`, `Specification clarification workflow` to the rest of the system?**
  _27 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `BahayCloud Architecture` be split into smaller, more focused modules?**
  _Cohesion score 0.13852813852813853 - nodes in this community are weakly interconnected._
- **Why does `Tenant workspace isolation` connect `Tenant Isolation` to `BahayCloud Architecture`?**
  _High betweenness centrality (0.032) - this node is a cross-community bridge._
- **Should `Workflow Schema` be split into smaller, more focused modules?**
  _Cohesion score 0.09523809523809523 - nodes in this community are weakly interconnected._
- **Why does `steps` connect `Workflow Steps` to `Workflow Schema`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._