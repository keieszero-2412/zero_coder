# ZeroCoder Agent Execution Contract

**Status:** Canonical project contract for the controlled audit and activation program
**Created:** 2026-11-20
**Scope:** Session 1 through Session 5 in `MASTER-EXECUTION-PLAN.md`

## 1. Authority and session rule

This file is the single canonical governance contract for the current program. It
does not replace the specialized PDF architecture contract or the historical phase
ledger; it governs how those sources are used. Before every new session and before
every task, the agent MUST read this contract, identify the active task, inspect Git
status/HEAD, and review the latest relevant decisions. This remains mandatory even
if the contract was read in an earlier session.

The user's current program order is authoritative over older task prompts when they
conflict: Session 1 is discovery/contract/master-plan only; Session 2 is Task 1
Authentication; Session 3 is Task 2 Database PDF Editor; Session 4 is cleanup; and
Session 5 is final recursive audit. The repository's legacy Phase 0B gate remains
mandatory before Task 1. No later task may start before the current task has a
separate evidence-based report.

## 2. Non-negotiable architecture and safety

- Firebase Authentication + Spark + Cloud Firestore are used for identity and
  structured metadata. Cloudflare R2, through the existing Worker, stores persistent
  image and PDF binaries. Firebase Cloud Storage, Blaze, Base64/binary Firestore
  fields, and additional databases are prohibited.
- Only Sole Admin UID `y2umaD5NGygETtZEnuuUzus6j4i2` is trusted as administrator.
  Client-editable roles, access codes, and `users.colorCode` never grant trusted
  authorization. Red means No Grant. Bypass can grant Gray only and cannot override
  revoked/Red access.
- Normal login is Email/Password. OTP is only for Forgot Password. After login,
  authorization is resolved again by UID; the frontend never becomes the authority.
- Local → Staging → Production is the only rollout order. This program does not
  deploy, push, merge, or modify Production without explicit owner approval.
  Local/bootstrap scripts MUST fail closed and refuse startup if environment
  variables point to non-emulator/live services or production credentials, and
  agents MUST NEVER print `.local/seed-credentials.json` contents, Admin/ID
  tokens, secrets, or raw sensitive `git diff` hunks in logs, ledger, or reports.
- **Managed Process Teardown:** Process termination is restricted strictly to
  PIDs and ports spawned by the active task. Image-wide process kills (such as
  terminating all `node.exe` or `workerd.exe` processes) are forbidden. Pre-existing
  user servers MUST be preserved, and managed port lists MUST be reconciled
  dynamically against `firebase.json` and active runtime configs before teardown.
- **Dynamic Source Corpus Count:** For any configured read-only source directory,
  scripts and verification steps MUST dynamically count and verify source files at
  runtime rather than hardcoding static counts in this Contract (observed counts
  belong in execution reports and the phase ledger only), keeping source directories
  strictly read-only.
- Existing user changes, untracked files, legacy data, six themes, Programming
  Lectures, Notes, and the Pyodide Worker are preserved unless a scoped impact
  analysis proves a necessary shared-module change.

## 3. Task Execution Protocol

Every task follows this order and records evidence for each stage:

1. **Discover:** define the request, active phase, environment, prior decisions,
   and current Git state.
2. **Audit:** inspect the complete implementation path, callers, tests, config,
   and related security/data flows, not just the named file.
3. **Research:** consult official documentation, applicable skills, existing
   architecture decisions, and current environment facts where needed.
4. **Plan:** define dependencies, phases, acceptance criteria, risks, and rollback.
5. **Scope:** name exact files, modules, resources, and explicitly excluded areas.
6. **Implement:** make the smallest complete, reviewable change in the approved
   scope; do not mix phases.
7. **Verify:** run relevant unit, integration, E2E, regression, build, lint, and
   security checks. Label local, mock, emulator, staging, and production evidence,
   explicitly expand file paths when PowerShell fails to expand globs for
   `node --test`, report non-duplicated unique test counts per command without
   summing overlapping suites, capture before-fix reproduction evidence for bug
   fixes, and disclose `NOT VERIFIED` boundaries for emulator, headless browser,
   or physical IME limitations.
8. **Recursive Audit:** inspect the whole change for direct defects, coupled
   regressions, security issues, and stale assumptions; fix at the correct layer and
   repeat verification.
9. **Report:** conclude only `PASS`, `FAIL`, or `BLOCKED`, with evidence, Git state,
   and remaining work. A build-only result is never functional PASS.

## 4. Mandatory planning prompt

Before implementation, fill this prompt for the active task:

```text
Task:
Problem statement and expected outcomes:
Existing behavior and target behavior:
Architecture/dependency analysis (including GitNexus flows and upstream impact):
Root-cause hypotheses and the evidence that will prove or reject each one:
File/module/resource impact map (callers, tests, config, routes, dynamic loading):
Security, data-integrity, authorization, privacy, and backward-compatibility risks:
UI/UX, accessibility, responsive, and six-theme impact (if applicable):
Implementation phases and dependency order:
Test matrix and regression strategy:
Quantified acceptance criteria:
Rollback/recovery strategy:
Risks, blockers, and decisions requiring owner approval:
Explicit exclusions and unchanged behavior:
```

The plan must identify the exact Worker environment and endpoint when network
behavior is involved. Unknown GitNexus results are unresolved until confirmed by
source search and direct caller tracing.

## 5. Mandatory implementation prompt

```text
Implement only the approved plan and exact scope above, in dependency order.
Preserve unrelated working-tree changes and do not silently broaden scope.
Fix the root cause in the correct shared layer; do not patch only a message or
weaken an assertion. Do not modify tests to hide a defect, lower thresholds,
skip regression, weaken lint or check-config rules, or add unauthorized
dependencies. Preserve authorization, data integrity, legacy compatibility,
accessibility, responsive behavior, and the existing six-theme design. After each
small unit of change, run its focused checks and record actual output. Stop and
report a blocker when required authority, environment, or evidence is missing.
```

## 6. Mandatory recursive-audit prompt

```text
Audit every changed file and every direct/indirect consumer of the change.
Find direct defects, coupled failures, race conditions, security regressions,
stale async state, environment/config mismatches, data-integrity gaps, and UI or
accessibility regressions. Reproduce each finding, establish its root cause, fix
the correct architectural layer without expanding scope, and rerun focused tests,
full relevant regression, build, lint, emulator/security checks, and browser E2E
where applicable. Repeat within the active iteration cap (as specified by the
task prompt; default `3` iterations per phase if unspecified, with no extra
iteration beyond the cap) until all acceptance criteria are PASS or a concrete
external blocker is documented under `A7`. Never convert NOT VERIFIED or BLOCKED
into PASS.
```

## 7. Git and project-organization rules

- Git history and the current working tree are the checkpoint. Inspect status and
  HEAD before edits using only the read-only allowlist (`status`, `diff`, `log`,
  `rev-parse`, `check-ignore`). Forbid `commit`, `push`, `merge`, `rebase`,
  `reset`, `stash`, `clean`, `restore`, `add`, broad `checkout --`, or
  discarding/reformatting unrelated work unless separately authorized by explicit
  owner approval.
- Before deleting or moving anything, search imports, references, routes, tests,
  dynamic loading, scripts, and GitNexus impact. Prefer controlled moves that retain
  history. UNKNOWN or stale graph results require source confirmation.
- Do not create backup/archive/old/final-final folders, duplicate source, duplicate
  contracts, or compatibility layers without a documented technical reason.
  Preserve architecture decisions, migration evidence, legacy data, and required
  historical reports.
- Run `detect-changes --scope all` before any owner-approved checkpoint. Partial or
  truncated output is not an all-clear. High/Critical impact must be reported and
  reviewed before editing.

## 8. Skills policy

- **GitNexus:** bind `zero_coder` to `D:\PROJECT\ZEROCODER`; use graph-first
  architecture exploration, execution-flow queries, upstream impact before edits,
  and change detection before checkpoints. The installed CLI fallback is allowed
  when MCP is unavailable; state freshness and limitations.
- **Superpowers:** use brainstorming when design is unsettled, systematic debugging
  for failures, TDD for behavior changes, writing/executing plans for multi-step
  implementation, and verification-before-completion before PASS claims.
- **Ponytail:** choose the smallest complete fix, preserve trust-boundary validation,
  error handling, security, accessibility, tests, and explicitly state skipped work.
- **Impeccable:** use only for Task 2 UI/UX, accessibility, responsive, theme, and
  visual refinement; preserve Vanilla CSS, six themes, Midnight default, and
  Emerald-Teal `#14b8a6`.

The agent selects the smallest relevant set using lean skill loading: read full
`SKILL.md` only for skills actively used in the task, and list unused skills from
`.agents/skills/INDEX.md` with brief `NOT APPLICABLE` reasons in the report. Skill
instructions do not override explicit user requirements, project rules, or safety
boundaries.

## 9. Reporting contract

Each task and phase report MUST include:

- scope, plan, dependencies, and acceptance criteria;
- verified root cause, or the hypotheses still unresolved;
- files changed/deleted/moved and why;
- skills actually read and used;
- commands/tests and their real results, with environment labels;
- security, authorization, architecture, data-integrity, and compatibility impact;
- Git branch, HEAD, status, and unrelated changes preserved;
- `PASS`, `FAIL`, or `BLOCKED` with evidence;
- remaining work, blockers, and owner decisions required.

