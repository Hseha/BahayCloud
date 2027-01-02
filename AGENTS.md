## Mandatory Policy Reading

Every AI agent and contributor **MUST** read `AGENTS.md` (and `docs/agent-policy.md` if referenced) in full before planning, running commands, or modifying any code, docs, or configuration files.

## Task-Dependent Skill Usage (Token-Saving Policy)

- **Use skills strictly depending on the task:** Only load a skill when the task genuinely requires that domain workflow. Skip skills for trivial edits, single-line fixes, routine Git commands, or simple Q&A to save tokens.
- **Load only what matches the task (1–2 skills max; if a global skill isn't installed on a teammate's machine, continue using `AGENTS.md` and `specs/` rules):**
  - **Spec-driven planning, tasks, or feature implementation:** `.github/skills/speckit-*`
  - **Architecture mapping or broad codebase exploration:** `graphify`
  - **Security, isolation, auth, secrets, or pre-flight gate work:** `security-audit`
  - **Frontend React/Vite UI, forms, or accessibility work:** `modern-web-guidance` / `web-design-guidelines`
  - **End-to-end UI/browser testing:** `webapp-testing`

## Git Workflow & History Hygiene

This policy is mandatory for all AI agents and contributors before and after editing any code, docs, or configuration files.

### Pre-Edit Safety & Sync

- Always run `git status` and `git branch -vv` first to inspect for untracked files, uncommitted changes, or stale branches.
- If any untracked or uncommitted work exists, stop immediately, list the files, and ask the user how to proceed before modifying anything. Never stash, overwrite, or delete local work without explicit approval.
- Sync `main` before branching:

```sh
git checkout main
git fetch --prune origin
git pull --ff-only origin main
```

### Feature Branch Isolation

- Never commit directly to `main`.
- Create a dedicated feature branch from updated `main` using `feat/...`, `fix/...`, or `docs/...` naming (for example `feat/<task-id>-<short-name>`) before editing any files.

### Clean Commit History (Squash Workflow)

- Squash messy work-in-progress or fixup commits on the feature branch into a single, descriptive Conventional Commit (`feat:`, `fix:`, `docs:`, `chore:`) before merging, or merge via GitHub **Squash and merge**.
- Never force-push or rewrite history on `main`.

### Post-Merge Cleanup

After a PR is merged:

```sh
git checkout main
git fetch --prune origin && git pull --ff-only origin main
git branch -d <branch>
```

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for architecture mapping or broad codebase exploration, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output. Skip graphify for trivial edits, routine Git commands, or simple Q&A per **Task-Dependent Skill Usage**.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.

## Multi-Agent Jurisdiction & Concurrency Policy

To prevent code conflicts, duplicate file rewrites, and race conditions across autonomous tools (Cline, OpenCode, GitHub Copilot, and Junie CLI), all development must strictly adhere to the following domain boundaries and execution protocol.

### Primary Jurisdictions

| Agent | Primary Domain |
|-------|---------------|
| **1. Cline** | Backend/Infrastructure — Rootless Podman containers, MariaDB/SQLite databases, Tailscale networking, Caddy routing, workspace isolation, resource limits, deployment lifecycle, pre-flight gate, global Git/repo cleanup, core project configuration |
| **2. OpenCode** | Frontend/UI — Admin dashboard UI, workspace cards, deployment status views, route management interfaces, React admin components, screen routing, state providers |
| **3. GitHub Copilot** | Inline acceleration only — Real-time editor assistance, boilerplate code, method completions, docstrings |
| **4. Junie CLI** | System Documentation — API references, architecture decision records, deployment guides, user guides, cross-reference documentation |


### Universal File Access

**All agents can touch all files if you directly task them.** However, if a task falls outside an agent's primary domain, the agent **must ask you to confirm** before proceeding. This applies to every agent — Cline, OpenCode, GitHub Copilot, and Junie CLI all have the ability to work on any file when you explicitly assign them the task, but they must seek your confirmation first when crossing out of their main domain.

