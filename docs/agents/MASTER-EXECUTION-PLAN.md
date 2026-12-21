# ZeroCoder Controlled Audit and Activation Master Plan

**Plan status:** Session 1 discovery plan — no product implementation authorized
**Date:** 2026-11-20
**Repository:** `D:\PROJECT\ZEROCODER`
**Research:** `D:\PROJECT\ZEROCODER-RESEARCH`
**Canonical contract:** `docs/agents/AGENT-EXECUTION-CONTRACT.md`

## Outcome and boundaries

The program will establish one governed execution contract, repair the verified
Authentication/Access Code defect, activate the existing Database PDF Editor for
Admin and User workflows, clean the project only after both tasks pass, and finish
with a recursive regression audit. No Production writes, deployment, push, merge,
new billing model, new database, Firebase Storage, or silent fallback to Production
is in scope.

The current working tree is already dirty on `feature/database-activation`. Those
changes predate this Session 1 work and remain protected. Session 1 creates only
governance documentation and the mandatory contract reference; it does not alter
application code, tests, configuration, data, or infrastructure.

## Baseline findings from initial audit

- The working tree contains 18 modified/untracked application, Worker, rules,
  config, and test areas. This is not a clean baseline and must be separated from
  later task diffs.
- The pre-auth client calls the configured Worker endpoint
  `/v1/auth/email-status` with normalized `email`, Firebase `projectId`, and an
  optional Turnstile token. The Worker validates JSON/email/project, rate limits,
  verifies Turnstile, resolves Firestore/Auth state, and returns
  `accessCode`, `allowedToContinue`, `registrationEligible`, and
  `verificationStatus`.
- Current client source maps any non-2xx response to `VERIFICATION_UNAVAILABLE`
  and the UI can show `Access Code: Unverified`; the reported HTTP 400 therefore
  still requires an environment/request/Worker reproduction before a root cause
  can be claimed. The status mapping must be tested for 400/403/503 separately.
- Database PDF code is present in the current checkout: Worker PDF routes and
  metadata, `pdfService`, Admin PDF UI, Database lecture helpers, PDF Workspace,
  Firestore `database_lectures` rules, and focused PDF tests. Presence is not proof
  of a complete, live, accepted workflow.
- Existing research contract v4.0 and reports identify staging/admin-account and
  20 MiB telemetry blockers. These remain evidence to reconcile with the current
  checkout, not authorization to change infrastructure.
- GitNexus is bound to `zero_coder` at this checkout, but the index reported 26
  commits behind HEAD. `detect-changes --scope all` reported 18 files, 43 symbols,
  22 affected processes, and Critical risk. Until refreshed and source-confirmed,
  graph results are treated as incomplete.

## Sequential execution plan

### Session 1 — Phase 0: Initial audit, contract, and plan

**Deliverables:** canonical Agent Contract, this master plan, AGENTS.md reference,
initial audit checkpoint in the phase ledger, and a Session 1 report.

**Acceptance:** all relevant contracts/research/reports are inventoried; Git
status/HEAD is recorded; current auth/PDF flows and blockers are identified;
product code is unchanged by this session; no unsupported PASS claims are made.

### Phase 0B — Configuration cleanup gate

Reconcile only governance/configuration duplication already identified by the
repository's Phase 0B report. Inventory first, run GitNexus impact and reference
checks, preserve compatibility wrappers and historical evidence, then verify with
`node tools/agents/check-config.mjs`. This gate must be reported separately and
must not delete application or research evidence merely for tidiness.

### Phase 0C — Environment Guard (Gate G1)

**Scope:** Fail-closed environment guard ensuring Local/Dev/Build never target
Production accidentally (`src/config/envGuard.js`, `src/config/firebase.js`,
`src/components/EnvironmentBanner.jsx`, `src/utils/imageService.js`,
`src/utils/pdfService.js`, `src/context/AuthContext.jsx`, `vite.config.js`,
`package.json`, `.env.staging.local.example`, `tests/regression/env-guard.test.mjs`).

**Acceptance:** Explicit `VITE_APP_ENV ∈ {local-emulator, staging, production}`
with no default; guard throws before `initializeApp`; strict allowlist matrix for
`projectId`, hostname (Production blocked on all loopback/spoofed variants and
when `DEV=true`), and Worker URL (anti-bypass: userinfo, weird schemes/ports,
trailing dots, malformed URLs, case tricks, invalid `demo-*` names); `npm run dev`
cannot reach Production and `.env` cannot dictate local Worker URL; `dev:staging`
uses gitignored `.env.staging.local`; `vite build` fails if
`VITE_USE_FIREBASE_EMULATOR` is defined or `VITE_APP_ENV !== 'production'` or
allowlist mismatches; minimal accessible Vanilla CSS banner for non-production;
`zerocoder-8cb6b` and Production Worker URL appear in a single `src/` config
module; mutation check, full suites, lint (`0 errors`, no warning increase),
and offline Playwright E2E (network policy A/B/C with B = 0) all PASS.

### Session 2 — Task 1: Authentication / Access Code

**Scope:** end-to-end Email input → Auth UI → AuthContext → environment-selected
pre-auth Worker → Turnstile → Firebase Auth/Firestore resolution → response schema
→ UI state. Reproduce the 400 with browser/network evidence in Local first; compare
Local/Staging configuration without Production fallback.

**Plan:** audit endpoint selection and payload; validate Worker route and CORS;
trace Turnstile and replay/rate limits; verify Firebase project and Firestore
lookup; reconcile access-code semantics; test stale async/email switching and account
reload; fix the root cause at the correct layer; run focused tests, Emulator rules,
local Worker tests, build/lint, and browser E2E.