## 10. Current program gates

Session 1 must finish with this contract, a master plan, mandatory AGENTS.md
reference, an initial audit report/checkpoint, and no product-code implementation.
Phase 0B configuration cleanup is a separate gate before Task 1. Task 1 must pass
the full authentication acceptance matrix before Task 2 begins. Task 2 must pass
functional Admin/User PDF E2E and security/data-integrity checks before cleanup.
Cleanup requires an inventory and impact evidence before any deletion/move. Final
acceptance requires recursive audit, local/emulator/Worker/browser/build/lint and
security evidence; unavailable live evidence remains NOT VERIFIED or BLOCKED.

Independent phases are tracked and graded separately under the active iteration
cap (specified by the task prompt; default `3` iterations per phase if unspecified,
with no extra iteration beyond the cap). Deferring lower-priority work under a
Cut Line rule MUST NEVER leave broken or unfinished UI visible, and under the
Scoped Approval Gate any required out-of-scope fix stops only that item as
`BLOCKED` while independent in-scope items continue.

## 11. Permanent File & Artifact Management Policy and Reporting Taxonomy

- **A1 (Reuse First):** Inspect existing repository files before creating any new
  file; prefer extending existing modules, tests, scripts, and docs.
- **A2 (Strict Creation Scope):** Create only files strictly necessary for the
  approved scope in established repository directories; no redundant docs,
  duplicate reports, backups, speculative abstractions, or disposable scripts.
- **A3 (Baseline-vs-Task Delta Discipline):** Before editing, record baseline
  `git status --porcelain`, baseline `git diff` of tracked dirty files, and
  SHA-256 hashes of relevant pre-existing untracked files. Strictly separate
  task-owned changes from pre-existing changes (including when modifying an
  already-dirty tracked file). Never revert, overwrite, or delete pre-existing
  changes merely to appear clean. Operational snapshots/baselines MUST live
  outside the repository (`%TEMP%\...`) or inside a `git check-ignore`-verified
  ignored local path, creating zero untracked repo deltas, and raw sensitive
  `git diff` hunks, `.local/seed-credentials.json` contents, or tokens MUST NEVER
  be printed in logs, ledger, or reports.
- **A4 (Safe Ownership & Reference Pre-check):** Before removing or relocating
  any file, determine its provenance/ownership and inspect imports, references,
  package scripts, dynamic paths, runtime usage, tests, dependencies,
  GitNexus impact, and Git history. Zero search results or zero GitNexus impact
  alone is NOT sufficient proof a file is unused. If ownership is unknown or gate
  approval is insufficient, retain the file untouched and mark it `BLOCKED`.
- **A5 (Task-Local Cleanup Scope & Deletion Safety Guard):** At task completion,
  remove unnecessary temporary/intermediate artifacts created strictly by the task
  (including operational snapshots only after Final Regression AND integrity
  checks PASS) ONLY where permitted by the cleanup rules of the active gate
  defined in `docs/agents/MASTER-EXECUTION-PLAN.md` (G5 repository-wide cleanup
  remains strictly prohibited without explicit owner batch approval). Before
  deleting any persisted state or task-owned artifact inside the repository,
  resolve the target path under the repo root and verify `git check-ignore`;
  NEVER delete `.local/seed-credentials.json` or execute recursive deletion on
  unvalidated variables.
- **A6 (Preservation Guarantee):** Preserve all pre-existing dirty/untracked user
  files recorded in the Step 0 baseline, source data, the 6 offline test core
  files in `scratch/`, and pending-approval files
  (`scratch/upload_quizzes_to_firestore.mjs`, `add-admin.mjs`).
- **A7 (Final Git Accounting & Reporting Status Taxonomy):** Report final
  baseline-vs-final delta (created, modified — separating task-owned hunks from
  pre-existing hunks — retained, removed + reasons) and strictly use these
  status definitions:
  - `PASS`: Executed and all required assertions/thresholds proven.
  - `FAIL`: Executed and one or more required assertions/thresholds failed.
  - `BLOCKED`: Cannot proceed due to missing prerequisite, approval gate, unknown
    ownership, or unresolved upstream defect.
  - `NOT RUN`: Not attempted.
  - `NOT VERIFIED`: Attempted, but environment/tooling limitations prevented
    proving the criterion (must state exact technical blocker).
  - `CONTENT PENDING`: Functional scope separated from unprovided domain content;
    never counted as `PASS` for content completion.