### Post-Task Graphify Update

Once an agent is done with their task, they **must run `graphify update .`** to keep the knowledge graph current before considering the task complete.

### Pre-Work Uncommitted Work Inspection

See **Git Workflow & History Hygiene** above. Before starting any work, run `git status` and `git branch -vv`; if any untracked or uncommitted work exists, stop immediately, list the files, and ask the user how to proceed. Never auto-commit, stash, overwrite, or delete uncommitted work without explicit approval. Only proceed on a feature branch created from updated `main`.

### Documentation Handoff

After Cline, OpenCode, or GitHub Copilot implements any feature or fix, they **must hand off to Junie CLI for system documentation**. Each handoff must include:
- Summary of what was implemented
- List of files modified
- Related functional requirement (FR-XXX) or user story (US-X)
- Any cross-domain changes made
- Whether tests were added or updated


### Execution Protocol for Concurrency

**Never edit overlapping files concurrently.** If a file is currently modified or staged by one agent, other agents must leave it untouched. Only one agent may hold an edit to a given file at a time. Check `git status` (and `git branch --show-current`) before touching any file, then wait for the current holder to commit before starting.

**Always run a pre-check (`git status`)** before initiating major file modifications or automated cleanup loops — this applies doubly when an agent is about to cross into another's primary domain or work outside their own domain.

**Check first, then report back before proceeding.** Before starting any task, an agent must first investigate the current state (relevant files, existing git status, whether related work is already in progress or partially built elsewhere) and report findings back before making changes. This is a report-then-proceed step, not a silent green light. If the check surfaces something ambiguous (unclear ownership, conflicting in-progress work, a missing dependency), the agent should stop and flag it rather than guessing and continuing.

**Cross-domain changes must be minimal and clearly reported.** When any agent works outside their primary domain, the change should be the smallest set of edits needed to complete the task, and must be explicitly called out in the agent's report rather than folded in silently — so cross-domain work is always visible and reviewable.

**If a concurrent refactor is detected,** halt autonomous deletions, inspect the newly modified live code, and reconcile the Git index rather than overwriting active work.

**Always work on a feature branch, never on `main`.** Create the branch from updated `main` before making changes, and merge via PR using Squash and merge. See **Git Workflow & History Hygiene** above.

## In-Flight Work (do not overlap)

Work listed here is actively being edited by another agent. Do not touch the listed files until it is committed and pushed; check `git status` and `git branch --show-current` first, and confirm the working tree is clean for those paths before starting.

None currently.

## Pending Handoffs

Read the relevant handoff fully before starting. Do not redo completed work or re-derive verified findings.

### Dependency security remediation (`fix/dependency-security-advisories`)

- **Summary**: Remediated dependency security advisories by upgrading `@fastify/static` to `^11.0.0`, `zod` to `^4.6.7`, `vite` to `^6.4.6`, and `vitest` to `^4.1.12`, then refreshing the lockfile. No application source files were changed. Two moderate `glob` advisories remain accepted (`#25`/`#26`); no overrides were added.
- **Files modified**: `package.json`, `package-lock.json`.
- **Related functional requirement or user story**: None — dependency security maintenance.
- **Cross-domain changes**: Root dependency configuration (`package.json`, `package-lock.json`) was changed under explicit user request; no frontend/UI or backend source changes were made.
- **Tests added or updated**: None added or updated. Existing validation passed: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test` (12 files passed / 1 skipped; 77 tests passed / 2 skipped), and `npm run build`.
- **Commit**: `46e0ad8` — `fix(deps): remediate dependency security advisories`.

### Documentation Handoff Queue

Features or fixes awaiting documentation by Junie CLI. Junie CLI should check this list before starting documentation work.

- `fix/dependency-security-advisories` — document the dependency security upgrades, validation results, and the two accepted moderate `glob` advisories if release/security documentation needs updating; see the handoff above.