**Gate:** Blue/Green/Gray/Red, unavailable Worker, 400/403/503, recovery, email
switch race, reload/account switch, and exact Worker URL acceptance all pass. Any
missing real browser or environment evidence is BLOCKED/NOT VERIFIED, not PASS.

### Session 3 — Task 2: Database PDF Editor activation

**Scope:** reuse the existing PDF Workspace and current Worker/R2/Firestore
architecture. Complete Admin upload/replace/publish/unpublish/delete/reconcile and
User published-lecture open, annotate, save/reopen, isolate, and flattened-export
flows. Native PDF text editing is not claimed when the implementation is overlay
annotation plus flattened export.

**Plan:** audit current PDF contracts and source against actual routes and metadata;
verify Worker and Rules enforcement; finish Admin and User states and persistence;
use Impeccable for scoped UI/accessibility/responsive audit; run local Worker,
Firestore Emulator, focused tests, browser E2E, build/lint, and regression against
Programming Lectures.

**Gate:** real local/E2E evidence for valid/invalid/oversized/interrupted/retry/
concurrent/hash-mismatch cases; published-only User access; independent User A/B
workspaces; save/reopen/export; no leaked R2 keys or binaries in Firestore; no
Programming regression. Staging/Production evidence remains separately labelled.

### Session 4 — Project cleanup and reorganization

Only after Task 1 and Task 2 acceptance, inventory dead/duplicate/obsolete code,
styles, dependencies, scripts, tests, docs, imports, and configuration. Classify
KEEP/REFACTOR/MERGE/MOVE/DELETE, prove impact and references, change one independent
group at a time, and run regression after each group. Do not create archive copies.

### Session 5 — Final recursive audit and acceptance

Run the complete relevant unit/integration/E2E, Emulator Rules, local Worker,
browser, production build, lint/static, security, GitNexus, and Impeccable checks;
search stale references/placeholders; inspect the complete diff and working tree;
report exact counts, environments, blockers, security findings, and remaining work.

## Rollback and checkpoint policy

Each session is independently reportable and changes only its approved scope.
Rollback uses Git history or a targeted revert of the session's own files after
reference checks; never reset or discard the pre-existing working tree. Cloud and
Production changes are not rolled back by the agent because they are not authorized
in this program.

## Owner approval gates

Owner approval is required before any source change in Task 1/2, any infrastructure
or staging write, dependency addition, data migration/deletion, deployment,
Production operation, commit, push, merge, or acceptance of a previously blocked
external verification. The next session cannot be inferred from a build result.


## 22/12/2026 01:47 VN — Đồng bộ tiến độ Database & Programming

Owner duyệt riêng Đ1–Đ5 local sau chương trình tháng 11. Giữ nguyên các ranh giới của chương trình cũ. Không đổi ID, cách chấm, practice, ngưỡng trợ giúp, quyền truy cập, dữ liệu cũ, Worker hay khởi tạo Firebase.

1. Đ1 xây lớp cache + hàng đợi IndexedDB theo project/UID, giao dịch Firestore và rules. Dùng getFirestore hiện tại. Cache mặc định trong RAM mất khi reload và không xếp hàng giao dịch đọc trước khi ghi. Hàng đợi riêng lưu thao tác trước khi gửi, chỉ xác nhận đúng phiên bản, thử lại khi online/mở lại. Đọc khi mở và quay lại tab, giới hạn theo tài nguyên đang dùng để tránh listener kéo dài. Các listener cũ ngoài tiến độ giữ nguyên.
2. Đ2 Database Mid-term và Final. database_progress/{uid} và programming_progress/{uid} chứa cells theo khóa loại + ID, từng solved, flag, failed lưu giá trị tuyệt đối, thời điểm thao tác và ID phân xử hòa. Transaction so sánh thời điểm thao tác từ đồng hồ thiết bị, chỉ merge trường đổi. Không dùng thời điểm nhận, cộng hay lấy max số sai. Reset lưu mốc từng câu, bỏ đáp án cũ, giữ solved như giao diện cũ và chặn thao tác cũ. Migrate local theo UID chỉ điền chỗ thiếu với phiên bản thấp nhất, chạy lại an toàn.
3. Đ3 SQL Playground lưu editor theo DB và từng saved query riêng dưới playground, giữ history local. Draft SQL, đáp án Mid-term ở drafts, chỉ đọc khi mở. Gõ chờ 2 giây, chuyển câu đẩy ngay. So phiên bản gốc khi ghi, giữ bản khác trong IndexedDB trên máy phát hiện xung đột, cho tải qua chỉ báo EN/VI. Không lưu bytes SQLite, kết quả hay ảnh.
4. Đ4 Programming giữ user_progress và code_drafts, thêm cache và metadata, không tự gán localStorage flag chung cho UID. Sole Admin chỉ đọc hai tổng hợp mới bên cạnh quyền của chính mình, không cấp quyền xem nội dung riêng. Member chỉ ghi dữ liệu của mình.
5. Đ5 kiểm tra độc lập hai máy, offline, UID, reset, migration, draft, quota theo hành động gồm tối đa 4 lượt đọc rule member mỗi ghi. Test liên quan, lint và build từng đợt. Emulator, E2E, sáu theme/mobile chỉ kết luận theo bằng chứng. Rollback bằng bản code cũ, giữ dữ liệu. Đ6 cần duyệt riêng, rules trước code lần lượt từng môi trường staging rồi production.
