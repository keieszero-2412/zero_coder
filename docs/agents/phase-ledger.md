# ZeroCoder sequential phase ledger

## Gate G5: dọn file nháp trong repo (31/12/2026, từ a4f7c6c)

- Chủ dự án yêu cầu ngày 31/12/2026: xoá file trung gian của việc đã xong. Lượt này thực thi danh sách `DELETE` của mục Gate G5 (24/11/2026), phần còn được Git theo dõi: 90 file trong `scratch/` và `test-auth.js`, `test-auth.mjs`, `test-fs.mjs`, `test-fs-write.mjs`, `test_regex.js` ở gốc repo. Tổng 95 file.
- Giữ 7 file trong `scratch/`: 6 file của chuỗi `npm run test:offline` và `upload_quizzes_to_firestore.mjs`. Giữ `add-admin.mjs`. Bốn tên file đã xoá được bỏ khỏi danh sách ngoại lệ trong `tests/regression/env-guard.test.mjs`, không đổi assertion.
- `docs/agents/reports/2026-11-09-inventory.json` là bản kiểm kê theo ngày nên giữ nguyên, dù còn liệt kê các file đã xoá. Không đổi `src/`, `public/`, Worker hay rules.
- Đã rà tham chiếu bằng `git grep` theo tên từng file: ngoài ledger, bản kiểm kê và danh sách ngoại lệ thì không nơi nào dùng. GitNexus NOT RUN (không có CLI trong môi trường này).
- `tests/regression` 27/27 PASS trước và sau khi xoá, `npm run test:offline` 15/15 PASS, lint exit 0, `check-config.mjs` 0 lỗi, build cấu hình production ra thư mục tạm PASS. E2E NOT RUN vì không đổi mã ứng dụng.

## Database Final: thêm Test 3 đến Test 7, 5 đề luyện (24/12/2026, từ 7e96ce6)

- Chủ dự án yêu cầu đưa 5 đề luyện, mỗi đề 6 câu, lên ZeroCoder để web tự chấm. Bộ mới `database-test-3` đến `database-test-7`, id câu `db-test3-q01` đến `db-test7-q06`. Câu 4 của Test 3, Test 5 và Test 7 dùng adventureworks, còn lại dùng adventureworksdw2019. Final tăng từ 223 lên 253 câu, 24 bộ. testsIndex.json giữ nguyên 19 bộ cũ, chỉ thêm bộ mới sau Test 2. Không đổi comparator, transpiler, store tiến độ, Worker, rules hay Mid-term.
- Đáp án là SQLite thuần, nối chuỗi bằng ||, không dùng hàm mới hơn 3.41. Check nhận cả ||, CONCAT và CONCAT_WS. Năm câu có nối chuỗi ghi chú CONCAT cần SQLite 3.44.
- Môi trường này không cài package của dự án, nên test chạy với bộ thay thế @sqlite.org/sqlite-wasm viết trên node:sqlite và bản dựng lại hai database từ dữ liệu công khai của Microsoft, không phải file dataset của web. `tests/sql/practice-tests.test.mjs` 3/3 PASS: 30 đáp án, thứ tự khi bằng giá trị, CONCAT, CONCAT_WS và một truy vấn sai mỗi câu. Các test SQL, ai, regression, editor khác cho cùng số PASS/FAIL như HEAD gốc trong cùng môi trường, trừ phần thêm mới.
- NOT RUN: lint, build, E2E, các test cần SQLite WASM thật (final-exercise, final-lecture, multi-output, client storage), GitNexus. NOT VERIFIED: dataset thật của web, Staging, Production. Đã sửa số câu trong E2E nhưng chưa chạy E2E. Chủ dự án yêu cầu đưa 5 đề lên web và không cần cài package để chạy thử.

## Database Final — thêm Test 2 từ bài tập Drive (22/12/2026, nhánh test-2-drive từ b6aede5)

- Chủ dự án duyệt 11 câu còn thiếu vào bộ mới `database-test-2`, yêu cầu có highlight và Check như các đề hiện có. Q1–2 dùng adventureworksdw2019, Q3–11 dùng adventureworks. Final tăng từ 212 lên 223 câu, 19 bộ. testsIndex.json giữ nguyên 18 bộ cũ và thứ tự, chỉ thêm bộ mới. Không đổi comparator, transpiler, Worker, rules hay Mid-term.
- Red 10 test FAIL trước khi thêm dữ liệu. Green `node --test tests/sql/*.test.mjs` 135/135, `tests/{ai,regression,editor}` và `tests/firebase/progress*` 81/81, đều với VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true. Mỗi câu có truy vấn SQLite viết riêng để đối chiếu, một truy vấn sai phải FAIL và kiểm tra thứ tự khi bằng giá trị.
- Truy vấn đối chiếu phát hiện sai số số thực làm đảo hai sản phẩm cùng doanh thu 6560,19 ở Q9, Q10. Q9–Q11 dùng ROUND(SUM(LineTotal), 2) và đề ghi rõ làm tròn 2 chữ số thập phân. Đây là khác biệt so với lời đề đã duyệt.
- E2E SQL lượt 1 FAIL ở assertion HTTP cuối vì Vite trả 504 Outdated Optimize Dep khi cache dependency còn trống, khối Test 2 đã PASS. Lượt 2 chạy lại cùng mã nguồn với cache có sẵn PASS toàn bộ, đỉnh 5 request SQL/phút. Khối Test 2 kiểm đủ 11 câu xen kẽ desktop và 390×844: highlight, không tràn ngang, Check sai FAIL, Check đúng PASS, Solved còn khi mở tab mới.
- Lint 0 lỗi, 114 cảnh báo. Build local-benchmark ra thư mục tạm PASS.
- GitNexus NOT RUN (không có CLI trong môi trường này), đã đối chiếu caller và diff thủ công. SQL Server NOT VERIFIED. Q11 bỏ điều kiện ListPrice vẫn ra cùng 8 dòng nên Check không phát hiện được lỗi đó. Staging và Production NOT RUN. Chủ dự án duyệt commit và đẩy nhánh riêng test-2-drive, chưa duyệt main hay deploy.

## Database Final — nghiệm thu sau tối ưu Q11 (21/12/2026)

- PASS trên working tree khớp af08429 trước khi ghi mục này. Đối chiếu bash .local/zerocoder-4tasks/verify-local.sh với verify.agOeOo4l/sql1.log, sql2.log, sql3.log. SQL E2E 3/3 liên tiếp, đỉnh SQL 6/5/6 request mỗi phút, không thấy HTTP 429 hoặc Vite 504. Có 72 ảnh Quiz 9 Q1 và Gen 1 Q1 trên 6 theme, 360 và 1280 px trong ba lượt.
- PASS Lecture 10 Q11, 4.949 dòng, 390×844, CPU ×4. Long task lần lượt [64,0,0], [65,0,0], [71,0,64] ms. Check [232,126,125], [235,128,134], [312,150,193] ms. Đỉnh long task 71 ms, ngưỡng 250 ms. Đỉnh Check 312 ms, ngưỡng 3.000 ms.
- PASS Firebase 27/27, Auth integration 2/2 cùng 14 kiểm tra localhost, gồm giữ Gray sau khóa. Cheatsheet PASS Dashboard, Copy sang Playground, Midterm, SQL Mock Test và Programming. Không cộng trùng các lần chạy. GitNexus vẫn NOT VERIFIED. Chỉ nghiệm thu local, chưa push hay deploy.

## Database Final — tối ưu Check Q11 sau đợt Quiz và Gen (21/12/2026)

- FAIL trên 12ce371 tại verify.b8mN1IB6/sql1.log. Đã qua các assertion trước benchmark cuối, có 24 ảnh mẫu Quiz 9 và Gen 1 (6 theme × 2 khổ × 2 câu), đỉnh 5 request/phút. Lecture 10 Q11 long task 66/57/298 ms, Check 264/252/509 ms. Lượt 2–3 NOT RUN. Chưa có trace để quy toàn bộ 298 ms cho một hàm.
- Red kiểm tra dừng sớm vẫn đọc hàng cuối khi hàng 1 sai, chưa có đối chiếu hàng xem trước. Green so từng ô theo thứ tự, bỏ hai ma trận chuẩn hóa cho nhánh này. React tái sử dụng tbody khi các ô giống hệt nhau. Giữ header, metadata, CSV, giới hạn hiển thị 100 và chấm đủ 4.949 × 26. Giữ ngưỡng 250 ms, 3 giây và CPU ×4.
- PASS 17/17 focused. SQLite WASM chạy đáp án Q11 khớp toàn bộ hàng, sửa ô cuối bị báo sai dòng 4.949. 1.600 đối chiếu kiểu dữ liệu với 12ce371 cho kết quả giống nhau. Node --expose-gc, trung vị 15 lần chấm riêng trên kết quả thật 7,45 → 0,77 ms, chênh heap 23,58 → 0,0033 MiB. Chưa đo lại thời gian trình duyệt.
- PASS bản sao cô lập với VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true node --test tests/sql/*.test.mjs tests/images/*.test.mjs tests/regression/*.test.mjs tests/integration/phase3-app.test.mjs đạt 215/215. npm run lint 0 lỗi 116 cảnh báo, npm run build tĩnh 869 ms. GitNexus NOT VERIFIED do libssl.3.dylib, kiểm caller trực tiếp SqlMockTestWorkspace và SqlPlaygroundView. E2E sau sửa BLOCKED do listen EPERM 127.0.0.1:19099. Chưa push, deploy hoặc ghi live.

## Database Final — Highlight Quiz và Gen đợt 2 (21/12/2026)

- Chủ dự án yêu cầu triển khai ngay. PASS phần dữ liệu và kiểm thử local. 55 câu Quiz 5, 9–12 và 50 câu Gen 1–5, 210 đoạn VN/EN, 496 cụm nhấn, tối đa 3 mỗi đoạn. Giữ nguyên đề, ID, đáp án, cơ chế Check và kiểu hiển thị. Tách bảng chỉ xuất hiện trong tiếng Anh. Caller là LecturePrompt trong SqlMockTestWorkspace.
- Red trước sửa tại db-quiz5-q01 promptVn. Green với node --test tests/sql/{final-display,highlight-literals}.test.mjs đạt 11/11. Kiểm tra 2.442 lượt đối chiếu nguyên văn cho 179 câu ngoài Lecture, đối chiếu tên với SQL tham chiếu của 105 câu mới và so 66 đoạn Lecture với baseline. Không cộng trùng các test này vào tổng.
- Bản sao cô lập kế thừa 4fe87e9 và thay đổi E2E đã có (ca0d611). PASS 213/213 với VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true node --test tests/sql/*.test.mjs tests/images/*.test.mjs tests/regression/*.test.mjs tests/integration/phase3-app.test.mjs. Lần đầu thiếu cấu hình. Tại checkout gốc 212/213 do env-guard quét .claude/worktrees và hai thư mục build cũ trong .local. Giữ nguyên tất cả. Python 6/6. npm run lint 0 lỗi, 116 cảnh báo trong bản sao (230 nếu tính cả worktree phụ). npm run build tĩnh PASS 849 ms với cấu hình đã cho phép sau khi bổ sung URL Worker vào biến môi trường build, không gọi live.
- npm run test:offline FAIL với cờ cũ trên Node 24. Chạy lại ở thư mục gốc với --permission thay cho --experimental-permission và cùng guard đạt 15/15 (bản sao dùng symlink node_modules ngoài phạm vi đọc). GitNexus NOT VERIFIED do thiếu libssl.3.dylib khi phân tích, impact và detect-changes. Đã đối chiếu caller và diff thủ công.
- BLOCKED E2E mới do listen EPERM 127.0.0.1:19099 khi chạy bash .local/zerocoder-4tasks/verify-local.sh. Chrome headless riêng cũng dừng SIGABRT. Đã thêm mẫu Quiz 9 Q1 và Gen 1 Q1 vào kiểm tra 6 theme tại 360/1280 px. Kết quả 3/3 bên dưới chỉ áp dụng trước đợt 2. NOT RUN Staging và Production. Không push hay deploy.

## Database Final — nghiệm thu E2E sau điều chỉnh (21/12/2026, main@4ebbc10 và thay đổi local)

- PASS 3/3 liên tiếp. Đối chiếu log chủ dự án gửi với `.local/zerocoder-4tasks/verify.NA2TW5ZX/sql1.log`, `sql2.log`, `sql3.log`. Mỗi log có SQL_PLAYGROUND_E2E: PASS, mọi kiểm tra trước assertion benchmark PASS, đỉnh 6 request SQL/phút UTC, không có HTTP 429, sqlWorker4xx5xxCount, sqlPhaseConsoleErrorCount và pageErrorCount đều bằng 0. Không tái hiện timeout hoặc Vite 504. Nguyên nhân riêng của 504 cũ vẫn NOT VERIFIED.
- PASS Lecture 10 Q11 (390×844, CPU ×4, 4949 dòng). Long task theo lượt [58,53,244], [59,54,169], [56,51,248] ms. Trung vị 58, 59, 56 ms, lần lượt −10, −9, −12 ms so với trung vị 68 ms của 4ebbc10. Lớn nhất 248 ms, còn 2 ms trước ngưỡng.
- PASS trong cùng thư mục. firebase.log 27/27, auth.log 2/2 và 14 kiểm tra LOCALHOST, exit 0. cheat.log có Dashboard, Copy → Playground, Midterm, SQL Mock Test và Programming PASS. Kết hợp với audit-followup bên dưới (127/127 Node, 6/6 Python, lint 0 lỗi 116 cảnh báo, build thành công), đã đủ điều kiện kỹ thuật cho đợt 2. Dừng chờ chủ dự án duyệt triển khai Quiz. Chưa commit, push hay deploy.

## Database Final — đối chiếu audit trên máy chủ dự án và kiểm tra tiếp (21/12/2026)

- Bằng chứng trong `.local/benchmark-q11/audit-20261221-013919.BsARwLRL/` gồm summary.txt, before.log, after1–3.log, cheatsheet.log và ảnh timeout. Lượt before là đợt 1 có log trước sửa catalog. Bản sạch 4ebbc10 riêng ở run-20261220-230102.KBm45l4g có Q11 59/68/287 ms, trung vị 68 ms.
- PASS xác nhận cơ chế lỗi. before.log ghi đỉnh 62 request SQL/phút UTC, 2 GET /v1/sql-dbs trả 429. db-gen912-2-q02-r2 chờ Run quá 30 s, catalogError báo Too many SQL database requests, loadedDbId null, catalogLoading và isRunning false, Run disabled. Ảnh before-screens/timeout-1797792197275.png. E2E before FAIL, Q11 65/62/255 ms. Nguyên nhân riêng lần Quiz 11 cũ NOT VERIFIED vì thiếu HTTP status.
- Sau sửa, lượt 1 FAIL ở openPilotQuestion sau Lecture 11 order bands. Chờ Check 45 s, workspaceUnavailable, ảnh after1-screens/timeout-1797792414984.png còn ở danh sách. Lượt 2 FAIL vì HTTP 504 /node_modules/.vite/deps/index.esm-YoKUvZpS.js. Lượt 3 PASS có SQL_PLAYGROUND_E2E: PASS và toàn bộ assertion trước benchmark. Cheatsheet PASS theo cheatsheet.log, exit 0. Audit 3 lượt liên tiếp FAIL (1/3).
- PASS giới hạn request và số đo Q11 trên ba lượt theo summary.txt và các log. Đỉnh từng phút UTC 6/6/4, số 429 đều 0. Long task ms lần lượt [61,151,53], [72,75,179], [71,66,195]. Trung vị 61/75/71, chênh −7/+7/+3 so với 68. Tất cả dưới 250 ms, không có trung vị tăng quá 30 ms.
- Báo cáo bước xác nhận trước khi điều chỉnh thêm harness. Trên working tree hiện tại có thay đổi song song ngoài audit. Chỉ thêm định vị hàng vào giữa trước khi click, log ID, đối chiếu qid khi Check bật, tách cache Vite cho SQL E2E local và log statusText khi dependency trả 504. Không bỏ qua HTTP lỗi. Nguyên nhân 504 và click chưa mở được workspace NOT VERIFIED. Không đổi Worker, highlight hay các ngưỡng trong lần xử lý này.
- Bằng chứng tiếp theo trong `.local/benchmark-q11/audit-followup/`. Hai kiểm tra cấu hình và mã harness FAIL trước sửa (red.log), PASS 2/2 sau sửa (green.log). Lần gọi Node thiếu VITE_APP_ENV và lệnh kiểm nguồn thiếu đối số FAIL. Chạy đúng local-emulator PASS Node 127/127 (sql-env.log), Python 6/6 (python.log), tự kiểm 6/6 (self2.log), nguồn và ví dụ 101/101 mỗi loại (source2.log). Lint PASS exit 0, 116 cảnh báo ngoài .claude/worktrees/ (lint2.log). Build local PASS 1,19 s, cảnh báo chunk >500 kB (build.log).
- BLOCKED cả 3 lần kiểm cổng sau điều chỉnh, listen EPERM 127.0.0.1:19099 (preflight1–3.log). E2E và Q11 trên bản mới NOT RUN. GitNexus NOT VERIFIED. Chưa mở đợt 2.

## Database Final — E2E timeout, bước 1 (2026-12-21, main@4ebbc10)

- Giữ các thay đổi highlight đợt 1 và .claude/worktrees/. GitNexus upstream NOT VERIFIED do thiếu libssl.3.dylib, index bf47a6e. Đã kiểm trực tiếp SqlMockTestWorkspace và SqlPlaygroundView → useSqlWorkspace → sqlDatasetClient → GET /v1/sql-dbs.
- FAIL ở lần chạy trước run-20261221-004838.Snd8afoU, db-quiz11-q01 chờ Run 30 giây. Không có thông báo lỗi dù Run bị khóa. Source xác nhận catalogError chưa được hiển thị. Không có HTTP status trong log cũ để kết luận 429.
- Đã thêm log HTTP, đếm theo phút UTC, trạng thái hook trong local-emulator và ảnh khi timeout. E2E chẩn đoán BLOCKED tại seed Wrangler (listen EPERM 127.0.0.1), chưa tạo được ảnh. Bằng chứng cục bộ tại .local/benchmark-q11/diagnosis/before.log.
- PASS tái hiện giới hạn trong tiến trình Node với createImageWorker và sqlDatasetClient, giả lập Auth, repository và R2. 31 cặp GET catalog liên tiếp cho 60 HTTP 200 và 2 HTTP 429. Nguyên nhân HTTP của lần timeout thật vẫn NOT VERIFIED.

## Database Final — E2E timeout, bước 2 và audit (2026-12-21, main@4ebbc10)

- SqlDatasetClient dùng lại Promise theo phiên Firebase của từng client, loại bỏ bản lỗi, làm mới khi Retry và ngăn dùng chéo phiên. useSqlWorkspace vẫn chỉ tự nạp adventureworks. SqlMockTestWorkspace hiển thị lỗi và Retry, trạng thái tải/chạy và chờ hoàn tất chuẩn bị câu trước khi bật Run/Check.
- Red: 3 test mới FAIL trước sửa (thiếu getSessionCatalog và sqlQuestionStatus). Green: 16/16 test ở hai file liên quan PASS. Cùng 31 cặp gọi, Worker trong bộ nhớ nhận 1 GET 200 sau sửa, so với 62 GET và 2 phản hồi 429 trước sửa. React SSR với workspace giả lập PASS ở 3 trạng thái Quiz 11 Q1 (lỗi, đang tải, catalog rỗng). Chưa xác nhận click Retry trên Chrome.
- PASS local: node --test tests/sql/*.test.mjs 123/123. Chạy kèm tests/ai/*.test.mjs đạt 148/148, gồm cả SQL. Python unittest 6/6. Cheatsheet self-test 6/6, nguồn và ví dụ đều 101/101. Lint bỏ qua .claude/worktrees/ có 0 lỗi và 116 cảnh báo. Build local VITE_APP_ENV=production thành công, còn cảnh báo chunk >500 kB. git diff --check sạch.
- BLOCKED: cả 3 lần sql-playground-e2e.mjs dừng tại seed Wrangler do listen EPERM 127.0.0.1. Số request/phút từng lần NOT VERIFIED, benchmark Lecture 10 Q11 sau sửa NOT RUN. database-cheatsheet-e2e.mjs bị chặn tại cổng Auth và Firestore Emulator. Không suy diễn số request E2E từ test trong bộ nhớ. Log trong .local/benchmark-q11/diagnosis/ (red, green, sql, unit, python, self, source, lint, build, run1–3, cheat). Script .local/benchmark-q11/audit.sh dựng lại bản chẩn đoán, tách cache Vite và sau đó chạy ba lượt cùng Cheatsheet.
- Giữ timeout 30 giây, giới hạn Worker 60/phút, benchmark 250 ms, hai module highlight đợt 1 và dữ liệu đề. Không thay đổi Worker, không commit, push, deploy. Đợt 2 NOT RUN.

## Database Final — Điều hướng và highlight Lecture 10–12 — PASS Local/Emulator (2026-12-19)

- Sau nghiệm thu, owner duyệt commit cục bộ riêng UI Final Tests. Không push hoặc deploy. GitNexus `detect-changes --scope all` vẫn bị chặn do thiếu libssl. Đã kiểm tra diff và chạy lại 2/2 test hiển thị.

- Baseline `main@8db0954`. Owner duyệt 11 tên, 6 nút cuộn cho 18 bộ/212 câu và highlight 33 câu song ngữ. Giữ helper nhãn AI, Mid-term, dữ liệu, ID, tiến độ và grader. Chỉ nhấn khóa phá hòa, không nhấn chiều tăng mặc định.
- `gitnexus analyze --index-only` và impact upstream bị chặn bởi `libssl.3.dylib` (index bf47a6e). Theo chỉ đạo owner, đã kiểm caller từ Dashboard qua DatabaseTestsView đến SqlMockTestWorkspace và helper nhãn.
- SQL/AI 137/137, SQL Playground E2E và AI Panel E2E PASS. Kiểm tra 66 đoạn nguyên văn ở tầng tách highlight, Chrome kiểm mẫu Lecture 12 câu 2. Điều hướng bằng Enter sai lệch tối đa 0,5 px. Kiểm tra 6 theme, chiều rộng 360–1440 px. Năm benchmark mobile 390 × 844 CPU 4× có thời gian Check tối đa 683 ms, tác vụ chính tối đa 161 ms.
- Sandbox chặn localhost, chạy lại thành công ngoài sandbox bằng emulator. Lint 0 lỗi, 230 cảnh báo. EnvGuard từ chối biến emulator và môi trường trống, build local với VITE_APP_ENV=production đạt, còn cảnh báo chunk trên 500 kB. Không commit, push hoặc deploy. Ảnh và báo cáo tại `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-19-final-tests-ui/`.

## Database Final — Lecture 12, lọc, tổng hợp và xếp hạng — `PASS` Local/Emulator (2026-12-19)

- Đã bật Check cho 12 câu, gồm sáu câu trên AdventureWorks LT và sáu câu trên DW2019. Final có 212 câu trong 18 nhóm. Ba Lecture thêm 33 câu từ 40 mục gốc theo [bảng đối chiếu](reports/lecture-10-12-exercise-mapping.md). SHA-256 của ZIP Lecture 12 là `5758f0b9f3c35a2966458a79a1cf427b59191fe24fb0ff80d8be8188b1eba4b4`.
- Câu 2 lấy 20 trong 198 sản phẩm có trọng lượng, làm tròn lên và phá hòa bằng ProductID. Câu 7 đếm số đơn phân biệt trong quý I/2013, trả 3.523 dòng. Câu 11 cộng hai kênh theo tháng, điền 0 khi thiếu kênh. Câu 12 lấy tối đa 5 thành phố mỗi năm và quốc gia, phá hòa bằng City và trả 133 dòng.
- Hồi quy SQL/AI đạt **135/135**. Test xác minh SHA-256 hai fixture khớp manifest và kiểm cả đáp án đúng, sai và câu lệnh trả thêm bảng. Lint có 0 lỗi, 230 cảnh báo. Build production local, kiểm tra cấu hình và `git diff --check` đạt. Build còn cảnh báo kích thước một số chunk. Đáp án Lecture 12 tải riêng khi xem đáp án.
- E2E kiểm câu 2 trả đúng 20 dòng, câu 12 từ chối Top 4 rồi chấm đúng Top 5 với 133 dòng. Chrome giả lập mobile 390 × 844, CPU chậm 4×, chấm đủ 3.523 dòng câu 7 trong **246 / 214 / 233 ms** và hiển thị 100 dòng xem trước. Tác vụ chính dài nhất **90 ms**, dưới ngưỡng 250 ms. Chưa đo trên thiết bị vật lý.
- Lần chạy E2E đầu của Lecture 12 hoàn thành các kịch bản chức năng, rồi thất bại ở ngưỡng 250 ms của hai benchmark cũ. Exercise 2 câu 30 ghi 299 ms và Lecture 10 câu 11 ghi 325 ms. Chạy lại riêng, giữ nguyên ngưỡng, đạt `SQL_PLAYGROUND_E2E: PASS`. Tác vụ dài nhất của hai bài cũ lần lượt là 145 và 183 ms. Câu 7 Lecture 12 mất **227 / 110 / 266 ms**, tác vụ dài nhất **76 ms**. Không ghi nhận lỗi SQL Worker, Firestore 409, SQL console, lỗi trang hoặc request loại B.
- Baseline `1f6ad4a`. GitNexus impact và `detect-changes --scope all` bị chặn do thiếu `libssl.3.dylib`. Đã kiểm caller và delta trong source. Thay đổi mã dùng chung chỉ đăng ký nguồn đề, đáp án và index. Không đổi SQL engine, grader, SQLite, manifest hoặc Worker. Không push, deploy hoặc upload R2.

## Database Final — Lecture 11, Promotion + Bikes — `PASS` phạm vi câu mới (2026-12-19)

- Chủ dự án duyệt đổi riêng Task 2 sang Promotion + Bikes. Trên DW2019 gốc đã restore, truy vấn chỉ đọc xác nhận Marketing + Bikes trả 0 dòng, Promotion + Bikes trả 3.515 dòng. Fixture SQLite trả cùng số dòng cho phương án được duyệt. Câu `db-lec11-q06` có ghi chú nguyên nhân thay đổi ngay trong đề, giữ đủ 3.515 dòng và không giới hạn kỳ. Final có 200 câu. ID, đề và lời giải chín câu còn lại được giữ; số câu hiển thị trở lại theo thứ tự nguồn.
- Hồi quy SQL/AI **133/133**, build đạt. E2E câu mới từ chối truy vấn Marketing, chấm đúng đủ 3.515 dòng và hiển thị 100 dòng xem trước. Chrome 390 × 844 chậm CPU 4× cho **228 / 228 / 370 ms**, tác vụ chính tối đa **111 ms**. Đây là số đo giả lập, chưa kiểm trên điện thoại thật.
- Lần E2E đầu của đợt chín câu Lecture 11 dừng ở benchmark hồi quy Lecture 10 câu 11 do tác vụ chính 269 ms, vượt ngưỡng 250 ms; chạy lại cùng mã đạt 176 ms. Các lần chạy đợt Promotion ghi 274, 280 và 292 ms ở chính bài cũ. Đây là dao động hiệu năng tái diễn, chưa thấy kết quả chấm sai. Một thử nghiệm giảm cấp phát trong comparator làm phép đo thuần nhanh hơn nhưng không loại được lần vượt ngưỡng trong browser, nên không đưa vào commit. Suite giữ nguyên ngưỡng, chạy hết các kịch bản rồi báo lần vượt. Lần cuối chỉ còn assertion timing Lecture 10 câu 11 (292 ms) thất bại; các kịch bản chức năng và benchmark câu mới đạt.
- Baseline `aa03076`. Thay đổi chỉ gồm dữ liệu, SQL tải lười, index, kiểm thử và tài liệu của câu bổ sung, cùng việc gom lỗi timing của test E2E để cả suite vẫn chạy hết. Không đổi mã grader, SQLite, manifest hoặc Worker. GitNexus vẫn thiếu `libssl.3.dylib`; kiểm delta thủ công. Commit riêng trước Lecture 12, không push hoặc deploy.

## Database Final — Lecture 11, 9 câu đã duyệt — `PASS` Local/Emulator (2026-12-19)

- Đã đối chứng Task 2 của `Ex02_Req_Join Practices and Subqueries.sql` trên `AdventureWorksDW2019` gốc, SQL Server `17.0.5075.4` tại `127.0.0.1:1433`. Dùng `zc_readonly` và chỉ chạy SELECT trên database chủ dự án đã restore. Ghép FactInternetSales và FactInternetSalesReason bằng cả số đơn lẫn số dòng, nối DimSalesReason, DimProduct, DimProductSubcategory và DimProductCategory. Điều kiện `SalesReasonReasonType = 'Marketing'` và `EnglishProductSubcategoryName LIKE '%Bikes%'` trả **0 dòng JOIN, 0 dòng đơn phân biệt**. Task này giữ đề gốc và chưa được phát hành hoặc thêm đáp án. Kết quả cũng được ghi ở [bảng đối chiếu](reports/lecture-10-12-exercise-mapping.md).
- Đã bật Check cho chín câu còn lại. Final có **199 câu, 17 nhóm**. Dùng LT cho bốn câu hóa đơn và địa chỉ, DW2019 cho năm câu còn lại. Giữ khe ID `db-lec11-q06` cho Task 2 và đánh số hiển thị liên tục 1–9. Phần lý do 2 hoặc 5 dùng năm 2012, Actual và phân loại dòng đơn dùng tháng 01/2013. Câu khách chưa có đơn giữ các dòng NULL và xếp nhóm đó ở cuối.
- SHA-256 ZIP Lecture 11 là `e8bfaf444fce329e576d62946dd901f295568dca7a41442436cf7b710e5c2cda`. SHA-256 của hai dataset SQLite khớp manifest. Thay đổi ở dữ liệu/đáp án Lecture 11 tải riêng, bộ tạo index, loader, các test liên quan và báo cáo. Reuse bộ chấm và giới hạn đã có. Giữ nguyên file SQLite, manifest, SQL engine, Worker, R2 và quy tắc cấp quyền. GitNexus impact bị chặn bởi `libssl.3.dylib`; đã đối chiếu caller của bộ tạo index và loader qua source.
- Test đỏ xác nhận ban đầu Lecture 11 chưa có trong index. Sau triển khai, `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true node --test tests/sql/*.test.mjs tests/ai/ai-service-rules.test.mjs tests/ai/ai-code-staging.test.mjs` đạt **133/133**. Lint **0 lỗi, 230 cảnh báo**. Build đạt, kèm cảnh báo kích thước chunk ở bundle. Đáp án Lecture 11 nằm trong chunk riêng tải lười. `git diff --check`, kiểm tra cú pháp E2E và kiểm tra config đạt.
- Lần Browser E2E đầu dừng ở benchmark hồi quy Lecture 10 vì một tác vụ 269 ms. Lần chạy lại cùng ngưỡng và mã sản phẩm đạt toàn suite `SQL_PLAYGROUND_E2E: PASS` với Vite, Firebase demo và Worker loopback `http://127.0.0.1:18787`. Đã kiểm chứng câu JOIN nhận đủ 847 dòng và từ chối INNER JOIN làm mất khách không có đơn. Chrome giả lập mobile 390 × 844, CPU chậm 4× chấm đủ **1.662 dòng** sau **178 / 66 / 96 ms**, không ghi nhận tác vụ dài từ 50 ms. Hồi quy sáu theme đạt. Có 0 lỗi SQL Worker, Firestore 409, console SQL, lỗi trang và request loại B. Thiết bị vật lý và Production chưa được đo.
- Baseline `b66e31d` trên `main`. Commit cục bộ giới hạn ở Lecture 11 và cập nhật trạng thái câu chờ duyệt trong bảng đối chiếu. Thư mục `.claude/worktrees/` được giữ. Không push hoặc deploy.

## Database Final — Lecture 10, SELECT và WHERE — `PASS` Local/Emulator (2026-12-19)

- Phase hiện tại thêm 11 câu Lecture 10 trên DW2019. Final có 190 câu trong 16 nhóm, giữ nguyên 179 câu và ID trước đó. Đã đối chiếu đủ 40 mục gốc thành 33 mã mới và 7 mục dẫn chiếu trong [bảng đối chiếu Lecture 10–12](reports/lecture-10-12-exercise-mapping.md). SHA-256 ZIP Lecture 10 là `77ee66cfa2a4f1f88db451ffbc977a45fe6c6d03f84041fb5f9c0d7f1f56afb0`; SHA-256 fixture DW2019 khớp manifest.
- Câu 2 dùng kỳ 01/2013 và trả 1.662 dòng, câu 3 dùng ngày 28/01/2014 và trả 606 dòng. Câu 5 loại giá NULL, lấy tròn lên 10% của 395 sản phẩm và dùng ProductKey tăng dần để phá hòa. Đối chiếu độc lập xác nhận 40 dòng. Lỗi transpiler `TOP … PERCENT` có mục theo dõi riêng trong bảng đối chiếu; đáp án dùng phương án tương đương. Câu 9 giữ mẫu mã bằng GLOB trên Playground và giải thích dạng LIKE cho SQL Server. `DiscountAmount` trong fixture FactInternetSales bằng 0 trên toàn bộ dữ liệu, nên kết quả fixture không phân biệt được hai công thức chỉ khác dấu trước giá trị này; đề và đáp án vẫn dùng phép cộng như nguồn gốc.
- Đề và kỳ vọng nằm trong module dữ liệu tải riêng. SQL tham khảo nằm trong chunk đáp án riêng. `build-tests-index.mjs`, loader bộ đề và registry đáp án đưa Lecture 10 vào đúng luồng Check; không sửa bộ so sánh, SQL engine, file SQLite, manifest hoặc cấu hình Worker/R2. GitNexus vẫn thiếu `libssl.3.dylib`; upstream impact của trình tạo index và workspace không chạy được. Đã đối chiếu caller trong source và test editor trước khi sửa.
- Test đỏ ban đầu xác nhận Lecture 10 chưa có trong index. Hồi quy sau sửa đạt **131/131** với `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true node --test tests/sql/*.test.mjs tests/ai/ai-service-rules.test.mjs tests/ai/ai-code-staging.test.mjs`. Lint 0 lỗi, 230 cảnh báo. Build production đạt, còn cảnh báo kích thước chunk. Chunk dữ liệu Lecture 10 khoảng 162 kB gzip, đáp án khoảng 1,17 kB gzip. `git diff --check` và kiểm tra config đạt.
- E2E lần đầu ghi tác vụ luồng chính 394 ms ở câu 11. Sau khi dùng chế độ xem trước 100 dòng từ Run cho hai câu bảng rộng, E2E chạy lại với Worker local `http://127.0.0.1:18787` và Firebase demo đạt toàn suite. Chrome 390 × 844, CPU chậm 4× chấm **4.949 dòng** trong **220 / 228 / 587 ms**, với tác vụ chính dài nhất **55 / 63 / 242 ms**, đạt hai ngưỡng 3.000 ms và 250 ms. Run vẫn xử lý tối đa 1.000 dòng. Hồi quy sáu theme và Exercise 1–3 đạt. Có 0 lỗi SQL Worker, Firestore 409, console SQL, lỗi trang hoặc request loại B. Chưa đo trên điện thoại thật hoặc Production.
- Baseline `243a798` trên `main`. Scope commit gồm sản phẩm và test Lecture 10, bảng đối chiếu chung đã yêu cầu và mục ledger này. Giữ thư mục `.claude/worktrees/` có sẵn. Không push hoặc deploy. Có thể hoàn tác theo diff của riêng commit Lecture 10 và giữ tiến độ cũ.
- Lecture 11 giữ điều kiện Marketing + Bikes cho tới khi kiểm trên DW2019 gốc và báo kết quả. Fixture SQLite dùng trên web trả 0 cho tổ hợp này; không dùng kết quả đó để quyết định thay đổi điều kiện nguồn.

## Database Final — Exercise 3 có Check — `PASS` Local/Emulator (2026-12-19)

- Exercise 2 đã được chủ dự án duyệt và commit riêng tại `db91622bac8eaaf8737f5bcf4b4f4cc661b5f445`. Exercise 3 dùng commit này làm baseline. Các bộ Exercise 1 và 2 khớp nguyên vẹn với nội dung đã duyệt.
- Đã bật Check cho 12/12 câu Exercise 3 trên AdventureWorks LT và DW2019. Final có 179/179 câu chấm được. Đối chiếu đề gốc `Practical problems 2.docx` có SHA-256 `ce12b5006f38f5dee52bf2a7a4d451e709a1f1586fc6a7836f95eb9807252bf2`. Đồng bộ đề Việt–Anh, cột xuất và thứ tự chấm. Câu 1 dùng ID mới do quy tắc chọn Top 20 ổn định theo Title và EmployeeKey. Câu 12 dùng ID mới do chốt tuổi tròn tại 08/06/2025. Phần (b) giữ nội dung câu 13 của tài liệu gốc trong mục hiện có.
- Câu 6 dùng `UNION ALL` cho ba mức tổng, có ghi chú cú pháp `ROLLUP` của SQL Server trong đáp án tải lười. Đã đối chiếu 32 dòng chi tiết, 32 tổng theo đơn và một tổng toàn bộ. Câu 11 chấm đủ 1.059 dòng và hiển thị 100 dòng đầu. Câu 12 cần hai bảng 296 và 6 dòng, tuổi và username được đối chiếu riêng. Câu 5 nhóm theo cặp CustomerID và SalesOrderID. Câu 10 tính tổng trước chiết khấu theo đáp án tham khảo gốc.
- GitNexus vẫn ở index `bf47a6e`; `detect-changes --scope all` trước commit Exercise 2 và upstream impact `loadDatabaseTestAnswer` trước sửa Exercise 3 đều lỗi do thiếu `libssl.3.dylib`. Đã truy vết từ source trước khi thêm riêng loader Exercise 3. Consumer production của loader là `SqlMockTestWorkspace`. Thay đổi sản phẩm nằm ở dữ liệu Exercise 3, index sinh lại và registry/module đáp án. Không cần sửa bộ chấm, giới hạn, dataset, SQLite worker, Vite hay Firebase.
- `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true node --test tests/sql/*.test.mjs tests/ai/ai-service-rules.test.mjs tests/ai/ai-code-staging.test.mjs` đạt **129/129**. Test tập trung xác minh SHA-256 hai SQLite fixture, 12 đáp án chuẩn, biến thể định danh có ngoặc, truy vấn sai và ca đảo khóa phụ của Top 20. Lint có **0 lỗi, 230 cảnh báo**. Build đạt, kèm cảnh báo kích thước chunk dữ liệu Final khoảng 219 kB gzip. Dấu hiệu SQL của lời giải cuộn tổng chỉ có trong chunk tải lười `exercise3Answers-*`.
- Browser E2E đạt `SQL_PLAYGROUND_E2E: PASS` trên Chrome headless, Vite, Firebase demo và Worker local `http://127.0.0.1:18787`. Đã kiểm tra mở đáp án sau ba lần Check sai, ghi chú `ROLLUP`, sao chép mà không sửa câu SQL đang nhập, 65 dòng ở câu 6, xem trước 1.059 dòng ở câu 11, và Check hai phần ở câu 12 trên viewport 390 × 844. Hồi quy Exercise 1–2, benchmark 6.865 dòng và sáu theme cũng đạt. Có 0 lỗi SQL Worker, Firestore 409, console SQL, lỗi trang và request loại B. Thiết bị vật lý, Staging và Production chưa được xác minh.
- Exercise 3 sửa 8 file tracked và thêm 2 file trong working tree. Giữ nguyên `.claude/worktrees/` có sẵn. Chưa commit Exercise 3 hoặc push. Hoàn tác theo diff so với `db91622`, giữ các bản ghi tiến độ.

## Database Final — Exercise 2 có Check — `PASS` Local/Emulator (2026-12-19)

- Exercise 1 đã được chủ dự án duyệt và commit riêng tại `6cc6b79165943c23b6c1a7007ddae8cafc91dece` trên `main`. Đây là baseline của Exercise 2. Chỉ Exercise 1 nằm trong commit, chưa push.
- Đã bật Check cho 30/30 câu Exercise 2 trên AdventureWorks DW2019, LT và DW2020. Final có 167 câu chấm được trên 179 mục. Câu 5, 9 và 19 dùng ID mới vì đổi yêu cầu. Dữ liệu Exercise 1 và 3 khớp nguyên vẹn với baseline. Câu 5 dùng `RANK()` cho nhóm đồng hạng theo SalesAmount, trả 10 / 695 / 10 dòng và có ghi chú cách dùng `TOP … WITH TIES` trên SQL Server. Câu 9 chấm báo cáo tháng và bảng top 3 riêng. Câu 19 dùng kỳ 01/01–30/06/2014 và trả 14 dòng. Phần tự luận có chú thích và nhãn `SQL Solved`.
- GitNexus Impact Analysis được áp dụng với CLI đã bind vào đúng checkout. Index ở `bf47a6e`; `detect-changes --scope all` trước commit Exercise 1 và upstream impact trước Exercise 2 đều bị chặn ở LadybugDB do thiếu `libssl.3.dylib`. Đã báo trước khi sửa module chung và lần theo các caller trong source. `useSqlWorkspace` và bảng kết quả phục vụ cả Playground lẫn Database Tests. Tùy chọn giới hạn mới chỉ được truyền từ Check của bài có kết quả lớn; các lệnh Run dùng mặc định 1.000 dòng.
- `SqlMockTestWorkspace.jsx` truyền giới hạn bằng số dòng kỳ vọng lớn nhất + 1. `useSqlWorkspace.js` chuyển tùy chọn qua cả đường chạy trực tiếp và batch có `USE`, trả đầy đủ kết quả cho bộ chấm, đồng thời chỉ đưa 100 dòng đầu vào phần hiển thị của Check lớn. `SqlResultsPanel.jsx` ghi rõ số dòng đang xem và phạm vi sao chép CSV. Engine và giới hạn payload hiện có được giữ. Đề, cột, thứ tự, ví dụ và dữ liệu chấm ở `finalExercises.json`, index sinh lại bằng `node tools/sql/build-tests-index.mjs`; SQL tham khảo ở chunk tải lười `exercise2Answers-*`.
- SHA-256 ba dataset khớp manifest. `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true node --test tests/sql/*.test.mjs tests/ai/ai-service-rules.test.mjs tests/ai/ai-code-staging.test.mjs` đạt **128/128**, gồm 30 đáp án, 30 biến thể trích dẫn tên schema/bảng tương đương và hai truy vấn sai mỗi câu. Lint **0 lỗi, 230 cảnh báo**. `VITE_APP_ENV=production npm run build` đạt; có cảnh báo kích thước chunk. Chunk dữ liệu Exercise khoảng 194 kB gzip, SQL đáp án mới ở chunk riêng 3,86 kB gzip. Kiểm tra dấu hiệu riêng của lời giải câu 5 chỉ tìm thấy trong chunk đáp án. `git diff --check` và kiểm tra config đạt.
- `node tests/sql/sql-playground-e2e.mjs` chạy qua localhost với 4 đối tượng R2 local và Firebase demo, kết quả `SQL_PLAYGROUND_E2E: PASS`. Bao gồm Exercise 1, ma trận 6 theme × 3 viewport, cùng benchmark Exercise 2 câu 30 bằng DW2020 thật. Sau khi nạp dataset, Chrome headless ở viewport 390 × 844, CPU chậm 4× cho thời gian từ nhấn Check tới render verdict **507 / 465 / 362 ms**. Tác vụ luồng chính dài nhất theo từng lần **156 / 135 / 138 ms**. Ba lượt đều đạt giới hạn 3.000 ms và 250 ms. `Run` cắt ở 1.000, `Check` chấm đủ 6.865 và từ chối truy vấn trả đúng một dòng thừa. Không có lỗi SQL Worker, Firestore 409, console SQL, lỗi trang hay request loại B. Thiết bị di động vật lý và Production chưa được đo.
- Exercise 2 sửa 9 file tracked và thêm 2 file, đang để trong working tree. Thư mục `.claude/worktrees/` có sẵn được giữ. Hoàn tác theo diff so với `6cc6b79` và bảo toàn tiến độ. Exercise 3 sẽ xử lý `ROLLUP` theo plan khi tới phase riêng.

## Database Final — Exercise 1 có Check — `PASS` Local/Emulator (2026-12-19)

- **Phạm vi đã duyệt:** 7 bài Exercise 1 trên AdventureWorks LT, có một bài chấm nhiều bảng kết quả. Exercise 2 và 3 giữ nội dung và chế độ Practice. Final giữ 179 mục trong 15 nhóm, với số mục được chấm tăng từ 130 lên 137.
- **Thiết kế:** Chuẩn hóa đề Việt–Anh, tên cột và ví dụ. Câu 1–6 giữ ID. Câu 7 thêm báo cáo số đơn theo trạng thái, dùng ID `db-ex1-q07-v2` và giữ khóa đáp án cũ. `Check` kiểm tra đúng số bảng theo thứ tự, từ chối bảng bị cắt và chỉ đánh dấu `SQL Solved` khi hai phần đúng. Phần tự luận có chú thích hiển thị trước và sau khi Check. Quiz/Test dùng dạng một bảng cũ, Hint sau 1 lần sai và Show Answer sau 3 lần sai.
- **Bằng chứng trước khi sửa:** `SELECT 1 AS FirstResult; SELECT 2 AS SecondResult;` trả hai bảng theo đúng thứ tự qua handler `EXECUTE` của worker và phản hồi của hook giữ đủ `resultSets`, kể cả đường gom batch có `USE`. Test pilot đỏ tại ID câu 7 trước triển khai. Giữ nguyên hook, adapter, worker, transpiler, giới hạn Run, Firestore và storage keys.
- **Impact:** Dùng GitNexus Impact Analysis, index của đúng checkout ở `bf47a6e`, truy vấn bị lỗi vì thiếu `/opt/homebrew/opt/openssl@3/lib/libssl.3.dylib`. Theo phương án source đã duyệt, truy vết `DatabaseTestsView` → `SqlMockTestWorkspace`, harness editor và các test liên quan, cùng hai caller của `useSqlWorkspace` là workspace chấm và `SqlPlaygroundView`. Comparator có một consumer production là workspace chấm. Không dùng đồ thị cũ để kết luận an toàn.
- **Thay đổi:** `finalExercises.json` chứa đề và dữ liệu chấm Exercise 1, `finalExercisesAnswers.js` chứa đáp án tải lười, `testsIndex.json` sinh lại bằng `node tools/sql/build-tests-index.mjs`. Nhánh so sánh nhiều bảng ở `sqlResultComparator.js` và `SqlMockTestWorkspace.jsx`. Thêm test worker `tests/sql/final-exercise-1.test.mjs`, cập nhật kiểm kê và thêm kịch bản mobile, Check và reload trong E2E hiện có.
- **Kiểm chứng local:** SHA-256 của SQLite LT khớp manifest. `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true node --test tests/sql/*.test.mjs tests/ai/ai-service-rules.test.mjs tests/ai/ai-code-staging.test.mjs` đạt **127/127**, gồm 7/7 đáp án và lời giải tương đương, ít nhất hai lời giải sai mỗi bài, cùng ca thiếu/thừa/đảo bảng và kết quả bị cắt. `npm run lint` có **0 lỗi, 230 cảnh báo**. `VITE_APP_ENV=production npm run build` đạt, có cảnh báo kích thước chunk, SQL đáp án pilot chỉ ở chunk `finalExercisesAnswers-*`. `git diff --check`, `node --check tests/sql/sql-playground-e2e.mjs` và kiểm tra config đạt.
- **Browser E2E:** Preflight của agent bị `EPERM` khi bind localhost. Owner chạy lệnh dưới đây trên Mac và cung cấp log `SQL_PLAYGROUND_E2E: PASS`, gồm `exercise-1-multipart-mobile-and-reload` và ma trận 6 theme × 3 viewport. Suite dùng 4 đối tượng R2 local, Auth/Firestore demo, Vite và Worker local tại `http://127.0.0.1:18787`. Log ghi 0 lỗi HTTP từ SQL Worker, 0 Firestore 409, 0 lỗi console SQL, 0 lỗi trang và 0 request loại B.

  ```zsh
  cd /Users/zero/Desktop/PROJECT/zero_coder
  export JAVA_HOME="$HOME/.local/jdk/jdk-21.0.13.1+2/Contents/Home"
  export PATH="$JAVA_HOME/bin:$PATH"
  export FIREBASE_CLI_PATH="$(command -v firebase)"
  WRANGLER_SEND_METRICS=false VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true node tests/sql/sql-playground-e2e.mjs
  ```

- **Giai đoạn sau:** Sau khi pilot đạt mới làm Exercise 2, sau đó Exercise 3. Ở Exercise 2, dùng ca Q30 DW2020 thật để đo từ lúc chạm Check tới verdict hiển thị trên mobile với 6.865 dòng, ghi thời gian và độ trễ UI sau khi làm nóng dataset. Kiểm tra cả đáp án đủ dòng và đáp án thừa một dòng. Ghi chú `TOP … WITH TIES` cho Exercise 2 câu 5 và `ROLLUP` cho Exercise 3 câu 6 bên cạnh lời giải chạy được trên Playground.
- **Git và hoàn tác:** Baseline `main` tại `b342f57`, không có thay đổi tracked/staged trước task, giữ nguyên `.claude/worktrees/` có sẵn. Cuối lượt có 8 file tracked sửa và 1 test mới. Chưa commit, push hay deploy. Hoàn tác theo diff của pilot; giữ các bản ghi tiến độ của người học.

## GĐ-SQL (`OPS-D14` / `OPS-D15`) — Đồng bộ `DATEADD` và `CONVERT` style `21`/`121`/`102` với SQL Server — **`PASS`** (2026-12-18)

- **3 lỗi đã sửa theo hành vi SQL Server (không làm đổi đáp án Quiz / Mock Test / Cheatsheet đã khoá):**
  1. `DATEADD` nhận chuỗi literal (`'2017-08-31'`, `'2020-01-31'`, ...): `tsqlTranspiler.js` (`isStringLiteralArg`) gắn cờ tham số thứ 4 `1` cho `zc_dateadd`, giúp `zcDateadd` trả `datetime` (`YYYY-MM-DD HH:MM:SS`, ví dụ `'2018-02-28 00:00:00'`), trong khi `CAST('2018-03-10' AS date)` vẫn trả `'2019-03-10'`.
  2. `CONVERT` style `21` và `121`: tách khỏi style `120` trong `zcConvert` (`sqliteFunctions.js`), luôn giữ phần `.mmm` (`formatUtcDate(d, true, true)` → `'2008-06-01 00:00:00.000'`); style `120` giữ nguyên `'2008-06-01 00:00:00'`.
  3. `CONVERT` style `102` với literal chuỗi (`CV-08`, ví dụ `CONVERT(NVARCHAR(30), '2008-06-01 00:00:00', 102)`): `tsqlTranspiler.js` gắn cờ tham số thứ 4 `1` khi kiểu đích là văn bản (`varchar`/`nvarchar`/`char`/`nchar`/`text`/`ntext`) và đối số đầu vào là chuỗi literal; `zcConvert` giữ nguyên chuỗi gốc như SQL Server, còn cột/biểu thức `datetime`/`date` (như `OrderDate`, `CAST(... AS datetime)`) vẫn định dạng `yyyy.mm.dd`.
- **Files (`5` files):** `src/utils/sql/tsqlTranspiler.js`, `src/utils/sql/sqliteFunctions.js`, `tests/sql/sqlite-wasm-fidelity.test.mjs`, `tests/sql/tsql-transpiler.test.mjs`, `docs/agents/phase-ledger.md`.
- **Kiểm chứng:** `16` file `tests/sql/*.test.mjs` (`TZ=UTC`, `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`): `PASS` (`0` fail, `1` skip baseline); `TZ=Asia/Ho_Chi_Minh`: `PASS`; `npm run lint`: `0` errors (`225` warnings); `node tools/agents/check-config.mjs`: `0` errors.

## GĐ7 (Phụ lục 6 — `OPS-D9`) — K1 Show answer dạng diff & K2 Debug SQL sửa thật — **`PASS`** (2026-12-18)

- **Thay đổi có chủ đích so với quyết định đã duyệt (PL-14/12):**
  1. PL-14/12 §6.4 ("chỉ đọc có nút Copy, không ghi đè editor"): nút `Show answer` / `Xem đáp án tham khảo` nay nằm ở thanh tiêu đề sticky `Problem Description`, đồng thời mở **view diff** (`Compare with answer` / `So sánh với đáp án`) qua `AiFixReviewBar` (`Accept` / `Reject`) mà **không** tự ghi đè editor cho tới khi người học bấm `Accept` (chưa đánh dấu `Solved`).
  2. Luật anti-spoiler `mode: 'test'` trong `src/config/aiService.js` được nới **chỉ cho `intent: 'debug'`** (nút `Debug SQL`): trả lời tiếng Việt gồm phần chẩn đoán **Gợi ý** + câu SQL hoàn chỉnh sửa tối thiểu trong một khối ```` ```sql ```` và stage diff theo `TEST_MODE_MANUAL_APPLY_POLICY` ngay từ lần đầu; chat tự do giữ nguyên `ANTI-SPOILER TEST MODE RULES`. Theo `PL6-P3`: editor trống hoặc chỉ có comment (`--`, `/* */`) hiển thị `"Enter your SQL query before using Debug."` với `0` request AI. Theo `PL6-P6`: Mock Test / Quiz dùng nhãn tiếng Anh (`Show answer` / `Hide answer` / `Loading answer...` / `Compare with answer` / `Your SQL already matches the answer`), Practice giữ nhãn tiếng Việt.
- **Files K1 & K2 & Test (`11` files):**
  - K1: `src/components/AiFixReviewBar.jsx`, `src/components/database/SqlMockTestWorkspace.jsx`, `src/styles/database-tests.css`.
  - K2: `src/utils/aiCodeStaging.js` (`hasExecutableSql`), `src/config/aiService.js` (`intent`), `src/components/LearningAIChat.jsx` (`hasExecutableSql` guard + `TEST_MODE_MANUAL_APPLY_POLICY`), `src/components/database/SqlMockTestWorkspace.jsx` (`debugPrompt`).
  - Tests: `tests/ai/ai-service-rules.test.mjs`, `tests/ai/ai-code-staging.test.mjs`, `tests/sql/sql-playground-e2e.mjs`, `tests/ai/ai-panel-e2e.mjs`.
- **Kết quả kiểm tra:**
  - `18` file unit (`16` `tests/sql/*.test.mjs` + `tests/ai/ai-service-rules.test.mjs` + `tests/ai/ai-code-staging.test.mjs`, `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`): PASS (`0` fail, `1` skip baseline `sqlite-wasm-fidelity.test.mjs`).
  - `npm run lint`: `0` errors (`225` warnings, không tăng so với baseline); `node tools/agents/check-config.mjs`: `0` errors.
  - `VITE_APP_ENV=production npm run build`: `PASS` (`1.37s`), 8 module `*Answers*` + `midtermQuizKeys` vẫn tách chunk lazy riêng (`leaks: 0`).
  - `node tests/sql/sql-playground-e2e.mjs`: `SQL_PLAYGROUND_E2E: PASS` (`2m36s`, K1 sticky header + diff + Quiz 10 + Quiz 12 Bonus + Practice + 6 themes desktop `1280×800` & mobile `390×844` + screenshots).
  - `node tests/ai/ai-panel-e2e.mjs`: `AI_PANEL_E2E: PASS` (`36s`, PL6-P3 0-request guards, K2 oversized & 1→4 line Debug SQL staging, free chat anti-spoiler).
- **`NOT VERIFIED`:** Gọi AI thật qua Worker proxy production/staging (chỉ kiểm qua mock upstream local trong `ai-panel-e2e.mjs`).

## GĐ6 Phase E — Kiểm chứng tổng Quiz 9–12 & Gen Quiz 9–12 (A–E) — **`PASS`** (2026-12-18)

- **Bảng trước / sau (Database Final-term Tests):**
  - Trước GĐ6: `74` câu / `5` nhóm (Mock Test 1: 15, Quiz 5: 10, Exercise 1: 7, Exercise 2: 30, Exercise 3: 12).
  - Sau GĐ6 (A–D): `129` câu / `10` nhóm (+Quiz 9: 10, +Quiz 10: 10, +Quiz 11: 10, +Quiz 12: 15 [5 Bonus `q11–q15`, ghi chú D7 `reconstructedNote`], +Gen 9–12: 10 [5 Bonus `q04/05/08/09/10`]).
- **Danh sách commit GĐ6 (`d02f04c` → `main`):**
  - Phase A: `88185ce` (`refactor(sql): load database test answers through an exam-id registry`)
  - Phase B: `1affaf4` (`feat(database): add Quiz 9-11 SQL sets with tie-safe ordering`)
  - Phase C: `e0404cc` (`feat(database): add Quiz 12 window-function set with bonus questions`)
  - Phase D: `802aad6` (`feat(database): add Gen Quiz 9-12 mixed practice set`)
  - Phase E (E2E): `30f4166` (`test(sql): extend E2E for Quiz 9-12 and Gen Phase E verification`) + commit ledger Phase E này.
- **Kết quả kiểm chứng Phase E:**
  - `16` file `tests/sql/*.test.mjs` (`VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`): `79 PASS / 0 FAIL / 1 SKIP` (thiếu `.local/sql-dbs/fidelity-report.json`).
  - `tests/regression/firebase-init-config.test.mjs`: `1 PASS / 0 FAIL`; `tests/regression/phase5-regression.test.mjs`: `8 PASS / 0 FAIL`; `tests/regression/env-guard.test.mjs`: `38/39 PASS` (1 fail tĩnh đã biết `BL-01` do `.claude/worktrees/ai-proxy-staging-config/` chưa xóa theo quy tắc).
  - `npm run lint`: `0` errors (`225` warnings); `node tools/agents/check-config.mjs`: `0` errors; `VITE_APP_ENV=production npm run build`: `PASS` (`1.27s`), toàn bộ 8 module đáp án + `midtermQuizKeys` tách chunk lazy riêng (`leaks: 0` trên 55 đáp án mới trong `DatabaseTestsView-*`, `index-*`, `SqlPlaygroundView-*`).
  - `node tests/sql/sql-playground-e2e.mjs`: `SQL_PLAYGROUND_E2E: PASS` (`2m33s`, `0` console/page/4xx/5xx/409 errors, `typeB=0`), phủ Run+Check PASS & 3x wrong Show answer trên Quiz 9, 10, 11, 12, Gen + 10-group nav trên desktop (`1280×800`) và mobile (`375×812`) cả 6 themes (`nav-desktop-1280-*.png`, `nav-mobile-375-*.png`).
- **Hạng mục `NOT VERIFIED`:** Gõ bộ gõ IME tiếng Việt thật và kiểm trên thiết bị di động vật lý thật (chỉ kiểm trên headless Chrome desktop/mobile viewport).

## GĐ6 Phase D — Bổ sung Gen Quiz 9–12 (10 câu, 5 Bonus; kỳ cuối 119 → 129 câu) — **`PASS`** (2026-12-18)

- **Phạm vi & files chính:**
  - Data & lazy answers: `src/data/database/genQuiz9to12.json` (10 câu tổng hợp 4 chủ đề Quiz 9–12; `q04`, `q05`, `q08`, `q09`, `q10` gắn `isBonus: true` tham chiếu `db-quiz12-q11..q15`), `src/data/database/genQuiz9to12Answers.js` (riêng lazy chunk `genQuiz9to12Answers-*.js`).
  - Registry & UI: `src/utils/sql/databaseTestLabels.js` (`'database-gen-quiz-9-12': 'Gen 9–12'`), `src/utils/sql/databaseAnswerLoaders.js` (`database-gen-quiz-9-12` loader), `src/components/database/DatabaseTestsView.jsx` (10 nhóm theo thứ tự D5).
  - Tests & E2E: `tests/sql/fixtures/gen-quiz-9-12-reference-sql.json`, `tests/sql/gen-quiz-9-12.test.mjs` (10/10 câu thực thi trên `northwind_core.sqlite`), `tests/sql/quiz5-and-midterm.test.mjs` (129 câu, 10 nhóm), `tests/sql/sql-playground-e2e.mjs` (kiểm tra 129 câu, 10 nhóm theo thứ tự D5, badge `Bonus` trên `q04/q05/q08/q09/q10`, kiểm tra `isBonus` và trạng thái solved/failed-checks độc lập giữa `db-quiz12-q11` và `db-gen912-q08`).
- **Kết quả kiểm tra trước commit:**
  - 16 file `tests/sql/*.test.mjs` (`VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`): `79 PASS / 0 FAIL / 1 SKIP` (baseline thiếu `fidelity-report.json`).
  - `npm run lint`: `0` errors (`225` warnings); `VITE_APP_ENV=production npm run build`: `PASS` (`1.28s`, chunk riêng `genQuiz9to12Answers-BANBrTug.js`).
  - `node tests/sql/sql-playground-e2e.mjs`: `SQL_PLAYGROUND_E2E: PASS` (`0` console/page/4xx/5xx/409 errors, `typeB=0`).

## GĐ6 Phase C — Bổ sung Quiz 12 Window Functions (15 câu, 5 Bonus; kỳ cuối 104 → 119 câu) — **`PASS`** (2026-12-18)

- **Phạm vi:** Tạo `src/data/database/quiz12.json` (`15` câu, `q11–q15` `isBonus: true`, `reconstructedNote` theo D7), `src/data/database/quiz12Answers.js`, `tests/sql/fixtures/quiz-12-reference-sql.json`, `tests/sql/quiz12.test.mjs`; nối UI theo D5 (`DatabaseTestsView.jsx`, `SqlMockTestWorkspace.jsx` hiển thị ghi chú D7, `database-tests.css`, `databaseTestLabels.js`, `databaseAnswerLoaders.js`).
- **TDD & Kiểm chứng (Local / Emulator):**
  - Red trước Green: `tests/sql/quiz12.test.mjs` fail (`ENOENT` cho `quiz12.json`) trước khi sinh JSON/Answers.
  - Sau triển khai: `tests/sql/quiz12.test.mjs`: **2/2 PASS** (`15/15` khớp `expectedResultSet`, `24× random()` đạt, các assertion ý nghĩa độc lập cho Q1/Q2/Q3/Q8/Q9/Q14 đạt, `≥ 2` truy vấn sai mỗi câu bị từ chối; riêng Q1 theo GĐ6 §2 kiểm bằng 2 truy vấn sai cho kết quả khác + kiểm `ROW_NUMBER()` thiếu `ProductID` trên bảng đồng giá trong bộ nhớ); `tests/sql/*.test.mjs` (15 file, `VITE_APP_ENV=local-emulator`): **77 PASS, 0 FAIL, 1 SKIP**; `npm run lint`: **0 errors** (225 warnings); `VITE_APP_ENV=production npm run build`: **PASS** (1.29s, `quiz12Answers` là chunk riêng); `tests/sql/sql-playground-e2e.mjs`: **PASS** (`119` câu, 9 nhóm D5, ghi chú D7 + huy hiệu Bonus `q11–q15` hiển thị).
- **Báo cáo:** `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-18-dieu-phoi/GD6-PhaseC/attempt-01/BAO-CAO.md`.

## GĐ6 Phase B — Bổ sung Quiz 9, 10, 11 (30 câu; kỳ cuối 74 → 104 câu) — **`PASS`** (2026-12-18)

- **Phạm vi:** Đọc nguyên văn từ `/Users/zero/Desktop/FTU/3.1/DATABASE/Quiz/` (`quiz9-cte.md`, `quiz9.txt`, `Quiz 10 ...html`, `quiz 11-aggregate function.md`), tạo `src/data/database/quiz9.json`, `quiz10.json`, `quiz11.json`, `quiz9Answers.js`, `quiz10Answers.js`, `quiz11Answers.js`, `tests/sql/fixtures/quiz-9-11-reference-sql.json`, `tests/sql/fixtures/quiz-9-11-lms-examples.json`, `tests/sql/quiz9-11.test.mjs`, kèm chỉnh D2/D3 cho 9 câu (Q9-1, Q9-4, Q9-7, Q10-1, Q10-3, Q10-9, Q10-10, Q11-4, Q11-6) và nối UI theo thứ tự D5 (`DatabaseTestsView.jsx`, `databaseTestLabels.js`, `databaseAnswerLoaders.js`).
- **TDD & Kiểm chứng (Local / Emulator):**
  - Red trước Green: `tests/sql/quiz9-11.test.mjs` fail (`ENOENT` cho `quiz9.json`) trước khi sinh JSON/Answers.
  - Sau triển khai: `tests/sql/quiz9-11.test.mjs`: **2/2 PASS** (`30/30` khớp `expectedResultSet`, `30/30` khớp LMS với sai số `1e-6` và Q10-9 theo D3, `24× random()` đạt cho mọi câu có `LIMIT`, `≥ 2` truy vấn sai mỗi câu + đảo cột Q10-7 bị từ chối); `tests/sql/*.test.mjs` (14 file liệt kê tường minh, `VITE_APP_ENV=local-emulator`): **75 PASS, 0 FAIL, 1 SKIP**; `npm run lint`: **0 errors** (225 warnings); `VITE_APP_ENV=production npm run build`: **PASS** (1.34s, `quiz9Answers`, `quiz10Answers`, `quiz11Answers` nằm ở 3 chunk tách biệt); `tests/sql/sql-playground-e2e.mjs`: **PASS** (`104` câu, thứ tự 8 nhóm D5, Quiz 10 sai 3 lần hiện `Show answer` tiếng Anh).
- **Báo cáo:** `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-18-dieu-phoi/GD6-PhaseB/attempt-01/BAO-CAO.md`.

## GĐ6 Phase A — Bảng tra nạp đáp án theo `examId` (Quiz 9–12 & Gen Quiz 9–12) — **`PASS`** (2026-12-18)

- **Phạm vi:** Tách chuỗi `if/else` nạp đáp án trong `src/components/database/SqlMockTestWorkspace.jsx` (`handleToggleAnswer`) sang bảng tra `DATABASE_ANSWER_LOADERS` trong `src/utils/sql/databaseAnswerLoaders.js` chỉ cho 5 bộ hiện có (`database-mock-test-1`, `database-quiz-5`, `database-exercise-1`, `database-exercise-2`, `database-exercise-3`), giữ nguyên lazy dynamic `import()`, guard `activeQuestionIdRef`, luật Practice/3 lần Check sai; kỳ cuối giữ nguyên `74` câu / `5` nhóm.
- **TDD & Kiểm chứng (Local / Emulator):**
  - Red trước Green: `tests/sql/database-answer-loaders.test.mjs` fail (`ERR_MODULE_NOT_FOUND`) trước khi tạo `databaseAnswerLoaders.js`.
  - Sau triển khai: `tests/sql/*.test.mjs` (13 file liệt kê tường minh, `VITE_APP_ENV=local-emulator`): **73 PASS, 0 FAIL, 1 SKIP** (skip có sẵn ở `sqlite-wasm-fidelity.test.mjs` do thiếu `fidelity-report.json`); `npm run lint`: **0 errors** (225 warnings); `VITE_APP_ENV=production npm run build`: **PASS** (1.29s, 3 module đáp án nằm ở chunk riêng); `tests/sql/sql-playground-e2e.mjs`: **PASS** (kèm kiểm tra mới chuyển câu giữa lúc tải đáp án không rò đáp án cũ sang câu mới, `0` console/page error, `typeB=0`).
- **GitNexus:** `impact(handleToggleAnswer)` = `UNKNOWN` (đã xác nhận caller duy nhất qua `grep` là nút tại `SqlMockTestWorkspace.jsx:L675`); `detect_changes(scope: all)` trước commit chỉ gồm các file của Phase A.
- **Báo cáo:** `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-18-dieu-phoi/GD6-PhaseA/attempt-01/BAO-CAO.md`.

## Stage 5 (Phụ lục Đợt 2 2026-12-17 — Viết lại 13 ví dụ bảng tạm `#` sang bảng thường `Demo*` bắt đầu bằng `DROP TABLE IF EXISTS` chạy được trong SQL Playground) — **`IN PROGRESS`** *(working tree `10/10 PASS` & bảo toàn `18/18`; kiểm chứng trên cây `T8` và hash `C8`: xem báo cáo ngoài repo)* (2026-12-17)

- **Phạm vi & kết quả Giai đoạn A:**
  - Chốt bản nháp expected trước khi chạy (`pre-run-expected-draft.json`, SHA-256 `aeedfb423eaa65216892745445f1c415d3728ca64612b4b31199ba4fbeacc6ab`), kiểm chứng `0` trùng tên bảng `DemoCourse`/`DemoStudent`/`DemoLog`/`DemoTemp`/`DemoOldCourse` trong 3 fixture `.local/sql-dbs/`.
  - Chạy qua đường app (`transpileTsql(..., strictUnsupported: true)` + SQLite WASM + `registerSqliteFunctions`): đối chứng `70/70` dòng cũ giữ nguyên kết quả; `13/17` dòng viết lại PASS cả Run 1 và Run 2 lặp lại trên cùng DB (`lec08`: No 2, 3, 4, 5, 6, 11, 12; `lec12`: No 18, 19, 21, 23, 24, 25); `4` dòng giữ nguyên ví dụ cũ và nhãn `sqlserver_verified` (`(8, 7)` `DROP` kiểm bằng `OBJECT_ID`, `(8, 13)` `SAVE TRANSACTION`, `(12, 20)` `ALTER COLUMN`, `(12, 22)` `DROP TABLE` kiểm bằng `OBJECT_ID`). Thống kê mới: `83` `sqlite_verified`, `13` `sqlserver_verified`, `5` `doc_only`.
  - Hai SHA-256 được chủ dự án duyệt: `docs/database-cheatsheet/sql-commands-examples.md` = `80868588d8e35f76f123466067fa6215df8c503b2048d8d745001a62d67fda19`, `docs/database-cheatsheet/sql-commands-examples.expected.json` = `4a9c5b593883172d57af79cf0ba7d950ef351c9547b980ad0fd167ba08bb3f24`.
- **Đối chiếu SQL Server gián tiếp (`zc_readonly`, `127.0.0.1:1433`):** `fn_my_permissions` xác nhận chỉ đọc (`0` quyền ghi/quản trị). Chạy biến thể `#Demo*` cho `13/13` dòng (`11` DDL/DML bọc `BEGIN TRANSACTION ... ROLLBACK`, `2` TCL `(8, 11)` và `(8, 12)` trên kết nối riêng kết thúc với `@@TRANCOUNT = 0`): `13/13 PASS`, khớp expected đã khóa.
- **Kết quả Giai đoạn B trên working tree:**
  - TDD Red trước khi nhập dữ liệu (`70 !== 83`, `Unexpected examplesSource on lec08`).
  - Nhập dữ liệu vào `src/data/database/databaseCheatsheet.json` (SHA khi bỏ trường mở rộng vẫn giữ `c4f4e4739d559a8372ea8a9fb1639d04f18c7c06c62b9aeebebebf728c0fdb01`; card cũ giữ `1cfd118f...cbce8`) và `tests/sql/fixtures/database-cheatsheet-examples-expected.json` (`83` dòng).
  - `10/10` lệnh nghiệm thu PASS trên working tree (bao gồm kiểm tra lặp 2 lần `13/13` trong `database-cheatsheet-examples.test.mjs`, E2E `"Copy -> SQL Playground -> chạy lặp 2 lần"` cho `lec08-2` và `lec12-24` với `0` console/page error, và retry sạch cho `sql-playground-e2e.mjs` sau 1 lần Vite reload ở Scenario 8c).
  - Bảo toàn `18/18` file không được sửa + `2` file nguồn đã duyệt (`100%` SHA-256 khớp); GitNexus `NOT VERIFIED` (repo chưa index).
- **Kiểm chứng trên cây `T8` và hash `C8`:** xem báo cáo ngoài repo (`/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-17-cheatsheet-dot2/BAO-CAO-DOT2.md`).

## Stage 5 (Phụ lục Đợt 1b 2026-12-17 — Hiện toàn bộ nội dung bảng lệnh SQL & ẩn Lecture 10 khỏi giao diện; kèm commit cục bộ `C6`) — **`IN PROGRESS`** *(working tree `10/10 PASS` & bảo toàn 19/19; kiểm chứng trên cây `T7` và hash `C7`: xem báo cáo ngoài repo)* (2026-12-17)

- **Commit `C6` (Đợt 1):** `1496be5b33ab430d414396d03197e3466ed684b0` trên `main` (`HEAD^{tree} = T6 = c82973750be5a440f98275eae2bc999ec769af58`, cha `d62a13dffea9e14ce499365165fcd6287301509c`). Toàn bộ 10/10 lệnh Đợt 1 đã `PASS` trên export `T6` (`/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-17-cheatsheet-ui-dot1b/t6-verify/`, trong đó `#7` truyền `GIT_DIR` của repo và `#5` đạt ở lần chạy lại sau khi Vite khởi tạo `.vite/deps`), index trống, working tree giữ nguyên 5 file nhóm Firebase/env.
- **Thay đổi Đợt 1b (`ponytail` + `impeccable` + TDD):**
  - `src/components/database/DatabaseCheatsheetView.jsx` & `src/styles/database-cheatsheet.css`: bỏ cơ chế đóng/mở (bỏ `.zc-db-cs-row-btn`, `aria-expanded`, `aria-controls`, `hidden`, mũi tên `▸/▾`, state `expandedKeys`/snapshot `S`, `.zc-db-cs-row-explain-body`), luôn hiện đủ `No`, `Command`, `Explain`, `Lưu ý:`, khối ví dụ có tô màu, nút copy, `exampleNote` (nếu có) và nhãn `"Không chạy trong SQL Playground"`. Ở `≥ 768 px` nội dung thụt thẳng cột `Command` (`4.05rem`), ở `< 768 px` `Explain` xuống dòng ngay dưới lệnh và nội dung không thụt. Ẩn Lecture 10 bằng `HIDDEN_SECTION_IDS = new Set(['lec10'])` theo phê duyệt 17/12/2026 (còn 4 section, `100` dòng hiển thị, `31` nhãn; dữ liệu JSON/Markdown/expected/fixture/`SqlHighlight.jsx` giữ nguyên). `git grep` trên `src/` xác nhận 0 tham chiếu sót tới các class đóng/mở đã xóa.
  - `tests/sql/database-cheatsheet-e2e.mjs` & `tests/sql/sql-playground-e2e.mjs` (Scenario 8b): TDD Red trước khi sửa UI (`tdd-red-dot1b.log`: fail tại `.zc-db-cs-row-btn must be removed`, exit 1); áp dụng phương án 1 do chủ dự án chốt 17/12 (thay kiểm `<em>` trên `lec10-1` bằng `<code>/* comment */</code>` trên `lec09-12` và `0 <em>` trên 100 dòng hiển thị); bỏ ca đóng/mở và kiểm `100` dòng luôn hiển thị tại 3 nơi (`320`/`375`/`1440`) + `Tab` từ tìm kiếm qua 5 nút lọc tới `db-cs-copy-lec08-1`; Scenario 8b đo một lần đủ 10 tổ hợp với `requireVisible: true` cho `.zc-db-cs-row-explain`.
- **Kiểm chứng trên working tree & bảo toàn (trước khi dựng `T7`, `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-17-cheatsheet-ui-dot1b/wt-verify/`):**
  - `10/10` lệnh mục 3.1 `PASS` trên working tree (`database-cheatsheet.test.mjs` `3/3`, `database-cheatsheet-examples.test.mjs` `TZ=Asia/Ho_Chi_Minh` `2/2` — `70` ví dụ, `verify-database-cheatsheet-source.mjs` `101/101`, `--self-test` `6/6`, `database-cheatsheet-e2e.mjs` `PASS` 3 nơi + Programming smoke + 409 với `0` console/page error, `sql-playground-e2e.mjs` `PASS` + Scenario 8b 10 tổ hợp, `phase6/phase5/quiz5-and-midterm` `26/26`, `mock-test-1.test.mjs` `3/3`, `lint` `0` errors / `111` warnings, `build` `DatabaseCheatsheetView` `72.36 kB` gzip `19.85 kB`). Bảo toàn SHA-256 `19/19` file không sửa (`SqlHighlight.jsx`, `databaseCheatsheet.json`, 2 file `docs/database-cheatsheet/`, fixture, unit tests, verifier, `package*`, `.local/sql-dbs/*`, 5 file Firebase/env). GitNexus (`list_repos` `total: 0`): **`NOT VERIFIED`** (thay bằng `git grep`). Kiểm chứng trên cây `T7` và hash `C7`: xem báo cáo ngoài repo.

## Stage 5 (Phụ lục Đợt 1 2026-12-17 — Thiết kế lại Database Cheatsheet theo Bố cục C, tô màu SQL, nhãn tiếng Việt & cập nhật dòng `(12, 7)`) — **`PASS`** (Local/Emulator — TDD Red → Green, 10/10 lệnh nghiệm thu `PASS`, `database-cheatsheet-e2e.mjs` `PASS` cả 3 nơi + Programming smoke + ca âm 409, `sql-playground-e2e.mjs` `PASS` gồm Scenario 8b 10 tổ hợp WCAG `requireVisible: true`, `database-cheatsheet-examples.test.mjs` `PASS` ở cả `Asia/Ho_Chi_Minh` và `Etc/GMT+12`, `lint` `0` errors/`111` warnings, `build` `DatabaseCheatsheetView` `73.14 kB`, bảo toàn 100%; GitNexus `NOT VERIFIED`; Production `NOT VERIFIED`) (2026-12-17)

- **HEAD & Phê duyệt:** `d62a13dffea9e14ce499365165fcd6287301509c` (`main`, chưa commit/push/deploy; working tree ban đầu giữ nguyên 5 file nhóm Firebase/env). Căn cứ phê duyệt 15–16/12/2026 & điểm dừng 2A ngày 17/12/2026: giữ 101 dòng lệnh SQL (Lecture 08–12), nâng dòng `(12, 7)` `OFFSET ... FETCH` lên `sqlite_verified` (SHA đã duyệt: `docs/database-cheatsheet/sql-commands-examples.md` = `baaa639284893a7c3444124ccad49ff6006b26a715356abe31ec970e305c8861`, `docs/database-cheatsheet/sql-commands-examples.expected.json` = `5bb467f13b37623427127dbf13571e5520c7dda9b919f0a0001b98bbbb1fcac4`), chuyển giao diện sang bố cục C (hàng gọn bấm để mở), tô màu SQL bằng `@codemirror/lang-sql` + `@lezer/highlight`, đổi nhãn sang `"Không chạy trong SQL Playground"` (không nhắc Moodle/chú thích đầu trang). Nhóm ~19 ví dụ `#tạm` và cập nhật hàng loạt thuộc Đợt 2 (ngoài phạm vi).
- **Mục 2A & Kiểm chứng dữ liệu (`zc-evidence/2026-12-17-cheatsheet-ui-dot1/2a-app-run-101.json`):**
  - Rà soát đủ 101 dòng theo đúng trình tự `transpileTsql({strictUnsupported:true})` → SQLite WASM + `registerSqliteFunctions`: đối chứng `69/69` dòng cũ khớp; `(12, 7)` trả đúng `[[11,null],[12,null],[13,null],[14,null],[15,null]]` (`autocommit=1`); `0` dòng khác chuyển trạng thái (`26` dòng `sqlserver_verified` còn lại chưa đạt, `5` `doc_only`). Thống kê mới: `70` `sqlite_verified`, `26` `sqlserver_verified`, `5` `doc_only`. Bỏ khóa ví dụ trong `databaseCheatsheet.json` vẫn giữ SHA G2 `c4f4e4739d559a8372ea8a9fb1639d04f18c7c06c62b9aeebebebf728c0fdb01`; card cũ `1cfd118f11ae0b12c00f6b1c47e0f4c48c54af5437a698f34a2c88d9a6ecbce8` không đổi.
- **Thay đổi giao diện & test (`ponytail` + `impeccable` + TDD):**
  - Tạo `src/components/database/SqlHighlight.jsx` dùng `MSSQL` (`@codemirror/lang-sql`) + `highlightCode`/`tagHighlighter` (`@lezer/highlight`) xuất mảng `<span>` React (4 lớp `.zc-sql-tok-keyword`, `.zc-sql-tok-fn`, `.zc-sql-tok-string`, `.zc-sql-tok-number`, không `dangerouslySetInnerHTML`, fallback text thô).
  - Cập nhật `src/components/database/DatabaseCheatsheetView.jsx` & `src/styles/database-cheatsheet.css`: bỏ bảng 6 cột, `#db-cs-cmd-ref-heading`, caption, vùng cuộn ngang; nhóm theo Category `<h4>`, `<article data-testid="db-cs-row-<sid>-<no>">` với `<button>` native (`aria-expanded`/`aria-controls`) và panel `hidden` khi đóng; `Explain` 1 dòng `…` ở desktop (`≥ 768px`) chuyển xuống `.zc-db-cs-row-explain-body` ở mobile (`< 768px`); `pre.zc-db-cs-example-pre` tắt ligature (`none`), `white-space: pre-wrap; overflow-wrap: anywhere`, nền `--bg-base` đảm bảo tương phản ≥ `4.58:1` ở cả 6 theme; quy tắc ảnh chụp tìm kiếm `S` ↔ `S ∪ khớp`; nhãn `"Không chạy trong SQL Playground"` trên 31 dòng `sqlserver_verified`/`doc_only`. Grep `src/` xác nhận `0` tham chiếu sót tới class bảng cũ bị xóa.
  - Cập nhật `tests/sql/database-cheatsheet-e2e.mjs` (TDD Red trước khi sửa UI tại `tdd-red-cheatsheet-e2e.log`: fail đúng `#db-cs-cmd-ref-heading`) và Scenario 8b + tham số tùy chọn `{ matrix, requireVisible }` trong `runFixedSurfaceAudit` của `tests/sql/sql-playground-e2e.mjs` (chỉ kiểm 8b với `requireVisible: true` chia desktop/tablet 8 tổ hợp + mobile 2 tổ hợp; giữ nguyên mọi lời gọi khác).
- **Nghiệm thu cuối (10/10 lệnh `PASS`, bằng chứng tại `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-17-cheatsheet-ui-dot1/`):**
  - Baseline `sql-playground-e2e.mjs` trên `HEAD` `d62a13d`: **`PASS`** (exit 0).
  - (1) `database-cheatsheet.test.mjs`: **`3/3 PASS`**; (2) `database-cheatsheet-examples.test.mjs` (`TZ=Asia/Ho_Chi_Minh` `utc_date=2026-12-17` & `TZ=Etc/GMT+12` `local_date=2026-12-16 ≠ utc_date=2026-12-17`): **`2/2 PASS`** cả hai lần (`70` ví dụ); (3) `verify-database-cheatsheet-source.mjs`: **`101/101`** cả nguồn & ví dụ; (4) `database-cheatsheet-e2e.mjs --self-test`: **`6/6 PASS`**; (5) `database-cheatsheet-e2e.mjs`: **`PASS`** Dashboard + Midterm modal + Mock Test modal (`320`/`375`/`1440` không tràn ngang 3 lớp, 6 theme Dashboard, copy, phím, Case A/B, Programming smoke, ca âm 409, `0` console/page error); (6) `sql-playground-e2e.mjs`: **`PASS`** (`sqlWorker4xx5xxCount=0`, `firestoreCommit409Count=0`, `sqlPhaseConsoleErrorCount=0`, `pageErrorCount=0`, Scenario 8b 10 tổ hợp WCAG `PASS`); (7) `phase6/phase5/quiz5-and-midterm`: **`26/26 PASS`**; (8) `mock-test-1.test.mjs`: **`3/3 PASS`**; (9) `npm run lint`: **`0` errors, `111` warnings** (bằng baseline); (10) `VITE_APP_ENV=production npm run build`: **`PASS`** (`DatabaseCheatsheetView` `71.18 kB` → `73.14 kB`, gzip `20.16 kB`; `@codemirror/lang-sql` `MSSQL` nằm trong chunk chung `index-*.js`).
  - **Bảo toàn & cấu hình:** 5 file Firebase/env, `package.json`, `package-lock.json`, `.local/sql-dbs/*` và code Phần C giữ nguyên SHA-256 baseline; `phase-ledger.md` khớp từng byte với bản sao baseline sau khi trừ khối mới; không còn tiến trình chạy ngầm hay `firebase-export-*`/`.wrangler` mới. GitNexus (`list_repos` `total: 0`): **`NOT VERIFIED`** (đã dùng `git grep`).

## Stage 5 (Phụ lục 2026-12-17 — Thống nhất mốc giờ địa phương của `GETDATE()` và `CURRENT_TIMESTAMP` trong bộ chuyển T-SQL) — **`PASS`** (Local/Emulator — chứng minh lệch ngày trong SQLite WASM `2026-12-17` vs `2026-12-16` ở cả `TZ=Etc/GMT-14` và `TZ=Asia/Ho_Chi_Minh`, `12/12` suite `86 pass, 0 fail, 1 skip` có sẵn, `database-cheatsheet-examples.test.mjs` `2/2 PASS` cả 2 TZ, `lint` `0` errors/`111` warnings, `check-config` `0` errors, `build` `0` rò đáp án, `sql-playground-e2e` & `ai-panel-e2e` `PASS`; GitNexus & Production `NOT VERIFIED`) (2026-12-17)

- **HEAD & Phê duyệt:** `78eede08d701556a60a6f303db4b4f840aba8aea` (`main`, sau `C3`, chưa commit/push/deploy). Căn cứ phê duyệt 16/12 19:39 và 17/12 01:20, 01:21 (`"Giờ máy người học (local)"`), 01:31 VN: thống nhất `GETDATE()` và `CURRENT_TIMESTAMP` theo giờ địa phương (`YYYY-MM-DD HH:MM:SS`), **đánh dấu phát hiện theo dõi `GETDATE` của Phần C (ví dụ `11:17` lệch ngày 0h–7h VN) là đã xử lý**; giữ nguyên 3 phát hiện Phần C còn lại, dữ liệu/test Cheatsheet (`L-CS` bảo toàn từng byte), Programming, Auth/Rules/R2.
- **Nguyên nhân gốc & Thay đổi (`ponytail` + `systematic-debugging` + TDD):**
  - `src/utils/sql/tsqlTranspiler.js`: `GETDATE()` đã chuyển sang `DATETIME('now', 'localtime')` nhưng `CURRENT_TIMESTAMP` chưa được chuyển nên SQLite trả UTC, còn hàm `getdate` đăng ký sẵn trong `sqliteFunctions.js` gọi `formatUtcDate(new Date(), true)` (UTC kèm `.mmm`). Đã bổ sung quy tắc token `CURRENT_TIMESTAMP` không dấu `()` trong `rewriteTokenList` (bỏ qua sau `.` và `AS`; định dạng chuỗi/comment/`[CURRENT_TIMESTAMP]`/`"CURRENT_TIMESTAMP"` giữ nguyên; bọc `(DATETIME('now', 'localtime'))` sau `DEFAULT` cho `CREATE TABLE`). *Ghi nhận `ALTER TABLE ... ADD COLUMN ... DEFAULT CURRENT_TIMESTAMP`:* transpiler cho ra `DEFAULT (DATETIME('now', 'localtime'))`; SQLite WASM chấp nhận khi bảng rỗng và báo `SQLITE_ERROR: Cannot add a column with non-constant default` khi bảng đã có dòng (ngoài phạm vi sửa).
  - `src/utils/sql/sqliteFunctions.js`: thêm `formatLocalDateTime(d)` định dạng local `YYYY-MM-DD HH:MM:SS` và đổi `register('getdate', 0, ...)` sang dùng hàm này.
  - `tests/sql/tsql-transpiler.test.mjs` & `tests/sql/sqlite-wasm-fidelity.test.mjs`: thêm test cho biểu thức/nhận dạng ngữ cảnh `CURRENT_TIMESTAMP`, `GETDATE() === CURRENT_TIMESTAMP` và `DATEDIFF = 0`, `getdate()` đăng ký sẵn theo đồng hồ local không chờ chập chờn giây, và `CREATE TABLE ... DEFAULT CURRENT_TIMESTAMP` + `INSERT`.
- **Kiểm chứng & Bằng chứng (`/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-17-getdate/`, báo cáo `/Users/zero/Desktop/PROJECT/zc-evidence/reports/getdate-current-timestamp.md`):**
  - Tiền điều kiện lệch ngày SQLite WASM (`01-pre-red-sqlite-tz-check.log`, `03-pre-green-sqlite-tz-check.log`): với `TZ=Etc/GMT-14`, `DATE('now','localtime') = '2026-12-17'` ≠ `DATE('now') = '2026-12-16'`.
  - TDD Red (`02-tdd-red.log`, `TZ=Etc/GMT-14`): fail `5` ca (`11:17: got -1, want 0` + 4 ca mới) → Green (`04-tdd-green.log`, `19` test: `18 pass, 0 fail, 1 skip`). Nghiệm thu chính `database-cheatsheet-examples.test.mjs` (`05-accept-skew-tz.log` dưới `TZ=Etc/GMT-14` và `06-accept-vn-tz.log` dưới `TZ=Asia/Ho_Chi_Minh` lúc `01:34:59 +0700`, cả hai đều lệch ngày với UTC `2026-12-16`): **`2/2 PASS`**.
  - Hồi quy cuối: **12/12 suite** (`final-12-suites.log`: `87` test, `86 pass, 0 fail, 1 pre-existing skip` trong `sqlite-wasm-fidelity.test.mjs`), `lint` (`0` errors, `111` warnings, `186` files), `check-config` trước & sau ledger (`0` errors), production `build` (`1.54s`, `OTHER_CHUNK_LEAK_TOTAL: 0`), `sql-playground-e2e.mjs` (`PASS`), `ai-panel-e2e.mjs` (`PASS`, `capturedAiRequests=14, typeB=0, themes=6x3`). GitNexus (`list_repos` `total: 0`): **`NOT VERIFIED`** (thay bằng `grep` trong `00-impact-grep.log`).

## Stage 5 (Phụ lục 2026-12-17 — Thông báo Check tiếng Anh cho môn Database, giữ nguyên luật mở đáp án hiện có) — **`PASS`** (Local/Emulator — toàn bộ 11 suite không §6 `80/80 pass, 1 skip`, `lint` `0` errors/`111` warnings, `build` `0` rò đáp án, `sql-playground-e2e` & `ai-panel-e2e` `PASS`, `impeccable` 6×2 `24/24` `0` lỗi; suite thứ 12 `database-cheatsheet-examples.test.mjs` `FAIL` khớp baseline §6 tại ca `11:17` 00:07–00:09 VN; Production **`NOT VERIFIED`**) (2026-12-17)

- **HEAD & Phê duyệt:** `f7d470ffcf17c406e77f751714a873157c1f5f37` (`main`, sau `27cba63`, chưa commit/push/deploy). Phê duyệt 16/12 20:15, 21:40, 21:42, 23:55, 23:58 và 17/12 00:01, 00:03 VN: đổi sang tiếng Anh cho verdict từng câu, `Correct answer:`/`Explanation:`, nhãn tổng hợp `Correct / Incorrect / Unanswered`, badge `Correct / Incorrect / Unanswered` và thông báo Check/nút `Show answer`/`Hide answer` ở Mock Test 1 & Quiz 5; **không** thêm bộ đếm Check sai, dòng nhắc Hint hay `Show answer` cho Mid-term (giữ hiện đáp án đúng/giải thích ngay sau Check, Hint mở trước Check, Q19–Q20 giữ nguyên, badge `Giải thích tự soạn — chờ Owner duyệt` giữ nguyên); giữ nguyên Mock Test 1/Quiz 5 (`getSqlMockHelpUnlockState`, ngưỡng 1/3, `shouldCountFailedSqlCheck`), Practice (`Xem đáp án tham khảo`), và ngoại lệ Programming (`src/pages/Workspace.jsx`, `src/components/ProblemDescription.jsx` — căn cứ tại dòng 250 ledger dưới, không sửa).
- **Thay đổi (`ponytail` + TDD):**
  - `src/utils/sql/midtermQuizGrader.js`: chuyển toàn bộ `reason` của `gradeMidtermQuestion` (mọi dạng câu + inactive fallback + ungraded + thiếu khóa + unsupported type) sang tiếng Anh; giữ nguyên mọi trường trả về (`pass`, `unanswered`, `ungraded`, `correctDisplay`, `explanation`, `explanationSource`).
  - `src/components/database/MidtermQuizWorkspace.jsx`: chuyển `reason: 'Unanswered'`, breakdown `Correct: / Incorrect: / Unanswered:`, status badge `Correct / Unanswered / Incorrect`, nhãn `Correct answer:` và `Explanation:`; giữ nguyên `Giải thích tự soạn — chờ Owner duyệt` và khối Q19–Q20.
  - `src/components/database/SqlMockTestWorkspace.jsx`: chuyển `'Please enter a SQL query before checking.'`, `'Last failed Check:'`, `'Loading answer...'`, `'Show answer'`/`'Hide answer'` (giữ Practice `'Đang tải đáp án...'`, `'Xem đáp án tham khảo'`/`'Ẩn đáp án tham khảo'`).
  - `tests/sql/quiz5-and-midterm.test.mjs` & `tests/sql/sql-playground-e2e.mjs`: TDD Red (`01-tdd-red-unit.log`, fail đúng ở `'Bạn chưa chọn đáp án nào.'`) → Green (`02-tdd-green-unit.log`, `18/18`); cập nhật assertion breakdown/badge và bổ sung kiểm E2E tiếng Anh cho Check/Hint/Show-Hide answer của Mock Test 1, Quiz 5 và Mid-term Quiz 7 & Quiz 3 (giữ nguyên import & Scenario 8b Cheatsheet có sẵn).
- **Kiểm chứng cuối & bằng chứng (`/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-16-check-tieng-anh/`, báo cáo `/Users/zero/Desktop/PROJECT/zc-evidence/reports/check-tieng-anh-3-lan.md`):**
  - Baseline §6 (`00:07:38 +0700`, `00-baseline-cheatsheet-examples.log`) và hồi quy cuối (`00:09:15 +0700`, `final-12th-cheatsheet-examples.log`): cùng thất bại tại `11:17: got -1, want 0` (`database-cheatsheet-examples.test.mjs:71:12`), không có sai lệch mới.
  - 11 suite còn lại (`final-11-suites.log`): `81` test (`80 pass, 0 fail, 1 skip` có sẵn trong `sqlite-wasm-fidelity.test.mjs`). `npm run lint` (`final-lint.log`): `0` errors, `111` warnings (`186` files). `node tools/agents/check-config.mjs` (`final-check-config.log`, `post-ledger-check-config.log`): `0` errors. `VITE_APP_ENV=production npm run build` (`final-build.log`): `0` rò đáp án ngoài 4 chunk.
  - `node tests/sql/sql-playground-e2e.mjs`: lượt 1 (`final-e2e-sql-attempt1.log`) qua toàn bộ Scenario 1–8 nhưng gặp lỗi Vite `504` (`Outdated Optimize Dep` ở `/node_modules/.vite/deps/@codemirror_lang-sql.js`); chạy lại (`final-e2e-sql.log`) **`PASS`** (`0` console/page/worker/409/typeB). `node tests/ai/ai-panel-e2e.mjs` (`final-e2e-ai.log`): **`PASS`** (`capturedAiRequests=14, typeB=0, themes=6x3`).
  - `impeccable` 6×2 (`impeccable-audit.log`, `screens/`): lần đầu (`impeccable-audit-attempt1.log`) bị transition 0.2s làm `375px` đo sớm 3 ca; sau khi chờ `document.getAnimations().finished` giống harness repo, toàn bộ `24/24` tổ hợp (`6` theme × `2` viewport × `2` màn hình) **`PASS`** (`0` overflow, `0` clipped, min contrast `4.95:1`–`17.85:1`, `4` ảnh đại diện). GitNexus (`list_repos` `total: 0`): **`NOT VERIFIED`** (thay bằng `grep` trong `00-impact-grep.log`).

## Stage 5 (Phụ lục 2026-12-16 — Notes 409 Giai đoạn 4 & 4b: Sửa điều kiện xung đột trong `syncNoteToFirestore`) — **`PASS`** (Local/Emulator — Verdict R14: **`PASS`** `11/11`; Verdict Ca 10: **`PASS`** `3/3` với ngoại lệ 403 trung gian §0.1 GĐ4b; Verdict tổng GĐ4: **`PASS`** với toàn bộ R1–R14 & I1–I5 đạt; S7 **`BLOCKED`** theo ngoại lệ §0.2 GĐ2; Production **`NOT VERIFIED`**) (2026-12-16)

- **HEAD & Checkout:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (`main`, chưa commit/push/deploy). Bằng chứng GĐ4/GĐ4b lưu tại `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-14-notes-409/phase4/` (`OUT/`, `RUN_OUT=$OUT/runs`).
- **Sửa verdict GĐ3 (không sửa file báo cáo/mục ledger GĐ3):** **Verdict GĐ3 được sửa thành `FAIL` về toàn vẹn dữ liệu (R12).** Căn cứ: chủ dự án (qua review của Claude) phát hiện Ca 6 trong `tests/notes/notes-migration-concurrency-e2e.mjs` đặt `updatedAt` remote ở tương lai (`now + 3_600_000`); **Codex** tái hiện đường ghi đè ở cấp hàm với Firestore giả lập (`remote` rev 3 lúc `now − 30s`, `local` rev 1 lúc `now − 60s`, người dùng sửa lúc `now` → reconcile tạo bản sao local cũ nhưng `persist()` `setDoc` đè thẳng remote lên rev 4 do nhánh xung đột `notesStorage.js` đòi `remoteRev > knownLocalRev && remoteUpdated > localUpdated`); Ca 6b trình duyệt chưa được xác minh trước GĐ4 (bị sandbox chặn cổng loopback).
- **Căn cứ & Phê duyệt GĐ4/GĐ4b:**
  - 16/12/2026, 13:36 VN: Chủ dự án duyệt sửa điều kiện xung đột trong `syncNoteToFirestore` dù ảnh hưởng `persist()`.
  - 16/12/2026, 13:41 VN: Chốt phạm vi **I1 áp dụng cả khi thiết bị/tab khác ghi xen giữa lúc đọc và ghi** với ngoại lệ §0.2 dùng thao tác nguyên tử (`runTransaction`) trong `syncNoteToFirestore`.
  - 16/12/2026, 14:30 VN (GĐ4b lượt 1): Chủ dự án chọn **"Nhận 403, anh tự cài R14"** — cấp ngoại lệ cho response `HTTP 403 / PERMISSION_DENIED` ở **bước trung gian** của riêng Ca 10 với 4 điều kiện §0.1 và tự cài `@firebase/rules-unit-testing@5.0.2` trong `tools/firebase/` (tạo mới `?? tools/firebase/package-lock.json`, được giữ nguyên).
  - 16/12/2026, 14:37 VN (GĐ4b lượt 2): Chủ dự án chọn **"Có, thêm assertion và chạy Ca 10"** (§0.2) — chỉ thêm 4 dòng assertion kiểm `content` bản sao A trước và sau khi gửi lại (`'<p>Base v1</p>'` và khác `'<p>Device B won</p>'`) vào Ca 10 của `tests/notes/notes-migration-concurrency-e2e.mjs` (`54814feb...`, diff `RUN_OUT/ca10-assertion.diff`).
- **TDD Red (`01-unit-red`, `02-browser-red`):**
  - Unit (`tests/notes/notes-sync-conflict.test.mjs`, ESM loader mock `firebase/firestore` không thêm dependency): 4/5 ca `FAIL` đúng lý do (clock thật `now − 30s` ghi đè rev 3 → 4; `delta = 0`; `I1-race` ghi đè `'Device B v2'`; `I5`), `I3` `PASS`.
  - Trình duyệt (`tests/notes/notes-migration-concurrency-e2e.mjs` trên mã GĐ3, giữ nguyên Ca 1–6): Ca 1–6, 7 `PASS`; **Ca 6b `FAIL`** (`remote overwritten by [{"flow":"persist","nextRevision":4}]`), **Ca 8 `FAIL`** (`External device rev 2 overwritten to 3`), **Ca 9 `FAIL`** (`remote revision overwritten to 5`), **Ca 10 `FAIL`** (`Device B rev 2 overwritten to 3`).
- **Thay đổi kỹ thuật (`OUT/notesStorage.js.phase4.diff`, `OUT/Notes.jsx.phase4.diff`, `OUT/harness-after.diff`, `RUN_OUT/ca10-assertion.diff`):**
  - `src/utils/notesStorage.js` (`7d70783e...`): bỏ tham số `{ recordSessionOnConflict }`, giữ `enqueueNoteSync` (sửa chuỗi `.catch(() => { }).finally(...)` tránh `unhandledRejection`), kiểm tra nhanh `getDoc` cho no-op cùng nội dung, thực hiện `runTransaction(db, ...)` đọc-kiểm-ghi nguyên tử phân nhánh hoàn toàn theo `remoteRev > knownLocalRev` (bất kể đồng hồ, đạt I1/I4), chống trùng I5 nguyên tử trong cùng transaction qua `tx.get(conflictRef)` với ID xác định `buildConflictId(noteId, baseRev, title, content, tags, canonicalSource)`, không nâng `sessionSyncedState` quá `baseRev` khi tạo bản sao xung đột, và thử lại có giới hạn (`txAttempt <= 3`, giữ nguyên `baseRev` + nội dung gửi) khi `aborted`/`failed-precondition` hoặc `permission-denied` mà `getDoc` xác nhận `checkRev > lastAttemptRemoteRev` (xóa import `setDoc` dư).
  - `src/pages/Notes.jsx` (`e3b1e7da...`): thêm `dirtyNoteIdsRef` (xóa khi đổi UID, đánh dấu trong `updateNote`), cập nhật `persist()` kiểm `localEditedWhileInFlight` **trước** `if (synced.conflictCopy)` (C2) và giữ base revision khi đang sửa dở trong nhánh xung đột, cập nhật `migrateAndFlushOnce` bước 3 (`syncResolutions` + `reconcileConflicts` dùng `prev` trực tiếp trong `setNotes`, sửa C1 & C3, giữ `saveLocalNotes` trước `setNotes`), và sửa `onSnapshot` merge (`Notes.jsx:608`) chỉ theo `(remote.revision || 1) > (merged[index].revision || 1) && !dirtyNoteIdsRef.current.has(remote.id)` (I3/I4).
  - `tests/notes/notes-sync-conflict.test.mjs` (`d62d58db...`, 6 unit ca), `tests/notes/notes-migration-concurrency-e2e.mjs` (`54814feb...`, Ca 1–10 gồm Ca 6b, Ca 7–10, `[điểm đo]` `runTransaction`, và 4 assertion `content` Ca 10), và `OUT/harness-after/` (cập nhật `[điểm đo]` và bổ sung `Ca6b` + `verifyCa6b`).
- **Kết quả kiểm chứng cuối (`OUT/runs/` — mã sản phẩm `Notes.jsx` `e3b1e7da...`, `notesStorage.js` `7d70783e...` không đổi qua GĐ4b):**
  - Unit (`08-unit-green-final`): **`PASS` `6/6`** (I1/I2/I4, I4 `delta=0`/future, `I1-race`, I3, I5, `I1-race permission-denied recovery vs fail-closed`).
  - **R1 & Ca 10 (`31-ca10-1`, `32-ca10-2`, `33-ca10-3` — chạy toàn file 3 lượt liên tiếp sau bổ sung assertion §0.2):** Cả 3/3 lượt đều **`11/11 PASS` (`EXIT_CODE=0`)**. **Verdict Ca 10 = `PASS`** với ngoại lệ 403 bước trung gian §0.1 GĐ4b: đạt đủ điều kiện 1 (`lines 793–808, 811`), điều kiện 2 (`1` lần `HTTP 403 / PERMISSION_DENIED` mỗi lượt ở `raceCommits`), điều kiện 3 (`line 850`, `reads=[1,2,2]`), điều kiện 4 (doc gốc rev `2`, tiêu đề/nội dung B `lines 818–819, 843–845`; `1` bản sao `lines 817, 820, 838, 846`; tiêu đề bản sao của A `lines 821, 847`; và `content` bản sao A bằng `'<p>Base v1</p>'`, khác `'<p>Device B won</p>'` cả trước & sau gửi lại ở `lines 822–823, 848–849`). (Ba lượt `09-r1-1`..`11-r1-3` trước đó cũng `11/11 PASS` tham khảo).
  - **R2 (`phase4-migration.test.mjs`):** **`PASS` `14/14`** (`16-r2-phase4`).
  - **R3 & R4 (`12-harness-after --assert`):** **`PASS`** S1–S5 (`0` commit 409 Notes, `wrapper <= 1`, `migrate <= 1`) và `NEG409` (`0` vi phạm); S6 xuyên tab ghi nhận `notesCommit409=1` (K1 toàn vẹn).
  - **R5 (`notes-panel-e2e.copy.mjs` — 3 lượt):** **`PASS` `3/3`** (`24-r5-1`, `25-r5-2`, `26-r5-3`, cả 3 lượt đạt thay vì fail baseline dòng `323`, không cần kích hoạt ngoại lệ §0.2; sửa so `updatedAt` ở `onSnapshot` dòng `608` loại bỏ race ghi đè `createNote()`/`updateNote`).
  - **R6 (`database-cheatsheet-e2e.mjs`):** `--self-test` **`PASS` `6/6`** (`21-r6-selftest`); bản đầy đủ **`PASS`** (`22-r6-full`, `CS_SOURCE_MD` SHA-256 `03bd5db3...aebc`). **Ngoại lệ A–D trong `database-cheatsheet-e2e.mjs` không còn bị kích hoạt** (`0` lần, `separatedNotes409: 0` trên mọi màn hình tại `OUT/runs/22-r6-full/run.log`).
  - **R7 (`sql-playground-e2e.mjs`):** **`PASS`** (`23-r7-sqlpg`, `firestoreCommit409Count=0`, `sqlWorker4xx5xxCount=0`, `pageErrorCount=0`).
  - **R8 (`npm run lint`):** **`PASS`** `0` errors, `111` warnings (`17-r8-lint`, bằng baseline).
  - **R9 (`VITE_APP_ENV=production npm run build`):** **`PASS`** (`18-r9-build`, `1.38s`; chỉ kiểm biên dịch, production `NOT VERIFIED`).
  - **R10 (`check-config.mjs`):** **`PASS`** `0` errors (`19-r10-check-config`).
  - **R11 (`phase5-regression.test.mjs`):** **`PASS` `8/8`** với biến emulator (`20-r11-phase5`; bằng chứng lỗi `EnvGuard` khi chạy trần trước patch ở `phase3/runs/20-r11-prepatch-proof`).
  - **R12 (Toàn vẹn dữ liệu I1–I5):** **`PASS`** — `independent-verification.json` (`12-harness-after`), `S1`, `S2K2`, `S2K3`, `S5`, `S6`, `S8i` (`b1=true, b2=1`), `S8ii`, `Ca6b`, cùng Ca 10 (`31`–`33`) và unit (`08`) đều đạt trọn vẹn I1–I5.
  - **R13 (Audit §5 + C1–C3):** **`PASS`** — không còn phát hiện trong quyền §0.1; caller xác nhận qua `git grep` (`OUT/callers-after-edit.txt`), GitNexus `NOT VERIFIED`.
  - **R14 (`tests/firebase/security.test.mjs` — GĐ4b lượt 2):** Kiểm tra đầu vào `OUT/runs/34-r14-entry-check-2.txt` xác nhận `@firebase/rules-unit-testing@5.0.2` đã cài, `HASH_MISMATCH_COUNT=0`, `git status` chỉ có thêm `tools/firebase/package-lock.json`. Chạy toàn file trên emulator cô lập `18080/19099` với rules thật (`unset FIREBASE_BASELINE`, `firestore.rules` `fc3a459b...`, `demo-zerocoder-r2`, cả hai `require.resolve` nằm trong `tools/firebase/node_modules/`, diff tại `RUN_OUT/r14-security.test.copy.diff`) tại `OUT/runs/28-r14-security-full/run.log`: **Verdict R14 = `PASS` (`11/11`, `EXIT_CODE=0`)**.
  - **S7 & các mục chờ quyết định:** S7 **`BLOCKED`** (ngoại lệ §0.2 GĐ2; production `NOT VERIFIED`); quyết định §3 mục 1, 2, 5 GĐ2 vẫn giữ nhãn chờ chủ dự án xác nhận lại (nếu cần chốt thêm).

## Stage 5 (Phụ lục 2026-12-16 — Notes 409 Giai đoạn 3: Sửa lỗi ghi đè bản remote S8 theo phương án S8-2) — **`PASS`** (Local/Emulator; ngoại lệ GĐ2 §0.2 cho R5 & S7; Verdict GĐ2 giữ nguyên **`FAIL`** về toàn vẹn dữ liệu; Production **`NOT VERIFIED`**) (2026-12-16)

- **HEAD & Checkout:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (`main`, chưa commit/push/deploy). Bằng chứng GĐ3 lưu tại `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-14-notes-409/phase3/` (`OUT/`).
- **Căn cứ & Phạm vi:** Chủ dự án duyệt **phương án S8-2** ngày 16/12/2026, 12:38 (giờ Việt Nam). Mục GĐ2 giữ nguyên verdict **`FAIL`** về toàn vẹn dữ liệu.
- **TDD Red (`OUT/runs/02-regression-red/`):** Bổ sung Ca 5 (`Ca S8`) và Ca 6 (`Ca giữ chỉnh sửa`) vào `tests/notes/notes-migration-concurrency-e2e.mjs` (giữ nguyên Ca 1–4). Trên mã đầu GĐ3: Ca 1–4 `PASS`, **Ca 5 (`Ca S8`) `FAIL`** đúng lý do (`remote revision overwritten to 4`), **Ca 6 (`Ca giữ chỉnh sửa`) `FAIL`** (`origWrites=[{"flow":"persist","nextRevision":4}]`).
- **Thay đổi kỹ thuật & Kích hoạt quyền dự phòng §0.1.3:**
  - `src/pages/Notes.jsx` (bước 3 `migrateAndFlushOnce`, lines 509–551): áp dụng S8-2 tương tự `persist()` (khi `synced?.conflictCopy` có giá trị, cập nhật note gốc trong `localStorage` và state sang `{ ...item, ...synced, conflictCopy: undefined }` cùng bản sao xung đột, giữ thứ tự `saveLocalNotes` trước `setNotes` khi `!accountChanged()`), kèm kiểm tra riêng `isEditedWhileInFlight` (lines 526–532, 539–541: so `updatedAt`, `content`, `title` của bản `localStorage`/state với bản `submitted`) để không ghi đè chỉnh sửa mới khi đang chờ.
  - **Kích hoạt quyền dự phòng §0.1 mục 3 (`OUT/notesStorage-contingency-trigger.txt`):** Sau khi sửa `Notes.jsx`, `03-regression-after-notes` chứng minh Ca 1–5 (gồm `Ca S8`) `PASS` và `04-harness-after` đạt `0` vi phạm, nhưng Ca 6 vẫn `FAIL` do `migrateAndFlushOnce` gọi `syncNoteToFirestore` gặp dòng `src/utils/notesStorage.js:746` ghi `sessionSyncedState` lên `remoteRev=3`, khiến `persist()` xếp hàng ngay sau nâng `knownLocalRev=3` và ghi đè remote lên `revision: 4`. Sửa tối thiểu 2 dòng trong `src/utils/notesStorage.js` (`692, 746`): thêm `{ recordSessionOnConflict = true } = {}` mặc định `true` (giữ nguyên 100% hành vi `persist()`) và chỉ truyền `{ recordSessionOnConflict: false }` từ `migrateAndFlushOnce` (`Notes.jsx:514`). Đã cập nhật `OUT/harness-after/collector.mjs` + `scenarios.mjs` (`OUT/harness-after.diff`) cho tiêu chí green S8 mới (1–4) và `B1–B2`.
- **Kết quả kiểm chứng cuối cùng (`OUT/runs/` — toàn bộ có hash `src/utils/notesStorage.js` trong `snapshot.txt` khi liên quan):**
  - **R1 (Regression test GĐ3 — đủ 6/6 ca, 3 lượt liên tiếp):** **`PASS`** (`05-r1-1`, `06-r1-2`, `07-r1-3`: cả 6/6 ca `PASS`, `origWrites=[]`, `remoteRev=3`, cả bản edit đang chờ và 2 bản sao xung đột được giữ nguyên).
  - **R2 (`phase4-migration.test.mjs`):** **`PASS`** `14/14` (`09-r2-phase4`).
  - **R3 & R4 (`08-harness-after-final --assert`):** **`PASS`** S1–S5 (`0` commit 409 Notes, `wrapper <= 1`, `migrate <= 1`) và `NEG409` (`otherCommit409=1`, `notesCommit409=0`). S6 xuyên tab ghi nhận `notesCommit409=1`, K1 toàn vẹn (`independentResults.S6.pass=true`).
  - **R5 (`notes-panel-e2e.copy.mjs` — 3 lượt):** **`FAIL`** (`10-r5-1`, `11-r5-2`, `12-r5-3`: 3/3 lượt đều fail đúng assertion baseline dòng `323`, `actual: 'New note'` vs `expected: 'Beta Note To Delete'`, `trùng baseline: có`, 0 lỗi mới). **Áp dụng ngoại lệ §0.2 GĐ2** (không chặn verdict). Đã giải thích cơ chế race trong mã (`createNote()` `Notes.jsx:678-689` -> `persist()` -> `syncNoteToFirestore` `updatedAt: Date.now()` ở `notesStorage.js:763` -> `onSnapshot` `Notes.jsx:584` ghi đè trước `updateNote` debounce tại `notes-panel-e2e.copy.mjs:217-220`; thay đổi A4 không chạy ở bước này; lý do lượt 23 ở GĐ2 không có trace thời gian nên ghi `nguyên nhân thay đổi ở lượt 23: NOT VERIFIED`).
  - **R6 (`database-cheatsheet-e2e.mjs` — file nguồn khôi phục SHA-256 `03bd5db3...aebc`):** `--self-test` **`PASS` `6/6`** (`13-r6-selftest`); bản đầy đủ **`PASS`** (`14-r6-full`: Dashboard, Midterm modal, Mock Test modal, Programming smoke `PASS`, Live negative 409 `PASS`, `0` non-exempt console errors, `0` page errors, **ngoại lệ 409 A–D kích hoạt `0` lần** — `separatedNotes409: 0` trên mọi màn hình).
  - **R7 (`sql-playground-e2e.mjs`):** **`PASS`** (`15-r7-sqlpg`, `firestoreCommit409Count=0`, `sqlWorker4xx5xxCount=0`, `sqlPhaseConsoleErrorCount=0`, `pageErrorCount=0`).
  - **R8 (`npm run lint`):** **`PASS`** `0` errors, `111` warnings (`16-r8-lint`, bằng baseline).
  - **R9 (`VITE_APP_ENV=production npm run build`):** **`PASS`** (`17-r9-build`; chỉ kiểm tra biên dịch, production `NOT VERIFIED`).
  - **R10 (`check-config.mjs`):** **`PASS`** `0` errors (`18-r10-check-config`).
  - **R11 (`phase5-regression.test.mjs`):** **`PASS` `8/8`** với biến emulator (`19-r11-phase5`). Đã chứng minh lỗi `EnvGuard` khi chạy trần có sẵn trước patch bằng bản sao cô lập ngoài repo (`20-r11-prepatch-proof`: dùng `EV/phase2/Notes.jsx.orig` + `HEAD:src/utils/notesStorage.js` khớp `EV/baseline/sha256-target-files.txt`, chuỗi import khớp `HEAD`, phạm vi đối chiếu ghi rõ trong `sha256-check.txt`, tái hiện đúng `Error: [EnvGuard] Missing or invalid VITE_APP_ENV "(unset)"`).
  - **R12 (Toàn vẹn dữ liệu — `08-harness-after-final` + `verify-independent.mjs` + Ca 6):** **`PASS`** — S1 (K1), S2K2 (K2), S2K3 (K3), S5, S6, **S8i** (đủ 4 tiêu chí green §2.4: `onSnapshot` hoãn suốt Run 1–2, Run 2 tới `sync-call`, `localStorage` đã là bản remote `rev=3` nhờ reconcile, verifier độc lập xác nhận remote giữ nguyên từng trường & `conflictCopyCount=1`) và **S8ii** đều `PASS` ở cả harness lẫn REST verifier độc lập; Ca 6 giữ chỉnh sửa mới và `0` ghi đè remote qua `persist()` và `online`.
  - **R13 (Audit §5 + B1–B2):** **`PASS`** — Mọi hạng mục A1–A7, **B1** (`b1ExtraOnlineRemoteUnchanged: true` sau thêm lượt `online`), **B2** (`b2ConflictCopyCountAfterExtraOnline: 1`, không nhân bản bản sao xung đột qua các lượt tuần tự) đều đạt; caller xác nhận qua `git grep` (GitNexus `NOT VERIFIED`).
  - **S7 & các quyết định §3 GĐ2 chờ xác nhận:** S7 giữ **`BLOCKED`** (ngoại lệ §0.2 GĐ2; production `NOT VERIFIED`); các quyết định §3 mục 1, 2, 5 của phụ lục GĐ2 giữ nhãn chủ dự án cần xác nhận lại.

## Stage 5 (Phụ lục 2026-12-16 — Notes 409 Giai đoạn 2, Kiểm thử, Audit & Sửa lặp) — **`FAIL`** (FAIL về toàn vẹn dữ liệu ở R12/S8; sửa lỗi S8 **`BLOCKED`** ngoài quyền §0.1; R6 full **`BLOCKED`** thiếu file nguồn ngoài; S7 **`BLOCKED`** theo ngoại lệ §0.2; Production **`NOT VERIFIED`**) (2026-12-16)

- **HEAD & Checkout:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (`main`, chưa commit/push/deploy). Bằng chứng gốc của Claude tại `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-14-notes-409/` (`EV/`); bằng chứng tiếp nhận & nghiệm thu của Antigravity tại `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-14-notes-409/phase2/resume/` (`OUT/`).
- **Phân công thực hiện:**
  - **Claude (trước bàn giao):** Hoàn thành Giai đoạn 1 (`EV/BAO-CAO-GIAI-DOAN-1.md`, `PASS` dev local S1–S6; phát hiện nguyên nhân gốc + mất dữ liệu K2 khi đồng bộ chạy 2 lần + S7 `BLOCKED`), tạo `tests/notes/notes-migration-concurrency-e2e.mjs` (đã chứng minh red trên mã cũ tại `EV/logs/phase2-regression-red.log`: ca 1/2/3 FAIL, ca 4 PASS), triển khai sửa ban đầu ở `src/pages/Notes.jsx` (`EV/phase2/Notes.jsx.diff`, +23/−4), và chạy `npm run lint` (`0` lỗi, `111` cảnh báo).
  - **Antigravity (lượt bàn giao này):** Kiểm tra toàn vẹn bàn giao (§2.1 khớp tuyệt đối), chạy `R1` 3 lượt đầu (`01`–`03`), dựng `OUT/harness-after/` + `verify-independent.mjs` (`04`–`05`, sửa lỗi đo `listenHold` bằng `installNotesSyncDefer` chỉ dùng trong S8i/S8ii), chạy bộ kiểm tra `R2`–`R12` (`06`–`14`), audit vòng 1 & 2 (A1–A7), sửa bổ sung trong quyền §0.1 tại `src/pages/Notes.jsx` và `tests/notes/notes-migration-concurrency-e2e.mjs`, rồi chạy lại đầy đủ các hạng mục bị ảnh hưởng (`15`–`26`), ghi ledger và lập `OUT/BAO-CAO-CUOI.md`.
- **Nguyên nhân gốc & Cách sửa đã triển khai (`src/pages/Notes.jsx`, `tests/notes/notes-migration-concurrency-e2e.mjs`):**
  - `runCloudMigrationAndFlush` (`Notes.jsx`) trước đây không có khóa in-flight, khiến `StrictMode` double-invoke (S1), sự kiện `online` (S3), và đổi `role` (S4) mở nhiều lần chạy đồng thời trên cùng UID → hai transaction cùng đọc "chưa tồn tại" → commit sau trả `409 ALREADY_EXISTS`, đồng thời bước `syncNoteToFirestore` chạy 2 lần làm `sessionSyncedState` ghi đè bản remote mới hơn (K2). Ngoài ra kiểm tra đổi tài khoản cũ bỏ qua trường hợp `auth.currentUser === null` (S5).
  - Khắc phục trong tab: khóa in-flight theo UID bằng `Map` cấp module `notesMigrationRuns` (dùng chung promise cho lần gọi trùng; nếu cần `adoptGuest` khi đang chạy không adopt thì xếp hàng một lần chạy tuần tự với `.catch(() => {}).then(...)` — sửa A1), kiểm tra chặt `accountChanged = () => auth?.currentUser?.uid !== uid` trước `adoptGuest` (sửa A5) và trước mỗi bước ghi state/localStorage/Firestore, và lưu `saveLocalNotes(uid, mergeConflictCopies(loadLocalNotes(uid)))` trước `setNotes` khi có `conflictCopies` để tránh mất bản sao xung đột nếu component unmount giữa chừng (sửa A4). Trong `tests/notes/notes-migration-concurrency-e2e.mjs`, bổ sung `assert.equal(hold.engaged, true, ...)` ở ca 1, 3, 4 (sửa A7).
- **Quyết định §3 (Claude áp dụng theo ủy quyền):**
  - Mục 3 (`S7` `BLOCKED`, không chặn verdict) và Mục 4 (`Notes E2E` baseline fail ở bước Esc): **đã được chủ dự án duyệt thành ngoại lệ ngày 16/12/2026 (§0.2)**.
  - Mục 1 (khóa in-flight theo UID trong tab, không khóa xuyên tab), Mục 2 (1 regression E2E ở lớp trình duyệt), và Mục 5 (GitNexus không có index, thay bằng `git grep`, không chạy `gitnexus analyze`): **chủ dự án cần xác nhận lại**.
- **Kết quả kiểm chứng cuối cùng (`OUT/runs/`):**
  - **R1 (Regression test):** **`PASS`** — 3 lượt liên tiếp `15`–`17` sau sửa cuối đều `4/4 PASS` (`NOTES_MIGRATION_CONCURRENCY_E2E: PASS`); red trên mã cũ dẫn từ `EV/logs/phase2-regression-red.log` (Claude).
  - **R2 (`phase4-migration.test.mjs`):** **`PASS`** `14/14` (`06-r2-phase4`, đầu vào `src/utils/migration/*` không đổi).
  - **R3 & R4 (`18-harness-after-r2`, `--assert`):** **`PASS`** S1–S5 (`0` commit 409 Notes, `wrapper <= 1`, `migrate <= 1`) và `NEG409` (`otherCommit409=1`, `notesCommit409=0`). S6 xuyên tab (ghi nhận, không chặn): `notesCommit409=1` (xuyên tab), dữ liệu K1 toàn vẹn (`independentResults.S6.pass=true`).
  - **R5 (Notes E2E bản sao):** Lượt sau sửa cuối (`23-r5-notes-e2e`) **`PASS`** (`NOTES_PANEL_E2E: PASS`); lượt trước sửa audit (`11-r5-notes-e2e`) `FAIL` đúng assertion baseline `notes-panel-e2e.copy.mjs:323` (`trùng baseline: có`, ngoại lệ §0.2).
  - **R6 (`database-cheatsheet-e2e.mjs`):** `--self-test` **`PASS`** `6/6` (`24-r6-cheatsheet-selftest`), ca âm 409 chạy thật `PASS`; bản chạy đầy đủ (`25-r6-cheatsheet-e2e`) **`BLOCKED`** tại `loadApprovedCheatsheetRows` (`ENOENT: /Users/zero/Downloads/sql-commands-cheatsheet-by-lecture.md` không còn trên đĩa, ngoài phạm vi Notes). Trạng thái kích hoạt ngoại lệ A–D trong `database-cheatsheet-e2e.mjs` bản đầy đủ giữ **`NOT VERIFIED`** do script dừng trước khi đăng nhập `USER_GRAY` (không được tuyên bố đã hết kích hoạt qua R6; `0` lỗi 409 Notes đã được chứng minh trực tiếp qua `18-harness-after-r2` S1–S5 và `26-r7-sql-playground-e2e`).
  - **R7 (`sql-playground-e2e.mjs`):** **`PASS`**, `firestoreCommit409Count=0`, `sqlWorker4xx5xxCount=0`, `sqlPhaseConsoleErrorCount=0`, `pageErrorCount=0` (`26-r7-sql-playground-e2e`).
  - **R8 (`npm run lint`):** **`PASS`** `0` errors, `111` warnings (`19-r8-lint`, bằng baseline).
  - **R9 (`VITE_APP_ENV=production npm run build`):** **`PASS`** (`20-r9-build`, `1.44s`; chỉ kiểm tra biên dịch, production giữ `NOT VERIFIED`).
  - **R10 (`check-config.mjs`):** **`PASS`** `0` errors (`21-r10-check-config`).
  - **R11 (`tests/regression/phase5-regression.test.mjs`):** **`PASS`** `8/8` với `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true` (`22-r11-phase5-regression`; chạy trần ném `EnvGuard` như ghi nhận ở `10-r11-phase5-regression`).
  - **R12 (Toàn vẹn dữ liệu — harness + `OUT/harness-after/verify-independent.mjs`):** **`FAIL`** — K1 (`S1`), K2 (`S2K2`), K3 (`S2K3`), S5 và S6 đều `PASS` ở cả harness lẫn REST verifier độc lập; riêng **S8i** (kích hoạt `online` sau Run 1, trước khi `onSnapshot` cập nhật localStorage) và **S8ii** (xếp hàng `adoptGuest: true` sau `adoptGuest: false`) đều đạt điều kiện chứng minh 1–2 và **tái hiện ghi đè bản remote mới hơn** (`title`, `content`, `updatedAt`, `revision: 3 → 4`) do `sessionSyncedState` trong `src/utils/notesStorage.js:705,724-729,746`. Việc sửa lỗi S8 là **`BLOCKED`** vì nằm ngoài quyền §0.1 (chờ chủ dự án duyệt sửa `notesStorage.js`).
  - **R13 (Audit §5):** **`PASS`** cho mọi hạng mục trong quyền §0.1 (A1, A4, A5, A7 đã sửa và kiểm chứng lại; A2, A6 sạch); riêng sửa A3/S8 **`BLOCKED`** ngoài quyền.
  - **S7, GitNexus & `test:offline`:** S7 **`BLOCKED`** (ngoại lệ §0.2; production `NOT VERIFIED`); GitNexus upstream impact & `detect-changes` **`NOT VERIFIED`** (`~/.gitnexus/registry.json` = `[]`, caller xác nhận bằng `git grep`); `npm run test:offline` **`NOT RUN`** (lỗi lịch sử Node 24 `--experimental-permission`).

## Stage 5 (Phụ lục 2026-12-14 — Rút gọn Database Cheatsheet: chỉ còn bảng lệnh SQL Lecture 08–12, thêm cột Example) — **`PASS`** (Local/Emulator; `test:offline` giữ `NOT VERIFIED (baseline)`) (2026-12-14)

- **HEAD:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (nhánh `main`, chưa commit/push/deploy; chủ dự án chưa commit mốc `PASS` trước đó nên G2 chạy trên working tree hiện tại). Bảo toàn SHA-256 của 25 file baseline ngoài danh sách được sửa (gồm H1–H3, `.local/sql-dbs/`, `package.json`, `package-lock.json`, hai file ví dụ đã duyệt).
- **Phương án B (ẩn, không xóa):** `DatabaseCheatsheetView.jsx` không còn render lưới 21 card, bỏ bộ lọc loại, nút lecture chỉ còn `All` + Lec 08–12; dữ liệu card lec01–lec11 giữ nguyên trong JSON (hash phần cũ `1cfd118f…cbce8` không đổi; nhập ví dụ là thay đổi thuần cộng thêm). Bảng có cột thứ 6 `Example` (`<pre><code>`, nút copy `Copy example Lecture <NN> No <n>`, nhãn `T-SQL only`, `exampleNote` dưới ví dụ), tìm kiếm thêm `example`/`exampleNote`, placeholder `Filter SQL commands (Lectures 08–12)...`.
- **Nguồn:** `sql-commands-cheatsheet-by-lecture.md` SHA-256 `03bd5db30a0e7a7bdad68da5de4ad47988f117ae40c8e03d2341523b3160aebc`; ví dụ đã duyệt `docs/database-cheatsheet/sql-commands-examples.md` SHA-256 `9a769d8b656944d065f31b591439c7b34a1963d5cd50d95daabca703fd789a7e` và `sql-commands-examples.expected.json` SHA-256 `43e72b8f9766751eed08e332b6eb82b452a5fda9bd2ea2dfb63e23702451aef8` (chủ dự án duyệt cả hai SHA ngày 14/12/2026).
- **Thống kê ví dụ (`exampleKind` × `verification`):** `authored` 51 sqlite / 23 sqlserver / 3 doc_only; `authored_from_source` 13 sqlite / 3 sqlserver; `source_verbatim` 5 sqlite / 1 sqlserver / 2 doc_only. Tổng 69 `sqlite_verified`, 27 `sqlserver_verified`, 5 `doc_only` (chưa thực thi, có link Microsoft). 24 dòng có "Ví dụ:" trong nguồn (0/1/0/20/3).
- **`exampleNote` về cú pháp khác nguồn:** (08, 6) `ALTERS`; (08, 13) `SAVE TRANSACTION`; (08, 17) `NULL = NULL` là UNKNOWN; (12, 2) `COUNT(*)` và `COUNT(col)`; (12, 19) không dùng `COLUMN`. (10, 1) ghi "Bài thực hành tổng hợp, không phải lệnh mới".
- **Kiểm chứng G1:** kết quả mong đợi ghi trước khi chạy; SQLite (cách chạy của app) 69/69 khớp; SQL Server local `zc_readonly` (chỉ CONNECT/SELECT/VIEW, không sysadmin) 96/96 khớp, `@@TRANCOUNT = 0` sau mỗi ví dụ; vòng 2 sửa 19 dòng `ordered` → `multiset` và ví dụ (11, 13).
- **Kiểm chứng G2:** `database-cheatsheet.test.mjs` `3/3` (red `2/3` trước khi nhập); `database-cheatsheet-examples.test.mjs` `2/2` (red `0/2` trước khi nhập; chạy 69 ví dụ trên bản sao mới của fixture); `verify-database-cheatsheet-source.mjs --source --examples` `101/101` cả hai phần, ca âm báo đúng `(11, 28)` và `(11, 31)`, exit `1`; E2E `--self-test` `6/6`; E2E đầy đủ exit `0`: Dashboard, Midterm Quiz modal, SQL Mock Test modal `PASS` (10 nhóm mới, copy `lec08-2`/`lec11-28`/`lec12-8`), Programming smoke `PASS`, ca âm 409 `PASS`, 0 lỗi console ngoài ngoại lệ A–D, 0 page error; `phase6 + phase5 + quiz5-and-midterm` `21/21`; `mock-test-1` `3/3`; `npm run lint` `0` lỗi, `111` cảnh báo (không tăng); `vite build` `PASS`, `DatabaseCheatsheetView-BqfgpH-d.js` `71.19 kB` (trước `53.35 kB`), JSON chỉ nằm trong chunk này.
- **Lỗi của bộ chuyển T-SQL → SQLite ghi nhận, ngoài phạm vi:** `'a' + 'b'` cộng số thay vì nối chuỗi; `LIKE '[A-C]%'` không hỗ trợ ngoặc vuông; `CONVERT(..., 21)` làm rơi `.000`.
- **Bằng chứng ngoài repo:** `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-14-cheatsheet-examples/` (`work/` log G1, `round1/`, `verification-matrix.md`, `g2/` baseline, log 9 lệnh và 6 ảnh `screens/`).

## Stage 5 (Phụ lục 2026-12-14 — Lượt chạy bổ sung §7: SQL Mock Test, Wrangler R2, Phân loại 409 A–D & Nghiệm thu Database Cheatsheet) — **`PASS`** (Local/Emulator; `test:offline` giữ `NOT VERIFIED (baseline)`) (2026-12-14)

- **HEAD:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (nhánh `main`, chưa commit/push/deploy; bảo toàn nguyên vẹn `.local/sql-dbs/`, `package.json`, `package-lock.json` và toàn bộ file sửa dở/untracked khác, chỉ cập nhật `tests/sql/database-cheatsheet-e2e.mjs` theo §7.3–§7.4).
- **Verdict cập nhật cho đợt Database Cheatsheet:** **`PASS`** — Toàn bộ 8/8 lệnh mục 7.5 đều đạt, gồm Dashboard (`10/10`), Midterm Quiz modal (`10/10`), SQL Mock Test modal (`10/10`), Programming smoke (`PASS`), smoke catalog Wrangler `/v1/sql-dbs` có xác thực (`200`, 3 DB), `--self-test` (`6/6` ca `(i)–(vi)`), ca âm 409 chạy thật (`PASS`), `database-cheatsheet.test.mjs` (`3/3`), `verify-database-cheatsheet-source.mjs` (`101/101`, SHA-256 nguồn `03bd5db3...`), `phase6 + phase5 + quiz5-and-midterm` (`20/20`), `mock-test-1` (`3/3`), `npm run lint` (`0` lỗi, `111` cảnh báo) và `vite build` (`DatabaseCheatsheetView-nPyr8WHw.js` `53.35 kB`, không lọt vào `index-pqFaLnNx.js`).
- **Kiểm chứng fixture có sẵn (§7.2):**
  - `.local/sql-dbs/manifest.json` đọc được, đủ 3 file `.sqlite` khớp SHA-256 manifest, `PRAGMA quick_check = ok`, số bảng đúng: `adventureworks` (`13`, `2C806407...`), `adventureworksdw2019` (`31`, `7D0F3A01...`), `adventureworksdw2020` (`25`, `F46B3DB3...`).
  - `tests/sql/quiz5-and-midterm.test.mjs`: **`12/12` PASS**; `tests/sql/mock-test-1.test.mjs`: **`3/3` PASS**.
- **Ngoại lệ 409 có giới hạn (§7.4 — chỉ áp dụng cho lượt chạy local này; lỗi gốc ở `Notes.jsx`, ngoài phạm vi Cheatsheet):**
  - Thay bộ lọc 409 cũ trong `tests/sql/database-cheatsheet-e2e.mjs` bằng hàm thuần `classifyConsoleErrors` kiểm tra đồng thời 4 điều kiện **A–D**, chế độ `--self-test` (`6/6` ca `(i)–(vi)` PASS) và **ca âm chạy thật** (`USER_NEG`, 2 commit tới `_e2e_409_neg_test/<hash>`: `200` → `409 ALREADY_EXISTS`, khớp B 1-1 và C, fail D `D_missing_notes_provenance` nên vẫn tính lỗi console).
  - Trong phiên nghiệm thu với `USER_GRAY`: Auth emulator trả 2xx tại `/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword`; ghi nhận đúng **1** lỗi 409 (`consoleId=1`, màn hình `dashboard`, `reqId2xx=1`, `reqId409=2`, mã `ALREADY_EXISTS`, `authDeltaMs=2309 <= 10000`, `redactedDocPath=projects/demo-zerocoder-r2/databases/(default)/documents/users/<uid>/notes/37e2f154`) đạt đủ **A, B (1-1), C (loại trừ `migrationId` tại `src/utils/migration/legacyMigration.js:19,276,409`), D (`D.2_unique_source` xác nhận qua `git grep`: `Notes.jsx:493-500` → `legacyMigration.js:398-413` → `firestoreAdapter.js:72-83`)**. Toàn bộ 5 màn hình (`auth`, `dashboard`, `midterm-modal`, `mock-test-modal`, `programming-smoke`) có **`0` non-exempt console errors** và **`0` page errors**.
- **Bằng chứng lưu ngoài repo:** `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-14-cheatsheet-e2e-rerun/` (`dashboard-1440.png`, `dashboard-375.png`, `midterm-modal-1440.png`, `midterm-modal-375.png`, `mock-test-modal-1440.png`, `mock-test-modal-375.png`, `e2e-run.log`).

## Stage 5 (Phụ lục 2026-12-14 — Dựng môi trường E2E & Nghiệm thu trình duyệt Database Cheatsheet) — **`BLOCKED`** (Dashboard, Midterm Quiz & Programming smoke `PASS`; SQL Mock Test `NOT VERIFIED` do thiếu tài khoản SQL Server chỉ đọc) (2026-12-14)

- **HEAD:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (nhánh `main`, chưa commit/push/deploy; bảo toàn `package.json`, `package-lock.json` và toàn bộ file sửa dở/untracked ở §2.1, chỉ sửa thêm `tests/sql/database-cheatsheet-e2e.mjs` theo §3.2).
- **Verdict cập nhật cho đợt Database Cheatsheet:** **`BLOCKED`** — Dashboard (`10/10` nhóm kiểm tra `PASS`), Midterm Quiz modal (`10/10` nhóm kiểm tra `PASS`), Programming Cheatsheet smoke (`PASS`), `database-cheatsheet.test.mjs` (`3/3`), `verify-database-cheatsheet-source.mjs` (`101/101`), `npm run lint` (`0` lỗi, `111` cảnh báo) và `vite build` (`DatabaseCheatsheetView-PYZwGoQu.js` `53.35 kB`, không lọt vào `index-BM1JxiQU.js`) đều **`PASS`**; riêng SQL Mock Test modal (`NOT VERIFIED`) và 2 test đọc `.local/sql-dbs/adventureworks.sqlite` (`19/20` ở `quiz5-and-midterm`, `2/3` ở `mock-test-1`) bị chặn do §2.3 `BLOCKED`.
- **G1 — Công cụ đã cài (§2.2):**
  - **Java (JDK):** Eclipse Temurin 21 LTS macOS arm64 (`jdk-21.0.13.1+2`, OpenJDK `21.0.13.1`) giải nén vào `/Users/zero/.local/jdk/jdk-21.0.13.1+2/Contents/Home` sau khi xác minh SHA-256 `48067f2b7c958ed104a9d8a5749be7d25220b0a356b4d2d1bcfaab3e16ad0b14` (thỏa tài liệu chính thức Firebase: `"Before installing the Emulator Suite you will need: Node.js version 16.0 or higher. Java JDK version 11 or higher."`).
  - **Firebase CLI:** `firebase-tools` `15.39.0` cài global tại `/Users/zero/.local/node/bin/firebase`.
  - **Wrangler:** `wrangler@4.168.0` cài bằng `npm install --no-save wrangler@4.168.0` tại `node_modules/wrangler/bin/wrangler.js` (`package.json` và `package-lock.json` giữ nguyên SHA-256).
  - **Google Chrome:** có sẵn tại `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.
- **G1 — Dữ liệu SQLite (§2.3) & Khởi động riêng lẻ (§2.4):**
  - **§2.3 (`BLOCKED`):** Container Docker `sqlserver2025` (`mcr.microsoft.com/mssql/server:2025-latest`) đang lắng nghe tại `127.0.0.1:1433`, nhưng không có tài khoản SQL Server chỉ đọc trong biến môi trường, file cấu hình shell, `.env*` hay macOS Keychain. Theo quy định cấm dùng `sa` và chỉ cài `pymssql` khi có tài khoản chỉ đọc, không tạo venv `/Users/zero/.local/venvs/zc-sql-export/`, không cài `pymssql` và không xuất `.local/sql-dbs/`.
  - **§2.4.1 (`PASS`):** Khởi động riêng lẻ Firebase Emulator `auth,firestore` (`demo-zerocoder-r2`, `19099/18080/14400/14500`, `EMU_READY=true` trong `29.27s`) và tắt sạch (`exit 0`, không còn PID/cổng lắng nghe, không tạo `firebase-export-*`/`.wrangler`). **§2.4.2 (`BLOCKED`):** phụ thuộc §2.3.
- **G2 — Kết quả E2E & Sửa script (§3.1–§3.4):**
  - Sửa lỗi script trong `tests/sql/database-cheatsheet-e2e.mjs` (2 vòng `systematic-debugging`, giữ nguyên toàn bộ 10 nhóm kiểm tra và Programming smoke): (1) chờ `page.waitForFunction` cho `scrollLeft` tăng sau `ArrowRight` trên macOS Chrome vì cuộn ngang có animation bất đồng bộ và phím `End` trên macOS cuộn dọc trang; (2) đặt `cwd: tmpDir` cho `emuProc`, gắn nhãn screen khi thu lỗi console/page, chờ `1500ms` sau login, lọc riêng lỗi tiền tồn tại `Notes.jsx` StrictMode `409 (Conflict)` trên `FS_URL/documents:commit` (`firestoreCommit409Count = 1`, khớp `sql-playground-e2e.mjs:373-375`), và cuộn `#db-cs-cmd-ref-heading` vào khung nhìn trước khi chụp ảnh.
  - **Kết quả E2E cuối:** Dashboard Cheatsheet **`PASS`** (10/10 nhóm, `0` lỗi console, `0` page error); Midterm Quiz Cheatsheet Modal **`PASS`** (10/10 nhóm, `0` lỗi console, `0` page error); SQL Mock Test Cheatsheet Modal **`NOT VERIFIED`** (thiếu `.local/sql-dbs/manifest.json`); Programming Cheatsheet Smoke **`PASS`** (`0` lỗi console, `0` page error).
  - **Bằng chứng lưu ngoài repo:** `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-14-cheatsheet-e2e/` (`dashboard-1440.png`, `dashboard-375.png`, `midterm-modal-1440.png`, `midterm-modal-375.png`, `e2e-run.log`). Đã kiểm tra trực tiếp 4 ảnh: bảng hiển thị rõ, badge/code sắc nét, không tràn ngang ở 375px và 1440px.

## Stage 5 (Phụ lục 2026-12-14 — Bổ sung bảng tra cứu lệnh SQL Lecture 08–12 vào Database Cheatsheet) — **`BLOCKED`** (E2E trình duyệt `NOT VERIFIED` do thiếu môi trường) (2026-12-14)

- **HEAD:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (nhánh `main`, chưa commit/push/deploy; bảo toàn nguyên vẹn 15 file tracked sửa dở + 1 file untracked `src/data/database/mockTest1Answers.js` của phụ lục H1/H2/H3).
- **Trạng thái nghiệm thu:** **`BLOCKED`** — Dữ liệu (101/101 dòng khớp nguồn, bảo toàn 100% dữ liệu cũ), unit test `database-cheatsheet.test.mjs` (3/3), `verify-database-cheatsheet-source.mjs` (+/-), lint (`0` errors, `111` warnings), và build (`DatabaseCheatsheetView-BmB9_YOB.js` `53.35 kB`, không lọt vào `index-D61XsStP.js`) đều **`PASS`**; tuy nhiên E2E trình duyệt tại Dashboard, Midterm Quiz, SQL Mock Test và Programming Cheatsheet smoke đều **`NOT VERIFIED`** do máy hiện tại thiếu `firebase` CLI, Java runtime, `.local/sql-dbs/manifest.json` và `wrangler` CLI.
- **Phạm vi & Nguồn:**
  - Nguồn nhập nguyên văn: `/Users/zero/Downloads/sql-commands-cheatsheet-by-lecture.md` (19.465 byte, SHA-256 `03bd5db30a0e7a7bdad68da5de4ad47988f117ae40c8e03d2341523b3160aebc`).
  - Nhập `commandTable` cho `lec08` (25 dòng), `lec09` (16 dòng), `lec10` (1 dòng), `lec11` (34 dòng) và thêm section `lec12` (`items: []`, `source.file: "sql-commands-cheatsheet-by-lecture.md"`, 25 dòng) trong `src/data/database/databaseCheatsheet.json` (tổng 101 dòng, `lecturePdfCount: 11` giữ nguyên).
  - Giao diện (`src/components/database/DatabaseCheatsheetView.jsx`, `src/styles/database-cheatsheet.css`): thêm khối `Command Reference` dưới lưới card, khung cuộn ngang `role="region"` + `tabIndex={0}` có focus ring trên 6 theme, parser nội tuyến thuần React cho `` `code` `` / `**bold**` / `*em*`, tìm kiếm theo text hiển thị (giữ nguyên ký tự trong backtick như `SELECT *`), ẩn bảng khi lọc loại khác `All Types`, bỏ số đếm trên nút `All`, đổi placeholder thành `Filter Database & T-SQL cheatsheet (Lectures 01–12)...`.
  - Kiểm thử mới: `tests/sql/verify-database-cheatsheet-source.mjs` (chạy thủ công, 0 import `src/`) và `tests/sql/database-cheatsheet-e2e.mjs`.
- **Thay đổi có chủ đích với quy tắc Stage 5 P0g-3 (Mục 0.2):**
  - Chủ dự án phê duyệt phạm vi ngày 14/12/2026: giữ nguyên 100% các quy tắc P0g-3 (danh sách chuỗi cấm `DimEmployee`, `PATINDEX`, `CHARINDEX`, `LEFT(`, `TotalProductCost`, `BEGIN TRAN`, `online shopping`, danh sách thuật ngữ chuẩn, PDF + số trang, và snapshot 11 section / 21 card — canonical SHA-256 `1cfd118f11ae0b12c00f6b1c47e0f4c48c54af5437a698f34a2c88d9a6ecbce8`) cho **phần dữ liệu cũ**; miễn trừ có giới hạn cho `commandTable` mới (có chứa `PATINDEX`, `CHARINDEX`, `LEFT(`, nguồn `.md`) và section `lec12` (`items: []`, nguồn `sql-commands-cheatsheet-by-lecture.md`, chưa có PDF Lecture 12 Database trong repo).
- **Dòng nguồn nghi vấn (đã nhập nguyên văn, không sửa):**
  - Lecture 08 No 13 (`SAVEPOINT`: T-SQL dùng `SAVE TRANSACTION`); Lecture 08 No 17 (`NULL = NULL` trả về `false`: chuẩn SQL là `UNKNOWN`); Lecture 12 No 2 (`COUNT(col)`: không nêu bỏ qua `NULL`, khác `COUNT(*)`); Lecture 12 No 19 (`ALTER TABLE ... ADD COLUMN ...`: T-SQL không dùng từ khóa `COLUMN` khi thêm cột); ghi nhận thêm Lecture 08 No 6 (`Notes` nêu `"Trong slide còn ghi là ALTERS"`), Lecture 11 No 26 (`LEFT('FTU', 4)` cắt 4 ký tự trên chuỗi 3 ký tự `'FTU'`), Lecture 12 No 13 (`DENSE_RANK() OVER(...)` ghi `"Liệt kê trong sơ đồ SQL Window Functions"` dù trùng hạng không nhảy số).
- **Kiểm chứng:**
  - `node --test tests/sql/database-cheatsheet.test.mjs`: **`3/3` PASS** (đã xác nhận TDD red `2` fail trước khi nhập dữ liệu, rồi green `3/3`).
  - `node tests/sql/verify-database-cheatsheet-source.mjs --source "/Users/zero/Downloads/sql-commands-cheatsheet-by-lecture.md"`: **`101/101` PASS**; kiểm tra âm (sửa 1 ký tự ở Lecture 09 No 9 `Command`): báo lệch SHA-256 + `[lec09] No 9 column "Command"`, exit `1`.
  - Deep-equal phần dữ liệu cũ sau khi bỏ `commandTable` và `lec12` với `HEAD`: **`PASS`** (`sections=11, cards=21`).
  - `node --test tests/pdf/phase6-cheatsheet-generalization.test.mjs tests/pdf/phase5-database-routing.test.mjs tests/sql/quiz5-and-midterm.test.mjs`: **`19/20` PASS, `1` FAIL** (trùng lỗi baseline `ENOENT: .local/sql-dbs/adventureworks.sqlite`).
  - `npm run test:offline`: **`NOT VERIFIED (baseline)`** (exit `9`, `/Users/zero/.local/node/bin/node: bad option: --experimental-permission`).
  - `node tests/sql/database-cheatsheet-e2e.mjs`: **`NOT VERIFIED`** (exit `1`, thiếu `firebase` CLI, Java runtime, `.local/sql-dbs/manifest.json`, `wrangler` CLI).
  - `npm run lint`: **`0` errors, `111` warnings** (`180` files, không tăng warning).
  - `VITE_APP_ENV=production npm run build`: **`PASS`** (`1.19s`, `DatabaseCheatsheetView-BmB9_YOB.js` `53.35 kB` / `16.57 kB` gzip so với baseline `29.09 kB`; `index-D61XsStP.js` `2,559.74 kB`; JSON và `commandTable` chỉ nằm trong chunk lazy `DatabaseCheatsheetView`).

## Stage 5 (Phụ lục 5C-1 — Đối chiếu SQL Server cho Phần C) — **`PASS`** (tiêu chí C.2 `35/35` ca `BẮT BUỘC` trong tổng `44` ca; `HỒI QUY NỘI BỘ` `1/1`; `QUAN SÁT` `5 khớp / 3 khác`; bảo toàn repo `0` byte lệch; chỉ kiểm chứng) (2026-12-16)

- **HEAD & Phạm vi:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (`main`, chưa commit/push/deploy). Không sửa bất kỳ file nào trong repo khi chạy đối chiếu (`preserve-before.log` vs `preserve-after.log`: `preserve-diff.log` `0` byte).
- **Môi trường SQL Server:** Container Docker `sqlserver2025` (`127.0.0.1:1433`), tài khoản chỉ đọc `zc_readonly`, `Microsoft SQL Server 2025 (RTM-CU11-GDR) (KB5133577) - 17.0.5075.4 (X64)` trên 3 database `adventureworks`, `AdventureWorksDW2019`, `AdventureWorksDW2020` (`prereq.log`).
- **Xác nhận dữ liệu tương ứng (§4):** **`PASS` 6/6 bảng** trên các cột truy vấn sử dụng (`SalesLT.SalesOrderHeader` 32 dòng, `SalesLT.Customer` 847 dòng, `SalesLT.Product` 295 dòng, `dbo.DimEmployee` 296 dòng gồm `13` dòng `MiddleName NULL`, `dbo.FactResellerSales` 57.851 dòng, `dbo.DimDate` 2 dòng — `0` sai khác).
- **Kết quả đối chiếu 44 ca con (`comparison-results.log`):**
  - **Tiêu chí C.2 (`35/35` ca `BẮT BUỘC` trong tổng `44` ca):** **`PASS`** (`P` 14/14, `N` 3/3, `CV` 5/5 [`102`/`23`/`120` trên `DATETIME`, `OrderDate`, `NULL`], `D` 7/7, `O` 3/3, `Q04` 1/1 [32 dòng], `Q12` 1/1 [296 + 6 dòng, `13` dòng `MiddleName NULL`], `Q29` 1/1 [12 dòng, `Cách 1 === Cách 2` ở cả hai phía + `DimDate` 2 dòng]).
  - **`HỒI QUY NỘI BỘ` (`1/1`):** **`PASS`** (`O-04` `TOP 5 WITH TIES` bị ZeroCoder từ chối đúng thông báo).
  - **`QUAN SÁT` (`5 khớp / 3 khác`):** 3 ca khác đều là `QUAN SÁT` — `CV-05` (`CONVERT` style `21` `.000`), `CV-07` (`CONVERT` style `121` `.000`), `CV-08` (`CONVERT` style `102` với literal chuỗi `'2008-06-01 00:00:00'`).
- **Quy tắc so số Q29 (`q29-tolerance.log`):** Cột nguyên/đếm (`FiscalYear`, `FiscalQuarter`, `Orders`, `Resellers`, `Units`) và ngày/chuỗi (`FullDateAlternateKey`) bằng chính xác; `GrossMarginPct` bằng chính xác ở dạng 2 chữ số thập phân; `Revenue` & `GrossProfit` thỏa `|app - sqlserver| <= 1e-6`. Kết quả thực tế: mọi ô đạt (`Q29_VERDICT: PASS`); chênh lệch lớn nhất `Revenue = 0.000000e+0`, `GrossProfit = 1.164153e-10` (tại `2019-1`).
- **Các phát hiện ghi lại, không sửa (chờ người dùng quyết định):** (1) `DATEADD` với literal chuỗi: SQL Server trả `datetime` (`2018-02-28 00:00:00`), app trả `2018-02-28` (khớp giá trị ngày theo C.2, khác hiển thị); (2) `CONVERT` style `21`/`121`: app bỏ `.000` khi mili-giây bằng `0` (`CV-05`, `CV-07`); (3) `CONVERT(..., '2008-06-01 00:00:00', 102)` với literal chuỗi: SQL Server giữ nguyên chuỗi, app đổi thành `2008.06.01` (`CV-08`); (4) Ví dụ Cheatsheet `11:17` (`GETDATE()` `localtime` vs SQLite `CURRENT_TIMESTAMP` UTC, hỏng 0h–7h giờ Việt Nam, có từ `HEAD` — phát hiện riêng, không thuộc C.2).
- **Báo cáo & Log:** `/Users/zero/Desktop/PROJECT/zc-evidence/reports/phan-c-doi-chieu-sql-server.md`; log tại `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-16-phan-c/luot-2-sqlserver/` (`prereq.log`, `comparison-results.log`, `preserve-before.log`, `preserve-after.log`, `preserve-diff.log`, `cleanup.log`, `q29-tolerance.log`).

## Stage 5 (Phụ lục 5C Lượt 2 — Phần C: 4 lỗi bộ chuyển T-SQL & cập nhật test Practice B.7.3) — **`PASS`** (Local/SQLite/Emulator cho toàn bộ 4 lỗi C.1, build, lint & 2 E2E; SQL Server C.2 **`NOT RUN`** *(tại thời điểm Lượt 2; đã đối chiếu bổ sung `PASS` tại mục `Stage 5 (Phụ lục 5C-1)` phía trên)* / đối chiếu SQL Server **`NOT VERIFIED`** do Docker không chạy tại thời điểm Lượt 2; `database-cheatsheet-examples.test.mjs` `11:17` `FAIL` theo giờ địa phương UTC+7 sau nửa đêm, `2/2` `PASS` dưới `TZ=UTC`; `test:offline` **`NOT RUN`**; GitNexus **`NOT VERIFIED`**) (2026-12-16)

- **HEAD & Phạm vi:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (`main`, chưa commit/push/deploy). Chỉ sửa đúng 6 file được phép trong §2.3: `src/utils/sql/tsqlTranspiler.js`, `src/utils/sql/sqliteFunctions.js`, `tests/sql/tsql-transpiler.test.mjs`, `tests/sql/sqlite-wasm-fidelity.test.mjs`, `tests/sql/quiz5-and-midterm.test.mjs` (riêng test Practice B.7.3), và `docs/agents/phase-ledger.md`; bảo toàn `package.json`, `package-lock.json`, `databaseCheatsheet.json`, đề bài và các fixture đáp án.
- **Thay đổi kỹ thuật (`systematic-debugging` + `test-driven-development` + `ponytail`):**
  1. **Lỗi 1 (`+` nối chuỗi vs cộng số):** Thêm `zcPlus` / `zc_plus` trong `src/utils/sql/sqliteFunctions.js` (nếu một toán hạng `NULL` → `NULL`; hai toán hạng số → cộng số; hai chuỗi → nối chuỗi; số + chuỗi hợp lệ → ép số cộng; số + chuỗi không hợp lệ → báo lỗi `Conversion failed...`); trong `src/utils/sql/tsqlTranspiler.js`, thêm `rewriteBinaryPlus` giữ nguyên toán tử một ngôi `+/-` và ưu tiên `*, /, %` (chạy `rewriteSelectTopClauses` trước `rewriteTokenList`), và gỡ `'CAST'`, `'CONVERT'` khỏi `EXPR_STOP_WORDS` để `CAST(...) + '...'` được xem là toán hạng giá trị hợp lệ. Kiểm chứng bổ sung trên `DW2019 DimEmployee`: `+` khớp 100% `CONCAT_WS` khi `FirstName`/`LastName` khác `NULL` (bao gồm các dòng `MiddleName IS NULL`) và trả `NULL` với `LastName` `NULL` nhân tạo.
  2. **Lỗi 2 (`CONVERT(..., 102)`):** Thêm nhánh `s === 102` trong `zcConvert` (`sqliteFunctions.js`) định dạng `yyyy.mm.dd` theo UTC; giữ nguyên hành vi hiện tại của các style `23`, `120`, `21`, `121` (ghi nhận style `21`/`121` bỏ `.000` khi mili-giây bằng `0`).
  3. **Lỗi 3 (`DATEADD` cuối tháng):** Thêm `addUtcMonthsClamped` trong `sqliteFunctions.js` và dùng chung cho `year` (`×12`), `quarter` (`×3`), `month` (`×1`) trong `zcDateadd` để kẹp ngày về cuối tháng đích (ví dụ `'2017-08-31'` + 6 tháng → `'2018-02-28'`, `'2020-01-31'` + 1 tháng → `'2020-02-29'`).
  4. **Lỗi 4 (`OFFSET ... FETCH`):** Gỡ chặn `OFFSET ... FETCH` trong `detectUnsupported` (`tsqlTranspiler.js`, giữ nguyên chặn `TOP ... WITH TIES`), thêm `rewriteOffsetFetchClauses` dịch `OFFSET <n> ROW|ROWS [FETCH (FIRST|NEXT) <m> ROW|ROWS ONLY]` sang `LIMIT <m> OFFSET <n>` (hoặc `LIMIT -1 OFFSET <n>` khi không có `FETCH`). Thay ca từ chối cũ ở `tests/sql/tsql-transpiler.test.mjs` bằng 3 ca dương và bổ sung kiểm chứng thực thi theo tập dòng & thứ tự trên `adventureworks.sqlite`.
- **Cập nhật test Practice B.7.3 (`tests/sql/quiz5-and-midterm.test.mjs` §2.2):** Xóa 3 assertion khẳng định đầu ra lỗi ở `KNOWN_TRANSPILER_BUGS` (từ `3` về `0`), đổi sang khẳng định kết quả đúng cho `db-ex1-q04` (`['2008.06.01']`, dạng `yyyy.mm.dd`), `db-ex3-q12` (`Full Name === Full Name 2` trên mọi dòng) và `db-ex2-q29` (`deepEqual` giữa `DATEADD` và công thức thay thế trên `AdventureWorksDW2020`); nhóm chạy đúng tăng từ `42` lên `45`; giữ nguyên `NOT_RUNNABLE` (`3`: `db-ex2-q05`, `db-ex2-q09`, `db-ex3-q06`) và `MISSING_DATA` (`1`: `db-ex2-q19`).
- **Kiểm chứng & Hồi quy:**
  - **C.2 SQL Server:** **`NOT RUN`** *(tại thời điểm Lượt 2)* (Docker daemon chưa chạy — thiếu `/Users/zero/.docker/run/docker.sock` và `127.0.0.1:1433` Connection refused); mọi đối chiếu trực tiếp với SQL Server là **`NOT VERIFIED`** *(tại thời điểm Lượt 2; đã đối chiếu bổ sung `PASS` tại mục `Stage 5 (Phụ lục 5C-1)` phía trên)*.
  - **12-suite (`VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`):** `82` test tổng (`+11` so với mốc `71` của 10 suite do thêm `sqlite-wasm-fidelity.test.mjs` [`7` test], `database-cheatsheet-examples.test.mjs` [`2` test] và `2` test mới trong `tsql-transpiler.test.mjs`): `80 pass`, `1 skip` tiền tồn tại (`golden T-SQL benchmark queries` trong `sqlite-wasm-fidelity.test.mjs`), `1 fail` chỉ tại `database-cheatsheet-examples.test.mjs` ví dụ `11:17` (`DATEDIFF(day, GETDATE(), CURRENT_TIMESTAMP)`: được `-1`, kỳ vọng `0`) do chạy lúc `01:xx` UTC+7 (`2026-12-16` cục bộ vs `2026-12-15` UTC của `CURRENT_TIMESTAMP`), xác nhận bằng `TZ=UTC node --test tests/sql/database-cheatsheet-examples.test.mjs` đạt **`2/2` `PASS`**. `11/12` suite còn lại đạt hoàn toàn (`mock-test-1` `3/3`, `quiz5-and-midterm` `17/17`, `tsql-transpiler` `8/8`, `sqlite-wasm-fidelity` `6 pass / 1 skip`). Cheatsheet `exampleNote` về `+`: không có dòng nào nêu lỗi cũ (`+` chỉ nằm trong `'A+'` ở lec11 No 29/33 và `Credits + 1` ở lec12 No 24).
  - **Lint, Build & Chống lộ đáp án:** `npm run lint`: **`0` errors, `111` warnings** (`184` files); `VITE_APP_ENV=production npm run build`: **`PASS`** (`1.38s`), `0` leak qua kiểm tra giải mã chuỗi 4 nhóm + kiểm tra import chunk `finalExercisesAnswers-*` (`49/49` khóa, `0` leak ở `index-*` / `DatabaseTestsView-*`).
  - **2 E2E cô lập (chạy tuần tự, 8 cổng trống):** `node tests/sql/sql-playground-e2e.mjs`: **`PASS`** (`EXIT_CODE:0`); `node tests/ai/ai-panel-e2e.mjs`: **`PASS`** (`EXIT_CODE:0`, `capturedAiRequests=14`, `typeB=0`, `themes=6x3`).
  - **Bằng chứng & Báo cáo:** Log tại `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-16-phan-c/luot-2/`; báo cáo tại `/Users/zero/Desktop/PROJECT/zc-evidence/reports/phan-c-bao-cao.md`.

## Stage 5 (Phụ lục 5C Lượt 1 — Gợi ý mặc định Quiz 3 Q19–Q20) — **`PASS`** (Local/Emulator; `test:offline` giữ `NOT RUN`; GitNexus & Production giữ `NOT VERIFIED`; chưa bắt đầu Lượt 2 Phần C) (2026-12-16)

- **HEAD & Phạm vi:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (`main`, chưa commit/push/deploy). Chỉ sửa 2 file ngoài ledger: `src/components/database/MidtermQuizWorkspace.jsx` (`getDefaultHintText`) và `tests/sql/sql-playground-e2e.mjs` (2 vị trí: kiểm gợi ý Q19–Q20 và ca đối chứng `db-quiz1-q02`); không sửa `midtermQuizzes.json`, logic chấm hay mẫu số.
- **Thay đổi (`ponytail` + TDD):** Khi `question?.graded === false` và không có `question?.hint`, `getDefaultHintText` trả nguyên văn `"Câu tự luận, không chấm điểm. Viết câu trả lời theo ý bạn, rồi bấm Check để xem đáp án mẫu."`; mọi câu được chấm (như `db-quiz1-q02` loại `text`) vẫn giữ gợi ý mặc định cũ. Truy vết caller thay thế GitNexus (`NOT VERIFIED` — chưa index, thiếu `libssl`) bằng `grep -rn "getDefaultHintText" src/ tests/`: chỉ gọi tại `MidtermQuizWorkspace.jsx:603`.
- **Kiểm chứng Lượt 1:**
  - **TDD Red → Green (`tests/sql/sql-playground-e2e.mjs`):** Red (`EXIT_CODE: 1`) xác nhận `db-quiz1-q02` giữ gợi ý cũ (`PASS`) và `db-quiz3-q19` fail đúng câu cũ vs câu mới; Green (`EXIT_CODE: 0`, `SQL_PLAYGROUND_E2E: PASS`, `pageErrorCount=0`, `sqlWorker4xx5xxCount=0`, `firestoreCommit409Count=0`).
  - **`impeccable` 6 theme × 2 khổ (`375px`, `1440px` — 12/12 đạt):** mọi tổ hợp hiển thị đúng nguyên văn, `hintOverflow=false`, `docOverflow=false`, tương phản chữ từ `6.29:1` (`theme-carbon`) đến `7.58:1` (`theme-daylight`) `>= 4.5:1`; lưu 4 ảnh đại diện (`midnight` & `daylight` × `375px`, `1440px`).
  - **Hồi quy & Kiểm tra tĩnh:** 10 suite unit/regression (`VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`): **`71/71` `PASS`**; `npm run lint`: **`0` errors, `111` warnings** (`184` files); `VITE_APP_ENV=production npm run build`: **`PASS`** (`1.39s`); `node tools/agents/check-config.mjs`: **`0` errors**.
  - **Bằng chứng & Báo cáo:** Log & ảnh tại `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-16-phan-c/luot-1/`; báo cáo tại `/Users/zero/Desktop/PROJECT/zc-evidence/reports/phan-c-luot-1-goi-y-q19-q20.md`.

## Stage 5 (Phụ lục 5 Phần B — Đáp án Practice, khôi phục đề Exercise 2, DW2020 Bài 26–30 & Quiz 3 Q19–Q20) — **`PASS`** (Local/Emulator; `test:offline` giữ `NOT RUN`; GitNexus & Production giữ `NOT VERIFIED`) (2026-12-15)

- **HEAD & Bàn giao:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (`main`, chưa commit/push/deploy; không làm Phần C). Phần đầu do phiên Claude Code thực hiện (`/Users/zero/Desktop/PROJECT/zc-evidence/reports/phan-b-ban-giao.md`), phần còn lại do phiên Google Antigravity (Gemini 4 Neon) tiếp nhận, kiểm chứng, hoàn thiện Scenario 8b / E2E / audit / ledger và lập báo cáo (`/Users/zero/Desktop/PROJECT/zc-evidence/reports/phan-b-bao-cao.md`).
- **B.2 Khôi phục đề Exercise 2:** Dựng lại đủ `promptVn` 30 bài Exercise 2 (`src/data/database/finalExercises.json`) từ đề gốc `lec8 exercise 2.2.txt` (SHA-256 `0c7ba03065ee431b0c41a7856b58cac527fc9f22a12797f9e16815d40df92ea5`), bảo toàn nguyên văn Bối cảnh/Yêu cầu VI/EN và ý phụ.
- **B.3 Đổi CSDL Bài 26–30:** Chuyển `databaseId` của `db-ex2-q26`..`q30` sang `adventureworksdw2020`.
- **B.4 Đáp án tham khảo Practice:** 49 đáp án do Claude soạn từ Phụ lục Đ (`tests/sql/fixtures/final-exercises-reference-sql.json`, SHA-256 `a798e8e056414888651155a22849599b3f65c856798e0488bd2c6a9d7484e940`) tách vào chunk tải lười `src/data/database/finalExercisesAnswers.js`. `SqlMockTestWorkspace.jsx` luôn hiển thị nút `"Xem đáp án tham khảo"` ở Practice, chỉ `import()` động khi bấm, tiêu đề `"Đáp án tham khảo (không phải đáp án chính thức)"`, không `Check`/Gợi ý/`Solved`; `finalExercises.json` giữ `0` đáp án. Phân nhóm thực thi 49 đáp án trên `.local/sql-dbs/*.sqlite` (`B.7.3`): (1) **3 bài lỗi cú pháp chưa hỗ trợ** — `db-ex2-q05` (bị `transpileTsql` từ chối `TOP ... WITH TIES`), `db-ex2-q09` (lỗi SQLite `no such column: MONTH`), `db-ex3-q06` (lỗi SQLite `no such function: ROLLUP`); (2) **3 bài sai kết quả do lỗi transpiler chờ Phần C** — `db-ex1-q04` (`CONVERT(..., 102)`), `db-ex3-q12` (nối chuỗi `+` ra `0`), `db-ex2-q29` (`DATEADD(MONTH, 6, ...)` tràn cuối tháng); (3) **1 bài thiếu dữ liệu cục bộ** — `db-ex2-q19` (`0` dòng vì `FactProductInventory` cục bộ từ `2014-01-28`); (4) **42 bài còn lại** đều trả `>= 1` dòng mỗi `SELECT`.
- **B.5 Quiz 3 Q19–Q20 ("hiển thị, không chấm"):** Bật `status: "active"`, `graded: false`, badge `"Không chấm điểm"` trong `midtermQuizzes.json` & `MidtermQuizWorkspace.jsx`; đáp án mẫu chứa trong `src/data/database/midtermQuizKeys.js` chỉ tải và hiển thị **sau khi bấm `Check` để nộp và chấm bài**; giữ nguyên mẫu số `20` (Quiz 3) và `47` (Mid-term) ở cả `MidtermQuizWorkspace.jsx` lẫn `DatabaseTestsView.jsx` (`isGradedMidtermQuestion`). Chứng minh tải lười `midtermQuizKeys` (`0` request trước lần `Check` Mid-term đầu tiên → `>= 1` request sau khi bấm `Check`).
- **Cập nhật Scenario 8b (`tests/sql/sql-playground-e2e.mjs`):** Xóa kiểm tra thẻ cũ `.zc-cs-item-card >= 15` (dòng 912) và `db-cs-not-verified-* >= 2` (dòng 913, theo xác nhận chủ dự án 15/12/2026 23:17 Cheatsheet chỉ còn dạng bảng lệnh, các thẻ lý thuyết bị bỏ có chủ ý); thay bằng đối chiếu đủ tập `101` ID dòng (`db-cs-row-*`) và `32` badge `T-SQL only` (`db-cs-tsql-only-*`, `verification` ∈ `['sqlserver_verified', 'doc_only']`) từ `databaseCheatsheet.json`, kèm selector bảng thật và kiểm `count >= 1` trước `runFixedSurfaceAudit`. Kiểm tra âm ngoài repo (`$TMPDIR`, đã xóa) bắt đúng thiếu/trùng/thừa dòng và selector `0` phần tử.
- **Kiểm chứng hồi quy cuối Phần B (2026-12-15):**
  - 10 suite unit/regression (`VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`): **`71/71` `PASS`** (`0` fail, `0` skipped, gồm `quiz5-and-midterm.test.mjs` `17/17`).
  - `npm run lint`: **`0` errors, `111` warnings** (`184` files); `node tools/agents/check-config.mjs`: **`0` errors**.
  - `VITE_APP_ENV=production npm run build`: **`PASS`** (`finalExercisesAnswers-D5fFrGfq.js` `23,820 B`, `midtermQuizKeys-ROUexCJN.js` `18,225 B`, `mockTest1Answers-fIqTkuAR.js` `3,704 B`, `quiz5Answers-Cn6lfrkA.js` `1,145 B`; kiểm tra giải mã escape trên 17 JS/MJS asset xác nhận `0` rò đáp án cho 15/15 Mock Test 1, 10/10 Quiz 5, 44/44 Practice `>= 3` dòng [49/49 có mặt trong chunk], và 2/2 đáp án mẫu Quiz 3 Q19–Q20).
  - `node tests/sql/sql-playground-e2e.mjs` (suite chính thức trong repo, cổng trống): **`PASS`** (`SQL_PLAYGROUND_E2E: PASS`, `sqlWorker4xx5xxCount=0`, `firestoreCommit409Count=0`, `sqlPhaseConsoleErrorCount=0`, `pageErrorCount=0`, `networkPolicy.typeB=0`). Bản sao chẩn đoán của phiên Claude nằm ngoài repo (`/private/tmp/claude-501/s/686821607708/scratchpad/e2ediag/sql-e2e-diag.mjs`, không dùng làm bằng chứng `PASS`) được giữ nguyên ngoài repo theo §4.5.
  - `node tests/ai/ai-panel-e2e.mjs` (cổng trống, truyền `FIREBASE_CLI_PATH` & `JAVA_HOME` qua biến môi trường, không sửa harness): **`PASS`** (`AI_PANEL_E2E: PASS — capturedAiRequests=14, dbReqs=5, progReqs=3, typeB=0, themes=6x3`).
  - **Chưa kiểm chứng (`NOT VERIFIED` / `NOT RUN`):** GitNexus (`NOT VERIFIED` — `.gitnexus/` chưa index + binary thiếu `libssl`; caller đã kiểm bằng `grep` thủ công), Production `zerocoder.me` (`NOT VERIFIED`), và `npm run test:offline` (`NOT RUN` — ngoài phạm vi; runner cần Node 22.14 cho `--experimental-permission`).

## Stage 5 (Phụ lục 2026-12-14 — H1 AI Chat Isolation [#7], H2 SQL Mock Test `Apply Fix` [#8], H3 Hint & Show Answer) — **`PASS`** (H1, H2 & H3 SQL Mock Test 1 Q1–Q15 + Quiz 5 Q1–Q10 đã kiểm chứng unit/SQLite/build/E2E trên macOS; gợi ý soạn tay từng câu giữ `CONTENT PENDING`; nhánh "Chưa có đáp án cho câu này" giữ trong mã ở trạng thái `NOT VERIFIED`) (2026-12-14)

- **HEAD:** `ecab8af256f47ee6eac8efe4dcb67670b19d895d` (nhánh `main`, chưa commit/push/deploy theo quyền riêng).
- **Trạng thái theo hạng mục (cập nhật sau Phụ lục 5 Phần A, 2026-12-14):**
  - **H1 (Feedback #7):** **`PASS`** — Cô lập hoàn toàn lịch sử chat & session loading qua `chatBySession` / `loadingSessions` trong `LearningAIChat.jsx` & `AIAssistant.jsx`, xóa `stagedFix` khi đổi câu; chứng minh trên unit (`ai-service-rules.test.mjs`) và E2E trình duyệt (`tests/ai/ai-panel-e2e.mjs` **`PASS`** sau sửa Phần A: `capturedAiRequests=14, dbReqs=5, progReqs=3, typeB=0, themes=6x3`).
  - **H2 (Feedback #8):** **`PASS`** — `TEST_MODE_MANUAL_APPLY_POLICY`, `showConfirm`, nút `Apply Fix` `disabled` + `aria-disabled="true"` + tooltip tiếng Việt (`0` toast) khi editor rỗng, `Debug SQL` giữ ngưỡng cũ kèm đúng 1 thông báo tiếng Việt, diff `Accept`/`Reject` giữ nguyên từng byte; unit (`ai-code-staging.test.mjs`) và E2E (`tests/ai/ai-panel-e2e.mjs` **`PASS`**).
  - **H3 (Gợi ý & Hiện đáp án — phạm vi mở rộng sang SQL Mock Test 1 và Quiz 5 theo Phụ lục 5 Phần A):** **`PASS`** cho toàn bộ chức năng & đáp án SQL Mock Test 1 (Q1–Q15) + Quiz 5 (Q1–Q10) (gỡ `CONTENT PENDING` cho Q15 bonus và Quiz 5 vì đã đạt cả kiểm thử 5.1/5.2 lẫn E2E 5.3; chỉ **gợi ý soạn tay từng câu** vẫn **`CONTENT PENDING`**; nhánh hiển thị `"Chưa có đáp án cho câu này"` trong `SqlMockTestWorkspace.jsx` giữ nguyên trong mã nguồn và ghi **`NOT VERIFIED`** vì sau Phần A không còn câu SQL thật nào thiếu đáp án):
    - **Mock Test 1 (`src/data/database/mockTest1Answers.js`):** Q1–Q14 giữ nguyên văn đáp án gốc Moodle từ `tests/sql/fixtures/mock-test-1-reference-sql.json` (`1:1`); bổ sung `db-mock1-q15` (đáp án do Claude soạn, đã chạy kiểm chứng qua `compareSqlResultSets` khớp Expected output trên `.local/sql-dbs/adventureworks.sqlite`, **không** thêm vào fixture Moodle `mock-test-1-reference-sql.json`). Thay thế assertion cũ "không có Q15" và ca E2E Q15 `"Chưa có đáp án"` bằng kiểm tra Q15 có đáp án khớp chuỗi Phần A mục 2 và đạt comparator/Copy (theo Phụ lục 5 Phần A mục 5.1, 5.3).
    - **Quiz 5 (`src/data/database/quiz5Answers.js` mới):** Chứa 10 đáp án gốc từ `quiz5.md` chép nguyên văn qua `tests/sql/fixtures/quiz-5-reference-sql.json` → `referenceSqlByQuestionId`; `SqlMockTestWorkspace.jsx` (`handleToggleAnswer`) nạp lười động riêng theo đề (`mockTest1Answers.js` cho Mock Test 1, `quiz5Answers.js` cho Quiz 5) với bảo vệ race condition. Hai JSON đề (`mockTest1.json`, `quiz5.json`) giữ `0` `referenceSql`.
    - **Kiểm chứng Phụ lục 5 Phần A (2026-12-14):** Hồi quy 10 suite (`VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`): **`67/67` `PASS`** (`0` fail, `0` skipped; gồm `mock-test-1.test.mjs` `3/3` và `quiz5-and-midterm.test.mjs` `13/13` đã xác nhận Red `14/16, 2 fail` trước khi sửa); `npm run lint`: **`0` errors, `111` warnings** (`181` files); `VITE_APP_ENV=production npm run build`: **`PASS`** (`dist/assets/mockTest1Answers-fIqTkuAR.js` `3,704 bytes`, `dist/assets/quiz5Answers-Cn6lfrkA.js` `1,145 bytes`, kiểm tra giải mã escape trên 16 JS/MJS asset xác nhận `0` rò đáp án sang chunk khác); `node tests/sql/sql-playground-e2e.mjs`: **`PASS`** (`0` lỗi console, `0` page errors, `0` request `quiz5Answers` trước khi bấm `Hiện đáp án`, khớp `<code>` + `Copy` từng ký tự cho Q1, Q15, Quiz 5 Q1, giữ nguyên editor & trạng thái `Solved`); `node tests/ai/ai-panel-e2e.mjs`: **`PASS`**.
  - **Chưa kiểm chứng (`NOT VERIFIED` / `NOT RUN`):** Nhánh `"Chưa có đáp án cho câu này"` trong `SqlMockTestWorkspace.jsx` (`NOT VERIFIED`); Production `zerocoder.me`; GitNexus (`.gitnexus/` chưa index); `npm run test:offline` (`NOT RUN` — ngoài phạm vi đợt này; runner `scratch/run_offline_tests.cjs` yêu cầu Node 22.14 cho `--experimental-permission`).
- **Owner Gate 1 (Instructor Copyright, Stage 4) — ĐÃ GỠ CÓ GIỚI HẠN (2026-12-14):**
  - Chủ dự án xác nhận ngày 14/12/2026 giảng viên đã cho phép sử dụng `src/data/database/mockTest1.json` cùng nội dung đáp án Q1–Q14 (`src/data/database/mockTest1Answers.js` / `tests/sql/fixtures/mock-test-1-reference-sql.json`). Xác nhận này gỡ **Owner Gate 1 (Instructor Copyright)** của Stage 4 giới hạn trong đúng nội dung đề và đáp án Mock Test 1 đó; mọi thao tác `commit`, `push`, `deploy` vẫn chờ phê duyệt riêng.
- **E2E trên Mac (2026-12-14):**
  - **Công cụ & phiên bản:** macOS `27.2` (`arm64`), Node `v24.24.0`, Python `3.14.11`, Google Chrome (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`), tái sử dụng G1 đã cài (`OpenJDK 21.0.13.1 LTS` tại `/Users/zero/.local/jdk/jdk-21.0.13.1+2/Contents/Home`, `firebase-tools 15.39.0`, `wrangler@4.168.0`); cài mới duy nhất `pymssql==2.4.7` (wheel nhị phân `--only-binary=:all:`) trong venv ngoài repo `/Users/zero/.local/venvs/zc-sql-export/`.
  - **Dữ liệu SQLite (`.local/sql-dbs/`):** Xuất từ `sqlserver2025` (`127.0.0.1:1433`) qua tài khoản chỉ đọc `zc_readonly` (xác nhận `fn_my_permissions` SERVER/DATABASE/OBJECT `0` quyền ghi/quản trị; đối chiếu mẫu toàn bộ 24 kiểu dữ liệu / 48 giá trị khớp .NET Framework `0` sai lệch). Kết quả xác minh độc lập: `adventureworks.sqlite` (`13` bảng, `4,277` dòng, `Green`, `quick_check = ok`, SHA-256 `2C806407C336D2E208B0789380D715E7EE726E7DD98DF9131A729E78C57F69B1`), `AdventureWorksDW2019.sqlite` (`31` bảng, `377,858` dòng, `FactProductInventory` subset `DateKey >= 20140128`: `93,324 / 776,286`, `Yellow`, `quick_check = ok`, SHA-256 `7D0F3A0186341A4B4231DE7D82A6DA7BDC649C9956B64BC12C4E265933AF2895`), `AdventureWorksDW2020.sqlite` (`25` bảng, `416,532` dòng, `FactProductInventory` subset `Date >= '2020-08-16'`: `193,314 / 773,256`, `Yellow`, `quick_check = ok`, SHA-256 `F46B3DB3AEA61E7383C1957692A626960B20D36DAAA31124B1EF64F11A000305`). Khởi động riêng lẻ Firebase Emulator A.3.1 (`3,099 ms`) & Wrangler R2 + `GET /v1/sql-dbs` `200` A.3.2 (`1,532 ms`): **`PASS`**.
  - **Sửa lỗi trong đợt E2E (1 vòng sửa mỗi lỗi):** (1) `LearningAIChat.jsx` & `AIAssistant.jsx`: chuyển `chatState` đơn phiên sang `chatBySession` map + `commitSessionMessage` để phản hồi hoàn thành khi đang đứng ở câu B vẫn hiển thị đầy đủ khi quay lại câu A; (2) `tests/ai/ai-panel-e2e.mjs` & `tests/sql/sql-playground-e2e.mjs`: sửa phím tắt macOS (`Meta+a`), `cwd: tmpDir` cho Emulator, spawn Vite trực tiếp không qua shell, bổ sung/siết các assertion Mục 4 và xóa nhánh điều kiện trùng lặp ở mock server để giữ `oxlint <= 111`.
  - **Lệnh & kết quả Mục 3:**
    - `node --test tests/sql/mock-test-1.test.mjs tests/sql/quiz5-and-midterm.test.mjs`: **`15/15` `PASS`** (`0` fail, `0` skipped).
    - `node tests/ai/ai-panel-e2e.mjs`: **`PASS`** (`capturedAiRequests=14, dbReqs=5, progReqs=3, typeB=0, themes=6x3`).
    - `node tests/sql/sql-playground-e2e.mjs`: **`PASS`** (`wranglerLocalR2Seeded=4, sqlWorker4xx5xxCount=0, sqlPhaseConsoleErrorCount=0, pageErrorCount=0, typeB=0`).
    - Hồi quy 8 file (`VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`): **`51/51` `PASS`** (`0` fail, `0` skipped).
    - `npm run lint`: **`0` errors, `111` warnings** (`180` files); `VITE_APP_ENV=production npm run build`: **`PASS`** (`mockTest1Answers-C47GoEKC.js` `3.46 kB` / `3,465 bytes`, `0` leak sang chunk khác); `node tools/agents/check-config.mjs`: **`0` errors**; `npm run test:offline`: **`NOT RUN`** (ngoài phạm vi).
  - **Bằng chứng lưu ngoài repo:** `/Users/zero/Desktop/PROJECT/zc-evidence/2026-12-14-h1-h3-e2e/` (`ai-panel-e2e.log`, `sql-playground-e2e.log`; sạch bí mật, `0` tiến trình/cổng còn mở, `0` `firebase-export-*`/`.wrangler/`). `package.json` & `package-lock.json` giữ nguyên SHA-256.
- **Phụ lục 3 (2026-12-14 — Hoàn nguyên đáp án gốc Moodle cho nút Hiện đáp án, thay thế Phụ lục 2 Điểm 1):**
  - **Quyết định & lý do (bằng chứng):** Chủ dự án chốt chọn **"Đáp án gốc Moodle (LIMIT)"** và hủy phương án T-SQL ở Phụ lục 2 Điểm 1. Căn cứ theo ledger Stage 4 và 4a: Q1–Q14 trong `tests/sql/fixtures/mock-test-1-reference-sql.json` là bài làm được Moodle chấm **Correct** trong file gốc `Mock Exam 1 _ FTDS LMS.html`, còn `expectedResultSet` là bảng Expected output chép nguyên văn từ cùng file. Theo kết quả chủ dự án cung cấp, Q4 chạy trên Docker SQL Server `sqlserver2025` trả thứ tự khác Expected output (ghi nhận đây là dữ liệu do chủ dự án cung cấp; không ghi kết luận về engine chấm thực tế phía Moodle do chưa có bằng chứng cấu hình).
  - **`src/data/database/mockTest1Answers.js`:** Hoàn nguyên Q1–Q14 khớp nguyên văn `tests/sql/fixtures/mock-test-1-reference-sql.json` (kể cả `LIMIT`, khoảng trắng và xuống dòng); Q15 giữ omitted (`CONTENT PENDING`); giữ cơ chế tải lười và chunk riêng `dist/assets/mockTest1Answers-C47GoEKC.js` (`3.46 kB`, `0` leak sang chunk khác).
  - **`tests/sql/mock-test-1.test.mjs`:** Khôi phục test khớp 1:1 với fixture (`Q1–Q14`, không có Q15) → **`PASS`**. Bỏ test tĩnh T-SQL ("không có `LIMIT` / `strictUnsupported`"), test có điều kiện Docker SQL Server (`ZC_MSSQL_CONTAINER`) và các hàm phụ Docker/T-SQL vì phương án T-SQL đã bị hủy theo quyết định chủ dự án. Giữ nguyên không sửa/skip test `.sqlite` tại dòng 68 (`NOT VERIFIED` do thiếu `.local/sql-dbs/adventureworks.sqlite`).
  - **`tests/sql/sql-playground-e2e.mjs`:** Đọc một nguồn duy nhất `mockTest1RefFixture['db-mock1-q01']` cho cả kiểm tra `textContent` của `[data-testid="db-test-answer-box"] code` khớp từng ký tự (gồm khoảng trắng & xuống dòng) lẫn đưa nguyên văn vào editor để xác nhận `Check` đạt (`node --check` `PASS`; runtime `NOT RUN`). Giới hạn chống lộ trước khi mở khóa áp dụng cho DOM và request luồng giao diện; chunk tải lười vẫn có thể tìm qua DevTools.
  - **Bảo toàn Phụ lục 2 Điểm 2, 3, 4, 5:** Không đụng các file của Điểm 2, 3 hay Cheatsheet; `sql-mock-test-store.test.mjs` (`4/4` `PASS`) và toàn bộ 10 suite unit/regression cho kết quả `64/66` PASS, `2` FAIL (`ENOENT` `.local/sql-dbs/adventureworks.sqlite`).
- **Sửa sau nghiệm thu (Phụ lục 2 Điểm 2–5, 2026-12-14):**
  1. **Điểm 3 — Danh sách trắng `shouldCountFailedSqlCheck` (`PASS`):** Bỏ danh sách đen `INFRA_ERROR_RE` trong `src/utils/sql/sqlMockTestStore.js`; thay bằng `USER_SQL_ERROR_PATTERNS` đối chiếu trực tiếp từ `useSqlWorkspace.js`, `sqlEngineAdapter.js`, `sql.worker.js`, `tsqlTranspiler.js`, `tsqlTokenizer.js`, `sqlDatabaseAliases.js`. Chỉ trả `true` khi `cmp.pass === false` (trên `result` không lỗi) hoặc `result.error` khớp mẫu lỗi bài làm xác định; mọi trường hợp rỗng, `result === null`, `dbError`, lỗi hạ tầng, prefix trơ (`SQLITE_ERROR`, `near "foo"`) hoặc chuỗi lạ trả `false`. Bổ sung unit test đỏ → xanh trong `tests/sql/sql-mock-test-store.test.mjs`.
  2. **Điểm 2 — Tách state thuần & chống đếm hụt/ghi đè (`PASS`):** `DatabaseTestsView.jsx` vốn nằm trong phạm vi H3 Phụ lục 1 (ghi nhận lại việc đọc `persisted` từ closure gây hụt khi cập nhật nhanh). Tách `createEmptyMockTestPersistedState`, `applyMockTestStateUpdate`, `createSqlMockTestStateManager` vào `src/utils/sql/sqlMockTestStore.js` và tuần tự hóa hàng đợi `store.save` theo từng UID (`saveQueuesByUid`) để ghi chậm không ghi đè ghi mới, giữ nguyên `draftsByQuestion`, `solvedByQuestion`, `flaggedByQuestion`, `failedChecksByQuestion` và tách biệt UID. `DatabaseTestsView.jsx` gọi `stateManager.hydrate` / `stateManager.update` ngoài callback React. Unit test đỏ → xanh (`+2` liên tiếp không `await`, xen kẽ draft/flag/solved, mock IDB ghi trễ) `PASS`.
  3. **Điểm 1 — ĐÃ HỦY / THAY THẾ BỞI PHỤ LỤC 3:** Phương án viết lại 14 đáp án sang T-SQL + kiểm chứng Docker SQL Server (`ZC_MSSQL_CONTAINER`) đã được hủy theo quyết định chủ dự án ngày 2026-12-14 (Phụ lục 3); các thay đổi T-SQL của Phụ lục 2 Điểm 1 đã được hoàn nguyên.
  4. **Điểm 5 — Đối chứng lỗi `.sqlite` (`NOT VERIFIED` môi trường):** `tests/sql/mock-test-1.test.mjs:68` (đọc `../../.local/sql-dbs/adventureworks.sqlite` tại dòng 70) và `tests/sql/quiz5-and-midterm.test.mjs:88` (đọc `../../.local/sql-dbs/adventureworks.sqlite` tại dòng 90) giữ nguyên không sửa/skip; cả baseline lẫn sau sửa đều báo `ENOENT` y hệt. Lỗi thuộc môi trường (thiếu file `.local/sql-dbs/adventureworks.sqlite`).
  5. **Điểm 4 — Hoàn thiện E2E & gán nhãn trung thực (`NOT VERIFIED` toàn H1/H2/H3):** Bổ sung vào `tests/ai/ai-panel-e2e.mjs` ca editor rỗng (`disabled`, `aria-disabled="true"`, `0` toast) cho H2 và ca chuyển Q1→Q2 khi AI đang tải (`SLOW_SWITCH_MARKER` trễ 600ms, Q2 không dính loading/reply/stagedFix, Q1 lưu đúng 1 lần) cho H1; hoàn thiện `tests/sql/sql-playground-e2e.mjs` (cập nhật theo Phụ lục 3 dùng `fixture['db-mock1-q01']`). `node --check` cả hai file `PASS`; không chạy trực tiếp hai E2E vì thiếu `firebase`, `wrangler`, `.local/sql-dbs/manifest.json` → giữ nhãn `NOT VERIFIED` cho H1, H2, H3.
- **Kiểm chứng lượt sửa sau Phụ lục 3 (2026-12-14):**
  - Unit & regression tường minh 10 file (`VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true node --test ...`): **`64/66` PASS, `2` FAIL (`ENOENT` `.local/sql-dbs/adventureworks.sqlite` như baseline), `0` SKIP** (trong đó `mock-test-1.test.mjs` test 1:1 `PASS`, `sql-mock-test-store.test.mjs` `4/4` `PASS`).
  - `node --check tests/sql/sql-playground-e2e.mjs`: **`PASS`**. E2E runtime: **`NOT RUN`** (thiếu `firebase`, `wrangler`, `.local/sql-dbs/manifest.json`).
  - `VITE_APP_ENV=production npm run build`: **`PASS`** (`1.51s`, `mockTest1Answers-C47GoEKC.js` `3.46 kB` / `3465 bytes`, `0` leak SQL đáp án sang chunk khác).
  - `npm run lint`: **`0` errors, `111` warnings** (`180` files, giữ nguyên ngưỡng baseline `<= 111`).
  - `node tools/agents/check-config.mjs`: **`0` errors** (kiểm tra sau khi ghi ledger).
- **Giải quyết mâu thuẫn (Mục 0 Phụ lục 2026-12-14):**
  1. **Đường dẫn checkout & GitNexus:** Checkout thực tế là `/Users/zero/Desktop/PROJECT/zero_coder` (macOS) thay cho `D:\PROJECT\ZEROCODER`; GitNexus CLI (`1.6.12`) có mặt nhưng repo chưa index (`Repository not indexed`), nên bước GitNexus ghi `NOT VERIFIED` và thay bằng truy vết import/caller thủ công trên `src/` & `tests/` (không chạy `gitnexus analyze`).
  2. **Thay đổi có chủ đích chính sách chống lộ đáp án Stage 4a:** Tạo `src/data/database/mockTest1Answers.js` chứa đáp án Q1–Q14 (Q15 giữ `CONTENT PENDING`) và nạp lười qua `import()` động **chỉ** khi người học bấm `Hiện đáp án` sau `>= 3` lần `Check` sai. Trước thời điểm bấm nút, bundle chính, `mockTest1.json`, DOM và ngữ cảnh AI (`src/config/aiService.js` giữ nguyên anti-spoiler) đều không chứa đáp án; chunk đáp án tách riêng (`mockTest1Answers-C47GoEKC.js`, `3.46 kB`).
  3. **Kế thừa UI Programming:** Tái sử dụng mẫu khối `Hint` (icon `Lightbulb`, khung accent, thu/mở) bằng CSS trong `src/styles/database-tests.css`, không sửa `ProblemDescription.jsx` hay `Workspace.jsx`.
- **Tóm tắt thay đổi:**
  - **H1 (`LearningAIChat.jsx`, `AIAssistant.jsx`, `SqlMockTestWorkspace.jsx`, `SqlPlaygroundView.jsx`):** Xóa `useEffect` lưu chéo `messages` khi đổi `notebookTitle`/`problemId`; tách hàm đọc/ghi đồng bộ theo khóa phiên (`zerocoder_ai_chat_${uid}_${problemId}`, `ai_chat_${uid}_${problemId}`, `${storageKeyPrefix}_${uid}_${notebookTitle}`, `ai_learning_chat_${uid}_${notebookTitle}`); theo dõi `loadingSessions` theo khóa phiên và dùng `activeSessionKeyRef` + `isMountedRef` để câu trả lời chậm của câu A luôn lưu đúng vào A mà không hiển thị hay ghi đè sang B; xóa `stagedFix` khi đổi câu/đổi DB.
  - **H2 (`src/utils/aiCodeStaging.js`, `src/components/LearningAIChat.jsx`):** Thêm `TEST_MODE_MANUAL_APPLY_POLICY` (`enforceLineLimit: false`, `requireNonEmptyUserCode: true`); giữ `TEST_MODE_STAGING_POLICY` cho `Debug SQL` với thông báo tiếng Việt; chuyển nút `Apply Fix` bị chặn sang `disabled` + `aria-disabled="true"` + tooltip tiếng Việt (0 toast); bật `showConfirm` trước khi mở `AiFixReviewBar` cho `Apply Fix` ở `mode="test"`; truyền `liveRawCode` để nút cập nhật tức thì sau `Reset`.
  - **H3 (`src/data/database/mockTest1Answers.js`, `src/utils/sql/sqlMockTestStore.js`, `src/components/database/DatabaseTestsView.jsx`, `src/components/database/SqlMockTestWorkspace.jsx`, `src/styles/database-tests.css`):** Lưu bền `failedChecksByQuestion` theo `uid` và câu hỏi trong IndexedDB `zerocoder_sql_mock_tests_v1`/`mock_tests` (tương thích bản ghi cũ, `Reset` không xóa bộ đếm); thêm `getSqlMockHelpUnlockState` (0 / 1–2 / >=3) và `shouldCountFailedSqlCheck` (chỉ đếm `NOT MATCHED` và lỗi câu SQL, loại trừ `Run`, rỗng, `PASS` và lỗi hạ tầng qua truy vết `useSqlWorkspace.js`/`sqlEngineAdapter.js`/`sql.worker.js`); dựng Gợi ý từ `metadataBullets`, lý do `NOT MATCHED` gần nhất và nhắc `ORDER BY`; thêm nút `Hiện đáp án` + khung chỉ đọc có `Copy` (không ghi đè editor, không tự đánh dấu `Solved`, Q15 báo `"Chưa có đáp án cho câu này"`).
  - **Tests (`tests/ai/ai-code-staging.test.mjs`, `tests/ai/ai-service-rules.test.mjs`, `tests/ai/ai-panel-e2e.mjs`, `tests/sql/sql-mock-test-store.test.mjs`, `tests/sql/mock-test-1.test.mjs`, `tests/sql/sql-playground-e2e.mjs`):** Bổ sung unit test & mở rộng E2E cho H1, H2, H3.
- **Kiểm chứng lượt 1 (môi trường local + mock Vite/Chrome; script tạm đã xóa sau lượt 1 — không dùng thay thế E2E hệ thống):**
  - `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true node --test` (8 file offline `ai-code-staging`, `ai-service-rules`, `sql-mock-test-store`, `phase5-regression`, `sql-result-comparator`, `sql-ui-helpers`, `tsql-transpiler`, `database-cheatsheet`): **`48/48` PASS** (`0` fail).
  - `tests/sql/mock-test-1.test.mjs`: `2/3` (kiểm tra khớp 1:1 SQLite đã bị thay thế ở lượt 2 Điểm 1; test 2 lỗi thiếu `.local/sql-dbs/adventureworks.sqlite`). `tests/sql/quiz5-and-midterm.test.mjs`: `11/12` (test 2 lỗi thiếu `.local/sql-dbs/adventureworks.sqlite`).
  - Browser verification (Vite dev server + headless Chrome + mock Auth/Workspace/AI, script `$TMPDIR` đã xóa): H1 (`4/4`), H2, H3 (`0→1→3`, `6×2` WCAG contrast & `overflowX: false`).
  - `VITE_APP_ENV=production npm run build` (lượt 1, trước khi đổi T-SQL ở Điểm 1): `mockTest1Answers-C47GoEKC.js` `3.46 kB`.
  - `npm run lint`: **`0` errors, `111` warnings** (giảm so với baseline `114`).
  - `node tools/agents/check-config.mjs`: **`0` errors**.
- **Bảo toàn:** Không sửa `aiService.js`, `ProblemDescription.jsx`, `Workspace.jsx`, `mockTest1.json`, `finalExercises.json`, `midtermQuizzes.json`, `mock-test-1-reference-sql.json`, `package.json`, `package-lock.json`, key lưu trữ cũ; không chạy lệnh ghi Git.

## Stage 5 (P0g-1e — Khôi phục đề bài Quiz 3 & Render Inline Markdown Midterm) — Hoàn tất local & E2E cô lập (2026-12-02)

- **HEAD:** `dce1f11daa3962fd159b54995469441e438d33f7` (nhánh `main`, chưa commit/push/deploy theo Owner Gate).
- **Trạng thái chung:** `PASS` (toàn bộ `49/49` câu Mid-term hiển thị đầy đủ đề bài, inline Markdown không còn raw `*...*`, E2E cô lập + build + lint đều pass; chưa deploy).
- **Số vòng sửa code đã dùng:** `1 / 2` (điều chỉnh regex trong `tests/regression/phase5-regression.test.mjs` khớp với định dạng multi-line Prettier CSS mà user vừa lưu trên `src/index.css`).
- **Tóm tắt thay đổi trong Stage 5 (`P0g-1e`):**
  1. **Khôi phục `16` đề bài Quiz 3 bị trống (`src/data/database/midtermQuizzes.json`):**
     - Root cause: `16/22` câu thuộc `database-quiz-3` (`q01–q12`, `q16`, `q18`, `q21`, `q22`) bị lưu `"prompt": ""` từ lần import trước khi bỏ qua dòng đề bọc `**...**`.
     - Khôi phục đầy đủ `16` trường `prompt` nguyên văn từ nguồn chuẩn `D:\FTU\3.1\DATABASE\Quiz\quiz3.md` (`49/49` câu Mid-term `Quiz 1, 2, 3, 7` đều có `prompt` khác rỗng).
  2. **Render inline Markdown an toàn (`src/utils/sql/svgSanitizer.js`, `src/components/database/MidtermQuizWorkspace.jsx`, `src/styles/database-tests.css`):**
     - Bổ sung `tokenizeInlineMarkdown` trong `svgSanitizer.js` (lọc thô `<svg>/<div/html` trước qua `stripRawMarkupFromText`, sau đó parse `` `code` ``, `**bold**`, `*italic*` thành token React thuần, không dùng `dangerouslySetInnerHTML`, tránh bắt nhầm toán tử `*` đơn lẻ).
     - Thay thế render thô ở đề câu hỏi, lựa chọn `single`/`multi`, item `ordering`, và chip/slot `matching` bằng `renderInlineMarkdown(...)`; bổ sung style `.zc-midterm-inline-code` và `flex: 1; min-width: 0` cho `.zc-midterm-option-content`, giữ nguyên `Test Results` (`P0g-1b`) và `Tiến độ làm bài` ghim (`P0g-1`).
  3. **Kiểm thử (`tests/sql/quiz5-and-midterm.test.mjs`, `tests/sql/sql-playground-e2e.mjs`, `tests/regression/phase5-regression.test.mjs`):**
     - Bổ sung unit test `P0g-1e` xác nhận `49/49` câu có `prompt` khác rỗng và token inline Markdown; bổ sung E2E assertion trên `Quiz 7` và `Quiz 3` (tất cả `22` câu có `textContent.trim().length > 0`, `offsetHeight > 0`, đáp án `A–D` không lộ raw `*(...)*` và có thẻ `<em>`).
- **Bảo toàn:** Giữ nguyên toàn bộ fix của `P0a–P0f`, `P0g-1`, `P0g-1b`, `P0g-1c`, `P0g-1d`, `P0g-3`.

## Stage 5 (P0g-1d — Floating Notes Delete, Library Toggle & Top-Right New Note) — Hoàn tất local & E2E cô lập (2026-12-02)

- **HEAD:** `dce1f11daa3962fd159b54995469441e438d33f7` (nhánh `main`, chưa commit/push/deploy theo Owner Gate).
- **Trạng thái chung:** `PASS` (local code, offline/unit suites, isolated Notes Playwright E2E, production build & lint verified; chưa deploy).
- **Số vòng sửa code đã dùng:** `1 / 2` (sửa `uidRef` cập nhật trong `useEffect` để giữ `oxlint <= 114` và điều chỉnh selector/lock rule `maintenance/image_cleanup` trong `tests/notes/notes-panel-e2e.mjs`).
- **Tóm tắt thay đổi trong Stage 5 (`P0g-1d`):**
  1. **Sửa `Delete` & an toàn dữ liệu (`src/context/NotificationContext.jsx`, `src/utils/notesStorage.js`, `src/pages/Notes.jsx`):**
     - Nâng `zIndex` Confirm Modal lên `10050` và Toast lên `10055` (trên `.zc-notes-floating-panel` `10019` và `.zc-notes-floating-trigger` `10020`); bổ sung capture listener cho `Escape` (chỉ đóng confirm, không làm tắt Floating Notes) và `Enter` (xác nhận trừ khi focus đang ở `Cancel`).
     - `deleteNoteInFirestore` trả về `{ ok: false, error }` thay vì nuốt lỗi ngoài `'not-found'`; `deleteNote` giữ phạm vi theo `uid`, chuyển focus về editor của note kế tiếp/trống, rollback UI + `localStorage` kèm Toast báo lỗi nếu xóa trên Firestore thất bại, và bảo toàn `deleteUnusedNoteImages` cùng cơ chế coalescing/429 của Stage 4.
  2. **Sửa cơ chế đóng/mở Library (`src/index.css`, `src/pages/Notes.jsx`):**
     - Hợp nhất rule `.zc-notes-floating-panel:not(.library-open) .zc-notes-sidebar { display: none; }` để nút `X` và nút toggle ở góc phải hoạt động đồng nhất trên compact, expanded desktop, và mobile `390x844`; nâng `z-index` overlay sidebar từ `5` lên `15` (trên toolbar `8`), bổ sung `aria-pressed={libraryOpen}` và style `.is-active` / `:focus-visible`.
  3. **Chuyển `New note` lên góc trên bên phải (`src/pages/Notes.jsx`, `src/index.css`):**
     - Gỡ nút `.zc-notes-new` khổ lớn khỏi `.zc-notes-sidebar-head`, đưa nút icon `New note` (`Plus`, `zc-notes-new-icon`) vào `.zc-notes-panel-controls`; khi sidebar đóng, bấm `New note` tạo note mới và focus thẳng vào editor mà không ép mở sidebar, bảo toàn `captureSource()` Database.
  4. **Kiểm thử (`tests/regression/phase5-regression.test.mjs`, `tests/notes/notes-panel-e2e.mjs`):**
     - Bổ sung unit regression `P0g-1d` và suite Playwright E2E cô lập trên cổng `19099 / 18080 / 4177` (bao gồm `elementFromPoint`, `Enter`/`Esc`, reload persistence, rollback via `maintenance/image_cleanup`, cô lập `uid`, responsive `820x1180` & `390x844`, 6 themes, và `captureSource()` Database).
- **Bảo toàn:** Giữ nguyên toàn bộ fix của `P0a–P0f`, `P0g-1`, `P0g-1b`, `P0g-1c`, `P0g-3`.

## Stage 5 (P0g-1c — Admin PDF Upload Form Cleanup & Multi-PDF Batch Upload) — Hoàn tất local, giữ nguyên working tree (2026-12-02)

- **HEAD:** `dce1f11daa3962fd159b54995469441e438d33f7` (nhánh `main`, chưa commit/push/deploy theo Owner Gate).
- **Trạng thái chung:** `PASS` (local code, build & PDF contract/unit suites verified; live browser E2E `tests/pdf/g3-e2e.mjs` chưa chạy riêng cho lượt sửa này — `NOT RUN`, chưa deploy).
- **Số vòng sửa code đã dùng:** `0 / 2` (tất cả gate đều pass ngay lần đầu sau chỉnh sửa).
- **Tóm tắt thay đổi trong Stage 5 (`P0g-1c`):**
  1. **Xóa dropdown `Term` khỏi form upload (`src/components/database/AdminPdfManager.jsx`):**
     - Gỡ `<select aria-label="Term">` (`mid-term` / `final-term`) khỏi UI form upload; gán ngầm `DEFAULT_LECTURE_TERM = 'mid-term'` khi gọi `api.uploadPdf(...)` để tương thích với validation của `workers/images/src/pdfs.js` (`PDF_TERMS`).
  2. **Hỗ trợ chọn nhiều file PDF & upload tuần tự (`src/utils/databaseLectures.js`, `src/components/database/AdminPdfManager.jsx`):**
     - Thêm helper `parseDatabaseLectureMetaFromFilename` và `buildDatabaseLectureUploadQueue` trong `src/utils/databaseLectures.js`: parse tự động `lectureId`, `title`, `chapter`, `order` tăng dần (sắp xếp file đánh số trước theo thứ tự tự nhiên, không đánh số theo sau, khử trùng lặp ID theo `LECTURE_ID_PATTERN`).
     - Thêm thuộc tính `multiple` trên `<input aria-label="Select PDF file" type="file" accept="application/pdf,.pdf" multiple>`, hiển thị danh sách hàng đợi `data-testid="admin-pdf-batch-list"` với chỉnh sửa nhanh từng dòng, chọn chung trạng thái `published` / `draft` / `archived`, nút upload 1 lần (`Upload N PDFs`), chạy tuần tự từng file kèm badge tiến độ (`Queued` / `Uploading...` / `Uploaded vX` / `Failed`) và hỗ trợ retry file lỗi; giữ nguyên hoàn toàn luồng upload lẻ 1 file.
  3. **Tests (`tests/pdf/phase3-database-lectures.test.mjs`, `tests/pdf/g3-admin-lifecycle.test.mjs`):**
     - Bổ sung unit test cho `parseDatabaseLectureMetaFromFilename` và `buildDatabaseLectureUploadQueue`, kiểm tra bỏ `aria-label="Term"`, gán ngầm `'mid-term'`, bật `multiple`, và render `admin-pdf-batch-list`.
- **Kết quả kiểm chứng (`P0g-1c`):**
  - `tests/pdf/*.test.mjs` (`12` files mở rộng đầy đủ, `VITE_APP_ENV=local-emulator`, `VITE_USE_FIREBASE_EMULATOR=true`): `69/69` PASS (`0` fail, `0` skipped).
  - `npm run test:offline`: `15/15` PASS (`0` fail, `0` skipped).
  - `npm run lint`: `0` errors, `114` warnings (`176` files, không tăng warning).
  - `VITE_APP_ENV=production npm run build`: PASS (`2447 modules transformed`, `15.72s`), `AI_KEY_PREFIX_HITS=0`.
  - `node tools/agents/check-config.mjs`: kiểm tra sau cập nhật ledger.
- **Bảo toàn:** Giữ nguyên toàn bộ thay đổi của `P0a–P0f`, `P0g-1`, `P0g-1b`, `P0g-3`, và các diff gốc trước đó.

## Stage 5 (P0g-1b — Left Sidebar Test Results & P0g-4 Minor Parity Sync) — Hoàn tất local, giữ nguyên working tree (2026-12-02)

- **HEAD:** `dce1f11daa3962fd159b54995469441e438d33f7` (nhánh `main`, chưa commit/push/deploy theo Owner Gate).
- **Trạng thái chung:** `PASS` (local code, build & isolated E2E verified; chưa deploy).
- **Số vòng sửa code đã dùng:** `1 / 2` (sửa race condition chờ CSS transition khi đổi theme trong `runFixedSurfaceAudit` của `tests/sql/sql-playground-e2e.mjs`).
- **Tóm tắt thay đổi trong Stage 5 (`P0g-1b`):**
  1. **B5 (`src/components/database/MidtermQuizWorkspace.jsx`, `src/styles/database-tests.css`):**
     - Bổ sung thẻ tổng hợp `Test Results` (`data-testid="midterm-test-results"`) ngay dưới khối `Hint` ở cột trái (`.zc-midterm-problem-pane`); chỉ render khi `hasChecked === true`, ẩn trước khi `Check` và bị xóa sạch khi bấm `Reset` hoặc `Reset All`.
     - Header gồm tiêu đề `Test Results` (icon `Activity`) + nút `Reset All` (`data-testid="midterm-results-reset-btn"`) gọi `handleResetQuiz`.
     - Hiển thị điểm `X / N` (`correctCount / activeQuizCount`) kèm `%`, badge trạng thái (`Passed` / `Partial` / `Needs Review` theo token `--db-test-pass-*`, `--accent-primary`, `--db-test-fail-*`), và breakdown `Đúng · Sai · Chưa trả lời` (chỉ tính các câu active, không lặp danh sách dọc `Q1..QN`).
     - Thẻ `Tiến độ làm bài` ghim ở cột phải trở về thanh progress thuần (`{answeredCount} / {activeQuizCount} câu`) + các nút nhảy `1..N`, bỏ dòng `Điểm số:`.
  2. **P0g-4 #1 (`src/pages/Notes.jsx`):**
     - Cập nhật `captureSource(location, course, term, tool)` để hỗ trợ route `/` khi `resolvedCourse === 'database'` và `resolvedTool` có mặt (`Learn` / `Test` / `Cheatsheet` / `Lectures` / `Workspace`), bảo toàn hành vi của Programming.
  3. **P0g-4 #3 & #4 (`src/components/database/SqlMockTestWorkspace.jsx`, `src/styles/database-tests.css`):**
     - Tách nút `Ask AI` sang class `.button-ai zc-db-test-ai-btn` (thay cho `.is-primary`), có trạng thái `.is-active` đồng bộ với Programming.
     - Bọc nhãn các nút topbar (`Prev`, `Next`, `Flag`/`Flagged`, `Reset`, `Run`, `Check`, `Ask AI`, `Cheatsheet`) trong `<span className="hide-on-mobile">...</span>` kèm `aria-label` để không tràn ở mobile `<= 768px`.
  4. **P0g-4 #5 (`src/components/database/DatabaseTestsView.jsx`):**
     - Các dòng bài tập/bài thi Final-term active hiển thị cụm `<div className="problem-list-action"><span>Solve</span><ChevronRight /></div>` đồng bộ với Mid-term và Programming.
  5. **Tests (`tests/sql/quiz5-and-midterm.test.mjs`, `tests/sql/sql-playground-e2e.mjs`):**
     - Thêm test offline `P0g-1b` và assertion E2E cô lập kiểm tra ẩn/hiện `Test Results` theo `Check` / `Reset` / `Reset All`, `button-ai`, và nhãn `Solve` trên dòng Final-term; bổ sung chờ CSS `transitionProperty` hoàn tất trong `runFixedSurfaceAudit` sau khi đổi theme.
- **Kết quả kiểm chứng (`P0g-1b`):**
  - `node --test tests/sql/quiz5-and-midterm.test.mjs tests/sql/database-cheatsheet.test.mjs tests/regression/phase5-regression.test.mjs` (với `VITE_APP_ENV=local-emulator`, `VITE_USE_FIREBASE_EMULATOR=true`): `20/20` PASS (`0` fail, `0` skipped).
  - `npm run test:offline`: `15/15` PASS (`0` fail, `0` skipped).
  - `npm run lint`: `0` errors, `114` warnings (`176` files, không tăng warning).
  - `node tests/sql/sql-playground-e2e.mjs` (chạy độc lập, port cô lập `4177/18080/18787/19099`, `ISOLATED_LISTEN_BEFORE=0` & `ISOLATED_LISTEN_AFTER=0`): `SQL_PLAYGROUND_E2E: PASS`, `typeB: 0`, `sqlWorker4xx5xxCount: 0`, `sqlPhaseConsoleErrorCount: 0`, `pageErrorCount: 0`, `wranglerLocalR2Seeded: 4`.
  - `VITE_APP_ENV=production npm run build`: PASS (`2447 modules transformed`, `10.57s`), `AI_KEY_PREFIX_HITS=0`.
  - `node tools/agents/check-config.mjs`: kiểm tra sau cập nhật ledger.
- **Bảo toàn:** Toàn bộ fix `P0a–P0f`, `P0g-1` (`B3`, `B4`, `B6`, `B7`), `P0g-3`, và các diff gốc trước đó được giữ nguyên.

## Stage 5 (P0g-5 — Read-Only Data Map & Integrity Inventory) — Kiểm kê toàn diện nguồn dữ liệu Database (2026-12-02)

- **Status:** **`PASS`** (Chế độ Read-Only hoàn tất trong 1 lượt điều tra — **0** sửa code/data/config, **0** script tạm trong repo, **0** lệnh `wrangler`/Firebase Production; dữ liệu thực tế trên R2 & Firestore Production `zerocoder-8cb6b` giữ trạng thái **`NOT VERIFIED`** chờ Owner kiểm tra).
- **Bản đồ nguồn & Kiểm kê (`123` câu hỏi `Tests`, `3` CSDL SQL, `11` Lecture PDFs, `11` Cheatsheet sections / `21` items):**
  - **Lectures:** Firestore `database_lectures` (`status == 'published'`) + Worker `/v1/pdfs/*` + R2 `PRIVATE_R2` (`zerocoder-images-private`). Local có `11` PDF tại `D:\FTU\3.1\DATABASE\Lectures` và `.local/database-lectures-manifest.json` (`11` entries), nhưng script `tools/import-local-database-lectures.mjs` chỉ seed cho emulator; Production **`NOT VERIFIED`**.
  - **Tests (`123` ID duy nhất, `0` trùng, `0` thiếu key, `0` raw SVG leak):**
    - Mid-term (`src/data/database/midtermQuizzes.json` + lazy `midtermQuizKeys.js`): `Quiz 1` (`10/10`), `Quiz 2` (`10/10`), `Quiz 3` (`20` active + `2` `inactive` Q19–Q20 + `3` `confidence: "low"`), `Quiz 7` (`7/7`) = **`49` câu (`47` active + `2` inactive)**.
    - Final-term: `mockTest1.json` (`15/15` active), `quiz5.json` (`10/10` active), `finalExercises.json` (`7 + 30 + 12 = 49` `mode: "practice"`, **`49/49`** có `databaseId` hợp lệ trong `manifest.json` & `0` bảng thiếu) = **`74` câu**.
  - **Learn (`.local/sql-dbs/` ↔ R2 `PRIVATE_R2` `sql-dbs/*`):** `adventureworks` (`13` bảng), `adventureworksdw2019` (`31` bảng), `adventureworksdw2020` (`25` bảng); `SQL_DATABASE_ALIASES` (`13` alias -> `3` DB); script `tools/sql/upload-local-r2.mjs` chỉ upload `--local`; R2 Production **`NOT VERIFIED`**.
  - **Cheatsheet:** `src/data/database/databaseCheatsheet.json` (`11` sections, `21` items, dùng chung Mid-term & Final-term qua `DatabaseCheatsheetView.jsx`); `src/data/databaseCheatsheets.js` giữ `{}` có chủ đích theo `phase6-cheatsheet-generalization.test.mjs`.
  - **Tiến độ người dùng:** IndexedDB `zerocoder_sql_mock_tests_v1` (store `mock_tests`, key `uid`: `draftsByQuestion`, `solvedByQuestion`, `flaggedByQuestion`) + IndexedDB `zerocoder_sql_workspace_v1` (store `workspaces`) + Cache API `zerocoder-sql-dbs-v1` (fallback memory khi thiếu IndexedDB).
- **Verification (Read-Only):** `node tools/agents/check-config.mjs`: **`0` errors**; `git status --porcelain` xác nhận chỉ bổ sung mục `P0g-5` trong `docs/agents/phase-ledger.md`.

## Stage 5 (P0g-4 — Read-Only UI/UX Parity Audit) — So sánh đối xứng Database vs Programming sau `P0g-1` (2026-12-02)

- **Status:** **`PASS`** (Chế độ Read-Only hoàn tất — **0** sửa code/CSS/config, **0** chạy full E2E, **0** đụng `.env*`/secrets, **0** `git commit`/`push`/deploy; đã loại trừ các hạng mục hoàn thành ở `P0g-1`: `B3`, `B7`, `B6`, `B4`).
- **Phạm vi & Skills:**
  - **GitNexus:** Truy vết bản đồ đối xứng `Dashboard.jsx` / `Workspace.jsx` / `LearningWorkspace.jsx` / `AIAssistant.jsx` / `TestResults.jsx` / `Notes.jsx` (Programming) ↔ `DatabaseLecturesView.jsx` / `DatabaseCheatsheetView.jsx` / `DatabaseTestsView.jsx` / `MidtermQuizWorkspace.jsx` / `SqlMockTestWorkspace.jsx` / `SqlPlaygroundView.jsx` / `LearningAIChat.jsx` / `SqlResultsPanel.jsx` (Database).
  - **Impeccable (`craft-floor.md`):** Đánh giá UI/UX parity, hierarchy, responsive, empty/error states, và floating widgets across `Lectures`, `Cheatsheet`, `Tests`, `Learn`.
- **15 điểm khác biệt chính (chi tiết trong báo cáo P0g-4):**
  - **Nhóm đề xuất Đồng bộ (8 điểm ưu tiên cao–trung bình):** (1) `Notes.jsx:75-94` `captureSource()` trả `null` trên `/` khiến ghi chú ở Database mất `source` tag; (2) `SqlMockTestWorkspace` & `MidtermQuizWorkspace` (`B5` chờ duyệt) chưa đặt `TestResults` ở Left Sidebar như `Workspace.jsx`; (3) Topbar CTA hierarchy (`.zc-db-test-pill.is-primary` dùng chung cho `Run`, `Check`, `Ask AI` thay vì `.button-ai` riêng); (4) `SqlMockTestWorkspace` thiếu `.hide-on-mobile` ở nhãn nút topbar; (5) Final-term `Tests` list thiếu chữ `Solve` cạnh `<ChevronRight />`; (6) Vị trí badge `Solved`/`Flagged` lệch giữa `.zc-ws-title-row` và `.zc-tests-status-pills`; (7) `MidtermQuizWorkspace` thiếu draggable split handles như `Workspace`/`SqlMockTestWorkspace`; (8) `DatabaseTestsView` thiếu trạng thái loading/alert khi `store.load(uid)` lỗi.
  - **Nhóm cân nhắc / Giữ khác biệt có chủ đích (7 điểm):** (9) Topbar score/Next category-Finish; (10) Cheatsheet dùng chung term + SQLite compatibility filter thay `Open Cheatsheet` modal; (11) Card footer PDF citation & `NOT VERIFIED` notice; (12) `Tests`/`Learn` route ở `/` vs route riêng `/workspace/:id` & `/learn/...`; (13) `SqlPlaygroundView` IDE 3 cột vs Jupyter Notebook labs; (14) Tab `Lectures` PDF riêng ở Database; (15) Empty/Error + `Retry` R2 catalog card.
- **Verification (Read-Only):** `node tools/agents/check-config.mjs`: **`0` errors**; `git status --porcelain` xác nhận chỉ bổ sung mục `P0g-4` trong `docs/agents/phase-ledger.md`.

## Stage 5 (P0g-3) — Đồng bộ Database Cheatsheet theo nguồn chuẩn `sql-database-cheatsheet.md` (2026-12-02)

- **Status:** **`PASS`** (Code-fix iterations: `1/2` trong test file — sửa import/assert `transpileTsql` trả về `res.batches[0].translatedSql` trong `tests/sql/database-cheatsheet.test.mjs`; **NO `.env*` edits**, **NO `git commit`/`push`/deploy**, giữ nguyên 100% schema/IDs/keys của `databaseCheatsheet.json` và giữ nguyên `src/data/databaseCheatsheets.js` trống theo Phase 6).
- **Nguồn chuẩn & Phạm vi:** Đọc toàn bộ `D:\FTU\3.1\DATABASE\Cheatsheet\sql-database-cheatsheet.md` (`418` dòng), đối chiếu 11 section / 21 item trong `src/data/database/databaseCheatsheet.json` (dùng chung cho cả Mid-term & Final-term qua `DatabaseCheatsheetView.jsx`) trước khi sửa.
- **Changes (`src/data/database/databaseCheatsheet.json`, `tests/sql/database-cheatsheet.test.mjs`):**
  - Đồng bộ toàn bộ 21 item theo `sql-database-cheatsheet.md`: tiêu chí OLTP vs OLAP (Mục 3.1), Schema & PK/FK (Mục 1.1 & 4.1), 3 loại thực thể & 4 loại thuộc tính (`Customer_Address`, `{Skill}`, `[Age]`), bậc/tỉ số & 4 ký hiệu bản số (`||`, `|{`, `O|`, `O{`), 5 quy tắc ánh xạ ER (`EMPLOYEE_SKILL`, `CERTIFICATE`, `Nurse_in_Charge`), 3 dị thường + phụ thuộc hàm `X -> Y` + tách bảng 2NF/3NF (`EMPLOYEE`, `COURSE`, `EMP_COURSE`), quy trình thiết kế Mục 1, Star vs Snowflake (`DimProduct -> DimProductSubcategory -> DimProductCategory`), 4 bước Kimball (`DimDate`, `DimProduct`, `DimSalesTerritory`; `SalesAmount`, `OrderQuantity`, `DiscountAmount`), Factless Fact (`Salesperson Region`) & Role-Playing `DimDate` trên `FactResellerSales` (`OrderDateKey`, `DueDateKey`, `ShipDateKey`), 4 nhóm lệnh (`DML`, `DDL`, `DCL` có `DENY`, `TCL` có `SAVEPOINT`) & kiểu dữ liệu T-SQL, toán tử + 4 wildcard `LIKE` (`%`, `_`, `[]`, `[^]`), 6 giai đoạn thực thi `SELECT`, `#calendar` trong `tempdb`, Subquery (`FactInternetSales`) + CTE `calendar`, `SELF JOIN` trên `DimOrganization` (xóa `DimEmployee`), `UNION ALL` + `CASE WHEN` 3 nhánh (`Cheap`/`Moderate`/`Expensive`), và hàm Ngày-Giờ/Ép kiểu/NULL Mục 8.2–8.3 (`DAY`, `MONTH`, `YEAR`, `DATEPART`, `CURRENT_TIMESTAMP`, `DATEADD`, `DATEDIFF`, `CAST`, `CONVERT`, `ISNULL`, `NULLIF`, `COALESCE`, và `tsql_only` cho `DATEFROMPARTS`, `STR`, `ISNUMERIC`; gỡ bỏ `PATINDEX`, `CHARINDEX`, `LEFT(`, `TotalProductCost`, `BEGIN TRAN`, `online shopping`).
  - Mở rộng `tests/sql/database-cheatsheet.test.mjs` kiểm tra bảo toàn đúng 11 `section.id` + 21 `item.id`, không chứa chuỗi ngoài nguồn, đủ từ khóa chuẩn `.md`, và mọi snippet `sqlite_runnable` transpile sạch qua `transpileTsql(..., { strictUnsupported: true })`.
- **Verification:**
  - `node --test tests/sql/database-cheatsheet.test.mjs tests/pdf/phase6-cheatsheet-generalization.test.mjs tests/sql/quiz5-and-midterm.test.mjs`: **`15/15` PASS**; `npm run test:offline`: **`15/15` PASS**.
  - `npm run lint`: **`0` errors, `114` warnings** (`<= 114`); `node tools/agents/check-config.mjs`: **`0` errors**.
  - `VITE_APP_ENV=production npm run build`: **`PASS`** (`13.84s`, `DatabaseCheatsheetView-DDodNd_m.js` `29.09 kB`, `index-DPSrVOT6.js` `2,546.76 kB`, **`0` AI key prefixes** case-sensitive).

## Stage 5 (P0g-2 — Read-Only Diagnostic) — Chẩn đoán A1 (SQL R2) & A2 (Database Lectures) trên Production (2026-12-01)

- **Status:** **`PASS`** (Chẩn đoán read-only hoàn tất từ mã nguồn/cấu hình; trạng thái live trên Cloudflare R2 Production & Firestore Production `zerocoder-8cb6b` là **`NOT VERIFIED`** do Owner Gate cấm chạy lệnh `wrangler` và cấm chạm/ghi Production; **0 sửa đổi code/config/.env**).
- **A1 — `SQL database file is unavailable.` (`workers/images/src/index.js`, `workers/images/src/sqlDbs.js`, `workers/images/wrangler.jsonc`, `src/utils/sql/sqlDatasetClient.js`, `src/hooks/useSqlWorkspace.js`):**
  - Chuỗi gọi: `useSqlWorkspace` → `sqlDatasetClient.fetchCatalog()` (`GET /v1/sql-dbs`) → `sqlDatasetClient.fetchDataset(id)` (`GET /v1/sql-dbs/:id`) → `createImageWorker` (CORS `ALLOWED_ORIGINS`, `PRIVATE_R2` binding `zerocoder-images-private`, Firebase ID token `FIREBASE_PROJECT_ID = "zerocoder-8cb6b"`, `repository.authorize`) → `handleSqlDbRequest`.
  - Thông báo chính xác `'SQL database file is unavailable.'` chỉ phát sinh tại `workers/images/src/sqlDbs.js:162, 168, 182` (HTTP `404`), tức **sau khi** CORS, Firebase Auth, R2 binding và `sql-dbs/manifest.json` (`loadCatalog`) đã thành công. Kết luận: **95% do dữ liệu `.sqlite` chưa upload đủ hoặc lệch chữ hoa/thường tên key trên R2 bucket `zerocoder-images-private`** (`sql-dbs/adventureworks.sqlite`, `sql-dbs/AdventureWorksDW2019.sqlite`, `sql-dbs/AdventureWorksDW2020.sqlite` — hiện có tại `.local/sql-dbs/`, còn `tools/sql/upload-local-r2.mjs` chỉ hỗ trợ `--local`).
- **A2 — `No published Database lectures yet` (`src/pages/Dashboard.jsx`, `src/components/database/DatabaseLecturesView.jsx`, `src/utils/databaseLectures.js`, `firestore.rules`, `firestore.indexes.json`, `src/components/database/AdminPdfManager.jsx`):**
  - `Dashboard.jsx:1517` gọi `<DatabaseLecturesView />` (`term = null`); `listPublishedDatabaseLectures` (`databaseLectures.js:53-67`) truy vấn `where('status', '==', 'published')` và sort phía client (không cần composite index — `firestore.indexes.json` rỗng). Điều kiện này khớp 1:1 với `firestore.rules:122-125`.
  - Việc UI hiện trạng thái rỗng sạch (không hiện banner lỗi `role="alert"`) chứng minh query & rules hợp lệ và trả về `0` document. Kết luận: **95% do Firestore Production `database_lectures` chưa có bản ghi `status == 'published'`** (hoặc Admin upload qua `AdminPdfManager.jsx` vốn mặc định `INITIAL_FORM.status = 'draft'` ở dòng 15 mà chưa bấm Publish; `tools/import-local-database-lectures.mjs` chỉ chạy cho local emulator).
- **Verification (Read-Only):** `node tools/agents/check-config.mjs`: **`0` errors**; `git status --porcelain` xác nhận chỉ bổ sung mục `P0g-2` trong `docs/agents/phase-ledger.md`.

## Stage 5 (P0g-1) — Search Modal Backdrop, Ask AI Terminal Icon, Pinned Progress Bar, & Mid-term 1-Card Quiz List (`B3 → B7 → B6 → B4 → B5 Proposal`) (2026-12-01)

- **Status:** **`PASS`** (Code-fix iterations: `1/2` — Iter 1: added `suppressScrollSpyForLayoutShift` and `>= 2px` scrollTop delta guard in `MidtermQuizWorkspace.jsx` so `Check`/`Reset` layout clamping does not shift `activeQuestionId` away from the active question; **NO `.env*` edits**, **NO secret printing**, **NO `git commit`/`push`/deploy**, **B5 held for Owner design approval**).
- **Changes (`B3 → B7 → B6 → B4`):**
  - **B3 — Search Modal Backdrop (`src/components/GlobalHeader.jsx`):** Portaled Quick Jump Search Modal (`.zc-cmd-overlay` / `.zc-cmd-modal`) to `document.body` via `createPortal` so `.zc-command-header` (`height: 50px; backdrop-filter: blur(12px)`) no longer traps `position: fixed; inset: 0`. Added `Tab`/`Shift+Tab` focus trap, global `Escape` close, focus restoration on close, and `data-testid="global-search-backdrop"` / `"global-search-modal"`.
  - **B7 — Ask AI Icon Parity (`src/components/database/MidtermQuizWorkspace.jsx`):** Replaced `Sparkles` with `TerminalNodeAiIcon` (`>_`); verified `SqlMockTestWorkspace.jsx`, `SqlPlaygroundView.jsx`, `LearningAIChat.jsx`, and `Workspace.jsx` all share `TerminalNodeAiIcon`.
  - **B6 — Pinned Progress Bar & Scroll-Spy (`src/components/database/MidtermQuizWorkspace.jsx`, `src/styles/database-tests.css`):** Separated `.zc-midterm-progress-pinned` (`flex: 0 0 auto`) above `.zc-midterm-questions-scroll` (`flex: 1 1 auto; overflow-y: auto`) on desktop (and sticky below topbar on `<= 900px`), deduplicated `.zc-midterm-answer-pane`, and added scroll-position sync with layout-shift suppression.
  - **B4 — Mid-term 1 Card per Quiz (`src/components/database/DatabaseTestsView.jsx`):** Changed `term === 'mid'` outer `Tests` list to 1 summary card per Quiz (`Quiz 1`, `Quiz 2`, `Quiz 3`, `Quiz 7`) with topic + question count, read-only aggregated `Solved`/`Flagged` badges, and `Solve >` action matching Programming (`Dashboard.jsx`). Removed Mid-term pill bar (entry to specific questions is via `Solve >` -> pinned `1..N` jump bar / continuous scroll). Kept Final-term (`Mock test 1`, `Quiz 5`, `Exercise 1–3`) 100% unchanged and preserved all `P0a–P0f` fixes and storage keys.
  - **B5 — Test Result Left Sidebar (Design Proposal Only):** Not coded in this turn; detailed proposal submitted in P0g-1 report for Owner sign-off.
- **Verification (`Type B = 0`, `ISOLATED_LISTEN_AFTER = 0`):**
  - `node --test tests/sql/quiz5-and-midterm.test.mjs`: **`10/10` PASS**; `npm run test:offline`: **`15/15` PASS**; `npm run lint`: **`0` errors, `114` warnings** (`<= 114`); `node tools/agents/check-config.mjs`: **`0` errors** (also replaced 4 nonportable `file://` URIs in P0f entry below).
  - `VITE_APP_ENV=production npm run build`: **`PASS`** (`12.81s`, `index-CQ6yLV0q.js` `2,546.76 kB`, **`0` AI key prefixes** case-sensitive).
  - `node tests/sql/sql-playground-e2e.mjs`: **`PASS`** (`isolatedPorts: {19099, 18080, 18787, 4177}`, `typeB=0`, `sqlWorker4xx5xxCount=0`, `sqlPhaseConsoleErrorCount=0`, `pageErrorCount=0`, covering B3 full-viewport backdrop + Esc/click-close in Database & Programming, B7 `terminal-node-ai-icon`, B6 pinned `midterm-progress-card` + Q10 scroll-spy, and B4 4 summary cards + aggregated `1 / 20 Solved` & `1 Flagged`).

## Stage 5 (P0f — Hotfix) — Full-bleed khóa viewport giống Programming cho cả Mid-term & Final-term Database Workspace (2026-12-01)

- **Status:** **`PASS`** (Code-fix iterations: `2/2` trong E2E test harness — sửa thứ tự `q1Audit` trước test `Run`, chờ `db-test-run-btn` enabled trên `db-quiz5-q01`, và chờ `scrollTop` ổn định sau `Quiz 3` pill khi thoát workspace; **NO Git writes**, **NO installs**, **NO `.env*` edits**, **NO ID/route/storage-key changes**, **NO Production deploy**).
- **Changes:**
  - **Dashboard Full-Bleed Lock (`src/pages/Dashboard.jsx`):** Mở rộng `isSqlFullBleed` cho cả `currentTerm === 'mid'` và `'final'` khi `isActiveDatabaseTest === true`, kích hoạt `.zc-hub-main--sql-full` (`height: calc(100dvh - var(--zc-header-height, 50px))`, `overflow: hidden`, `padding: 0`) trên desktop và khôi phục cuộn dọc bình thường khi bấm `←` về danh sách Tests (`P0e` nguyên vẹn).
  - **2-Column Independent Scroll & Topbar (`src/components/database/MidtermQuizWorkspace.jsx`, `src/components/database/SqlMockTestWorkspace.jsx`, `src/styles/database-tests.css`):**
    - Bỏ `position: sticky` phụ thuộc outer scroll trên desktop (`> 900px`); dùng flexbox `height: 100%; overflow: hidden` với topbar cố định (`flex-shrink: 0`), cột trái `PROBLEM DESCRIPTION` (`29%`, `260px–360px`, cuộn độc lập), cột phải cuộn độc lập (`.zc-quiz-right-pane` ở Mid-term; Editor + Output/Schema ở Final-term).
    - Topbar có đường kẻ ngăn `.zc-topbar-divider`, `< Prev` + `Next >` luôn hiển thị (disable ở đầu/cuối), bổ sung `Cheatsheet` cho `SqlMockTestWorkspace`, và render modal `Cheatsheet` qua `ReactDOM.createPortal(..., document.body)` để không bị `overflow: hidden` cắt.
    - Cập nhật `scrollToQuestion` và `IntersectionObserver` trong `MidtermQuizWorkspace` dùng `rightPaneRef.current` làm scroll container trên desktop (`<= 900px` tự động tắt khóa viewport để cuộn tự nhiên).
- **Verification (`Type B = 0`, `ISOLATED_LISTEN_AFTER = 0`):**
  - `node --test tests/sql/quiz5-and-midterm.test.mjs`: **`9/9` PASS**; `npm run test:offline`: **`15/15` PASS**; `npm run lint`: **`114` warnings, `0` errors**; `node tools/agents/check-config.mjs`: **`0` errors**.
  - `VITE_APP_ENV=production npm run build`: **`PASS`** (`36.90s`, `index-DPJ2LUrc.js` `2,545.72 kB`, **`0` AI key prefixes** case-sensitive).
  - `node tests/sql/sql-playground-e2e.mjs`: **`PASS`** (`typeB=0`, `sqlWorker4xx5xxCount=0`, `sqlPhaseConsoleErrorCount=0`, `pageErrorCount=0`, kiểm chứng full-bleed `0px` gap cả Final-term & Mid-term, `Run` SQL không dịch topbar/leftPane, cuộn cột phải Q15 không cắt nút `Flag`, `Ask AI` & `Cheatsheet` trọn trong viewport, thoát `←` giữ nguyên sticky `P0e`).

## Stage 5 (P0e — Hotfix) — Xóa khung "Hỗ trợ...", sửa dứt điểm Sticky 0px gap, Click-to-scroll & Scroll-spy (2026-11-30)

- **Status:** **`PASS`** (Code-fix iterations: `2/2` — Iter 1: `.first()` strict-mode locator trên `[data-testid="workspace-database-mid-tests"]` trong `sql-playground-e2e.mjs`; Iter 2: chờ `scrollTop <= 2` sau khi bấm `All` trước `runFixedSurfaceAudit`; **NO Git writes**, **NO installs**, **NO `.env*` edits**, **NO ID/route/storage-key changes**, **NO Production deploy**).
- **Root Causes & Fixes (100% hồi quy từ `P0d` do lệch với chuẩn Programming trong `Dashboard.jsx`):**
  1. **Xóa khung "Hỗ trợ..." (`DatabaseTestsView.jsx`, `database-tests.css`):** Xóa hoàn toàn khối `.zc-db-test-disclaimer` / `"Hỗ trợ..."` trên cả Mid-term & Final-term; chuyển badge `Solved` / `Flagged` gọn vào `.zc-tests-filter-bar`.
  2. **Sticky hở khoảng trống (`0px` gap) & nền đặc:** `P0d` gán `--zc-cat-sticky-top = headerHeight` (~64px) trong khi container cuộn thực tế `.zc-layout-scroll` đã nằm ngay dưới `.zc-command-header` (`scrollRect.top ≈ headerRect.bottom`). Đồng bộ công thức Programming `catStickyTop = Math.max(0, Math.round(headerRect.bottom - scrollRect.top))` (`0px`) + `background-color: var(--bg-base)` cho `.zc-db-tests-view .category-nav-container`.
  3. **Click pill không cuộn:** `P0d` gọi `window.scrollTo(...)` thay vì cuộn `.zc-layout-scroll`. Đồng bộ `scrollEl.scrollTo({ top: nextScrollTop, behavior })` theo đúng `Dashboard.jsx:717-726` và khóa/mở `isProgrammaticScrollRef` theo `scrollEl.scrollTop`.
  4. **Scroll-spy lệch nhóm:** `P0d` dùng `IntersectionObserver` với `root: null` và `rootMargin: '-18% 0px -65% 0px'` nên trễ khi section cao. Đồng bộ `IntersectionObserver` (`root: scrollEl || null`, `rootMargin: -${sectionStickyTop + 16}px 0px -65% 0px`) kết hợp `activationLine = scrollRect.top + sectionStickyTop + 16` trên `scrollEl`.
- **Verification (`Type B = 0`, `ISOLATED_LISTEN_AFTER = 0`):**
  - `node --test tests/sql/quiz5-and-midterm.test.mjs`: **`9/9` PASS**; `npm run test:offline`: **`15/15` PASS**; `npm run lint`: **`114` warnings, `0` errors**; `node tools/agents/check-config.mjs`: **`0` errors**.
  - `VITE_APP_ENV=production npm run build`: **`PASS`** (`9.64s`, `index-Cx_zNbRO.js` `2,545.73 kB`, **`0` AI key prefixes** case-sensitive).
  - `node tests/sql/sql-playground-e2e.mjs`: **`PASS`** (`typeB=0`, `sqlWorker4xx5xxCount=0`, `sqlPhaseConsoleErrorCount=0`, `pageErrorCount=0`, gồm `0` `"Hỗ trợ"`, sticky gap `<= 2px` + nền đặc trên `theme-midnight` & `theme-daylight`, click `Exercise 2` / `Quiz 3` căn đúng dưới pill bar, và cuộn tay đến giữa `Quiz 3` tự kích hoạt pill `Quiz 3`).

## Stage 5 (P0d + P2 Final) — Tối ưu Workspace, cuộn mượt danh sách Tests & kích hoạt `Database` + `About Project` (2026-11-30)

- **Status:** **`PASS`** (Code-fix iterations: `1/2` — Iter 1: fix 40ms mount-scroll race on `initialQuestionId === quizQuestions[0]?.id` in `MidtermQuizWorkspace.jsx`; **NO Git writes**, **NO installs**, **NO `.env*` edits**, **NO ID/route/storage-key changes**, **NO Production deploy**).
- **Phần 1 — Tối ưu Workspace (`Dashboard.jsx`, `MidtermQuizWorkspace.jsx`, `SqlMockTestWorkspace.jsx`, `database-tests.css`):**
  - Ẩn hoàn toàn Dashboard banner (`.zc-ws-compact-header`) và Tests disclaimer khi đang mở `MidtermQuizWorkspace` hoặc `SqlMockTestWorkspace`.
  - Đo động `--app-header-h` và `--quiz-topbar-h` qua `ResizeObserver`; `.zc-db-test-ws-topbar` sticky full-width (`position: sticky; top: var(--app-header-h, 0px)`).
  - `MidtermQuizWorkspace` trên desktop (`> 900px`): cột trái `PROBLEM DESCRIPTION` thu gọn còn `~29%` (`minmax(270px, 29%)`), sticky dưới topbar + cuộn độc lập, ngăn cách bằng đường kẻ dọc; trên mobile (`<= 900px`) tắt sticky/overflow cột trái.
  - 1 nguồn `activeQuestionId` duy nhất đồng bộ qua `IntersectionObserver` và `scrollToQuestion` (khóa tạm `isProgrammaticScrollRef`, mở khóa qua `scrollend` + 3 frame `rAF` ổn định + 1200ms safety timeout, `scroll-margin-top` bù topbar, tôn trọng `prefers-reduced-motion`).
- **Phần 2 — Cuộn mượt & pill sticky danh sách Tests (`DatabaseTestsView.jsx`):**
  - Luôn render liền mạch tất cả nhóm đề (chỉ ẩn nhóm còn 0 câu khi search/filter); bấm pill cuộn mượt tới đúng section (`scrollToListTarget`) mà không ẩn section khác; `.category-nav-container` sticky dưới `GlobalHeader` (`--zc-cat-sticky-top`) đồng bộ `IntersectionObserver`.
- **Phần 3 — Kích hoạt `Database` `ACTIVE` & `About Project` (`index.css`, `termRouting.js`, `AboutModal.jsx`):**
  - Đồng bộ `.badge-database` & `.tag-database` với `.badge-programming` / `.tag-programming` (`ACTIVE` accent trên cả 6 theme), cập nhật mô tả `COURSES` và `AboutModal.jsx` (`Database — Available`, gỡ `In Development`, mô tả đầy đủ SQLite WASM / Practice / Quizzes / Lectures). Route guard `/` (`ProtectedRoute`) áp dụng đồng nhất cho cả `programming` & `database`.
- **Verification (`Type B = 0`, `ISOLATED_LISTEN_AFTER = 0`):**
  - Offline `node --test` (`tests/sql`, `tests/ai`, `tests/ui`, `tests/security`, `tests/pdf/phase5-database-routing.test.mjs`): **`60/60` PASS**; `npm run test:offline`: **`15/15` PASS**; `npm run lint`: **`114` warnings, `0` errors**; `node tools/agents/check-config.mjs`: **`0` errors**.
  - `VITE_APP_ENV=production npm run build`: **`PASS`**, **`0` AI key prefixes** (`gsk_|sk-or-|sk-ant-|AQ.A|hzVb|csk-|9router` case-sensitive).
  - `node tests/sql/sql-playground-e2e.mjs`: **`PASS`** (`typeB=0`, `sqlWorker4xx5xxCount=0`, `sqlPhaseConsoleErrorCount=0`, `pageErrorCount=0`, gồm banner=0, sticky topbar, leftPane<=36%, aligned scroll `cardTop`, continuous list pill scroll, Home `Database ACTIVE`, `About Project` `Available`). `ai-panel-e2e.mjs` & `g3-e2e.mjs` `NOT RUN` (không chạm code AI/PDF; đã PASS ở P1).

## Stage 5 (P0c) — Đồng bộ luồng làm bài trắc nghiệm liền mạch, chấm `Check` & chuẩn hóa nút tiếng Anh (2026-11-30)

- **Status:** **`PASS`** (Code-fix iterations: `0/2` — **NO Git writes**, **NO installs**, **NO `.env*` edits**, **NO ID/route/storage-key changes**, **NO Production deploy**).
- **Changes & Design:**
  - **Continuous Scroll & Single Topbar `Check` (`DatabaseTestsView.jsx`, `MidtermQuizWorkspace.jsx`, `database-tests.css`):** Mount `MidtermQuizWorkspace` theo `key={activeCategory.id}`; render toàn bộ câu (`CÂU 1 / N`...) liền mạch; bấm pill `1..N` hoặc mở từ list tự scroll mượt (bù chiều cao topbar, tôn trọng `prefers-reduced-motion`, chuyển focus); xóa hoàn toàn `"Nộp & Chấm"`, `"Làm lại"`, `"Xóa chọn"`.
  - **`Check`, `Unanswered`, `Solved` Preservation & `Reset`:** Bấm `Check` trên topbar tải động `midtermQuizKeys.js`, chấm toàn bộ câu kích hoạt, không khóa lựa chọn để cho sửa & `Check` lại; câu bỏ trống hiện `"Chưa trả lời"` và **bảo toàn `Solved` cũ** (`handleApplySolvedBatch` chỉ gỡ `Solved` khi câu có trả lời trong phiên và chấm sai). `Reset` chỉ xóa đáp án/verdict của bộ Quiz hiện tại, giữ nguyên `Flagged`. `< Prev` / `Next >` điều hướng giữa các bộ Quiz.
  - **100% English Action Buttons & Active-Question Rule:** Nút quay lại chỉ dùng icon `←` với `aria-label="Back to tests"`; topbar: `Prev`, `Next`, `Flag`/`Flagged`, `Reset`, `Check`, `Ask AI`, `Cheatsheet`; thẻ câu: `Flag`/`Flagged` (đồng bộ với topbar theo `item.id`), `Move up`/`Move down`, `Clear`/`Remove`, `Hint`/`Hide Hint`. Câu active cho `Ask AI` & topbar `Flag` là câu tương tác/chọn gần nhất, fallback theo câu gần viewport nhất khi cuộn.
- **Verification (`Type B = 0`, `ISOLATED_LISTEN_AFTER = 0`):**
  - `tests/sql,tests/ai,tests/ui,tests/security` (offline): **`54/54` PASS**; `npm run test:offline`: **`15/15` PASS**; `npm run lint`: **`114` warnings, `0` errors** (`<= 114`); `node tools/agents/check-config.mjs`: **`0` errors**.
  - `VITE_APP_ENV=production npm run build`: **`PASS`** (`9.30s`, `index-CmihBNZM.js` `2,545.44 kB`, **`0` AI key prefixes** case-sensitive `gsk_|sk-or-|sk-ant-|AQ.A|hzVb|csk-|9router`).
  - `node tests/sql/sql-playground-e2e.mjs`: **`PASS`** (`typeB=0`, `sqlWorker4xx5xxCount=0`, `sqlPhaseConsoleErrorCount=0`, `pageErrorCount=0`); `ai-panel-e2e.mjs` & `g3-e2e.mjs` `NOT RUN` (không chạm code AI/PDF trong P0c; P1 đã pass cả hai).

## Stage 5 (P1) — Hỗ trợ chuyển DB `USE <db> GO` & Mở khóa 49 bài Exercise (Practice) (2026-11-30)

- **Status:** **`PASS`** (Code-fix iterations: `0/3` — **NO Git writes**, **NO installs**, **NO `.env*` edits**, **NO ID/route/storage-key changes**, **NO Production deploy**).
- **Step 0 Compatibility Audit (49 Exercises vs Learn `.sqlite` Manifest):**
  - `Exercise 1` (`db-ex1-q01..q07`, `7` bài -> `adventureworks`): **7/7** tương thích.
  - `Exercise 2` (`db-ex2-q01..q30`, `30` bài -> `25` `adventureworksdw2019` + `5` `adventureworks`): **30/30** tương thích.
  - `Exercise 3` (`db-ex3-q01..q12`, `12` bài -> `6` `adventureworksdw2019` + `6` `adventureworks`): **49/49** tương thích (tổng: **49 mở `Practice`, 0 cô lập thiếu bảng**).
- **`USE <db> GO` & Batch Runner (`src/utils/sql/sqlDatabaseAliases.js`, `tsqlTokenizer.js`, `tsqlTranspiler.js`, `sql.worker.js`, `useSqlWorkspace.js`):**
  - Bảng alias cố định (`AdventureWorks`/`AdventureWorksLT`/`AdventureWorksLT2019`/`AdventureWorksLT2022` -> `adventureworks`; `AdventureWorksDW2019`/`AdventureWorksDW` -> `adventureworksdw2019`; `AdventureWorksDW2020` -> `adventureworksdw2020`), không phân biệt hoa-thường, bỏ `[]`/`""`, báo lỗi rõ kèm danh sách DB khi sai tên.
  - `splitTsqlBatchesWithMeta`: chỉ tách `GO` trên dòng riêng (bỏ qua `'...'`, `[...]`, `"..."`, `--`, `/* ... */`); quy ước `GO <n>` giới hạn an toàn `1..50` (`MAX_GO_REPEAT = 50`, ngoài khoảng báo lỗi tường minh).
  - `useSqlWorkspace.executeSql`: chuyển kết nối active `sqlite-wasm` sang DB mới qua `datasetClient.fetchDataset` + `adapter.loadDataset` khi gặp `USE <db>`, lặp batch theo `repeatCount`, reset về DB mặc định khi đổi bài hoặc bấm `Reset`.
- **Practice Mode (`finalExercises.json`, `DatabaseTestsView.jsx`, `SqlMockTestWorkspace.jsx`):**
  - Mở `49/49` Exercise ở `mode: "practice"`, nhãn `Practice (Run SQL only)`, ẩn nút `Check` (không chấm giả) và loại khỏi bộ đếm `Solved`.
- **Verification (`Type B = 0`, `ISOLATED_LISTEN_AFTER = 0`):**
  - `tests/sql,tests/ai,tests/ui,tests/security` (offline): **`53/53` PASS**; `npm run test:offline`: **`15/15` PASS**; `npm run lint`: **`114` warnings, `0` errors** (`<= 114`); `node tools/agents/check-config.mjs`: **`0` errors**; `VITE_APP_ENV=production npm run build`: **`PASS`** (`11.95s`, `index-BjIr1IdF.js` `2,545.45 kB`, `0` AI key prefixes).
  - Sequential E2E: `sql-playground-e2e.mjs` **`PASS`** (gồm Exercise 1.1 `Practice` + `USE [AdventureWorksDW2019] GO` ra 2 dòng thật + `Reset`, `typeB=0`), `ai-panel-e2e.mjs` **`PASS`** (`typeB=0`), `g3-e2e.mjs` **`PASS`** (`typeB=0`).

## Stage 5 (P0b) — Đồng bộ UI Database Tests & Quiz kế thừa Programming (2026-11-30)

- **Status:** **`PASS`** (Code-fix iterations: `1/3` — Iter 1: fix `sql-playground-e2e.mjs` Matching slot click position to target slot header instead of child option button in narrower 2-column layout; **NO Git writes**, **NO installs**, **NO `.env*` edits**, **NO ID/route/storage-key changes**).
- **Changes & Backward Compatibility:**
  - **Short Display Labels (`src/utils/sql/databaseTestLabels.js`, `src/components/database/DatabaseTestsView.jsx`):** Added `DATABASE_SET_SHORT_LABELS` & `getShortDatabaseSetLabel` mapping `database-mock-test-1 -> Mock test 1`, `database-quiz-1/2/3/5/7 -> Quiz 1/2/3/5/7`, `database-exercise-1/2/3 -> Exercise 1/2/3` purely in the UI display layer. Zero changes to `id`, `localStorage`/Firestore/IndexedDB keys, routes, or required JSON fields.
  - **Programming Tests Parity (`src/components/database/DatabaseTestsView.jsx`):** Added Programming-parity horizontal pill bar (`.category-nav-container` / `.category-nav-btn`) with `All` (default, keeping all 74 Final Term items visible) and per-set short-label pills + counts, plus `Solved` / `Flagged` header badges.
  - **Programming Quiz Parity (`src/components/database/MidtermQuizWorkspace.jsx`, `src/styles/database-tests.css`):** Upgraded topbar (`All Questions`, `Prev`, `Next`, `Flag`, `Reset`, `Check`, `Ask AI`, `Cheatsheet` modal) and 2-column body: Left = `PROBLEM DESCRIPTION` + `SafeSvgDiagram` + collapsible `Hint`; Right = `Tiến độ làm bài` card (`X / N câu`, progress bar, `1..N` clickable jump pills) + `CÂU X / N` card (`.quiz-option-card` / `.quiz-letter-badge` `A/B/C/D`, Ordering, anti-overflow chip Matching with `0` `<select>`, `0` `dangerouslySetInnerHTML`).
- **Verification (`Type B = 0`, `ISOLATED_LISTEN_AFTER = 0`):**
  - `tests/sql/quiz5-and-midterm.test.mjs`: **`5/5` PASS**; `tests/sql,tests/ai,tests/ui,tests/security` (offline): **`50/50` PASS**; `python -m unittest tests/sql/test_extract_sqlite.py`: **`6/6` OK**; `npm run test:offline`: **`15/15` PASS**.
  - `npm run lint`: **`114` warnings, `0` errors** (`<= 114`); `node tools/agents/check-config.mjs`: **`0` errors**; `VITE_APP_ENV=production npm run build`: **`PASS`** (`18.80s`, `index-B3avfZKx.js` `2,545.45 kB`, `0` AI key prefixes `gsk_|sk-or-v1-|sk-ant-|9router`).
  - Sequential E2E: `sql-playground-e2e.mjs` **`PASS`** (`typeB=0`), `ai-panel-e2e.mjs` **`PASS`** (`typeB=0`), `g3-e2e.mjs` **`PASS`** (`typeB=0`). GitNexus `detect_changes(scope: "all")`: `5` changed symbols, `1` affected process, `risk_level: medium`.

## Stage 5 (P0a) — Clean Raw SVG Text in `Quiz 3`, Whitelist SVG Sanitizer & Anti-Overflow Card Matching (2026-11-30)

- **Status:** **`PASS`** (Code-fix iterations: `0/2` — **NO Git writes**, **NO installs**, **NO `.env*` edits**, **NO ID/route/storage-key changes**).
- **Root Cause & Fixes:**
  - **Raw SVG Text Leak:** Stage 5 markdown parser left inner `<rect>/<text>/<line>` lines inside `prompt` for `db-quiz3-q14`, `q15`, `q19`, `q20` (and empty/raw `prompt` for `q13`, `q17`). Restored clean prompt strings in `src/data/database/midtermQuizzes.json` (zero schema key changes) + added defensive `stripRawMarkupFromText` in `src/utils/sql/svgSanitizer.js`. SVG snapshot preserved 1:1 (`Quiz 1: 0`, `Quiz 2: 0`, `Quiz 3: 6`, `Quiz 7: 0`).
  - **Whitelist SVG Sanitizer (`src/utils/sql/svgSanitizer.js` + `MidtermQuizWorkspace.jsx`):** Replaced `dangerouslySetInnerHTML` with React JSX tree renderer (`SafeSvgDiagram`) backed by `parseSanitizedSvgTree` (blocks `<script>`, `<foreignObject>`, `<iframe>`, `on*`, `javascript:`).
  - **Anti-Overflow Matching (`MidtermQuizWorkspace.jsx`, `database-tests.css`):** Replaced native `<select>` with wrapped card/chip buttons inside each slot (`white-space: normal; word-break: break-word; max-width: 100%`) + drag-drop + click-assign + `Tab`/`Enter`/`Space` keyboard support.
- **Verification:**
  - `tests/sql/quiz5-and-midterm.test.mjs` + `tests/pdf/phase5-database-routing.test.mjs`: **`8/8` PASS** (SVG snapshot, 0 raw hits, XSS sanitizer, 0 `dangerouslySetInnerHTML`, 0 `<select>`).
  - `npm run test:offline`: **`15/15` PASS**; `npm run lint`: **`114` warnings, `0` errors**; `node tools/agents/check-config.mjs`: **`0` errors**; `VITE_APP_ENV=production npm run build`: **`PASS`** (`8.26s`, `AFTER_MAIN_CHUNK = 2485.78 KB`, `AFTER_BUNDLE_KEY_PREFIXES = gsk_=0, sk-or-=0, AQ.A=0, hzVb=0, csk-=0, AIza=1`); `node tests/sql/sql-playground-e2e.mjs`: **`PASS`** (`Type B=0`, `ISOLATED_LISTEN_AFTER=0`). `ai-panel-e2e.mjs` & `g3-e2e.mjs` left `NOT RUN` (not modified in P0a; Stage 5 run already passed both). GitNexus `detect_changes(scope: "all")`: `4` changed symbols, `1` affected process, `medium` risk.

## Stage 5 — Database Quiz & Exercise Integration (Mid-term Quizzes + Final Term Quiz 5 & Isolated Exercises) (2026-11-30)

- **Status:** **`PARTIAL`** (Code-fix iterations: `3/3` — Iter 1: `quiz5.json` fixed-width `Example Output` parser & `batch.translatedSql` test runner; Iter 2: `sql-playground-e2e.mjs` Final Term `74`-item count selector; Iter 3: preserve `SqlMockTestWorkspace` mount across `Next/Prev` in `DatabaseTestsView.jsx`; **NO Git writes**, **NO new packages**, **NO `.env*` edits**, **NO Production deploy/R2/Firestore writes**; `PARTIAL` per A7 Audit Checkpoint rule because `Quiz 3 Q19–Q20` and all `49` tasks across `Exercise 1–3` lack unambiguous grading keys/`Example Output` in source and were isolated as `chưa kích hoạt` rather than inventing answers).
- **Inventory & Audit Checkpoint (`D:\FTU\3.1\DATABASE\Quiz` & `Exercise`):**
  - **Mid-term (`src/data/database/midtermQuizzes.json`, `src/data/database/midtermQuizKeys.js` dynamic-imported ONLY on Submit):** `Quiz 1` (`10/10` active: 9 single + 1 text `Attribute`), `Quiz 2` (`10/10` active: 10 single), `Quiz 3` (`20/22` active: single, multi `Q11/Q12/Q21`, matching `Q13/Q17`, visual card `Q14` marked `confidence: "low"` with green `#1e8449` stripped; `Q19–Q20` isolated `inactive`), `Quiz 7` (`7/7` active: 6 single + 1 ordering `Q5`). Total Mid-term: **`47` active + `2` isolated = `49`**.
  - **Final Term (`src/data/database/quiz5.json`, `src/data/database/finalExercises.json`):** `Mock Test 1` (`15/15` active, untouched) + `Quiz 5` (`10/10` active on `adventureworks`, `Example Output` on Q1/Q2/Q10, `0` `referenceSql` in bundle) + `Exercise 1` (`lec8 exercise.txt`, `7` isolated `inactive`), `Exercise 2` (`lec8 exercise 2.2.txt`, `30` isolated `inactive`), `Exercise 3` (`Practical problems 2.docx`, `12` isolated `inactive`). Total Final Term: **`25` active + `49` isolated = `74`**.
- **UI, Grading & Anti-Leak (`MidtermQuizWorkspace.jsx`, `midtermQuizGrader.js`, `DatabaseTestsView.jsx`, `Dashboard.jsx`, `termRouting.js`, `database-tests.css`):**
  - Deterministic seed shuffle (`det_shuffle`) for ordering & matching guaranteed != answer; HTML5 drag-drop + click-assign + `<select>` dropdown + Up/Down buttons + `ArrowUp`/`ArrowDown` keyboard support.
  - Zero pre-submit answer/explanation leakage in `midtermQuizzes.json`, props, or DOM; `midtermQuizKeys.js` bundled into separate lazy chunk (`midtermQuizKeys-BPWx2Obi.js`, `17.48 KB`) loaded only on Submit.
- **Verification (`Type B = 0`):**
  - `tests/sql/quiz5-and-midterm.test.mjs` (`10/10` Quiz 5 reference SQLs pass, hidden edge cases + `20` mutants fail, Mid-term edge cases pass) + `tests/pdf/phase5-database-routing.test.mjs`: **`7/7` PASS**; full offline `node --test` (`27` files: `120/120` PASS + `sql-client-storage.test.mjs` `4/4` PASS = **`124/124` PASS**); `python unittest`: **`6/6` OK**; `npm run test:offline`: **`15/15` PASS**.
  - Sequential E2E (`0` LISTEN across `4177, 18080, 18787, 19099, 18888`): `sql-playground-e2e.mjs` **`PASS`** (incl. Quiz 5 Q1 Check, Exercise `Chưa kích hoạt`, Mid-term Ordering & Matching, `Type B=0`), `ai-panel-e2e.mjs` **`PASS`** (`Type B=0`), `g3-e2e.mjs` **`PASS`** (`Type B=0`).
  - `npm run lint`: **`114` warnings, `0` errors** (`<= 114`); `node tools/agents/check-config.mjs`: **`0` errors**; `VITE_APP_ENV=production npm run build`: **`PASS`** (`22.29s`), `AFTER_MAIN_CHUNK = 2485.78 KB` (`index-BwQ_e3ZD.js`), `AFTER_BUNDLE_KEY_PREFIXES = gsk_=0, sk-or-=0, AQ.A=0, hzVb=0, csk-=0, AIza=1`. GitNexus `detect_changes(scope: "all")`: `2` changed symbols, `1` affected process, `medium` risk.

## Stage 4e — Cloudflare Worker AI Proxy (`POST /v1/ai/chat`), Per-`uid` Auth/Rate-Limit, Centralized Cooldown/Failover & Removal of Client AI Keys (2026-11-30)

- **Status:** **`PARTIAL`** (Code-fix iterations: `3/3` — Iter 1: `ai-panel-e2e.mjs` await assistant bubble before progressive typing check; Iter 2: `envConfig.workerUrl` lookup in `aiService.js`; Iter 3: remove whole-object `const env = import.meta.env` binding in `aiService.js` so Vite stops inlining `.env` into `aiService` chunk; **NO Git writes**, **NO installs**, **NO `wrangler deploy`/`secret put`/remote KV**, **`.env*` READ-ONLY**; `PARTIAL` per A7 because `gsk_/sk-or-/AQ.A/hzVb` dropped `3 -> 2` in `dist/assets/*.js`, with the remaining `2` caused by pre-existing whole-object `import.meta.env` reads in unapproved `src/config/envGuard.js:93` & `src/context/AuthContext.jsx:36` until the Owner executes the `.env` dead-line cleanup gate).
- **Baseline:** `feature/database-activation` @ `cf4a995848e320d47be15c71d597fedfb850861c` (clean tree); `BASELINE_LINT_WARNINGS = 114` (`0` errors); `BEFORE_MAIN_CHUNK = 2490.04 KB` (`index-BdV5OXF6.js`); `BEFORE_BUNDLE_KEY_PREFIXES = gsk_=3, sk-or-=3, AQ.A=3, hzVb=3, csk-=0, AIza=1`.
- **P1 — Worker Proxy (`workers/images/src/aiProxy.js`, `workers/images/src/index.js`, `workers/images/wrangler.local.jsonc`):**
  - Added `POST /v1/ai/chat` reusing exact CORS + `verifyToken` + `repository.authorize` + `SOLE_ADMIN_UID` middleware (`401` before touching upstream secrets or rate-limit state; `405` on non-`POST`; `413` > `64 KB`; `400` > `24` messages or `stream: true`; `max_tokens` clamped `<= 2048`).
  - Per-`uid` rate limiting (`AI_RATE_LIMIT_PER_MIN` default `12 req/min/uid`, `429 USER_RATE_LIMITED` + `Retry-After`) + optional `env.AI_RATE_LIMITER` binding, isolated from `/v1/images/*` and `/v1/sql-dbs/*`.
  - Server-side secrets (`GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_FALLBACK_MODELS`) with comma-separated `keySlot` rotation (`Groq qwen/qwen3.8-27b` -> `Groq openai/gpt-oss-120b` -> `Gemini gemini-3-flash-preview` via `x-goog-api-key` -> `OpenRouter gemma-4-31b-it:free` / `26b-a4b-it:free`), non-stream JSON `{ content, provider, model }`, and SSRF-hardened `AI_UPSTREAM_MOCK_ORIGIN` (`ENVIRONMENT === 'local'` + loopback only).
  - **Centralized Cooldown & Consistency Trade-Off:** `createAiStateStore` uses `env.AI_STATE_KV` when bound (storing exact `{ expiresAt }` JSON so short `Retry-After` cooldowns like `1s` work accurately despite KV's 60s minimum `expirationTtl`) with clean isolate-memory fallback. Note: Cloudflare KV is eventually consistent (~seconds across PoPs), whereas a Durable Object (`AI_STATE_DO`) would give strict single-writer consistency for classroom-wide `429` bursts.
- **P1 — Client Migration (`src/config/aiService.js`):**
  - Removed ALL client-side `VITE_*` AI key reads and direct third-party AI URLs; routed `askAIForHelp` & `askAIForLearning` via `callAiViaWorker` -> `POST ${workerUrl}/v1/ai/chat` with `Authorization: Bearer <idToken>` (+ `401` force-refresh retry, `429` localized error, `inFlight` dedup, and 100% preserved `aiCodeStaging` `Accept/Reject` contract).
- **P2 — Verification (`Type B = 0`):**
  - Offline `node --test` (`26` files incl. `tests/images/worker-ai-proxy.test.mjs`): `117/117` PASS + `sql-client-storage.test.mjs` (`4/4` PASS with `VITE_APP_ENV=local-emulator`) = **`121/121` PASS** (`22` excluded `NOT RUN`); `python -m unittest`: **`6/6` OK**; `npm run test:offline`: **`15/15` PASS**.
  - Sequential E2E (`0` LISTEN across `4177, 18080, 18787, 19099, 18888`): `tests/ai/ai-panel-e2e.mjs` **`PASS`** (real local Wrangler `18787` -> mock upstream `18888`, `401` unauth verified, `capturedAiRequests=13`, `Type B=0`), `tests/sql/sql-playground-e2e.mjs` **`PASS`** (`Type B=0`), `tests/pdf/g3-e2e.mjs` **`PASS`** (`Type B=0`).
  - Post-Iter-3 final checks: `tests/ai/ai-service-rules.test.mjs` + `tests/images/worker-ai-proxy.test.mjs`: **`17/17` PASS**; `npm run lint`: **`114` warnings, `0` errors** (`<= 114`); `node tools/agents/check-config.mjs`: **`0` errors**; `VITE_APP_ENV=production npm run build`: **`PASS`** (`16.07s`), `AFTER_MAIN_CHUNK = 2486.39 KB` (`index-EXddDgB8.js`, `-3.65 KB`), `SRC_AI_VITE_KEY_REFS = 0`, `AFTER_BUNDLE_KEY_PREFIXES = gsk_=2, sk-or-=2, AQ.A=2, hzVb=2, csk-=0, AIza=1`. GitNexus `detect_changes(scope: "all")`: `15` changed symbols, `9` affected processes, `high` risk.
- **Owner Gates (Mandatory Before Staging/Prod Deploy):** (1) Populate `workers/images/.dev.vars` locally; (2) Delete dead `VITE_*` AI keys from root `.env` (or refactor `envGuard.js`/`AuthContext.jsx` whole-object `import.meta.env` reads); (3) Run `wrangler secret put` for Staging/Prod; (4) Provision remote KV (`AI_STATE_KV`) or DO binding in `wrangler.staging.jsonc` / `wrangler.jsonc`.

## Stage 4d — Full AI Provider Inventory, Safe Live Health Probe, & Restore/Unify Multi-Provider Waterfall (`src/config/aiService.js`) (2026-11-30)

- **Status:** **`PARTIAL`** (Code-fix iterations: `0/3` — Local-only, **NO Git writes**, **NO installs**, **NO new env variable names**, **NO literal keys in `src/`**, **NO edits to `workers/*`, `tools/*`, `package*.json`, `.env*`, `mockTest1.json`, `App.jsx`, `GlobalHeader.jsx`, `Notes.jsx`, or `src/styles/*`**; `PARTIAL` per A7 because `Mistral` `402` billing key is `DEAD` and excluded while `ALIVE` / `RATE_LIMITED` configured providers are unified).
- **Baseline:** `feature/database-activation` @ `25c0e27b9a6e6fae389f200b315d070f50146a6f` (clean tree); `BASELINE_LINT_WARNINGS = 114` (`0` errors); `BEFORE_MAIN_CHUNK = 2831.14 KB` (`index-BoX9bQxa.js`); `BEFORE_BUNDLE_KEY_PREFIXES = gsk_=3, AIza=1, sk-or-=3, csk-=0`.
- **P0 — Full Inventory & Safe Live Health Probe (`16/30` requests, deleted `%TEMP%\zc-stage4d-ai-probe.mjs`, all keys redacted):**
  - Mode confirmed: **strict non-stream JSON** (`stream: false`). Existing `.env` keys: `VITE_GROQ_API_KEY` (`gsk_...GhLT`), `VITE_GEMINI_API_KEY` (`AQ.A...PH3w`), `VITE_MISTRAL_API_KEY` (`hzVb...QDXC`), `VITE_OPENROUTER_API_KEY` (`sk-or-...8913`).
  - **Single-point probe snapshot (2026-11-30):** Groq `qwen/qwen3.8-27b` & `openai/gpt-oss-120b` **`ALIVE`** (`200`, `282ms`/`527ms`, `x-ratelimit-limit-requests=1000` RPD, `x-ratelimit-limit-tokens=8000` TPM); Gemini `gemini-3-flash-preview` **`ALIVE`** (`200`, `1418ms`, headers `NOT RETURNED BY API`), while `gemini-3.6-flash` timed out (`12023ms`) and `gemini-2.5-flash`/`lite` returned `404` deprecated; OpenRouter `qwen/qwen3.8-27b:free` returned `404` (paid-only), while `google/gemma-4-31b-it:free` & `google/gemma-4-26b-a4b-it:free` are listed free models (`429` upstream rate-limit during probe); Mistral `open-mistral-7b` & `mistral-small-latest` returned **`DEAD`** (`402 billing_no_api_budget_configured`).
- **P1 — Unified Multi-Provider Waterfall & Capacity (`src/config/aiService.js`):**
  - Added `splitApiKeys`, `buildProvidersFromEnv`, `isLocalRouterAllowed({ isDev, hostname })`, `buildOpenAIRequestBody`, and `buildGeminiRequestBody`.
  - Restored multi-key comma rotation per `(providerId, model, keySlot)` (`cooldownMap` keyed by `${providerId}:${model}:k${slot}`), replaced `@google/genai` SDK with direct abortable `fetch` sending `x-goog-api-key` header (zero `?key=` in URL, `-341.10 KB` main chunk reduction), ordered snapshot-aware active waterfall (`Groq qwen/qwen3.8-27b` -> `Groq openai/gpt-oss-120b` -> `Gemini gemini-3-flash-preview` -> `OpenRouter google/gemma-4-31b-it:free` -> `OpenRouter google/gemma-4-26b-a4b-it:free`), and excluded `DEAD` Mistral (`402`) for owner cleanup.
  - Updated `calculateCapacityFormula` to support explicit `T_total = T_in + T_out` (`avgTokensPerReq = tIn + tOut`): against Groq's observed `8,000 TPM` header (`tIn ≈ 1,850` + `tOut = 400` -> `T_total ≈ 2,250 tok`), `tpmBoundedRpm = floor(8000 / 2250) = 3 req/min` (~`7` active classroom users at `0.4 req/min` on Groq alone before automatic failover to Gemini/OpenRouter; per-tab cooldown only).
  - **Owner Cleanup & Security Gate:** Remove/fund dead `VITE_MISTRAL_API_KEY`; moving client `VITE_*` AI keys behind a Cloudflare Worker proxy (`workers/*`) remains a mandatory Owner Gate before broad production rollout.
- **P2 — Verification (`Type B = 0`):**
  - Offline `node --test` (`25` files: `112/112` PASS) + `tests/sql/sql-client-storage.test.mjs` (`4/4` PASS with `VITE_APP_ENV=local-emulator`) = **`116/116` PASS** (`22` live/emulator/integration files `NOT RUN`).
  - `python -m unittest discover -s tests/sql -p "test_*.py" -v`: **`6/6` OK**; `npm run test:offline`: **`15/15` PASS**.
  - Sequential E2E (`0` LISTEN between runs): `tests/ai/ai-panel-e2e.mjs` **`PASS`** (`capturedAiRequests=12`, Groq 429->GPT-OSS + Groq 429->Gemini `gemini-3-flash-preview`, `Type B=0`), `tests/sql/sql-playground-e2e.mjs` **`PASS`** (`Type B=0`), `tests/pdf/g3-e2e.mjs` **`PASS`** (`Type B=0`).
  - `npm run lint`: **`114` warnings, `0` errors** (`<= 114`); `node tools/agents/check-config.mjs`: **`0` errors**; `VITE_APP_ENV=production npm run build`: **`PASS`** (`8.03s`), `AFTER_MAIN_CHUNK = 2490.04 KB` (`index-BdV5OXF6.js`, `-341.10 KB`), `AFTER_BUNDLE_KEY_PREFIXES = gsk_=3, AIza=1, sk-or-=3, csk-=0`, `SRC_LITERAL_KEY_HITS = 0`, `LEAKED_REF_SQL_IN_BUNDLE = 0`. GitNexus `detect_changes(scope: "all")`: `13` changed symbols, `7` affected processes, `high` risk.

## Stage 4c — Agent-Style Inline Debug (`Accept/Reject`), Same-Provider AI Waterfall Fallback & Parametric Capacity Audit, and Resizable Split Panes for `Database` (`Programming` + `Database`) (2026-11-29)

- **Status:** **`PASS`** (Code-fix iterations: `3/3` — Iter 1: splitter contrast parent-background fallback; Iter 2: `--sql-focus-ring` fallback in `.zc-db-tests-view` & 6th theme `'oceanic'` alignment; Iter 3: `.zc-ai-diff-preview` height + CodeMirror height floor while `AiFixReviewBar` is open in `SqlPlaygroundView.jsx`; Local-only — **NO Git writes**, **NO installs**, **NO new API keys**, **NO edits to `App.jsx`, `GlobalHeader.jsx`, `Notes.jsx`, `src/components/pdf/*`, `mockTest1.json`, `workers/*`, `tools/*`, `src/index.css`, or `package*.json`**).
- **Baseline:** `feature/database-activation` @ `7729bb7ea007bfdbfee03dbcde6e2cd278a341df`; `STEP0_DIRTY_BASELINE = 46` files; `BASELINE_LINT_WARNINGS = 114` (`0` errors); `BEFORE_MAIN_CHUNK = 2820.51 KB` (`index-BWQUzwdS.js`); `BEFORE_BUNDLE_KEY_PREFIXES = {"gsk_":3,"csk-":0,"sk-or-":3,"AIza":1}`.
- **`D1` — Unified Agent-Style Inline Debug (`Chat + Staged Diff + Accept/Reject`) (`src/utils/aiCodeStaging.js`, `src/components/AiFixReviewBar.jsx`, `src/styles/ai-code-staging.css`):**
  - Supersedes Stage 4b's `showConfirm` modal on `Apply Fix`. Wire-ups across `Workspace.jsx` + `AIAssistant.jsx` (`Programming`), `LearningAIChat.jsx` + `SqlPlaygroundView.jsx` (`Database -> Learn`), and `SqlMockTestWorkspace.jsx` (`Database -> Mock Test 1`).
  - Partial-snippet protection (`detectPartialSnippet` blocks partial fragments from truncating `>=8`-line files), LCS line diff (`+N / -M`), `>70%` destructive rewrite warning, byte-exact `Reject` rollback, clean unaccepted state discard on switch/reset/close, and mobile `390x844` `overflowX: false`.
  - **Owner Product Decision — `TEST_MODE_STAGING_POLICY`:** `{ enabled: true, maxChangedLinesFloor: 3, maxChangedRatio: 0.4, requireNonEmptyUserCode: true }`. **Risk Note:** On very short SQL queries (e.g., `<= 3` non-empty lines where all lines change), `maxChangedLinesFloor: 3` can still stage an entire short query unless the owner sets `enabled: false` or lowers the floor.
- **`D3` — AI Health, Parametric Capacity Math & Same-Provider `429` Waterfall Fallback (`src/config/aiService.js`):**
  - Canonical path confirmed: `src/config/aiService.js`. Audited repo-verified Groq models: **`qwen/qwen3.8-27b` -> `openai/gpt-oss-120b`** (`AI_FALLBACK_MODELS`, overridable via `VITE_GROQ_FALLBACK_MODELS`; zero new keys/providers added).
  - Implemented `parseRetryAfterMs`, per-model `cooldownMap` skipping, `trimChatHistory` (`maxTurns: 8`, `maxChars: 6000`), in-flight request deduplication (sequential `TURN1 -> TURN2` unblocked), `estimateRequestTokens`, and `calculateCapacityFormula`. Measured repo prompt sizes: `dbLearnSystem = 4837 chars (~1210 tok)`, `dbTestSystem = 5366 chars (~1342 tok)`, `progHelpSystem = 1959 chars (~490 tok)` (`T_avg ≈ 2220–2352 tok` with 4-turn trimmed history + typical reply). External Groq console quotas & cross-classroom shared quota coordination remain **`NOT VERIFIED`** / per-tab only.
  - **Owner Gate — Cloudflare Worker AI Proxy & Cross-Provider Failover:** Future cross-provider failover (Cerebras, OpenRouter, Gemini) or secret key removal from client bundles (`BEFORE/AFTER_BUNDLE_KEY_PREFIXES = {"gsk_":3,"csk-":0,"sk-or-":3,"AIza":1}`) requires routing AI calls through a backend proxy (`workers/*` — excluded from Stage 4c scope).
- **`D2` — Resizable Split Panes for `Database` (`src/hooks/useSplitPaneResize.js`, `SqlPlaygroundView.jsx`, `SqlMockTestWorkspace.jsx`):**
  - Strictly **in-memory** session widths (`NO localStorage/IndexedDB`, resets cleanly on reload/sign-out), container-aware dynamic bounds clamping (`1121–1280px` safe with `Ask AI` open), keyboard (`Arrow`/`Home`/`End`/`Enter`/`Space`) + double-click reset (`role="separator"`), and `>= 3.0:1` splitter grip contrast across all 6 themes (`midnight`, `carbon`, `daylight`, `blush`, `amber`, `oceanic`). Real iOS touch dragging remains **`NOT VERIFIED`**.
- **P2 — Verification:**
  - `node --test` (25 offline files incl. `ai-code-staging.test.mjs`, `ai-service-rules.test.mjs`, `phase5-database-routing.test.mjs`, `tests/sql/*.test.mjs`, `tests/images/*.test.mjs`, `tests/pdf/worker-*.test.mjs`, `dev-local-auth.test.mjs`, `env-guard.test.mjs`, `notes-editor.test.mjs`): **`108/108` PASS** (`0` fail).
  - `python -m unittest discover -s tests/sql -p "test_*.py" -v`: **`6/6` OK**; `npm run test:offline`: **`15/15` PASS**.
  - Sequential E2E (`0` LISTEN between runs): `tests/ai/ai-panel-e2e.mjs` **`PASS`** (`qwen/qwen3.8-27b->openai/gpt-oss-120b`, `Type B=0`, `6×3` matrix), `tests/sql/sql-playground-e2e.mjs` **`PASS`** (`Type B=0`), `tests/pdf/g3-e2e.mjs` **`PASS`** (`Type B=0`).
  - `npm run lint`: **`114` warnings, `0` errors** (`<= 114`); `node tools/agents/check-config.mjs`: **`0` errors**; `VITE_APP_ENV=production npm run build`: **`PASS`**, `AFTER_MAIN_CHUNK = 2831.14 KB` (`+10.63 KB`), `AFTER_BUNDLE_KEY_PREFIXES = {"gsk_":3,"csk-":0,"sk-or-":3,"AIza":1}`, `leakedRefSqlInTestAndMainChunks: []`.

## Stage 4b — Full-Viewport Active Test Mode, Stop `Ask AI` Re-Typing & Viewport Fit, Non-Destructive Live-Editor `Debug`, & Database AI Rules (`Programming` + `Database`) (2026-11-29)

- **Status:** **`PASS`** (Code-fix iterations: `2/3` — Iter 1: React 19 `StrictMode` cleanup race in `MessageBubble`; Iter 2: missing `useRef` import in `Workspace.jsx`; Local-only — **NO Git writes**, **NO installs**, **NO edits to `App.jsx`, `GlobalHeader.jsx`, `Notes.jsx`, `src/components/pdf/*`, `mockTest1.json`, `workers/*`, `tools/*`, `src/index.css`, or `package*.json`**).
- **Baseline:** `feature/database-activation` @ `7729bb7ea007bfdbfee03dbcde6e2cd278a341df`; `STEP0_DIRTY_BASELINE = 43` files; `BASELINE_LINT_WARNINGS = 114` (`0` errors); `BEFORE_MAIN_CHUNK = 2812.63 KiB` (`index-CQ8RA9b3.js`).
- **`BEFORE` Behavioral Evidence (`%TEMP%\zc-stage4b-before.json`):** `bannerVisible: true` (`110px`), `wsTop: 224` vs `headerBottom: 50`, `wsBottom: 1049 > 800`, `dbAiViewportBefore.inputBottom: 1049` (`overflowsBottom: true`), `dbAiReopenBefore.retypedOnReopen: true` (`130 < 255`), `progDebugAutoOverwrote: true`.
- **P1 — Implemented Fixes (1–5):**
  - **Fix 1 (Full-Viewport Active `Mock Test 1` + Dynamic Header Height):** Added `isActiveDatabaseTest` state + dynamic `--zc-header-height` CSS custom property sync (`ResizeObserver` on `.global-header`) in `src/pages/Dashboard.jsx`, wired `onActiveTestChange` in `src/components/database/DatabaseTestsView.jsx`, and updated `src/styles/sql-playground.css` + `src/styles/database-tests.css`. Banner hides cleanly inside active `Mock Test 1` (`|wsTop - headerBottom| <= 2`, `wsBottom <= innerHeight + 1`) and resets on `All Questions`, `popstate`, course/term/tool switch, and reload. **Owner UX Note:** Page reload inside an active Mock Test returns cleanly to the Mock Test 1 question list (with drafts/progress preserved in IndexedDB) rather than encoding `questionId` in URL query params.
  - **Fix 2 (Stop AI Re-Typing on Open, Preserve New-Reply Streaming):** Added unique message IDs, stripped transient `isNew` flags on storage save/load, and tracked completed animated IDs in `LearningAIChat.jsx` and `AIAssistant.jsx`. New replies animate progressively (`len(t2) > len(t1) > 0`), while close/reopen renders full history instantaneously at `t0`.
  - **Fix 3 (Viewport-Fit AI Right-Bar Parity):** Locked AI right-bar flex/height/overflow (`height: 100%; max-height: 100%; min-height: 0; overflow: hidden;`, pinned header & composer, scrollable message list with `overscrollBehavior: 'contain'`) across `LearningAIChat.jsx`, `AIAssistant.jsx`, `Workspace.jsx`, `sql-playground.css`, and `database-tests.css` without touching `src/index.css`. Verified `inputRect.bottom <= window.innerHeight + 1` and `overflowX === false` across `6` themes × `3` viewports (`1280x800`, `820x1180`, `390x844`). **Honest boundary:** Real iOS Safari virtual keyboard behavior remains **`NOT VERIFIED`**.
  - **Fix 4 (Non-Destructive Live-Editor `Debug` & Concrete Client `Apply` Guard):** Wired live central-editor getters (`liveCodeRef` in `Workspace.jsx`, `editorViewRef` in `SqlPlaygroundView.jsx` & `SqlMockTestWorkspace.jsx`), removed automatic `onProposeFix` overwrite from `handleFixIntent` in `AIAssistant.jsx`, gated `CodeBlock` `Apply Fix` behind explicit `showConfirm` (cancel leaves editor byte-for-byte unchanged), added safe empty-editor handling, and enforced minimal-fix debugging in `src/config/aiService.js`.
  - **Fix 5 (Database AI Prompt Rules & Normalized Zero-Leakage Guard):** Exported pure unit-testable `buildHelpSystemPrompt`, `buildLearningSystemPrompt`, `normalizeForLeakCheck`, and `detectPromptLeaks` from `src/config/aiService.js`. Database course (`mode: 'learn' | 'test'`) uses T-SQL + SQLite WASM rules, case-sensitivity notes, strict schema grounding, minimal-fix SQL debugging, 5-point `NOT MATCHED` diagnosis, `mode: 'test'` anti-spoiler rules, and zero Python-hardcoded fences or `referenceSql`/`expectedResultSet`/result rows. **Honest boundary:** Live-LLM anti-spoiler compliance remains **`NOT VERIFIED`** (mocked `page.route` transport only).
- **P2 — Verification:**
  - `node --test` (14 offline AI/SQL/routing/worker/auth files including `tests/ai/ai-service-rules.test.mjs`): **`60/60` PASS** (`0` fail; emulator-bound/staging integration `.test.mjs` files explicitly `NOT RUN`); `python -m unittest`: **`6/6` OK**; `npm run test:offline`: **`15/15` PASS**.
  - `node tests/ai/ai-panel-e2e.mjs`: **`PASS`** (`capturedAiRequests=4`, `dbReqs=2`, `progReqs=2`, `Type B=0`, `6×3` theme/viewport matrix, two-turn live-editor `Debug`, `Apply Fix` cancel guard, normalized zero-leak + positive control, `ISOLATED_LISTEN_AFTER=0`).
  - `node tests/sql/sql-playground-e2e.mjs`: **`PASS`** (`Type B=0`, `0` console/page/worker errors, `ISOLATED_LISTEN_AFTER=0`).
  - `node tests/pdf/g3-e2e.mjs`: **`PASS`** (`Type B=0`, `ISOLATED_LISTEN_AFTER=0`).
  - `npm run lint`: **`114` warnings, `0` errors** (unchanged vs baseline `114`); `node tools/agents/check-config.mjs`: **`0` errors**; `VITE_APP_ENV=production npm run build`: **`PASS`** (`10.36s`, `AFTER_MAIN_CHUNK = 2820.51 KiB`, `delta = +7.88 KiB`, `index-BJkZOpX7.css` unchanged, `ENV_VITE_APP_ENV_AFTER=False`).

## Stage 4a — Audit Source HTML & `Programming` Pattern, Refactor `Mock Test 1` Prompts & `Examples`, Eliminate Answer Leakage (2026-11-29)

- **Status:** **`PASS`** (Code-fix iterations: `0/3`, Local-only — **NO Git writes**, **NO installs**, **NO edits to `Programming` files, `Dashboard.jsx`, `App.jsx`, `GlobalHeader.jsx`, `workers/*`, or global CSS**).
- **Baseline:** `feature/database-activation` @ `7729bb7ea007bfdbfee03dbcde6e2cd278a341df`; `STEP0_DIRTY_BASELINE = 42` files; `BASELINE_LINT_WARNINGS = 114` (`0` errors).
- **P0 — Root-Cause & Pattern Audit:**
  - Audited `D:\FTU\3.1\DATABASE\Exam\Mock Exam 1 _ FTDS LMS.html`: all `15/15` questions have clean `<p><strong>[VN]</strong>`, `<p><strong>[EN]</strong>`, `<ul><li><strong>Tables/Key Columns/Join</strong>`, and `<div class="coderunner-examples"><table class="coderunnerexamples">` followed directly by Moodle answer/editor siblings (`<div class="prompt">`, `<textarea class="coderunner-answer">`, `<div class="ui_wrapper">`). Stage 4's parser only excluded `.ablock` (missing those direct siblings), causing Moodle answer + ACE editor mirror leakage, and decomposed `coderunnerexamples` without saving `examples`.
  - Audited `src/components/ProblemDescription.jsx` (read-only) to mirror `problem-container`, `section-header`, `problem-title`, `problem-description-content`, and `example-box`.
- **P1 — Clean Data, Test-Only Fixture & Refactored UI (`mockTest1.json`, `tests/sql/fixtures/mock-test-1-reference-sql.json`, `SqlMockTestWorkspace.jsx`, `DatabaseTestsView.jsx`, `database-tests.css`):**
  - Regenerated `src/data/database/mockTest1.json` (`15/15` structured `promptVn`, `promptEn`, `metadataBullets`, verbatim `examples`, `starterCode: ""`, zero `referenceSql`/Moodle noise) and moved `Q1`–`Q14` reference SQL strictly to test-only `tests/sql/fixtures/mock-test-1-reference-sql.json`.
  - Refactored `SqlMockTestWorkspace.jsx` to render structured Problem Description + scrollable `Example 1` table (`overflow-x: auto`) matching `Programming`'s layout and 6-theme WCAG tokens.
- **P2 — Verification:**
  - `node --test` (8 files incl. strengthened zero-leak `mock-test-1.test.mjs`): **`27/27` PASS** (`14/14` fixture self-check PASS + negative rejections); `python -m unittest`: **`6/6` OK**; `npm run test:offline`: **`15/15` PASS**; `node tests/sql/sql-playground-e2e.mjs`: **`SQL_PLAYGROUND_E2E: PASS`** (structured prompt, visible Example table, zero leak, wrong `Check` fails + Q1 `Check` passes, `10`-combo WCAG + `overflowX: false` on workspace/cheatsheet/tests-list, `Programming` smoke, `Type B = 0`); `npm run lint`: **`114` warnings, `0` errors**; `check-config.mjs`: **`0` errors**; `VITE_APP_ENV=production npm run build`: **`PASS`** (`10.05s`, `mockTestInMain: false`, `DatabaseTestsView-Bac2hMRJ.js` `40.58 KB`, `leakedRefSqlInBundle: []`).

## Stage 4 — Fix `PUT /v1/images/*` 429 Loop, Hide `deferred_tsql` Views, Lazy `Database -> Cheatsheet` & `Database -> Final-term -> Tests` (`Mock Test 1`) (2026-11-29)

- **Status:** **`PASS`** (Code-fix iterations: `3/3`, Local-only — **NO Git writes**, **NO installs**, **NO edits to `Programming` components, `Notes.jsx`, `workers/*`, `App.jsx`, `GlobalHeader.jsx`, or global CSS**).
- **Baseline:** `feature/database-activation` @ `7729bb7ea007bfdbfee03dbcde6e2cd278a341df`; `STEP0_DIRTY_BASELINE = 22` files (all untouched baseline files SHA-256 verified unchanged); `BASELINE_LINT_WARNINGS = 114` (`0` errors).
- **P0 — `PUT /v1/images/*` 429 Loop & Hide `deferred_tsql` Views:**
  - `src/utils/imageStorage.js` (`impact: LOW`) + `src/utils/notesImages.js` (`impact: HIGH`, direct caller `Notes.jsx` preserved read-only): added per-`uid:hash` in-flight `PUT` coalescing, stopped `429` tight-loop retries (`parseRetryAfterMs` + `rateLimitedUntil` cooldown), and coalesced concurrent `syncPendingNoteImages` calls with immediate break on `429`. Deterministic Playwright `page.route` proof: **`BEFORE: 9 PUTs` → `AFTER: 1 PUT`**; `tests/images/client.test.mjs`: **`4/4` PASS**.
  - `src/utils/sql/sqlUiHelpers.js` (`filterRunnableViews`) + `src/components/database/SqlObjectExplorer.jsx`: hid all `deferred_tsql` views completely and omitted empty `Views (0)` section (`adventureworks`, `AdventureWorksDW2020`) while keeping `dbo.vDMPrep`, `dbo.vTargetMail`, `dbo.vTimeSeries` runnable on `AdventureWorksDW2019`; `tests/sql/sql-ui-helpers.test.mjs`: **`9/9` PASS**.
- **P1 — Lazy-Loaded `Database -> Cheatsheet` (Lectures 01–11, Term-Independent):**
  - Verified Python `3.14.7` + `pymupdf` (`fitz 1.28.2`) extraction across all `11` Lecture PDFs in `D:\FTU\3.1\DATABASE\Lectures\`.
  - Created `src/data/database/databaseCheatsheet.json` (`11` sections, `100%` `source: { file, pages }` citations, explicit `NOT VERIFIED` annotations for image-only diagram slides, explicit `T-SQL only` vs `Runnable in SQL Playground` badges), `src/components/database/DatabaseCheatsheetView.jsx` (lazy-loaded via `React.lazy` + `<Suspense>` + `DatabaseChunkErrorBoundary`), `src/styles/database-cheatsheet.css`, and `tests/sql/database-cheatsheet.test.mjs`.
  - Updated `termRouting.js`, `TermContext.jsx`, and `Dashboard.jsx` for term-independent `/?course=database&tool=cheatsheet` and single `dest:database:cheatsheet` deduplication while preserving `Programming`'s dual `mid`/`final` cheatsheets (`tests/pdf/phase5-database-routing.test.mjs` PASS).
- **P2 — Lazy-Loaded `Database -> Final-term -> Tests` (`Mock Test 1`, 15 SQL Questions):**
  - Parsed `D:\FTU\3.1\DATABASE\Exam\Mock Exam 1 _ FTDS LMS.html` (`15/15` questions 1-to-1 with verbatim official Expected output tables into `src/data/database/mockTest1.json`; `Q1`–`Q14` verified `Correct` reference SQL; `Q15` expected-table-only with zero invented SQL).
  - Created `src/utils/sql/sqlResultComparator.js` (`compareSqlResultSets`: float/`DECIMAL` epsilon `1e-6`, case-insensitive columns, multiset duplicate-preserving bag vs strict `ORDER BY`, `NULL` normalization), `src/utils/sql/sqlMockTestStore.js` (per-`uid` IndexedDB + `QuotaExceededError` fallback, sign-out clear, zero SQLite bytes or result rows persisted), `src/components/database/DatabaseTestsView.jsx`, `src/components/database/SqlMockTestWorkspace.jsx` (`Ask AI` wired to `TerminalNodeAiIcon` `>_` + `buildSqlAiContext`, SQLite engine UI disclaimer), and `src/styles/database-tests.css`.
  - Verified `tests/sql/mock-test-1.test.mjs` (`14/14` reference SQL self-pass + negative wrong-answer rejection on `adventureworks.sqlite`), `tests/sql/sql-result-comparator.test.mjs` (`3/3` PASS), and `tests/sql/sql-mock-test-store.test.mjs` (`1/1` PASS).
- **Technical Debt & Owner Gates:**
  - **UI Tech Debt:** Extract shared `Programming`/`Database` Cheatsheet & Test components later (requires owner approval to edit `Programming` components).
  - **Owner Gate 1 (Instructor Copyright):** Owner MUST confirm permission before **any commit or deploy** of `src/data/database/mockTest1.json` exam content (kept strictly local/uncommitted until cleared).
  - **Owner Gate 2 (Client-Side Key Exposure):** Client-side practice `Check` bundles expected outputs/reference SQL in the lazy JS chunk (inspectable in DevTools — acceptable for practice Mock Tests, not proctored exams).

## Stage 3e — Pure `>_` AI Icon, AI Right-Bar `<ø>` Sync & `/v1/sql-dbs/*` Rate Limiter Isolation (2026-11-28)

- **Status:** **`PASS`** (Iteration `1/3`, Local-only — **NO Git writes**, **NO installs**, **NO deploy/remote R2**, **NO edits to `GlobalHeader.jsx` / `Auth.jsx` / `wrangler*.jsonc`**).
- **Baseline:** `feature/database-activation` @ `7729bb7ea007bfdbfee03dbcde6e2cd278a341df`; `BASELINE_LINT_WARNINGS = 114` (`0` errors).
- **P0 — Pure `>_` `TerminalNodeAiIcon` & Full AI Panel Audit (`src/components/icons/TerminalNodeAiIcon.jsx`, `src/components/LearningAIChat.jsx`, `src/components/AIAssistant.jsx`):**
  - Simplified `TerminalNodeAiIcon` SVG to pure `>_` (`<polyline points="4 17 10 11 4 5" />` + `<line x1="12" y1="19" x2="20" y2="19" />`), removing the diamond/dot elements.
  - Replaced remaining `maskImage: url(/zerocoder-logo.png)` `<ø>` icons inside `LearningAIChat.jsx` (panel header pill + `"How can I help you?"` empty state) and `AIAssistant.jsx` (panel header pill + `"How can I help you?"` empty state) with `<TerminalNodeAiIcon />`. Verified `GlobalHeader.jsx` and `Auth.jsx` remain untouched.
- **P1 — Isolated `/v1/sql-dbs/*` Rate Limiter (`workers/images/src/index.js`, `tests/images/worker-sql-dbs.test.mjs`):**
  - GitNexus `impact(createImageWorker)` = `LOW` (`impactedCount: 2`). Added dedicated `sqlDbBursts` Map keyed by `sql-dbs:<ip>` in `createImageWorker` returning SQL-specific `429` (`"Too many SQL database requests. Retry later."` / `"SQL database service busy. Retry later."`) independently of `/v1/images/*` (`bursts` / `"Too many image requests. Retry later."`).
  - Added regression test in `tests/images/worker-sql-dbs.test.mjs` proving exhausting `/v1/images/*` (`429`) from IP `203.0.113.99` leaves `GET /v1/sql-dbs` and `GET /v1/sql-dbs/adventureworks` returning `200`, and vice versa on IP `203.0.113.100`.
- **P2 — Verification:**
  - `node --test tests/images/worker-sql-dbs.test.mjs tests/images/worker.test.mjs`: **`17/17` PASS** (`0` fail).
  - `node tests/sql/sql-playground-e2e.mjs` (isolated `19099/18080/18787/4177`): **`SQL_PLAYGROUND_E2E: PASS`** (fixed `ResizeObserver`/frame race waiting for `sql-results-top-scroll` on `SalesLT.Product`; verified pure `>_` children `['polyline','line']` on toggle & `>= 2` inside `sql-ai-helper-panel` with `0` `zerocoder-logo`, `sqlWorker4xx5xxCount: 0`, `sqlPhaseConsoleErrorCount: 0`, `pageErrorCount: 0`, `typeB: 0`).
  - `node tests/pdf/g3-e2e.mjs`: **`G3_E2E: PASS`** (`typeB: 0`, `programming-intact`).
  - `npm run test:offline`: **`15/15` PASS**; `npm run lint`: **`114` warnings, `0` errors** (`151` files); `node tools/agents/check-config.mjs`: **`0` errors**; `VITE_APP_ENV=production npm run build`: **`PASS`** (`11.56s`); GitNexus `detect_changes(scope: "all")`: `19` changed symbols, `15` affected processes, `20` changed files, `high` risk.

## Stage 3d — Full-Viewport SQL Workspace, Pill Button Parity & Shared `TerminalNodeAiIcon` Sync (`Database -> Learn` + `Programming`) (2026-11-28)

- **Status:** **`PASS`** (Iteration `1/3`, Local-only — **NO Git writes**, **NO installs**, **NO deploy/remote R2**, **NO SQL Server connections**, `.local/dev-state/wrangler` preserved).
- **Baseline:** `feature/database-activation` @ `7729bb7ea007bfdbfee03dbcde6e2cd278a341df`; `BASELINE_LINT_WARNINGS = 114` (`0` errors).
- **P1-A — Shared `TerminalNodeAiIcon` & Full-Bleed `Dashboard` Shell (`src/components/icons/TerminalNodeAiIcon.jsx`, `src/pages/LearningWorkspace.jsx`, `src/pages/Workspace.jsx`, `src/pages/Dashboard.jsx`):**
  - Created reusable `TerminalNodeAiIcon` (`viewBox="0 0 24 24"`, `stroke="currentColor"`, `data-testid="terminal-node-ai-icon"`, prompt chevron `>_` + 4-point logic node) and wired it onto `Ask AI` buttons in `SqlPlaygroundView.jsx`, `LearningWorkspace.jsx`, and `Workspace.jsx` (`GlobalHeader.jsx` untouched).
  - Updated `Dashboard.jsx` (`isSqlFullBleed = isWorkspaceOpen && currentCourse === 'database' && currentTool === 'interactive'`) to omit the tall `.zc-ws-header` hero banner and apply `zc-hub-main--sql-full` / `zc-adaptive-workspace--sql-full` ONLY on `Database -> Learn`, leaving `Database -> Lectures` and all other Dashboard views intact.
- **P1-B — Full-Bleed Split-Pane SQL Workspace, `QUERY.SQL` Header, Compact DB Cards & Pill Parity (`src/components/database/SqlPlaygroundView.jsx`, `src/components/database/SqlObjectExplorer.jsx`, `src/styles/sql-playground.css`):**
  - Refactored `SqlPlaygroundView.jsx` into a full-viewport (`calc(100dvh - 50px)`) split-pane workspace with single-row `.zc-sql-topbar` (~`44px`), `1px` dividers (`Object Explorer | QUERY.SQL Editor + Results/Messages | Ask AI`), `32px` `QUERY.SQL` pane header (`Ctrl+Enter to run`), and `Ask AI` primary accent pill (`sql-ai-helper-toggle`) with `TerminalNodeAiIcon`.
  - Synchronized pill button styling (`border-radius: 9999px`, `31px` height, `600` weight, `:focus-visible` ring) across all `6` themes (`midnight`, `daylight`, `oceanic`, `blush`, `carbon`, `amber`), tightened DB cards in `SqlObjectExplorer.jsx` (removed `"Click to load"`, preserved exact original names `adventureworks`, `AdventureWorksDW2019`, `AdventureWorksDW2020`, `Ready`, and `FactProductInventory` `Subset` badge), and preserved all Stage 3c fixes (`vDMPrep`/`vTargetMail`/`vTimeSeries`, sticky `<thead>`, top horizontal scrollbar, full-width Catalog Error Card).
- **P2 — Verification:**
  - `node tests/sql/sql-playground-e2e.mjs` (isolated `19099/18080/18787/4177`): **`SQL_PLAYGROUND_E2E: PASS`** (verifies `.zc-ws-header` omitted, full-bleed `top <= 65`, `QUERY.SQL` header, `Ask AI` + `TerminalNodeAiIcon`, `>= 999px` pill radius, `vDMPrep`, sticky `<thead>` + top horizontal scrollbar, `6` themes × `3` viewports WCAG & `0` horizontal overflow, `sqlWorker4xx5xxCount: 0`, `sqlPhaseConsoleErrorCount: 0`, `pageErrorCount: 0`, `typeB: 0`).
  - `node tests/pdf/g3-e2e.mjs`: **`G3_E2E: PASS`** (`typeB: 0`, `programming-intact`).
  - `node --test` across `36` offline `.test.mjs` files (`VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`): **`27/27` PASS** (`0` failures across all `36` files; `6` live Emulator/Staging files `NOT RUN`).
  - `python -m unittest discover -s tests/sql -p "test_*.py" -v`: **`6/6` OK**; `npm run test:offline`: **`15/15` PASS**; `npm run lint`: **`114` warnings, `0` errors** (`<= 114`); `node tools/agents/check-config.mjs`: **`0` errors**; `VITE_APP_ENV=production npm run build`: **`PASS`** (`25.08s`); GitNexus `detect_changes(scope: "all")`: `14` changed symbols, `12` affected processes, `17` changed files, `high` risk (expected from `Dashboard`, `LearningWorkspace`, `Workspace`, `LearningAIChat`).

## Stage 3c — Compiled T-SQL Views Runtime, Results Sticky Header & Top Scrollbar, Original DB Names, Compact View Labels, Catalog Error Card & Right-Bar AI Helper (2026-11-28)

- **Status:** **`PASS`** (Iteration `1/3`, Local-only — **NO Git writes**, **NO installs**, **NO deploy/remote R2**, **NO SQL Server connections**, `.local/dev-state/wrangler` preserved).
- **Baseline:** `feature/database-activation` @ `7729bb7ea007bfdbfee03dbcde6e2cd278a341df`; `BASELINE_LINT_WARNINGS = 114` (`0` errors).
- **P0-A — Compiled Views Runtime (`src/utils/sql/sqliteFunctions.js`, `src/utils/sql/sql.worker.js`):**
  - Audited `sqlite_master` across all `3` DBs (`AdventureWorksDW2019.sqlite` stores `3` views: `vDMPrep` using `Month`/`Day`/`GetDate`/`DateDiff(yy, ...)`, `vTargetMail` using `Sum`/`vDMPrep`, `vTimeSeries` using `Left`/`Right`/`Convert(Integer, ...)`/`udfBuildISO8601Date`).
  - Registered case-insensitive SQLite scalar functions (`year`, `month`, `day`, `getdate`, `isnull`, `len`, `left`, `right`, `charindex`, `substring`, `concat`, `space`, `replicate`, `ceiling`, `floor`, `power`, `reverse`, `ltrim`, `rtrim`, `udfBuildISO8601Date`) and added runtime view transpilation (`AS <body>` via `transpileTsql`) + `SELECT * FROM "<view>" LIMIT 1` probe in `sql.worker.js` so unrunnable views auto-mark `deferred_tsql`.
  - Verified all `3` views (`dbo.vDMPrep`, `dbo.vTargetMail`, `dbo.vTimeSeries`) execute `SELECT TOP 1000 *` in SQLite WASM with **`0` errors** (`tests/sql/sqlite-wasm-fidelity.test.mjs`).
- **P0-B & P0-C — Results Viewport, Original DB Names, `FactProductInventory` Subset, Readable Views & Catalog Error Card (`SqlResultsPanel.jsx`, `SqlObjectExplorer.jsx`, `SqlPlaygroundView.jsx`, `sqlUiHelpers.js`, `useSqlWorkspace.js`, `sql-playground.css`):**
  - Separated `.zc-sql-tabs` from `.zc-sql-table-wrap` (`max-height: 320px; overflow: auto`) so `<thead>` (`position: sticky; top: 0`) is unclipped and added bidirectional `ResizeObserver`-backed top horizontal scrollbar (`sql-results-top-scroll`).
  - Displayed exact original DB names (`adventureworks`, `AdventureWorksDW2019`, `AdventureWorksDW2020`) via `formatDatabaseDisplayName` in a 2-row DB card (never truncated), moved `Subset` badge + tooltip strictly to `dbo.FactProductInventory` (`sql-subset-badge-FactProductInventory`), refactored deferred view rows with `T-SQL only` sub-label + disabled `Select Top 1000`, and added full-width `sql-catalog-error-card` with `Retry` (`useSqlWorkspace.retryCatalog`).
- **P1 — Right-Bar AI Helper (`LearningAIChat.jsx`, `SqlPlaygroundView.jsx`, `sqlUiHelpers.js`):**
  - GitNexus `impact(LearningAIChat)` = `LOW` (`impactedCount: 3`, direct caller `LearningWorkspace.jsx`). Extended `LearningAIChat.jsx` with backwards-compatible optional SQL labels/prompts (`contextLabel`, `explainLabel`, `debugLabel`, `explainPrompt`, `debugPrompt`, `storageKeyPrefix`) and added collapsible right drawer (`sql-ai-helper-toggle`, `sql-ai-helper-panel`, `Esc` close, slide-over `<= 1120px`).
  - `buildSqlAiContext` passes ONLY DB name, capped schema summary, editor SQL, and last error — **zero result rows**.
- **P2 — Verification:**
  - `node --test` across `36` offline `.test.mjs` files (`VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`): **`173/173` PASS** (`6` live Emulator/Staging files `NOT RUN`; also replaced a production-URL literal in `tests/firebase/dev-local-auth.test.mjs` with a synthetic `.invalid` domain so `env-guard.test.mjs` stays green).
  - `python -m unittest discover -s tests/sql -p "test_*.py" -v`: **`6/6` PASS**; `node tests/sql/sql-playground-e2e.mjs`: **`SQL_PLAYGROUND_E2E: PASS`** (`sqlWorker4xx5xxCount: 0`, `sqlPhaseConsoleErrorCount: 0`, `pageErrorCount: 0`, `typeB: 0`); `node tests/pdf/g3-e2e.mjs`: **`G3_E2E: PASS`** (`typeB: 0`); `npm run test:offline`: **`15/15` PASS**; `npm run lint`: **`114` warnings, `0` errors** (`<= 114`); `VITE_APP_ENV=production npm run build`: **`PASS`** (`18.70s`); `node tools/agents/check-config.mjs`: **`0` errors**; GitNexus `detect_changes(scope: "all")`: `10` changed symbols, `4` affected processes, `14` changed files, `medium` risk.

## Fix — `dev:local-auth` Ambient `.env` `VITE_IMAGES_WORKER_URL` Isolation (2026-11-28)

- **Status:** **`PASS`** (`1/3` iteration, Local-only — **NO Git writes**, **NO installs**, **NO `src/*`/`workers/*` edits**, `.local/dev-state/wrangler` preserved).
- **Root Cause (Case A):** `.vscode/settings.json` sets `"python.terminal.useEnvFile": true`, injecting workspace `.env` (`VITE_IMAGES_WORKER_URL=https://zerocoder-images.zerocoder-dev.workers.dev`) into integrated terminal `process.env`. `tools/dev-local-auth.mjs` validated raw `process.env` in `assertLocalSeedSafe` (`L971`) before overriding `VITE_IMAGES_WORKER_URL` for Vite (`L1062`).
- **Fix (`tools/dev-local-auth.mjs`, `tests/firebase/dev-local-auth.test.mjs`):**
  - Added `buildLocalAuthRuntimeEnv({ env, rootDir, workerUrl })` (reads only the `VITE_IMAGES_WORKER_URL` key from `.env`/`.env.local`) to replace a matching ambient non-loopback `.env`/`.env.local` `VITE_IMAGES_WORKER_URL` with local loopback `http://127.0.0.1:8787`, while keeping `assertLocalSeedSafe` strictly fail-closed on any explicit non-loopback override.
  - Wired `localAuthEnv` into `assertLocalSeedSafe`, `seedBaselineData({ env: localAuthEnv })`, and `viteEnv`.
- **Verification:** `node --test tests/firebase/dev-local-auth.test.mjs` (`12/12 PASS`); `node tools/dev-local-auth.mjs --verify` with `VITE_IMAGES_WORKER_URL=https://zerocoder-images.zerocoder-dev.workers.dev` injected (`DEV_LOCAL_AUTH_VERIFY: PASS`, `preAuthRequestCount: 11`, `typeA: 192`, `typeB: 0`, local Worker `http://127.0.0.1:8787`, Vite `http://127.0.0.1:5174`); `npm run lint` (`114` warnings, `0` errors across `150` files); `node tools/agents/check-config.mjs` (`0` errors).

## Stage 3b — 6-Theme & Responsive Polish, `vite preview` Production Bundle Benchmark & Full SQL Playground Playwright E2E (2026-11-28)

- **Status:** **`PASS`** (Local-only — **NO Git writes**, **NO package installs**, **NO deploy/remote R2**, **NO SQL Server connections**, **NO edits to forbidden core/worker/tool/global CSS files**).
- **Baseline:** `feature/database-activation` @ `7729bb7ea007bfdbfee03dbcde6e2cd278a341df` (`0` dirty entries; `.local/sql-dbs/*`, `3/3` `.bak`, and `11/11` `Lectures` SHA-256 unchanged).
- **P0 — 6-Theme WCAG Contrast & Responsive Polish (`src/styles/sql-playground.css`, `src/components/database/SqlObjectExplorer.jsx`, `src/components/database/SqlPlaygroundView.jsx`):**
  - Added scoped WCAG token overrides across all `6` themes (`midnight`, `daylight`, `oceanic`, `blush`, `carbon`, `amber`), including `daylight` primary button & `:focus-visible` ring (`#0f766e` / `#ffffff`, with `!important` on `.zc-sql-playground` `:focus-visible` to override global `src/index.css`), `carbon` primary button (`#60a5fa` / `#090d16`), and `.zc-sql-dot.is-active` bound to `--sql-focus-ring`.
  - Added mobile (`<= 960px`) collapsible Explorer drawer (`mobileOpen`, `Esc` / `sql-mobile-explorer-close`), desktop (`>= 961px`) `.zc-sql-mobile-only { display: none; }`, mobile (`<= 640px`) clamped popovers with outside-click + `Esc` dismissal, and `max-width: 100%; min-width: 0` grid containment.
  - Headless Chromium 6 themes × 3 viewports (`1280x800`, `820x1180`, `390x844` — `18` combinations): `failureCount = 0`, `overflowX = false`, `Type B = 0`; minimum normal-text contrast `5.47–7.64:1` (`>= 4.5:1`), minimum UI/focus-ring/active-dot contrast `3.22–4.51:1` (`>= 3.0:1`), desktop mobile-only hidden, mobile drawer & popovers within viewport bounds. Temporary screenshots under `%TEMP%\zc-sql-3b-screens\` deleted before completion.
- **P1 — `vite build` + `vite preview` Production Bundle Benchmark (`Path B` Disclosure):**
  - Built with `VITE_APP_ENV=production` (`envGuard.js` strictly requires `VITE_APP_ENV=production` and aborts if `VITE_USE_FIREBASE_EMULATOR` is defined) and served via `vite preview` on isolated `127.0.0.1:4178` (`crossOriginIsolated = false`). Path B directly exercises emitted `dist/assets/sql.worker-DuvN2iGn.js` (`238,560 B`) + `dist/assets/sqlite3-k2cTanUO.wasm` (`879,084 B` / `411.62 kB` gzip) against same-origin `.local/sql-dbs/*.sqlite` routes (bypassing Firebase Auth & full app shell UI; full UI & auth verified in P2).
  - Asset audit (`3` runs): `15/15` HTTP `200` for `sql.worker-DuvN2iGn.js` & `sqlite3-k2cTanUO.wasm`, **`0`** network requests for emitted `sqlite3-worker1-C6JN0LK7.js` (`215,225 B`) & `sqlite3-opfs-async-proxy-DeAec6oc.js` (`32,462 B`), `Type B = 0`.
  - Medians (`3` repeats, `sqliteVersion: 3.54.1`): cold Worker init `230.1 ms`; `adventureworks` load `46.4 ms` / `TOP 5` `10 ms`; `DW2019` load `335.2 ms` / `TOP 5` `14.3 ms`; `DW2020` load `324.7 ms` / `Q14` (`EXISTS` = `6` rows) `14.7 ms`; switch `adventureworks -> DW2019 -> DW2020` `5909.92 ms`; `Reset DB` (`DW2019`) `302.7 ms`.
  - `30 ms` transient RAM sampling across `DW2019` (`44.64 MB`) load + reset (`procSampleCount = 40`, `heapSampleCount = 86`): Worker WASM linear memory `8 MB` baseline -> `45.5 MB` post-load -> `45.5 MB` post-reset (`0.00%` accumulation); peak Chromium process-tree `PrivateMemorySize64: 602.02 MB`, `WorkingSet64: 739 MB`; peak main-thread `usedJSHeapSize: 91.33 MB`.
- **P2 — Standalone SQL Playground E2E (`tests/sql/sql-playground-e2e.mjs`):**
  - Standalone script (not added to `package.json`) running isolated Auth (`19099`), Firestore (`18080`), real local Wrangler R2 Worker (`18787`, pre-seeded `--persist-to` via `tools/sql/upload-local-r2.mjs`, `4` objects), and Vite (`4177`) with teardown in `finally`.
  - `SQL_PLAYGROUND_E2E: PASS`: `7/7` scenarios verified (`Gray` & `Blue` auth; `database/mid/learn` & `database/final/learn` term-independent nav + `Lectures` intact; lazy load `adventureworks` only + disabled `vGetAllCategories` + `295` Product rows; `CREATE TABLE` + `Refresh` + `Reset DB` with `0` `/v1/sql-dbs/*` HTTP delta; `DW2019` `Subset` + `60398` rows & `DW2020` `Q14 = 6`; `Examples` insert-only + `Messages` collation hint + `SQL Help Esc` + `Copy CSV` + `Save Query` reload persistence + IndexedDB zero-bytes/zero-rows assertion + heavy recursive CTE `Cancel` & `SELECT 1 AS ok` recovery; 2nd-account isolation; 6 themes × 3 viewports matrix). `sqlWorker4xx5xxCount = 0`, `sqlPhaseConsoleErrorCount = 0`, `pageErrorCount = 0`, `Type B = 0` (`firestoreCommit409Count = 1` from pre-existing immutable `Notes.jsx` StrictMode guest-note commit).
- **P3 — Quality Gates:**
  - `python -m unittest discover -s tests/sql -p "test_*.py" -v`: `6/6 PASS`.
  - Expanded offline `node --test` across `36` offline `.test.mjs` files (`VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`): `168/168 PASS` (`6` live Emulator/Staging files `authFlows`, `metadata.integration`, `security`, `firestore-database-rules`, `phase5-audit-extended`, `phase5-staging-smoke` `NOT RUN`).
  - `node tests/pdf/g3-e2e.mjs`: `G3_E2E: PASS` (`Type B = 0`).
  - `npm run test:offline`: `15/15 PASS`.
  - `npm run lint`: `114` warnings, `0` errors across `150` files (`<= 114` ceiling).
  - Final `VITE_APP_ENV=production npm run build`: `PASS` (`7.66s`).
  - `node tools/agents/check-config.mjs`: `0` errors; GitNexus `detect_changes(scope: "all")`: `0` changed symbols, `0` affected processes, `3` changed files, `low` risk.
- **Pre-Production Owner Gate Checklist (Local/Offline Stages 0–3b Complete; Manual Actions Required Before Production):**
  - [ ] Review & commit local Stage 3a + Stage 3b changes on `feature/database-activation`.
  - [ ] Upload `.local/sql-dbs/manifest.json` + `.sqlite` files (`adventureworks.sqlite`, `AdventureWorksDW2019.sqlite`, `AdventureWorksDW2020.sqlite`) to production `PRIVATE_R2` (`sql-dbs/`) using authorized Cloudflare credentials (respecting instructor-confirmed `AdventureWorksDW2020` distribution & Microsoft sample contact columns).
  - [ ] Deploy updated `workers/images` (`sqlDbs.js` `/v1/sql-dbs*` + `ETag` CORS headers) and production Vite build (`VITE_APP_ENV=production`) to staging/production.
  - [ ] Manually test `DW2019` (`44.64 MB`) download, `sqlite3_deserialize`, `Reset DB`, and mobile drawer/popover UX on a physical **iOS Safari** device (Stage 3b mobile coverage is headless Windows Chromium `390x844` only).

## Stage 3a — Term-Independent Routing, Auth-Gated `fetchDataset` + Cache API, IndexedDB History, Core `Database -> Learn` UI & Production `.wasm` Build Check (2026-11-28)

- **Status:** **`PASS`** (Iteration `1/3` for P0–P3/build/offline, Iteration `2/3` for `P4-C` Playwright smoke; Local-only — **NO Git writes**, **NO installs**, **NO SQL Server access**, **NO `workers/*`/`tools/*` edits**).
- **Baseline:** `feature/database-activation` @ `06ba2af03dc220c214e16e536f62b0aca9bef496` (`0` dirty entries; `.local/sql-dbs/*`, `3/3` `.bak`, and `11/11` `Lectures` SHA-256 unchanged).
- **P0 — Exact Render Path & Term-Independent Routing:**
  - Exact render path: `src/App.jsx:69` (`/`) -> `ProtectedRoute` -> `src/pages/Dashboard.jsx:1455` (`currentCourse === 'database'`). `src/pages/Learning.jsx` and `src/App.jsx` left untouched.
  - GitNexus `impact`: `termRouting.js:getDestinationUrl` (`15` impacted, `CRITICAL`), `termRouting.js:getToolsForTerm` (`27` impacted, `CRITICAL`), `Dashboard.jsx:Dashboard` (`2` impacted, `LOW`).
  - Edited: `src/utils/termRouting.js`, `src/context/TermContext.jsx`, `src/pages/Dashboard.jsx`, `tests/pdf/phase5-database-routing.test.mjs`. Promoted `Database -> Learn` (`interactive`) to shared/term-independent (`/?course=database&tool=interactive`), replacing `isEmptyScaffold: true` while preserving `Database -> Lectures`, `Programming`, and `AuthContext`/`ProtectedRoute`.
- **P1 — Auth-Gated `sqlDatasetClient.js` & Per-`uid` `sqlWorkspaceDb.js`:**
  - `src/utils/sql/sqlDatasetClient.js`: reuses `pdfService.js` Firebase ID token (`auth.currentUser.getIdToken`) and `envConfig.workerUrl` pattern (`Type B = 0`); implements single `getIdToken(true)` force-refresh + single retry on `401`, Cache API (`zerocoder-sql-dbs-v1`) lookup/storage keyed by `(id, sha256)`, stale `id` entry eviction on `sha256` change, `crypto.subtle.digest('SHA-256')` verification, `304` revalidation, and graceful `QuotaExceededError` fallback (`cacheBypassed: true`).
  - `src/utils/sql/sqlWorkspaceDb.js`: per-`uid` IndexedDB store (`zerocoder_sql_workspace_v1`, sanitized `{ activeDbId, editorTextByDb, queryHistory (<=50), savedQueries (<=100) }`) with **zero `.sqlite` bytes** and **zero query result rows**, plus safe per-`uid` memory fallback.
- **P2 & P4-A/P4-B — Core UI, CodeMirror Reuse & Worker Lifecycle:**
  - Reused `@uiw/react-codemirror` (`NotebookViewer.jsx`) + `getCodeTheme(settings.theme)` (`src/theme/CodeTheme.js`) + `@codemirror/lang-sql@6.10.0` (`MSSQL` dialect + live `buildCodeMirrorSchema`).
  - `src/hooks/useSqlWorkspace.js`: lazy-loads ONLY `adventureworks` (`0.96 MB`) on initial open (never auto-fetches `DW2019`/`DW2020`), cancels/recreates Worker on DB switch with monotonic `sessionSeqRef`/`runSeqRef` stale-response guard, calls `adapter.dispose()` on unmount, clears/re-scopes state immediately on `currentUser.uid` change, and keeps `Reset DB` backed by `adapter.reset()` (`pristineBytes` retained on main thread + transient Transferable `[copy.buffer]` copy spike of ~`44.64 MB` on `DW2019`, flagged for Stage 3b preview profiling).
  - Components: `SqlObjectExplorer.jsx` (`Subset` badge + tooltip, `Refresh`, `Reset DB`, collapsible schema/columns/PK/FK, `Select Top 1000`, `deferred_tsql` view badge `T-SQL View · Deferred` + disabled `Select Top 1000`), `SqlResultsPanel.jsx` (multi-resultset tables, `NULL` badge, `1,000`-row truncation notice, CSV copy, `Messages`, non-assertive tokenizer-driven `analyzeCollationHint` + `SQL Help` popover), `SqlPlaygroundView.jsx` (includes **`P4-A`** `Examples` insert-only dropdown and **`P4-B`** `Save / History` popover), and `src/styles/sql-playground.css`.
- **P3 & P4-C — Production `.wasm` Build, Gates & Smoke:**
  - `VITE_APP_ENV=production npm run build` (`7.29s`, zero `vite.config.js` edits): emitted local `dist/assets/sqlite3-k2cTanUO.wasm` (`879,084 B` / `411.62 kB` gzip), `dist/assets/sql.worker-DuvN2iGn.js` (`238,560 B`), `dist/assets/sqlite3-worker1-C6JN0LK7.js` (`215,225 B`), `dist/assets/sqlite3-opfs-async-proxy-DeAec6oc.js` (`32,462 B`), `dist/assets/SqlPlaygroundView-BTWQMah-.js` (`65,591 B` / `22.74 kB` gzip), `dist/assets/SqlPlaygroundView-DyH-qw39.css` (`7,228 B` / `1.57 kB` gzip); verified zero `/node_modules/` paths, zero CDN URLs, and bundled `import.meta.url` Worker/WASM resolution.
  - Verification: `python -m unittest discover -s tests/sql -p "test_*.py" -v` (`6/6 PASS`); all `36` offline `.test.mjs` files (`168/168 PASS` incl. `phase5-database-routing.test.mjs`, `sql-client-storage.test.mjs`, `sql-ui-helpers.test.mjs`; `6` live Emulator/Staging files `NOT RUN`); `npm run test:offline` (`15/15 PASS`); `node tests/pdf/g3-e2e.mjs` (`G3_E2E: PASS`, `Type B = 0`); **`P4-C`** isolated Playwright SQL smoke (`19099`/`18080`/`18787`/`4177`, seeded Gray user -> `/?course=database&tool=interactive` -> `adventureworks` auto-loaded, `DW2019` not auto-loaded, `vGetAllCategories` `Select Top 1000` disabled, `SalesLT.Product` rendered `295` rows, `sqlPhaseConsoleErrorCount = 0`, `preNavAppConsoleErrors = 0`, `pageErrorCount = 0`, `Type B = 0`); `npm run lint` (`114` warnings, `0` errors across `149` files); `node tools/agents/check-config.mjs` (`0` errors); GitNexus `detect_changes(scope: "all")`: `12` changed symbols, `9` affected processes, `4` files, `high` risk.
- **Explicitly Deferred to Stage 3b:** 6-theme visual polish, `390x844`/`820x1180` responsive polish, `vite preview` production latency & RAM peak benchmark (incl. transient Transferable copy spike on `DW2019`), full multi-DB/switch/reset/cancel/reload/collation-hint SQL Playwright E2E, production R2 upload/deploy, and real-device iOS Safari testing.

## Stage 2b-2 — Auth-Gated R2 Worker `/v1/sql-dbs/*`, Local Wrangler R2 Parity & Engine Memory Re-Measurement (2026-11-28)

- **Status:** **`PASS`** (Iteration `1/3` for P0/P2, Iteration `3/3` for P3 E2E; Local-only — **NO Git writes**, **NO SQL Server connections**, **NO `npm install`**, **NO edits to `extract-sqlite.py`, `dev-local-auth.mjs`, UI/routing, or `wrangler*.jsonc`**).
- **Baseline:** `feature/database-activation` @ `64d93a3ecbd1054144f60178fed27c78aa5c89ab` (`0` dirty entries; `.local/sql-dbs/*`, `3/3` `.bak`, and `11/11` `Lectures` SHA-256 unchanged).
- **P0-A — Engine Memory Re-Measurement & Accumulation Fix (`src/utils/sql/sql.worker.js`, `src/utils/sql/sqlEngineAdapter.js`):**
  - Added read-only `wasmMemoryBytes` telemetry in `sql.worker.js` (`sqlite3.wasm.heap8u().byteLength` fallback `wasm.memory.buffer.byteLength`) returned by `INIT` and `LOAD_DATASET`.
  - Measured `3` repeats per scenario (median, Playwright Chromium `--js-flags=--expose-gc` on isolated port `4179`) before fix:
    - Scenario (a) fresh Worker/page: `adventureworks` (`8,388,608 B` WASM / `4,503,145 B` main used / `1,484,260 B` CDP JS), `adventureworksdw2019` (`47,710,208 B` WASM / `141,881,187 B` main used / `1,482,912 B` CDP JS), `adventureworksdw2020` (`48,234,496 B` WASM / `119,406,387 B` main used / `1,482,924 B` CDP JS).
    - Scenario (b) sequential `DW2019 -> DW2020 -> DW2019` in same adapter (Before fix): `47,710,208 B -> 57,278,464 B -> 57,278,464 B` WASM (**`+20.05%`** growth over Scenario (a), `> 15%` threshold), main-thread heap `141,884,118 B -> 119,415,274 B -> 141,889,526 B`, CDP `1,510,636 B`.
  - Fix in `src/utils/sql/sqlEngineAdapter.js`: added `terminateWorker()` helper and `hasLoadedDataset` tracking so `loadDataset()` and `reset()` terminate the previous Worker before spawning a fresh Worker for `LOAD_DATASET`, plus `[copy.buffer]` Transferable in `postMessage`.
  - Re-measurement After fix (`3` repeats, median, `0` errors):
    - Scenario (a): `adventureworks` (`8,388,608 B` WASM / `3,492,936 B` main used), `DW2019` (`47,710,208 B` WASM / `95,077,650 B` main used), `DW2020` (`48,234,496 B` WASM / `80,094,530 B` main used).
    - Scenario (b): `47,710,208 B -> 48,234,496 B -> 47,710,208 B` WASM (**`0.00%`** growth vs Scenario (a)), main-thread `usedJSHeapSize` `95,080,629 B -> 80,103,501 B -> 95,086,217 B` (`~46.8 MB` main-thread reduction), CDP `1,511,488 B`.
- **P0-B — Read-Only View-Body Audit (`tools/sql/extract-sqlite.py`, `.local/sql-dbs/manifest.json`, `.sqlite`):**
  - `adventureworks` (`3` views: `vGetAllCategories`, `vProductAndDescription`, `vProductModelCatalogDescription`): manifest `definition` stored = `No`, SQLite compiled = `No`; root cause `(i)` `extract-sqlite.py:615-622` discards `vdef` after reading `sys.sql_modules` (plus `WITH SCHEMABINDING`/XML `.value()` fails regex compilation).
  - `adventureworksdw2019` (`5` views): `vDMPrep` (`1713 B`), `vTargetMail` (`1574 B`), `vTimeSeries` (`1259 B`) compiled in SQLite (`Yes`) with manifest `definition` = `No`; `vAssocSeqLineItems` & `vAssocSeqOrders` compiled = `No`, manifest `definition` = `No` (`extract-sqlite.py:615-622`).
  - `adventureworksdw2020`: `0` views.
  - Proposed minimal Stage 3 fix (unapplied): emit `"definition": vdef` in `extract-sqlite.py:620` only for `deferred_tsql` views (`~5-15 KB` in `manifest.json`, `0 B` impact on `.sqlite` `<= 45 MB` / `<= 12 MB` gzip ceiling).
- **P1/P2 — Auth-Gated Worker `/v1/sql-dbs/*` (`workers/images/src/sqlDbs.js`, `workers/images/src/index.js`, `tests/images/worker-sql-dbs.test.mjs`):**
  - Reuses existing Worker auth (`verifyToken` -> `repository.authorize` -> `['Admin', 'User']` allowlist), burst limiter, `ALLOWED_ORIGINS`, and `PRIVATE_R2` (`sql-dbs/` prefix; zero `wrangler*.jsonc` edits).
  - `GET`/`HEAD /v1/sql-dbs` returns sanitized catalog JSON (`sourceServer` stripped, `downloadPath` included, SHA-256 `ETag`, `Cache-Control: private, no-cache`, `Vary: Origin, Authorization`, `If-None-Match -> 304`).
  - `GET`/`HEAD /v1/sql-dbs/:id` validates `:id` against `/^[a-z0-9_-]{1,64}$/` + manifest allowlist (`404` on unknown/traversal, `405` + `Allow: GET, HEAD, OPTIONS` on mutations), streams `object.body` directly into `new Response(object.body, ...)` with **zero buffering**, exposes quoted lowercase `ETag` + `Content-Length` + `Cache-Control: private, no-cache` + `Vary: Origin, Authorization`, and supports strong/weak `If-None-Match -> 304`.
  - Updated `workers/images/src/index.js`: added `ETag` to `Access-Control-Expose-Headers`, `HEAD` + `If-None-Match` to `OPTIONS` preflight, and `/v1/sql-dbs*` routing.
- **P3 — Fail-Closed Local R2 Seeder & Playwright E2E (`tools/sql/upload-local-r2.mjs`, `tests/sql/upload-local-r2.test.mjs`):**
  - `buildLocalWranglerR2Args` whitelist ALWAYS emits `--local`, `--persist-to <dir>`, `-c workers/images/wrangler.local.jsonc`, and `zerocoder-images-private-local`, hard-refusing `--remote`, `-e`/`--env`, non-local config/bucket, and `CLOUDFLARE_API_TOKEN`/`CLOUDFLARE_ACCOUNT_ID`.
  - Isolated E2E (`19099` Auth / `18080` Firestore / `18787` Wrangler local R2 / `4177` Vite, pre-seeded persist dir): signed-out `401` -> seeded `Gray` `/auth` UI sign-in -> `GET /v1/sql-dbs` (`200`, `3` DBs, no `sourceServer`, `ETag`, `304`) -> all `3/3` DBs `HEAD`/`GET` (`200`, cross-origin readable `ETag`, `Cache-Control: private, no-cache`, Web Crypto `SHA-256` match, `If-None-Match -> 304`) -> loaded in `sqlEngineAdapter.js` (`adventureworks` `1,011,712 B` / `118.1 ms` dl / `32.6 ms` load / `8,388,608 B` WASM; `DW2019` `46,804,992 B` / `625.8 ms` dl / `161.7 ms` load / `47,710,208 B` WASM; `DW2020` `39,313,408 B` / `455.2 ms` dl / `118.6 ms` load / `48,234,496 B` WASM + `Q14` `[6]` + mid-query `cancel()`/`reload` recovery) with `unexpectedConsoleErrorCount = 0`, `pageErrorCount = 0`, `Type B = 0`.
- **Verification:** `python -m unittest discover -s tests/sql -p "test_*.py" -v` (`6/6 PASS`); `node --test` across all `34` offline `.test.mjs` files with `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true` (`159/159 PASS`; `6` live Emulator/Staging files `authFlows`, `metadata.integration`, `security`, `firestore-database-rules`, `phase5-audit-extended`, `phase5-staging-smoke` `NOT RUN`); `node tests/pdf/g3-e2e.mjs` (`G3_E2E: PASS`, `Type B = 0`); `npm run test:offline` (`15/15 PASS`); `npm run lint` (`114` warnings, `0` errors across `140` files); `node tools/agents/check-config.mjs` (`0` errors); `VITE_APP_ENV=production npm run build` (`PASS`, `2416` modules, `13.70s`); GitNexus `detect_changes(scope: "all")` (`4` changed symbols, `2` affected processes, `3` files, `medium` risk).
- **Explicitly Deferred to Stage 3:** UI/routing/`Database -> Learn`/Object Explorer, production bundle measurement with SQL Playground UI, client `fetchDataset` + Cache API (`QuotaExceededError` handling & eviction on `sha256` change), `extract-sqlite.py` `deferred_tsql` view `definition` emission, T-SQL CI collation default decision (`Q07`), production R2 upload/deploy, and real-device iOS Safari verification.

## Stage 2b-1 — SQLite WASM Worker Engine, Tokenizer/Parser T-SQL Transpiler & Conditional FK Index (2026-11-28)

- **Status:** **`PASS`** (Iteration `1/3`, Local-only — **NO Git writes**, **NO `workers/` / UI / routing / `vite.config.js` edits**).
- **Baseline:** `feature/database-activation` @ `2c03eed0f14ae0adcdb211bcfe3b5ff4373bb938` (`0` dirty entries; `.bak` `3/3` and `Lectures` `11/11` SHA-256 unchanged).
- **P0 — Conditional FK Indexes (`tools/sql/extract-sqlite.py`, ceiling `<= 45 MB` raw & `<= 12 MB` gzip-9):**
  - `Q14_DW20_EXISTS_SUBQUERY` `EXPLAIN QUERY PLAN` shifted from `SCAN f` (`1880.275 ms` native) to `SEARCH f USING COVERING INDEX idx_FactInternetSales_CurrencyKey (CurrencyKey=?)` (**`0.172 ms`** native, `0.979 ms` fidelity runner).
  - `adventureworks.sqlite`: `1,011,712 B` (`0.96 MB`) / `394,297 B` (`0.38 MB` gzip) — SHA-256 unchanged vs Step 0 (`8A8CD54A...ECCEAA12`).
  - `AdventureWorksDW2019.sqlite`: kept `idx_FactInternetSales_CurrencyKey` -> `46,804,992 B` (`44.64 MB`) / `8,477,688 B` (`8.08 MB` gzip); dropped 6 subsequent Fact FK indexes (`dropped_ceiling` at `47.37–47.44 MB > 45 MB`).
  - `AdventureWorksDW2020.sqlite`: kept all `6/6` Fact FK indexes -> `39,313,408 B` (`37.49 MB`) / `8,443,746 B` (`8.05 MB` gzip).
  - All `3/3` DBs passed `PRAGMA integrity_check = ok` and `PRAGMA foreign_key_check = 0`; contact columns kept unmodified per owner decision.
- **P1/P2 — Packages, Web Worker Engine & Tokenizer/Parser T-SQL Transpiler:**
  - Installed (`--save-exact --ignore-scripts`): `@sqlite.org/sqlite-wasm@3.54.1-build1` (`Apache-2.0`, published `2026-10-19`, age `39d`) and `@codemirror/lang-sql@6.10.0` (`MIT`, published `2025-09-16`, age `437d`, `peerDeps: {}`). `package-lock.json` delta: `+28 / -0` lines.
  - Added `src/utils/sql/tsqlTokenizer.js`, `src/utils/sql/tsqlTranspiler.js`, `src/utils/sql/sqliteFunctions.js`, `src/utils/sql/sql.worker.js`, `src/utils/sql/sqlEngineAdapter.js` (in-memory `sqlite3_deserialize`, module Worker, `worker.terminate()` + reload cancel/reset, `maxRows = 1000`, zero OPFS / SharedArrayBuffer / `COOP`-`COEP`, clear diagnostics for unsupported SP/Trigger/UDF/`PIVOT`/`APPLY`/`FORMAT`/`STRING_AGG`/`OFFSET ... FETCH`/`TOP ... WITH TIES`).
- **P3/P4 — Browser Measurements & View/Collation Outcomes (`Type B = 0`, `crossOriginIsolated = false`, `pageErrors = []`):**
  - `sqlite3.wasm`: `879,084 B` raw / `407,291 B` gzip-9 / `352,905 B` brotli-11.
  - Worker init: `303.9 ms` inside worker (`29113.4 ms` cold Vite optimize wall / `0.3 ms` warm); load/deserialize + CDP JS heap: `adventureworks` (`281 ms` / `151.1 ms` deser, `1.29 MB` CDP / `4.38 MB` `performance.memory`), `DW2019` (`534.8 ms` / `214.3 ms` deser, `1.54 MB` CDP / `135.65 MB`), `DW2020` (`516.4 ms` / `168.6 ms` deser, `1.75 MB` CDP / `248.34 MB`).
  - `cancel()` (`worker.terminate()` + recreate + reload `44.64 MB` `DW2019`, 5 runs): `[554.9, 441, 453.4, 414.9, 367.1] ms`, **median `441 ms`**.
  - 14/14 golden queries `ok: true` desktop (`0.8–156.7 ms`) & 4x CDP CPU throttle proxy (`0.8–132.7 ms`); real iOS Safari remains `NOT VERIFIED`.
  - P4: `3` views compiled (`vDMPrep`, `vTargetMail`, `vTimeSeries` in `DW2019`), `5` deferred (manifest lacks T-SQL view body); `zc_vn_lower` / `zc_vn_like` registered (`Q07` remains `KNOWN_DIVERGENCE` for bare `=`).
- **Locked Owner Decisions & Open Gates for Stage 2b-2:**
  - Contact columns (`EmailAddress`, `Phone`, `AddressLine1/2` in `DimCustomer`/`DimEmployee`) kept as-is (Microsoft sample data); `AdventureWorksDW2020` redistribution confirmed by instructor (**owner-stated, date: `<OWNER TO FILL>`**, agent cannot verify).
  - Open for **Stage 2b-2**: Auth-gated R2 `/v1/sql-dbs/*` Worker routes, Wrangler local R2 parity, upload `.local/sql-dbs/*.sqlite` + `manifest.json`.
- **Verification:** `unittest` (`6/6 PASS`); `extract-sqlite.py` + `benchmark-fidelity.py` (`14/14`: `13 EXACT_MATCH`, `1 KNOWN_DIVERGENCE`, `0 FAIL`, `slowQueriesOver250ms: []`); `node --test` expanded `32` non-emulator files (`150/150 PASS` with `VITE_APP_ENV=local-emulator VITE_USE_FIREBASE_EMULATOR=true`; `3` emulator files `authFlows`, `metadata.integration`, `security` & `3` live-emulator/staging files excluded/unrun); `g3-e2e.mjs` (`PASS`, `Type B = 0`); `test:offline` (`15/15 PASS`); `oxlint` (`0` errors); `check-config.mjs` (`0` errors); `vite build` (`PASS` `6.51s`, `0` app bundle delta because Stage 3 wires UI); GitNexus `detect_changes(scope: "all")`: `0` changed symbols, `low` risk.

## Stage 2a — Offline SQL Server -> `.sqlite` Extraction, Schema Manifest & Query Fidelity Benchmark (2026-11-28)

- **Status:** **`PASS`** (Iteration `1/3`, Local-only — **NO `npm install`/`pip install`**, **NO Git writes**, **NO `RESTORE DATABASE`**).
- **Baseline:** `feature/database-activation` @ `61ece8ecd04bdc040754b28491c73d15139f5718` (prior `M docs/agents/phase-ledger.md` preserved).
- **Connectivity & Read-Only Separation:** `pymssql` (`2.4.1`) failed SSPI/TDS lookup for named instance `.\SQLEXPRESS`; used `.NET System.Data.SqlClient` via PowerShell C# bridge (`Integrated Security=True;Encrypt=True;TrustServerCertificate=True`, owner-approved local-only `-C` equivalent; zero SQL Server/OS TLS edits).
- **Extraction (`tools/sql/extract-sqlite.py` -> `.local/sql-dbs/` gitignored):**
  - `adventureworks.sqlite`: Tier 1 `0.96 MB` raw (`1,011,712 B`) / `0.38 MB` gzip-9 est (`394,297 B`) -> **`Green`** (`isSubset: false`, `13` tables, `3` views deferred T-SQL).
  - `AdventureWorksDW2019.sqlite`: Tier 1 `80.36 MB` raw (`17.66 MB` gzip-9 est, Red) -> Tier 2 leaf subset on `dbo.FactProductInventory` (`0` incoming FKs, `DateKey >= 20140128`, `93,324 / 776,286` rows) -> **`44.09 MB` raw (`46,227,456 B`) / `7.92 MB` gzip-9 est (`8,301,327 B`)** -> **`Yellow`** (`31` tables, `5` views deferred T-SQL).
  - `AdventureWorksDW2020.sqlite`: Tier 1 `65.42 MB` raw (`12.69 MB` gzip-9 est, Red) -> Tier 2 leaf subset on `dbo.FactProductInventory` (`0` incoming FKs, `Date >= '2020-08-16'`, `193,314 / 773,256` rows) -> **`34.07 MB` raw (`35,729,408 B`) / `6.84 MB` gzip-9 est (`7,170,144 B`)** -> **`Yellow`** (`25` tables, `0` views).
  - All `3/3` DBs passed `PRAGMA integrity_check = ok` and `PRAGMA foreign_key_check = 0` (including SQL Server `UNIQUE` constraints mapped for FK parents like `DimDate`), with `varbinary`/`PasswordHash`/`PasswordSalt` nulled (`sanitizedColumns`).
- **Fidelity Benchmark (`tools/sql/benchmark-queries.json`, `tools/sql/benchmark-fidelity.py`):** `14/14` queries executed (`13 EXACT_MATCH`, `1 KNOWN_DIVERGENCE` [`Q07_AW_CASE_COLLATION_EDGE` CI vs CS], `0 FAIL`); `1` slow query > `250 ms` (`Q14_DW20_EXISTS_SUBQUERY`: `1614.717 ms` without non-PK FK index).
- **Routing Decision Logged for Stage 3:** `Database -> Learn` will be **term-independent** (same as `Database -> Lectures`).
- **Open Pre-R2 Owner Gates (Pending before Stage 2b R2 upload):** (1) License clearance for `AdventureWorksDW2020.bak`; (2) Keep vs mask decision for synthetic contact PII columns (`DimCustomer`/`DimEmployee` `EmailAddress`, `Phone`, `AddressLine1/2`).
- **Verification:** `unittest` (`5/5 PASS`), `extract-manifest.test.mjs` (`3/3 PASS`), `npm run test:offline` (`15/15 PASS`), `npm run lint` (`0` errors, `114` warnings across `129` files), `node tools/agents/check-config.mjs` (`0` errors); `3/3` `.bak` and `11/11` `Lectures` SHA-256 unchanged; `git status` shows zero `.local/` entries.

## Stage 1 P0 Catch-Up — Local `.\SQLEXPRESS` Probe (Owner-Approved `-C`) & Supply-Chain Audit (2026-11-28)

- **Status:** **`PASS`** (Local-only, Read-Only Audit + Ledger entry — **NO `npm install`**, **NO Git writes**, **NO `RESTORE DATABASE`**).
- **Baseline:** `feature/database-activation` @ `61ece8ecd04bdc040754b28491c73d15139f5718` (with 3 pre-existing `dev:local-auth` uncommitted files preserved untouched; only `docs/agents/phase-ledger.md` modified by this task).
- **Owner-Approved `-C` Usage (`P0-A`):** Connected read-only to `.\SQLEXPRESS` (`Microsoft SQL Server 2025 (RTM-GDR) 17.0.1155.3 Express Edition`) using `sqlcmd 17.0.1000.7` with `-E -C` (zero SQL Server/OS TLS config edits).
  - `RESTORE HEADERONLY` & `FILELISTONLY` succeeded directly on all `3/3` `.bak` files in `D:\FTU\3.1\DATABASE\BAK` (`0` copy/restore needed; all 3 DBs already attached and matched by `DatabaseName` + `LogicalName`):
    1. `adventureworks.bak` (`11.12 MB` file) -> `adventureworks` (compat `150`, `13` tables, `3` views, `12` FKs, `TotalDataMB: 1.86 MB`, `FILELISTONLY` Data `72.00 MB` / Log `72.00 MB`, non-`dbo` schema `SalesLT`, `9` SPs + `3` UDFs in `sys.sql_modules`; **Green** candidate).
    2. `AdventureWorksDW2019.bak` (`97.12 MB` file) -> `AdventureWorksDW2019` (logical `AdventureWorksDW2017`, compat `140`, `31` tables, `5` views, `44` FKs, `TotalDataMB: 83.48 MB`, `FILELISTONLY` Data `136.00 MB` / Log `72.00 MB`, `3` UDFs; **Red** candidate — `FactProductInventory` `30.05 MB` / `776k` rows, `FactResellerSales` `13.07 MB`, `FactInternetSales` `9.68 MB` -> recommend subsetting in Stage 2a).
    3. `AdventureWorksDW2020.bak` (`18.69 MB` file) -> `AdventureWorksDW2020` (compat `130`, `25` tables, `0` views, `37` FKs, `TotalDataMB: 63.15 MB`, `FILELISTONLY` Data `170.00 MB` / Log `338.00 MB`, `8` SPs + `2` UDFs; **Red** candidate — `FactProductInventory` `29.39 MB` / `773k` rows -> recommend subsetting in Stage 2a).
- **Supply-Chain Audit (`P0-B`):** Both pinned candidates pass the `>= 14 days` maturity gate as of `2026-11-28`:
  - `@sqlite.org/sqlite-wasm@3.54.1-build1` (`Apache-2.0`, published `2026-10-19`, age `39d`, `engines: >=22`, `peerDeps: {}`, `unpackedSize: 3,017,489 B`, `8` files, `.tgz`: `953.4 KB` containing single `.wasm`: `package/dist/sqlite3.wasm`).
  - `@codemirror/lang-sql@6.10.0` (`MIT`, published `2025-09-16`, age `437d`, `peerDeps: {}` compatible with lockfile `@codemirror/*`, `unpackedSize: 146,145 B`, `9` files, `.tgz`: `39.6 KB`).
- **Verification:** `node tools/agents/check-config.mjs` (`0` errors); `3/3` `.bak` and `11/11` `Lectures` PDF SHA-256 unchanged; `%TEMP%` artifacts cleaned (`Test-Path = False`).

## Clean Stray `firebase-export-*` Directory & Fix `dev:local-auth` Wrangler 45s Timeout (2026-11-28)

- **Status:** **PASS** (Iteration `1/3`, Local-only — **NO `git commit`/`push`**).
- **Baseline & Cleanup:** Verified `feature/database-activation` @ `738c330e8712c36aed1278d9b9120623e7e7917d`, snapshotted metadata (no contents) to `%TEMP%`, verified `0` tracked files (`git ls-files`), and deleted stray `firebase-export-1795801859045XqMFuA/` (`Test-Path = False`; `.local/seed-credentials.json` and `.local/dev-state/` preserved and verified via `git check-ignore -v`).
- **Root Causes Confirmed:**
  1. `firebase-tools/lib/emulator/hubExport.js:24` creates `firebase-export-<ts>` relative to `process.cwd()` without `try/finally` cleanup; `tools/dev-local-auth.mjs` spawned Emulators and `exportEmulatorState` with repo-root `cwd`, leaving `firebase-export-*` in repo root whenever teardown aborted mid-export.
  2. `waitForWorkerReady` hardcoded a `45000ms` overall timeout and a `1500ms` per-request `AbortSignal.timeout` while `wrangler@4.165.0` first `GET /v1/images/bad` took `1518ms` warm (`6214ms` boot; `wrangler@4.168.0` `15311ms` boot / `1474ms` first request), discarding probe diagnostics, skipping `WORKER_PORT` pre-check and `WRANGLER_SEND_METRICS=false`, and checking `getExitInfo().exited` only after `await fn()`.
- **Fixes (`tools/dev-local-auth.mjs`, `tests/firebase/dev-local-auth.test.mjs`):**
  - Added `resolveBoundedTimeoutMs` (`WORKER_READY_TIMEOUT_MAX_MS = 120000`, `LOCAL_WORKER_TIMEOUT_MS` default `90000` capped at `120000`), `waitForWorkerReady` (`5000ms` probe timeout, `getDiagnostics`, returns `{ readyMs }`), pre-probe exit check in `waitForCheck`, `WRANGLER_SEND_METRICS: 'false'`, `assertPortAvailable(WORKER_PORT, ..., { envVar: 'LOCAL_WORKER_PORT' })`, and global npm Wrangler lookup fallback.
  - Added `buildEmulatorSpawnConfig` (`--config <absFirebaseJson>` + `cwd = .local/dev-state` or `tmpdir()` in `--verify`) and `cleanupStrayEmulatorExports`, wired into `exportEmulatorState` and `cleanup()`.
  - Added `3` unit tests (`11` total) covering `resolveBoundedTimeoutMs`, `waitForWorkerReady` fail-fast/diagnostics, and `buildEmulatorSpawnConfig` / `cleanupStrayEmulatorExports`.
- **Verification:** `node --test tests/firebase/dev-local-auth.test.mjs` (`11/11 PASS`); `node tools/dev-local-auth.mjs --verify` (`DEV_LOCAL_AUTH_VERIFY: PASS`, `workerReadyMs`: `5249` initial / `5388` restart, `typeA: 188`, `typeB: 0`, `0` stray `firebase-export-*`, `0` listening ports on `9099,8080,8787,5174`); `npm run lint` (`0` errors, `114` warnings across `128` files); `node tools/agents/check-config.mjs` (`0` errors).

## Phase A (GitNexus Re-Index) + Phase B (New `oxlint` Debt Reduction) + Phase C (Gate G5 Scoped Cleanup) (2026-11-28)

- **Baseline HEAD:** `bf0e21eb4e0c141d56fa2a4103c81b3e23459be2` (`feature/database-activation`, `0` dirty entries).
- **Phase A (Re-Index Only):** **PASS** — `run.cjs analyze --index-only` indexed `305` files (`4,714` nodes, `14,028` edges, `168` clusters, `360` flows) at `bf0e21eb4e0c141d56fa2a4103c81b3e23459be2` (`0` untracked artifacts; final sync executed right after Ledger commit).
- **Phase B (`oxlint` New Warning Cleanup):** **PASS** (Iteration `1/3`, commit `b913135` / `b91313518b494e6c5bcd5b970d5dda459e28a96f`):
  - Diff against parent commits (`01e9e22` for `bbd435f`, `bbd435f` for `cb2ddca`) isolated **7** newly introduced warnings (`20` HEAD scoped vs `13` parent scoped; `0` new in Notes). Fixed all `7`: `src/components/pdf/PdfWorkspace.jsx` (`6` × `react(refs)` moved into `useLayoutEffect`), `src/components/pdf/PdfPageCanvas.jsx` (`1` × `react-hooks(exhaustive-deps)` captured `canvasEl = canvasRef.current` in setup). Intentionally skipped all `13` pre-existing scoped warnings (`set-state-in-effect`, `purity`, `only-export-components`, `preserve-manual-memoization`, `refs` in `Notes.jsx`).
  - `oxlint` delta: `121 -> 114` warnings (`0` errors; breakdown: `react(set-state-in-effect): 39`, `eslint(no-unused-vars): 25`, `react(only-export-components): 22`, `eslint(no-useless-escape): 16`, `react-hooks(exhaustive-deps): 7`, `react(purity): 2`, `eslint(no-control-regex): 1`, `react(preserve-manual-memoization): 1`, `react(refs): 1`).
  - Checkpoint 1: combined `node --test` (`28` files: `130/130 PASS`), `g3-e2e.mjs` (`G3_E2E: PASS` on retry 1, isolated ports `0` listening), `check-config.mjs` (`0` errors), `vite build` (`PASS` in `20.93s`), GitNexus `detect_changes(scope: "all")` (`2` changed symbols, `8` affected, `high`, `partial: false`, `truncated: false`).
- **Phase C (Gate G5 Tracked Audit & Scoped Cleanup):** **PASS** (Iteration `1/3`, commit `21fb59d` / `21fb59d105e800ae44eb559f033f6575debc99b7`):
  - Tracked `*.log` (`agy.log`, `firebase-debug.log`, `firestore-debug.log`): `0` tracked (`0` `git rm --cached`, already untracked/ignored).
  - Removed (`git rm --`): `1` file — `midterm_problems_dump.json` (`104,001 B`, SHA-256 `F142826409BF702A8C9013BB73CA72C30F177E5A136901024FFE22F238AFC42F`, `0` `git grep` hits; recovery: `git show b91313518b494e6c5bcd5b970d5dda459e28a96f:midterm_problems_dump.json`).
  - Held (`[KEEP / NEEDS OWNER DECISION]`, `103` files): `add-admin.mjs` (`A6` + contract ref), `test-auth.*`/`test-fs*` (`4` files, `env-guard.test.mjs`), `test_regex.js` (`PENDING_APPROVAL`, not in §4.1 bullet 2), `scratch/upload_quizzes_to_firestore.mjs` (`A6` + `env-guard.test.mjs` + inventory), `scratch/` offline core & data (`14` files with script/doc refs), and `82` remaining `scratch/*` files referenced by `docs/agents/reports/2026-11-09-inventory.json`.
  - Checkpoint 2: `dev-local-auth.test.mjs` (`8/8 PASS`), combined `node --test` (`130/130 PASS`), `test:offline` (`15/15 PASS`), `check-config.mjs` (`0` errors), `npm run lint` (`0` errors, `114` warnings), `vite build` (`PASS` in `12.41s`), GitNexus `detect_changes(scope: "all")` (`changed_files: 1`, `changed_count: 0`, `partial: false`, `truncated: false`).

## Scoped Cleanup, `.gitignore` Hardening & 6 Atomic Local Commits (2026-11-27)

- **Status:** **PASS** (Iteration `1/3`, Local-only — **NO `git push`**).
- **Approved Cleanup & `.gitignore`:**
  - Deleted strictly the 2 owner-approved files resolved under repo root: `tools/firebase/set-local-admin-claim.mjs` and `docs/agents/plans/2026-11-20-task1-authentication.md` (preserving `.local/seed-credentials.json`, `.local/dev-state/`, and tracked Gate G5 files in `scratch/`).
  - Updated `.gitignore` to add explicit `.local/`, `playwright-report/`, and `test-results/`, verified via `git check-ignore -v`.
- **Import-Order Adjustment:** Moved `src/components/AdminPanel.jsx` from Commit 2 (`24 -> 23` files) into Commit 3 (`21 -> 22` files) because it directly imports newly added `src/components/database/AdminPdfManager.jsx` (zero source code modified).
- **Atomic Code Commits (`feature/database-activation`, baseline `9d01f9c`):**
  - `0b32016` — `feat(env): update gitignore, fail-closed envGuard and staging config` (`10` files)
  - `dc10d33` — `fix(auth): harden sole-admin access policy, rules and worker API` (`23` files)
  - `01e9e22` — `feat(database): activate database lectures library, admin pdf lifecycle and local bootstrap` (`22` files)
  - `bbd435f` — `fix(pdf): align TextLayer, add delete/restore, fullscreen and responsive toolbar` (`12` files)
  - `cb2ddca` — `fix(notes): preserve focus/IME state and DIV line breaks during sync` (`6` files)
  - Commit 6 (`4` governance files: `AGENTS.md`, `AGENT-EXECUTION-CONTRACT.md`, `MASTER-EXECUTION-PLAN.md`, `phase-ledger.md`) committed cleanly right after `check-config.mjs`.
- **Post-Cleanup Verification (`PASS`; live Emulator/Playwright E2E `NOT RUN` — zero runtime code changed since prior verified run):**
  - `node --test tests/firebase/dev-local-auth.test.mjs`: `8/8 PASS` (`0` fail, `0` skipped)
  - Combined `node --test` (`28` files expanded): `130/130 PASS` (`0` fail, `0` skipped)
  - `npm run test:offline`: `15/15 PASS` (`0` fail, `0` skipped)
  - `npm run lint` (`oxlint`): `0` errors (`121` warnings across `128` files)
  - `VITE_APP_ENV=production npm run build`: `PASS` (`2416` modules, `5.65s`)
  - `node tools/agents/check-config.mjs`: `0` errors; dynamic source PDF SHA-256 check (`11/11`): `MISMATCHES=0`.

## Phase A (Contract Sync) + Phase B (Read-Only Git Working Tree Audit & Cleanup Plan) (2026-11-27)

- **Phase A Status:** **PASS** (Iteration `1/3`; Phase B blocked by Phase A: **No** — independent).
  - Synced `docs/agents/AGENT-EXECUTION-CONTRACT.md` for items `2.2.1`–`2.2.8` (`Missing`/`Ambiguous` clauses tightened/clarified without weakening safety boundaries, `A1`–`A7` taxonomy, or hardcoding environment constants/counts): Git read-only allowlist (`Section 7`), Deletion Safety Guard resolving under repo root + `git check-ignore` + protecting `.local/seed-credentials.json` (`Section 11 A5`), Managed Process Teardown reconciled dynamically against `firebase.json`/runtime configs (`Section 2`), fail-closed env guard + secret/raw-diff redaction (`Section 2`, `Section 11 A3`), Lean Skill Loading (`Section 8`), independent phases/Cut Line/Scoped Approval Gate/iteration cap (`Section 6`, `Section 10`), PowerShell glob/unique-count/repro/`NOT VERIFIED` rules (`Section 3`, `Section 5`), and dynamic source-corpus counting (`Section 2`).
  - Read-only contradiction check across `AGENTS.md`, `.agents/rules/`, and `docs/agents/MASTER-EXECUTION-PLAN.md` found zero direct safety conflicts (`MASTER-EXECUTION-PLAN.md` Session 1–5 historical scope remains superseded for newer bug-fix/maintenance tasks via task addendums).
  - Verified via `node tools/agents/check-config.mjs` (`0` errors).
- **Phase B Status:** **PASS** (Iteration `1/3`; strictly read-only — `0` files deleted, `0` Git writes).
  - Inventoried all `78` entries in `git status --porcelain -uall` (`43` `[ M]`, `35` `[??]`): `76` `[KEEP / COMMIT]` across 6 proposed atomic commit units, `0` `[ADD TO .gitignore]` inside `-uall` (proactive `.gitignore` gaps noted for `playwright-report/`, `test-results/`, explicit `.local/`), `1` `[DELETE CANDIDATE]` (`tools/firebase/set-local-admin-claim.mjs`, `0` static refs via `Select-String`, manual CLI/dynamic-ref caveat noted), and `1` `[NEEDS OWNER DECISION]` (`docs/agents/plans/2026-11-20-task1-authentication.md`). Pre-existing tracked Gate G5 candidates (`scratch/`, root scripts/dumps) remain tracked under Gate G5.
  - Hygiene & security scans: `0` CRITICAL secret findings (`5` checked literals confirmed as public Firebase Web client `apiKey`, dummy Turnstile test key, or local-only test passwords); `0` user-specific absolute paths in `src/` & `workers/`; `0` binaries `> 500 KB` in working tree; `package.json` `[ M]` (emulator-scoped dev scripts only), `package-lock.json` clean; `.local/` & `.local/dev-state/` verified ignored; `11` read-only source PDFs in `D:\FTU\3.1\DATABASE\Lectures` verified untouched (`11/11` SHA-256 unchanged).
  - Next gates required: `[G5 CLEANUP APPROVAL]` and `[GIT WRITE APPROVAL]`.

## Fix PDF `TextLayer` Alignment + `Delete Page` + Fullscreen Mode + Toolbar UX (2026-11-27)

- **Status:** **PASS** (Iteration `1/3`, Local-only).
- **Changes (within authorized scope):**
  - **P0 (`src/components/pdf/PdfPageCanvas.jsx`, `src/styles/pdf-workspace.css`):** Ported scoped `pdfjs-dist@6.5.438` `.textLayer` CSS rules onto `.zc-pdf-text-layer` (including `[data-main-rotation="90"|"180"|"270"]` and Emerald-Teal `::selection`), passed `--scale-factor`, `--user-unit`, `--total-scale-factor`, `--scale-round-x/y` CSS vars on `.zc-pdf-page-stage` and `.zc-pdf-text-layer`, omitted `.zc-pdf-text-layer` on blank pages, and cleared inline `width`/`height`/`data-main-rotation` before re-rendering.
  - **P1 (`src/components/pdf/PdfWorkspace.jsx`, `tests/pdf/phase3-workspace.test.mjs`):** Replaced `Hide Page`/`Hidden (N)` with `Add Page`, `Delete Page`, and conditional `Deleted (N)` (`N > 0` only, accessible `aria-haspopup="menu"`, `aria-expanded`, conditional `aria-controls`, `ArrowUp`/`ArrowDown`/`Home`/`End`/`Enter`/`Esc` focus management), unified session-only Undo/Redo stack (`{ annotations, pages, currentPage }`, including `Restore` actions), preserved `pageId` annotations across delete/restore (excluding hidden pages in `exportFlattenedPdf`), and extended `tests/pdf/phase3-workspace.test.mjs` (`pdfjs-dist` text extraction confirming hidden markers excluded).
  - **P2 (`src/components/pdf/PdfWorkspace.jsx`, `src/styles/pdf-workspace.css`):** Added Native `requestFullscreen()` + CSS fallback (`.is-fullscreen-fallback`, `position: fixed; inset: 0; width: 100dvw; height: 100dvh; z-index: 10050`) with `document.body.style.overflow` snapshot/restore, `fullscreenchange` sync, fit-scale recomputation, and single-dispatcher `Escape` precedence (`window` `handleKeyDown` using refs).
  - **P3 (`src/components/pdf/PdfToolbar.jsx`, `src/components/pdf/PdfAnnotationLayer.jsx`, `src/components/pdf/PdfWorkspace.jsx`, `src/styles/pdf-workspace.css`):** Reorganized two-row toolbar (`role="separator"`, clickable zoom `% -> 100%`, conditional inline color/pen-width controls, prominent primary `Export PDF`, top-level popover slot, and mobile `overflow-x: auto` with `Export PDF` in initial `390px` viewport).
- **Verification:**
  - Playwright E2E (`db-lecture-01`, `113%`/`100%`/`Rotate 90°`, `daylight`/`midnight`/`oceanic` × `1440x900`/`820x1180`/`390x844`): **PASS** (P0 `centerDeltaPx` improved from `-20.17px` / `-9.76px` pre-edit to `-1.27px` at `113%` p1, `-0.09px` at `113%` p2, `-0.31px` at `100%` p1, `-0.30px` at `100%` p2, `+1.80px` at `Rotate 90°` p2, `-1.20px` in fallback fullscreen p2; P1 reload + 46p export + keyboard restore + Gray 47p isolation PASS; P2 Native + Fallback Fullscreen + `Esc` 1/2/3 + `overflow='auto'` restore PASS; P3 `0` horizontal overflow, `0` clipped buttons, `9` PNG screenshots, `0` `pageErrors`, `Type B = 0`).
  - `tests/firebase/dev-local-auth.test.mjs`: **8/8 PASS**; `dev-local-auth.mjs --verify` (`8788/4175`): **PASS** (`0` port leaks); Combined `node --test`: **130/130 PASS**; `tests/pdf/g3-e2e.mjs`: **PASS**; `npm run test:offline`: **15/15 PASS**; `tests/firebase/*.test.mjs`: **22/22 PASS** (emulator state + `11/11` PDFs restored afterward); `node tools/agents/check-config.mjs`: **0 errors**; `npm run lint`: **0 errors** (`121` warnings); `VITE_APP_ENV=production npm run build`: **PASS**; `impeccable detect`: `0` primary / `37` advisory findings; GitNexus `detect_changes(scope: "all")`: `282` changed symbols, `105` affected processes, `43` files, `partial: false`, `truncated: false`; `11/11` source PDF SHA-256 unchanged.
- **Not Verified / Out of Scope:** Real OS browser fullscreen gestures & non-headless trackpad/touch; unrun themes `blush`, `carbon`, `amber`; cross-tab live merge sync (existing `BroadcastChannel` conflict banner only); `dev:local-auth` startup check not re-invoked directly (pre-existing stack on `9099, 8080, 8787, 5173` reused & restored).

## Fix `dev:local-auth` Auto-Bootstrap `409 Conflict` & Vite Startup Timeout (2026-11-27)

- **Status:** **PASS** (Iteration `1/3`, Local-only).
- **Root Causes Fixed:**
  1. `tools/import-local-database-lectures.mjs` queried raw Firestore Emulator REST (`database_lectures`), missed split-brain state where Wrangler `.local/dev-state/wrangler` persisted R2 objects (`pdfs/v1/database-lectures/...`) while `.local/dev-state/emulator` had `0` `database_lectures` docs, and retried deterministic `operationId` triggering `workers/images/src/pdfs.js` `If-None-Match: *` `409 Conflict`. Replaced existence lookup with authenticated `adminApi.listPdfMetadata()` (`GET /v1/pdfs?metadata=1`) and exported `reconcileSingleLecture` (handling split-brain `409` retry with fresh `operationId` when `getPdfMetadata` returns `404`, metadata publish repair, and missing-R2 `replacePdf`), keeping `workers/images/src/pdfs.js` unchanged.
  2. `tools/dev-local-auth.mjs` spawned `npx vite --host 127.0.0.1` via `shell: true` with hardcoded `35000ms` timeout and HTTP-only `5173` check. Switched to direct `node_modules/vite/bin/vite.js` spawn with `--host` (dual-stack `127.0.0.1` + `localhost`) `--mode local-emulator`, raised timeout to `90000ms` (`LOCAL_VITE_TIMEOUT_MS`), added fast-fail TCP `checkPortAvailable` / `assertPortAvailable` (`127.0.0.1` + `::1`), and exported Emulator state immediately after Stage 2B uploads/updates plus safe `shouldExportEmulators` shutdown sync.
- **Verification:** `dev-local-auth.test.mjs`: `8/8 PASS`; Warm Restart on `.local/dev-state`: `uploaded: 0, skipped: 11, failed: 0, verified: 11` (`0` 409s, `11/11` source PDFs including `9/9` original + `Lecture 10` & `Lecture 11`, Playwright `Blue` `11/11` + `Admin` `11/11` + `db-lecture-01` `<canvas>` Worker `200`, `localhost:5173` `200`, `pageErrors=0`, `workerHttpErrors=0`, `Type B=0`; `1` pre-existing unrelated `Notes` Firestore Emulator `409 ALREADY_EXISTS` log noted on warm run, `0` on second restart); Guarded Cold Start (only `.local/dev-state` removed, `.local/seed-credentials.json` preserved): `uploaded: 11, skipped: 0, failed: 0` -> Second Restart: `uploaded: 0, skipped: 11, failed: 0`; `dev-local-auth.mjs --verify`: `PASS`; `node --test` suites: `130/130 PASS`; `g3-e2e.mjs`: `PASS`; `test:offline`: `15/15 PASS`; `tools/firebase/run.mjs`: `22/22 PASS`; `check-config.mjs`: `0` errors; `oxlint`: `0` errors (`115` warnings); `VITE_APP_ENV=production npm run build`: `exit 0`; `9/9` original source PDF SHA-256 unchanged; all managed ports (`9099, 8080, 8787, 5173, 8788, 4175`) freed (`0` listening).

## Notes Editor (Phase A) + PDF Workspace Fixes (Phase B1) & New Tools (Phase B2) (2026-11-27)

- **Phase A (`PASS`, Iteration `1/3`):** Added `'DIV'` to `ALLOWED_TAGS` in `src/utils/notesStorage.js` so `contentEditable` line breaks (`<br>`, `<p>`, `<div>`) survive sanitization/autosave, and guarded `editor.innerHTML` hydration in `src/pages/Notes.jsx` against active focus (`document.activeElement === editor`) and IME composition (`onCompositionStart`/`onCompositionEnd`). TDD failing reproduction (`REPRO_EXIT: 1`, caret jumped `162/175`) -> passing (`tests/regression/notes-editor.test.mjs`: `1/1 PASS`; Playwright 7-line + IME + `Synced` + reload: `caretOffsetFromStart=208/208`, `lines=7/7`). Physical Telex/VNI keyboard IME remains `NOT VERIFIED` (manual check).
- **Phase B1 (`PASS`, Iteration `1/3`):** Fixed Eraser PDF-space hit-testing, 100% English PDF Workspace UI, sliding-window virtualization (`visible ± 2`, max `<= 7` live `<canvas>` elements, solid `#ffffff` fill, `data-render-state="rendered"`), HiDPI clamping (`DPR <= 2.5`, `area <= 8,000,000` px in `src/utils/pdf/pdfConfig.js`), `TextLayer` pointer pass-through in `Select` mode, removed Export/Import JSON UI from `PdfWorkspace.jsx` (retaining `pdfWorkspaceDb.js` helpers/legacy compatibility), and compact sticky-note pin (`28x28px`) + popover (`240px` width).
- **Phase B2 (`PASS`, Iteration `1/3`):** Bumped IndexedDB schema to v3 (`src/utils/pdf/pdfWorkspaceDb.js`, non-destructive `pageId`/`pages` migration), added Free-Text annotation tool (`type: 'text'`) with local `@fontsource/noto-sans` + `@pdf-lib/fontkit` flattening, and per-user `Add Blank Page` / `Hide Page` (last-page disabled guard `"Cannot hide the last remaining page"`) / `Hidden` restore popover (`src/components/pdf/PdfWorkspace.jsx`, `src/utils/pdf/pdfExport.js`). Verified on real `db-lecture-01` (47p) & `db-lecture-02` (65p) with `orig-10` annotation `pageId` stability after hiding `orig-5`, `47`-page flattened export, `Gray` user isolation (`47` pages untouched), `9/9` R2 + `9/9` source SHA-256 unchanged, and scoped `Impeccable` check (`daylight`, `midnight`, `oceanic` x `390x844`, `820x1180`, `0` overflow; `blush`, `carbon`, `amber` unrun).

## Phase A (`dev:local-auth` Persistence & 9-PDF Auto-Bootstrap) + Phase B (B2.1 & B2.2 Closure) (2026-11-26)

- **Phase A (`PASS`, Iteration `2/3`):** Consolidated Emulator (`--import` / `--export-on-exit` under `.local/dev-state/emulator`) and Wrangler R2 (`--persist-to` under `.local/dev-state/wrangler`) under git-ignored `.local/dev-state`, extended `assertLocalSeedSafe` + `assertVerifiedPersistPath` in `tools/dev-local-auth.mjs`, and exported `bootstrapLocalDatabaseLectures` + `waitForBootstrapDependencies` in `tools/import-local-database-lectures.mjs`. Verified Cold Start (`uploaded: 9, verified: 9`), Restart Persistence (`uploaded: 0, skipped: 9, verified: 9`, `4` unique Auth accounts), Missing Source fallback (`warningLogged: true`, `9/9` preserved), Readiness timeout (`300ms` expiry error), and clean-stop PID/port (`9099`/`8080`/`8787`/`5173`) teardown (`Emulator UI` disabled in `firebase.json`).
- **Phase B — B2.1 (`PASS`, Iteration `1/3`):** Enforced required `expectedUpdateTime` (strict RFC3339 UTC string, opaque comparison + Firestore `currentDocument.updateTime` precondition in `acquirePdfLock`) on `PUT /v1/pdfs/:lectureId` (`workers/images/src/pdfs.js`, `workers/images/src/metadata.js`, `workers/images/src/index.js`), added admin-only `GET /v1/pdfs?metadata=1` and `GET /v1/pdfs/:lectureId?metadata=1` (checked after `isSoleAdmin`), and aligned `src/utils/pdfService.js` + `src/components/database/AdminPdfManager.jsx`. Verified via unit/concurrency/lock tests (`tests/pdf/*.test.mjs`: `65/65 PASS`) and 2-context Admin Playwright E2E on `db-lecture-01` (`Context B`: `200`, `Context A` stale: `409` `STALE_UPDATE_TIME`, `Context B` data preserved, `db-lecture-01` restored, `9/9` R2 + `9/9` source SHA-256 unchanged, `0` page errors, `Type B = 0`). Known limitation: Firestore Emulator only; live Firestore pending Staging gate.
- **Phase B — B2.2 (`PASS`, Iteration `1/3`):** Verified existing `POST /v1/pdfs/:lectureId/reconcile` (`workers/images/src/pdfs.js:208-237`) deleted only scoped orphan `__b2-orphan-test/orphan-sample.pdf` and preserved `9/9` active `db-lecture-*` R2 SHA-256 hashes and `9/9` source PDFs in `D:\FTU\3.1\DATABASE\Lectures`.

## Active Gap Register (2026-11-26)

| ID | Scope | Status | Gate / Notes |
|---|---|---|---|
| **B1** | Artifact Audit & Gate-Bound Disposition (`verify-all-objectives-e2e.mjs`, `output.txt`, prior-run artifacts) | `PASS` (B1a/B1b session artifacts) / `BLOCKED` (pre-existing `scratch/` G5-pending) | `verify-all-objectives-e2e.mjs` & `output.txt` live outside repo; `scratch/verify_*.cjs` kept untouched pending G5 |
| **B2** | Real Imported PDF Text-Layer Search & Scoped Admin Lifecycle (`db-lecture-01`..`db-lecture-09`) + 2-context concurrency + Cold Restore | `PASS` | Restore Rehearsal `PASS` (`immutableMatch: true`); text-layer `9/9` (`db-lecture-05` `"Foreign"`, `db-lecture-01` `"trong"`); Cold Restore `9/9` R2 + `9/9` source SHA-256 `PASS` |
| **B3** | UI/UX Runtime Verification via Playwright (6 themes x 2 viewports `390x844`, `820x1180` x 4 modified views, ARIA + `getBoundingClientRect()`, `200%` zoom) | `PASS` | Fixed `.zc-notes-floating-trigger` mobile `42px->44px` (Iter 1); `12/12` matrix + `200%` zoom `0` overflow, `0` clipped menus, `0` unjustified findings |
| **B4** | Remaining Auth & Routing Browser E2E (Gray registration, runtime `bypassGrayCode`, Programming Lectures `Mid-term` + `Final-term` zero-regression) | `PASS` | `bypassGrayCode` grants Gray only, never overrides Red; `15` Jupyter labs + `Topic 1` Mid-term verified; `0` leftover B4 accounts after restore |
| **B5** | Data Honesty Classification (`Database Cheatsheet`, `Database Tests`, `Database Learning`) | `CONTENT PENDING` | Separated from unprovided domain datasets |

## Local Remediation — Auth Access, Database Completion & Term-Independent Lectures (PASS, 2026-11-26)

Status: **PASS** (Local & Isolated Emulator/Worker/Browser E2E PASS; Staging/Production live runtime & real Turnstile CDN remain `NOT VERIFIED`; zero commits, pushes, deploys, or G5 cleanup).

Root Causes Fixed:
- **Auth technical failures misclassified as Red Code:** `src/context/AuthContext.jsx` caught Firestore read errors in `syncUserState` and `checkEmailStatus` as `role: 'Unauthorized', colorCode: 'Red'` (and `src/components/GlobalHeader.jsx` defaulted falsy `colorCode` to `'Red'`). Updated `AuthContext.jsx` to emit `role: 'Unavailable', colorCode: null, authorizationStatus: 'AUTHORIZATION_UNAVAILABLE'` (and `Unverified` / `VERIFICATION_UNAVAILABLE` on pre-auth fallback errors), updated `GlobalHeader.jsx` to display `Status: Unavailable`, updated `src/components/ProtectedRoute.jsx` to fail-closed on missing/unavailable access, updated `src/pages/Unauthorized.jsx` to distinguish `Status: Unavailable` (with `Retry Verification`) from `Status: Red Code` and `Status: Invalid Grant`, and aligned `firestore.rules` `member()` bypass field from `bypassBlueCode` to `bypassGrayCode`.
- **Database Scaffold & Term-coupled Lectures:** `src/utils/termRouting.js` marked Database as `SCAFFOLD` and placed `lectures` under `database:mid:lectures` and `database:final:lectures`; `src/pages/Dashboard.jsx` passed `term={currentTerm === 'final' ? 'final-term' : 'mid-term'}` to `<DatabaseLecturesView />` and keyed the workspace by `currentTerm`, hiding/remounting the 9 real lectures (`mid-term` metadata) whenever `final-term` was selected. Added shared `database:lectures` destination (`/?course=database&tool=lectures`), removed `term` filtering from `Dashboard.jsx` / `DatabaseLecturesView.jsx` (`term = null`) and `GlobalHeader.jsx` (`handleTermSwitch` preserves `Database -> Lectures` and open PDF), defaulted Home → Database entry to `lectures`, indexed `Database / Lectures` once in `src/context/TermContext.jsx`, and replaced `.gitkeep` scaffold text in `Dashboard.jsx` with honest unavailable-content copy for Cheatsheet/Tests/Learning (keeping `Tests` and `Learning` Term-dependent).

Verification (after edits):
- Unit/integration/PDF/auth/env-guard suites: **126/126 PASS** (`0` fail, `0` skipped); `npm run test:offline`: **15/15 PASS**; `node tools/firebase/run.mjs`: **20/20 PASS**.
- `node tools/dev-local-auth.mjs --verify`: **PASS** (`Type B = 0`); `node tests/firebase/sole-admin-e2e.mjs`: **PASS** (`Type B = 0`); `node tests/pdf/g3-e2e.mjs`: **PASS** (`Type B = 0`).
- Full objectives Playwright E2E (`verify-all-objectives-e2e.mjs` with all 9 real PDFs from `D:\FTU\3.1\DATABASE\Lectures`): **PASS** (Sole Admin `Green`, `blue1@ftu.edu.vn` `Blue`, `blue.emailonly@ftu.edu.vn` `Blue`, `gray@gmail.com` `Gray`, `red@gmail.com` & unlisted `Red`, Anonymous redirect, Firestore outage → `Status: Unavailable` + Retry recovery, Scenarios A & B Term-independent Lectures, real PDF Workspace annotation + reload persistence + User A/B isolation + flattened export `1,172,736 B`, source PDFs `9/9` untouched, `0` page errors, `Type B = 0`).
- `npm run lint`: **0 errors** (`114` warnings); `VITE_APP_ENV=production npm run build`: **PASS**; `node tools/agents/check-config.mjs`: **0 errors**; `impeccable detect`: `0` primary findings.

## Gate G5 — Pre-Cleanup Audit & Owner Approval Plan (Review PASS / Execution NOT STARTED, 2026-11-24)

Status: **G5 Pre-cleanup Review: PASS** | **G5 Cleanup Execution: NOT STARTED** | **Owner Approval: PENDING** (zero files deleted, moved, merged, or refactored; all `59` working-tree lines preserved).

Audit Summary (Reused G4 Inventory + Targeted Verification):
- **Branch / HEAD:** `feature/database-activation` @ `9d01f9c56714ceca55da6e2838691f5d15fb0a33`.
- **GitNexus Evidence (Indexed Commit vs Dirty Tree):** `zero_coder` graph was indexed `2026-11-20T09:30:23.964Z` at commit `9d01f9c5` (`295` files, `4108` nodes, `11767` edges, `290` processes) and does NOT include post-`9d01f9c5` dirty/untracked G0–G4 working-tree files (`NOT VERIFIED` by graph alone; paired with `git grep`/source scan). Targeted graph checks: `scratch/dashboard_old.jsx:Dashboard` (`impactedCount: 0, risk: UNKNOWN`), `scratch/clean_problems.js:problems` (`impactedCount: 0, risk: UNKNOWN`), `add-admin.mjs` (`incoming: {}`, `outgoing: src/utils/accessPolicy.js`). Untracked logs/dumps/non-JS artifacts are `NOT VERIFIED` in GitNexus and verified `0` runtime/test references via source scan.
- **Protected `test:offline` Chain:** `package.json:13` (`npm run test:offline`) executes `scratch/run_offline_tests.cjs` -> preloads `scratch/offline_guard.cjs` -> runs `scratch/test_latexHelper.cjs`, `scratch/test_render.cjs`, `scratch/test_unified.cjs`, `scratch/test_markdown_offline.cjs` (`6` files = `KEEP`).
- **Protected `env-guard` Allowlist:** `tests/regression/env-guard.test.mjs:443-447` lists `scratch/upload_quizzes_to_firestore.mjs`, `test-auth.js`, `test-auth.mjs`, `test-fs.mjs`, `test-fs-write.mjs`.
- **Lint Accounting (`oxlint --format json`, `0` errors):** Total **`114`** warnings = **Behavioral: `73`** (`39` `react(set-state-in-effect)`, `22` `react(only-export-components)`, `7` `react-hooks(exhaustive-deps)`, `2` `react(purity)`, `1` `eslint(no-control-regex)`, `1` `react(preserve-manual-memoization)`, `1` `react(refs)`) + **Low-risk: `41`** (`25` `eslint(no-unused-vars)`, `16` `eslint(no-useless-escape)`).
- **Standardized Classification (`107` inventoried files; `Owner Decision` tracked separately):**
  - `KEEP`: `8` files (`6` `scratch/` `test:offline` core [`Owner Decision: APPROVED_DEFAULT`], plus `add-admin.mjs` and `scratch/upload_quizzes_to_firestore.mjs` [`Owner Decision: PENDING_APPROVAL`, excluded from all deletion batches]), plus `4` Vite `INEFFECTIVE_DYNAMIC_IMPORT` sites and `73` behavioral lint warnings.
  - `DELETE` (`Owner Decision: PENDING_APPROVAL`): `99` files split into functional sub-batches (`Batch 1`: `5` root logs/dumps/regex; `Batch 2`: `4` root Firebase scripts + allowlist cleanup; `Batch 3A`: `scratch/dashboard_old.jsx` [`1`]; `Batch 3B`: scratch quiz/problem migration & audit scripts [`35`]; `Batch 3C`: scratch mock/hint update & cache scan scripts [`14`]; `Batch 3D`: scratch AI/KaTeX/CSS/UI/Python one-off test scripts [`31`]; `Batch 3E`: scratch static `.txt`/`.json`/`.png` artifacts [`9`]).
  - `REFACTOR` (`Owner Decision: PENDING_APPROVAL`, optional `Batch 4`): `41` low-risk lint warnings (`25` `no-unused-vars`, `16` `no-useless-escape`).
- **Batch-Scoped Rollback Policy:** Before executing any approved batch, capture exact per-batch file snapshots and `git diff` for only that batch's file list; never run broad `git checkout -- scratch/` or `git checkout -- src/` that could overwrite the `59` existing working-tree entries.

## Gate G4 — Scope Reconciliation & Read-Only Inventory (2026-11-24)

Status: **PASS (Preflight & Inventory Only — No Cleanup Execution)**; repository-wide cleanup/reorganization is strictly held for **G5** per owner decision.

Scope Reconciliation:
- `MASTER-EXECUTION-PLAN.md` Session 4 defines `Project cleanup and reorganization`, whereas the active Gate sequence (`G0 -> G1 [Phase 0C] -> G2 [Task 1] -> G3 [Task 2] -> G4 -> G5 -> G6`) places **G4** before **G5**. Per the authoritative owner decision, **repository-wide cleanup/reorganization is executed only in G5**; pre-G5 gates may only clean temporary artifacts created by the session itself.
- **G4 Scope:** Read-only discovery, inventory, GitNexus impact reference preservation, and preparation/planning only. Zero deletions, moves, `scratch/` cleanup, root script/log removal, or lint/dynamic-import refactors were executed in G4.

Preserved Read-Only Inventory (deferred to G5):
- `scratch/` (`97` files, including `scratch/run_offline_tests.cjs` referenced by `package.json:13`, `scratch/upload_quizzes_to_firestore.mjs` in `tests/regression/env-guard.test.mjs:443`, and `scratch/dashboard_old.jsx`).
- Root ad-hoc scripts/dumps/logs (`add-admin.mjs`, `test-auth.js`, `test-auth.mjs`, `test-fs-write.mjs`, `test-fs.mjs`, `test_regex.js`, `midterm_problems_dump.json`, `agy.log`, `firebase-debug.log`, `firestore-debug.log`).
- `npm run lint` (`114` warnings, `0` errors), Vite `build` (`4` `INEFFECTIVE_DYNAMIC_IMPORT` warnings), and GitNexus `detect_changes(scope: "all")` baseline (`26` changed files, `40` affected, `risk_level: critical` driven by G0–G3 working tree).

## Gate G3 — Task 2: Database PDF Editor + PDF Workspace (Acceptance Verified PASS, 2026-11-24)

Status: **PASS** (Local & Isolated Emulator/Worker Browser E2E PASS + Independent G3 Acceptance Verification PASS; live Staging/Production deployment & `20 MiB` Cloudflare Worker isolate memory benchmark remain `NOT VERIFIED`).

Audit Findings & Fixes Implemented:
- **Admin lifecycle & metadata transition (`PUT /v1/pdfs/:lectureId` JSON):** Extracted `validatePdfMetadataFields` in `workers/images/src/pdfs.js`, added transactional `commitPdfMetadata` in `workers/images/src/metadata.js`, and added `updatePdfMetadata` in `src/utils/pdfService.js` so `draft <-> published <-> archived` and metadata edits never re-upload binary bytes or increment binary `version`.
- **Orphan R2 reconciliation (`POST /v1/pdfs/:lectureId/reconcile`):** Added Sole Admin reconciliation endpoint in `workers/images/src/pdfs.js` (never deleting active `locked.r2Key`, while scrubbing `locked.r2Key` from `orphanR2Keys` if ever self-referenced), lock-aware `clearPdfOrphans(..., { releaseLockToken })` in `workers/images/src/metadata.js`, and `reconcilePdf` in `src/utils/pdfService.js`.
- **Download integrity & version header:** Added `X-PDF-Version` in `workers/images/src/pdfs.js` and `Access-Control-Expose-Headers` in `workers/images/src/index.js`; `pdfService.downloadPdf` always computes actual SHA-256 over downloaded bytes and exposes `reportedVersion`, and `DatabaseLecturesView.jsx` rejects both `sha256` and `reportedVersion` mismatches against Firestore metadata.
- **Scoped UI / Impeccable audit & fixes:** Added Publish/Unpublish, Archive, inline Edit metadata, Reconcile Orphans buttons, accessible `aria-label` attributes, and theme tokens in `src/components/database/AdminPdfManager.jsx`; added `touch-action: none` (`.zc-pdf-ann-layer.interactive-draw`) plus `onLostPointerCapture`/`onBlur` cleanup in `src/components/pdf/PdfAnnotationLayer.jsx` and `src/styles/pdf-workspace.css`. Untouched `firestore.rules`, Programming Lectures, Notes, and Pyodide flows.

Verification (Local / Isolated Emulator & Worker):
- Extracted shared `createPdfWorkerFixture` from `tests/pdf/worker-pdfs.test.mjs` into `tests/pdf/pdf-worker-fixture.mjs` and updated `tests/pdf/worker-compensation.test.mjs` and `tests/pdf/g3-admin-lifecycle.test.mjs` imports to eliminate duplicate top-level test execution.
- `node --test tests/pdf/*.test.mjs`: **63 unique / 63 executed PASS** (`0` fail, `0` skipped, `0` duplicates).
- `node --test tests/regression/env-guard.test.mjs tests/images/*.test.mjs tests/pdf/*.test.mjs tests/migration/*.test.mjs tests/regression/phase5-regression.test.mjs tests/integration/phase3-app.test.mjs`: **122 unique / 122 executed PASS** (`0` fail, `0` skipped, `0` duplicates).
- `npm run test:offline`: **15 unique / 15 executed PASS** (`0` fail, `0` skipped, `0` duplicates).
- `node tests/pdf/g3-e2e.mjs` (isolated Auth `19099`, Firestore `18080`, Worker bridge `18787`, Vite `4177` -> freed): **PASS** (`TC-09` & `TC-10` rules verified; Admin + User + Workspace + 6 themes + `390x844` mobile + Programming intact; `Type A=1821`, **`Type B=0`**, `Type C=2`).
- `impeccable detect --json` on modified UI targets: exit `0` (`0` primary findings).
- `npm run lint`: **0 errors**, `114` warnings (`126` files); `VITE_APP_ENV=production npm run build`: **PASS** (`5.34s`); `node tools/agents/check-config.mjs`: **0 errors** (`37` markdown files, `107` links, `12` skills).
- **GitNexus Risk Provenance:** `detect_changes(scope: "all")` `critical` (`26` files, `40` affected) reflects `21` pre-existing G0–G2 dirty files (`34` flows); G3 touches `6` tracked + `2` untracked source files (`6` scoped flows) with backwards-compatible props/exports verified by direct caller search.

## Gate G2 — Task 1: Authentication / Access Code & Sole Admin Audit (Finalized PASS, 2026-11-24)

Status: **PASS** (Local & Isolated Emulator verification PASS; explicit `NOT VERIFIED` boundaries preserved below).

Scope & Root Causes Fixed:
- Resolved the 5 pre-existing Task 1 failures carried at the end of G1 (`115/120` end-of-G1 → `122/122 PASS` after G2 across `tests/images/*.test.mjs`, `tests/integration/phase3-app.test.mjs`, `tests/migration/phase4-migration.test.mjs`, `tests/regression/*.test.mjs`, and `tests/pdf/*.test.mjs`): `git diff` provenance confirmed `src/utils/accessPolicy.js` had been hardened prior to G0 (`INVALID_GRANT` for rogue `admin: true` or non-admin `Green`, explicit `adminClaimVerified`/`authorizationStatus` on Sole Admin, canonical `bypassGrayCode`); updated `phase3-app.test.mjs:104,:183`, `phase2-auth-hardening.test.mjs:15,:34`, and `phase8-access-migration-audit.test.mjs:21,:54` to match these stricter fail-closed assertions.
- Replicated Worker HTTP `400` in browser and Worker traces (`bad..email@example.com`, malformed JSON, non-JSON `Content-Type`) and verified distinct `400`/`403`/`404`/`409`/`503` UI classification (`Access Code: Unverified`, never fake grants or `Red`).
- Added deterministic offline local Turnstile stub across `src/pages/Auth.jsx` (`envConfig.useEmulator`), `workers/images/src/index.js`, `workers/images/wrangler.local.jsonc`, and `vite.config.js` (`TURNSTILE_SITEVERIFY_URL=local-stub`) covering success (`200`), rejection (`403`), replay (`403`), and timeout/unavailable (`503`) with `0` requests to `challenges.cloudflare.com`.
- Strengthened stale-session guards in `src/context/AuthContext.jsx` (`syncSeqRef.current += 1` in `login`, `register`, and `logout`) and `src/pages/Auth.jsx` (`if (reqSeq !== lookupSeqRef.current) return;` before resetting `turnstileToken`).
- Sole Admin / Access Audit (Local): compared immutable historical Production backup (`prod-auth-access-remediation-backup.json`: `17` Auth accounts, `1` Sole Admin `y2um...j4i2`, `9` post-remediation `user_access` [`6` Blue, `3` Gray], `7` deleted unsubstantiated) against Local Emulator (`demo-zerocoder-r2`) dry-run (`planUserAccessRepair`: `totalAccounts: 11`, `plannedWrites: 2` `CONFIRMED_BLUE` `create_user_access`, `0` writes executed); live Production/Staging reconciliation remains `chưa đối chiếu được`.
- Sole Admin Isolated Browser E2E & UI Clarity Fix (`tests/firebase/sole-admin-e2e.mjs`, `src/components/GlobalHeader.jsx:925`): discovered `.zc-command-header .header-btn-label` has `display: none` in CSS so `"Admin Claim Missing"` was hidden visually while header only showed `Code: Green`; updated `statusLabel` to `Code: Green (Admin Unverified)` when `authorizationStatus === 'ADMIN_CLAIM_MISSING'`. Verified both branches in Chrome against isolated Emulators (`19099`/`18080`, Vite `4176`) without altering shared Emulator state (`9099`/`8080`):
  - **Missing `admin: true` claim:** JWT `admin !== true`, `authorizationStatus === 'ADMIN_CLAIM_MISSING'`, `role === 'User'`, header displays `Code: Green (Admin Unverified)` (`textContent` includes `Admin Claim Missing`), `0` Admin buttons, `0` Admin dialogs.
  - **Valid `admin: true` claim:** JWT `sub === SOLE_ADMIN_UID` & `admin === true`, `authorizationStatus === 'AUTHORIZED'`, `role === 'Admin'`, header displays `Code: Green` (no unverified warning), `Admin Dashboard` button (`count === 1`) opens `AdminPanel` dialog (`0` page errors), persists across `page.reload()`, signs out cleanly.

Verification (Local / Offline):
- `node --test tests/images/*.test.mjs tests/integration/phase3-app.test.mjs tests/migration/phase4-migration.test.mjs tests/regression/*.test.mjs tests/pdf/*.test.mjs`: **122/122 PASS**.
- `node tests/regression/env-guard.test.mjs`: **20/20 PASS**; `npm run test:offline`: **15/15 PASS**; `node --test --test-concurrency=1 tests/firebase/*.test.mjs`: **14/14 PASS**.
- `node tests/firebase/localhost-auth-e2e.mjs`: **PASS**; `LOCAL_WORKER_PORT=8788 LOCAL_VITE_PORT=4175 node tools/dev-local-auth.mjs --verify`: **PASS** (`Type A=182, Type B=0, Type C=2`); `node tests/firebase/sole-admin-e2e.mjs`: **PASS** (`Type A=407, Type B=0, Type C=2`, isolated ports `4176`/`18080`/`19099` freed).
- `npm run lint`: **0 errors**, `114 warnings` (`123` files, matches baseline); `VITE_APP_ENV=production npm run build`: **PASS** (`18.68s`); `node tools/agents/check-config.mjs`: **0 errors**.

Explicit `NOT VERIFIED` Limits (not promoted to PASS):
- Historical pre-Session-1 HTTP 400 incident root cause (`NOT VERIFIED` — original request/response logs unavailable).
- Real Cloudflare Turnstile CDN (`challenges.cloudflare.com`) integration (`NOT VERIFIED` — forbidden in Local/Offline mode).
- Live Staging and Production runtime / Sole Admin state (`NOT VERIFIED` — Local-only boundary).

## Gate G1 — Phase 0C: Environment Guard (2026-11-23)

Status: **PASS** (Local-only Environment Guard hardened and verified; 5 pre-existing Task 1 `resolveAccess` test mismatches in `phase3-app.test.mjs`, `phase2-auth-hardening.test.mjs`, and `phase8-access-migration-audit.test.mjs` carried forward to Gate G2 with 0 G1 regressions).

Scope: Added `### Phase 0C — Environment Guard (Gate G1)` to `MASTER-EXECUTION-PLAN.md`, hardened `src/config/envGuard.js`, `src/config/firebase.js`, `src/components/EnvironmentBanner.jsx` (Vanilla CSS + ARIA), `src/utils/imageService.js`, `src/utils/pdfService.js`, `src/context/AuthContext.jsx`, `vite.config.js`, `package.json`, `.env.staging.local.example`, `tools/dev-local-auth.mjs`, `tests/firebase/localhost-auth-e2e.mjs`, `tests/regression/env-guard.test.mjs`, and `tests/regression/auth-flow-red-green.test.mjs`.

Verification (Local / Offline):
- `node tests/regression/env-guard.test.mjs`: **20/20 PASS** (includes missing/invalid `VITE_APP_ENV`, anti-bypass URLs/hostnames/ports/IPv6/case/trailing dots, `production + DEV=true`, `assertValidBuildEnv`, init-order `getApps().length === 0`, repo-wide static check).
- Mutation check on `isLoopbackHostname`: **MUTANT_EXIT=1 → RESTORE_EXIT=0** (`20/20 PASS`).
- `npm run test:offline`: **15/15 PASS**.
- G1 regression/unit/worker suites (`auth-flow-red-green`, `auth-bypass-graycode`, `phase5-regression`, `tests/images/*.test.mjs`, `tests/migration/phase4-migration.test.mjs`, `tests/pdf/worker-*.test.mjs`): **PASS** (0 failures after updating coupled `VITE_LOCAL_PREAUTH_URL` static check).
- `node --test --test-concurrency=1 tests/firebase/*.test.mjs`: **14/14 PASS** against running Local Emulators (`127.0.0.1:8080`, `9099`).
- Build gate: `npm run build` fails cleanly when `VITE_APP_ENV` unset (`exit 1`) and when `VITE_USE_FIREBASE_EMULATOR=false` is defined (`exit 1`); **PASS** (`exit 0`) with `VITE_APP_ENV=production` and emulator var unset.
- `npm run lint`: **0 errors**, `114 warnings` (matches baseline `114`).
- `node tools/agents/check-config.mjs`: **0 errors**; `git check-ignore -v .env.staging.local`: `.gitignore:13:*.local`.
- Playwright Local E2E (`http://127.0.0.1:5175/auth`, `--mode local-emulator`): **PASS** (`PW_EXIT=0`, Type A = `116`, Type B = `0`, Type C = `2` static assets explicitly aborted, `PAGE_ERRORS: []`, ports `5173`/`5175` FREE).

## Gate G0 — Continuation Session Init & Phase 0B Gate Verification (2026-11-23)

Status: **PASS** (Phase 0B structural configuration check PASS with `0 errors`; historical Phase 0B host interactive smoke tests remain BLOCKED per checkpoint `763f0c1`).

Baseline & environment verified before G1 edits:
- **Branch / HEAD:** `feature/database-activation` @ `9d01f9c56714ceca55da6e2838691f5d15fb0a33` (`21` dirty tracked files, `27` untracked files preserved untouched; snapshot saved outside repo).
- **Phase 0B verifier:** `node tools/agents/check-config.mjs` → `37` Markdown files, `107` local links, `12` skill entries, `0 errors`.
- **Ports:** `5173` FREE; `5174`, `8080`, `8787`, `9099` occupied by pre-running `npm run dev:local-auth` (`demo-zerocoder-r2`).
- **GitNexus:** `zero_coder` bound to `D:\PROJECT\ZEROCODER` (`lastCommit: 9d01f9c`, 0 commits behind HEAD); `detect_changes(scope: "all")`: `21` files, `181` symbols, `27` processes, `risk_level: "critical"`, no `partial`/`truncated`.
- **Baseline Lint:** `npm run lint` → `0 errors`, `114 warnings` (`122` files).

## Task 1 — Authentication / Access Code HTTP 400 Final Acceptance Audit (2026-11-23)

Status: **PASS WITH LIMITATION (Local verification PASS; original pre-Session-1 HTTP 400 request evidence not recoverable)**.

Scope: Local-only final acceptance audit of Task 1 (`src/context/AuthContext.jsx`, `src/pages/Auth.jsx`, `workers/images/src/index.js`, `tools/dev-local-auth.mjs`, `tests/regression/auth-flow-red-green.test.mjs`, `tests/images/worker.test.mjs`, `tests/firebase/localhost-auth-e2e.mjs`). No Staging/Production writes, no commits, no Task 2 edits, and no repository cleanup.

Audit findings:
- **Request contract & HTTP 200 browser flow:** Verified `Auth.jsx` → `AuthContext.checkEmailStatus()` sends `POST` with `Content-Type: application/json` and `{ email, projectId, turnstileToken? }` to `/v1/auth/email-status` (`http://127.0.0.1:8787/v1/auth/email-status` in `dev-local-auth.mjs --verify` and `/v1/auth/email-status` via Vite middleware in `localhost-auth-e2e.mjs`). Valid requests with `projectId: "demo-zerocoder-r2"` and Turnstile token returned HTTP `200` in real Chromium browser flows for `Green`, `Blue`, `Gray`, and `Red`.
- **Fail-closed 400/403/503 handling:** Confirmed `AuthContext.jsx` classifies `400` (`INVALID_REQUEST`), `403` (`SECURITY_REJECTED`), `404` (`ENDPOINT_NOT_FOUND`), `409` (`CONFIGURATION_MISMATCH`), and `503`/network/timeout (`VERIFICATION_UNAVAILABLE`) with `colorCode: null`, `accessVerified: false`, `registrationEligible: false`, and `preAuthLookupRestricted: true` (never creating fake grants or converting technical errors into `Red`).
- **Original HTTP 400 evidence limitation:** Search across `docs/agents/` and `D:\PROJECT\ZEROCODER-RESEARCH` found no preserved raw request/response log from the user's original pre-Session-1 HTTP 400 incident. Current Worker validation (`workers/images/src/index.js`) returns HTTP `400` only for non-JSON `Content-Type`, malformed JSON body, or invalid email syntax/characters, and returns HTTP `200` for valid Local frontend payloads.
- **Verification (Local):**
  - `node --test tests/regression/auth-flow-red-green.test.mjs tests/regression/auth-bypass-graycode.test.mjs tests/regression/phase5-regression.test.mjs tests/images/worker.test.mjs`: **20/20 PASS**
  - `npm run test:offline`: **15/15 PASS**
  - `node tools/firebase/run.mjs`: **14/14 PASS** (Local Emulators)
  - `node tests/firebase/localhost-auth-e2e.mjs` (under `firebase emulators:exec`): **PASS**
  - `node tools/dev-local-auth.mjs --verify` (fixed `firebase.js`/`wrangler.js` resolution + `--ip 127.0.0.1` + added real Worker 400/403 & Sole Admin sign-in checks): **PASS** (`DEV_LOCAL_AUTH_VERIFY: PASS`, `preAuthRequestCount: 6`)
  - `npm run lint`: **0 errors** (`113` warnings); `npm run build`: **PASS** (`35.87s`); `node tools/agents/check-config.mjs`: **0 errors**

Remaining work: Owner decision to commit Task 1 or proceed to Task 2 (Database PDF Editor); Staging/Production live verification remains out of scope for Local-only Task 1.

## Session 1 / Phase 0 — Initial audit and canonical execution contract (2026-11-20)

Status: **IN PROGRESS — governance deliverables created; no product implementation**.

Scope: initial discovery, preservation audit, canonical Agent Contract, master plan,
and mandatory entrypoint reference. Task 1 Authentication and Task 2 PDF Editor
activation are explicitly deferred to later sessions. The user's five-session order
supersedes conflicting older task sequencing; the repository's Phase 0B cleanup gate
remains required before Task 1.

Evidence recorded before edits:

- Branch/HEAD: `feature/database-activation` at `9d01f9c`.
- Working tree: 18 modified/untracked application, Worker, rules, config, and test
  areas; all pre-existing changes are preserved.
- Research inputs inventoried under `D:\PROJECT\ZEROCODER-RESEARCH`, including
  `DATABASE-ACTIVATION-CONTRACT-v4.0.md`, the v4.0 audit/architecture/plan/progress
  set, and the historical v3.5 PDF contract.
- GitNexus bound repository: `zero_coder` at `D:\PROJECT\ZEROCODER`; index was
  reported 26 commits behind HEAD. `detect-changes --scope all` reported 18 files,
  43 symbols, 22 affected processes, and Critical risk. Results remain incomplete
  until freshness is established and UNKNOWN findings are source-confirmed.
- Source audit confirmed the current pre-auth chain and existing PDF/database
  foundation code, but no HTTP 400 root cause or full functional E2E PASS was
  claimed from source presence alone.

Deliverables created in this Session 1:

- [AGENT-EXECUTION-CONTRACT.md](AGENT-EXECUTION-CONTRACT.md) — canonical governance
  contract with protocol, prompts, skills policy, reporting, and safety rules.
- [MASTER-EXECUTION-PLAN.md](MASTER-EXECUTION-PLAN.md) — sequential Session 1–5
  scope, gates, acceptance criteria, blockers, and owner approvals.
- [AGENTS.md](../../AGENTS.md) — mandatory contract reference added to the entrypoint.

Verification: documentation-only change; product tests/build were not run because
Session 1 does not change product code. `node tools/agents/check-config.mjs` and
final Git diff/status review remain required before reporting Session 1 complete.

## Current instructions

- Entry point: [AGENTS.md](../../AGENTS.md).
- Execution contract: [phase-execution.md](../../.agents/rules/phase-execution.md).
- Architecture: Firebase Authentication, Spark and Firestore for structured data;
  Cloudflare R2 for persistent user images. No Firebase Cloud Storage, Blaze, or
  additional databases. Original image bytes and existing user data must survive.
- Phase 1–6 definitions: the [definitive implementation plan](plans/2026-11-09-firebase-r2-implementation.md),
  supplied by the user after Phase 0B. The former Firebase Storage proposal is superseded.

## Phase 0 — Agent rules and skills synchronization

Status: **PASS for repository configuration**, with downstream plan input pending.

Baseline: `430e960` with a clean worktree. This checkout does not contain the
previous conversation's Firebase implementation commits or saved plan. Do not
claim those changes are present or reapply the superseded Storage architecture.

Scope: repository agent configuration and this ledger only. No application code,
Firebase/R2 data, service resources, billing, or deployment changes.

| Acceptance criterion | Result |
|---|---|
| Concise authoritative project entry point | AGENTS entry point; CLAUDE compatibility pointer |
| Exact sequential phase rule persists | One active phase, explicit criteria, local work/tests/review, phase-only commit, complete report before next phase |
| No false completion/production claims | PASS requires verified criteria; external operations BLOCKED; local/mock/Emulator evidence labelled |
| Task-specific skill routing | Version-controlled index selects GitNexus, Superpowers, Impeccable and Ponytail workflows |
| Preserve customizations and directory layout | Existing custom rules body preserved; six identical Claude skill bodies replaced with redirects; paths/frontmatter retained |
| Installed references and commands | 31 relative links validated across 18 configuration files; 12 referenced global skills found; six canonical redirects validated; existing CLI help and index-only flag verified |
| No routine instruction reload/install | Reuse loaded instructions; external guidance read only for missing/changed/conflicting requirements; no global install or repository copy |

Conflicts resolved explicitly:

- Latest Spark/Firestore/R2 requirement supersedes the former Firebase Storage/
  Blaze design. This phase records the constraint; implementation is not claimed.
- User's direct-execution and sequential phase requirements take precedence over
  generic design-approval, worktree and parallel-execution suggestions.
- Preserve incumbent six-theme UI conventions over generic redesign suggestions.
- GitNexus index-only mode prevents generated entry points/skill copies from
  overwriting this configuration. MCP remains preferred to the installed CLI.

Verification: local reference/preservation assertions passed. GitNexus
`detect_changes(scope: all)` completed with no partial/truncated flag; no indexed
code symbols changed. Configuration Markdown is not fully represented by the
graph, so source diff and link checks supplied the relevant evidence. Whitespace
and staged scope must pass before checkpoint. No application build, Emulator run
or production verification is claimed for this documentation-only phase.

Checkpoint: the commit containing this report. Retrieve with
`git log --follow --format=%h -- docs/agents/phase-ledger.md`.

Historical Phase 0 checkpoint: `f7d05c8`. Phase 0B relocates this ledger;
the command above follows the rename rather than identifying Phase 0 alone.

Remaining work: obtain the actual Phase 1–6 plan, define Phase 1 acceptance criteria,
and implement only Phase 1 after delivering the Phase 0 report. The specific plan
question has been asked; missing phase definitions block dependent implementation.

## Phase 0B — Configuration consolidation

Status: local cleanup VERIFIED; interactive Claude/Antigravity host smoke tests
BLOCKED. No overall PASS or production verification is claimed.

Scope: agent/tool configuration, documentation organization, ignored local state
and a configuration verifier. No application-source or database implementation.

Acceptance: one authoritative entry point, tool-required discovery paths preserved,
working local references and rule/skill metadata, root design context preserved,
safe history retention, phase-only commit, and explicit host-test limitations.

Changes: required Antigravity rule frontmatter, Claude native shared import,
canonical agent documentation under this directory, portable product-document
links, targeted ignore rules, and a dependency-free structural checker. Six Claude
skill wrappers and Impeccable configuration/design sidecar remain at required paths.

See the [Phase 0B report](reports/2026-11-09-phase-0b.md) and its per-item inventory
for evidence, retention decisions and the final layout. The inventory is one-time;
normal sessions use the entry point/index, not a repeated full scan.

Phase 0B checkpoint: `763f0c1`. Phase definitions were subsequently supplied by the
user; the linked definitive plan now resolves that input blocker.

## Phase 1 — Database and storage audit

Status: PASS for read-only audit deliverables; implementation and activation are
not included in this status. Scope and acceptance follow the definitive plan.

Deliverables: the definitive Phase 1–6 plan, source/deployed storage inventory,
four-code access map, dependency analysis, current/target architecture diagrams,
data-loss/concurrency risks and migration acceptance requirements in the
[Phase 1 report](reports/2026-11-09-phase-1-storage-audit.md).

Production read evidence: active Firebase project, billing disabled, one free-tier
Firestore database, eight root collection counts and sampled schemas, deployed
permissive rules, no Storage buckets, Storage API disabled, and 17 Auth accounts
with zero custom-admin claims. GET and read-only query POST only; no data changes.
Actual browser stores and Cloudflare resources were not inspected.

Verification: documentation checker passed (27 Markdown files, 75 local links,
12 skill entries); existing image validation tests passed 2/2. No application
build, Emulator execution, browser workflow or live upload success is claimed.
The checkpoint is the commit containing the Phase 1 report; retrieve its hash with
`git log -1 --format=%h -- docs/agents/reports/2026-11-09-phase-1-storage-audit.md`.

External gates: approved production administrator UID/claim bootstrap, reviewed
historical grants, Cloudflare R2/Worker provisioning and explicit release approval.
Next: Phase 2 local security/R2 foundation, only after the Phase 1 report is delivered.

## Phase 2 — Security foundation and R2 infrastructure

Status: **PASS for local security foundation, Worker infrastructure and emulator-verified rules**.
Live Cloudflare deployment and production Firestore rule updates remain BLOCKED.

Deliverables:
- Deployed configuration: `firestore.rules`, `firestore.indexes.json`, `firebase.json`
- Authenticated Cloudflare Worker: `workers/images/src/firebaseToken.js`, `metadata.js`, `index.js`
- Client utilities: `src/utils/imageOriginal.js`, `imageStorage.js`, `accessPolicy.js`, `authActions.js`
- Configuration templates: `workers/images/wrangler.jsonc.example`, `workers/images/.env.example`
- Test suites: `tests/images/` (14 unit tests), `tests/firebase/` (11 emulator tests)
- Documentation: [Phase 2 report](reports/2026-11-10-phase-2-security-r2.md)

Verification:
- Image storage and token tests: 14/14 passed
- Firebase Auth & Firestore security emulator tests: 11/11 passed
- Offline regression tests: 15/15 passed
- Config link verification: 27 files, 75 links verified (0 errors)
- Linter (`oxlint`) and production build (`vite build`): passed with 0 errors
The checkpoint is the commit containing the Phase 2 report; retrieve its hash with
`git log -1 --format=%h -- docs/agents/reports/2026-11-10-phase-2-security-r2.md`.

External gates:
- Cloudflare R2 bucket and Worker deployment authorization
- Google Cloud IAM service account credentials for production Firestore metadata
Next: Phase 3 application integration.

## Phase 3 — Application integration

Status: **PASS for local application integration, Notes Firestore synchronization, and dual legacy/R2 image support**.
Live Cloudflare deployment and R2 bucket provisioning remain BLOCKED.

Deliverables:
- Notes Firestore synchronization: `src/utils/notesStorage.js`, updated `src/pages/Notes.jsx`
- Feedback R2 integration: `src/components/FeedbackWidget.jsx`, `src/components/AdminPanel.jsx`
- Shared image service & cache: `src/utils/imageService.js`, updated `src/utils/notesImages.js`
- Firebase Storage removal: removed from `src/config/firebase.js` and `src/utils/notesImages.js`
- Phase 2 hardening: server-side UID & traversal checks in `workers/images/src/metadata.js`
- Test suites: `tests/integration/phase3-app.test.mjs` (7 tests), `tests/images/metadata.test.mjs` (regression)
- Documentation: [Phase 3 report](reports/2026-11-10-phase-3-application-integration.md)

Verification:
- App integration tests: 7/7 passed
- Image storage and token tests: 15/15 passed
- Offline regression tests: 15/15 passed
- Config link verification: 28 files, 77 links verified (0 errors)
- Linter (`oxlint`) and production build (`vite build`): passed with 0 errors
The checkpoint is the commit containing the Phase 3 report; retrieve its hash with
`git log -1 --format=%h -- docs/agents/reports/2026-11-10-phase-3-application-integration.md`.

External gates:
- Cloudflare R2 bucket and Worker deployment authorization
- Google Cloud IAM service account credentials for production Firestore metadata
Next: Phase 4 legacy data migration.

## Phase 4 — Legacy data migration

Status: **PASS for local migration tooling, durable backups, dry-run, idempotency, transactional/revision conflict protection, and rollback tests**.
Actual production data migration remains BLOCKED pending Cloudflare R2 provisioning and owner authorization.

Deliverables:
- Data URL parser & magic-byte validator: `src/utils/migration/dataUrl.js`
- Idempotent, resumable migration engine, durable backups & rollback: `src/utils/migration/legacyMigration.js`
- Transactional Firestore migration adapter: `src/utils/migration/firestoreAdapter.js`
- Migration regression test suite: `tests/migration/phase4-migration.test.mjs` (14 tests, transactional fixtures & post-audit hardening)
- Documentation: [Phase 4 report](reports/2026-11-12-phase-4-migration.md)

Verification:
- Migration regression tests: 14/14 passed (hardened post-audit)
- App integration tests: 7/7 passed
- Image storage and token tests: 15/15 passed
- Phase 5 regression tests: 4/4 passed
- Offline regression tests: 15/15 passed
- Config link verification: 31 files, 84 links verified (0 errors)
- Linter (`oxlint`) and production build (`vite build`): passed with 0 errors
The checkpoint is the commit containing the Phase 4 report; retrieve its hash with
`git log -1 --format=%h -- docs/agents/reports/2026-11-12-phase-4-migration.md`.

External gates:
- Cloudflare R2 bucket and Worker deployment authorization
- Explicit owner authorization to execute production migration
Next: Phase 5 admin, functionality and regression verification.

## Phase 5 — Staging infrastructure, least-privilege IAM, and integration verification

Status: **PASS for staging infrastructure, least-privilege IAM, Worker deployment, and 14 live smoke tests**.
Production deployment remains gated for Phase 6.

- **Scope:** Provision isolated staging Firebase (`zerocoder-staging`, Spark, `nam5`) and private Cloudflare R2 bucket (`zerocoder-images-staging`, APAC); create custom least-privilege Google IAM roles (6 exact permissions; 0 delete permissions); deploy staging Cloudflare Worker (`zerocoder-images-staging.zerocoder-dev.workers.dev`); execute 14 real integration smoke tests covering upload, download, SHA-256 byte equality, cross-user isolation, admin-only feedback, quota, global budget, cleanup locks, and production isolation.
- **Key deliverables:**
  - Staging Worker configuration: `workers/images/wrangler.staging.jsonc`, `workers/images/wrangler.staging.jsonc.example`, `workers/images/.env.staging.example`.
  - Staging integration test suite: `tests/integration/phase5-staging-smoke.test.mjs` (14 real integration smoke tests against live staging infrastructure).
  - Least-privilege IAM audit & staging reports: `docs/agents/reports/2026-11-12-iam-staging-audit.md`, `docs/agents/reports/2026-11-12-phase-5-staging-report.md`.
  - Runtime compatibility fixes: `workers/images/src/firebaseToken.js` (`redirect: 'manual'`), `workers/images/src/metadata.js` (support `zerocoder-staging`).
  - Hardening: `.gitignore` protects `.dev.vars`, `workers/images/.dev.vars`, and `.wrangler/`.
- **Verification:**
  - Real integration smoke tests (`tests/integration/phase5-staging-smoke.test.mjs`): **14/14 PASS** (0 fail, 59.56s).
  - Unit, integration & regression tests: **40/40 PASS** (0 fail, 4.22s).
  - Offline test suite (`npm run test:offline`): **15/15 PASS** (0 fail, 2.62s).
  - Config link verification (`node tools/agents/check-config.mjs`): **0 errors** (33 markdown files, 92 local links, 12 skill entries).
  - Linter (`npm run lint`): **0 errors** (111 pre-existing warnings).
  - Production build (`npm run build`): **PASS** (built in 18.37s).
  - GitNexus `detect_changes(scope: "all")`: **low risk**, 0 changed symbols, 0 affected processes.
  - Production isolation: verified 404 on `zerocoder-8cb6b`, zero credentials tracked or leaked.
- **Reports:**
  - [2026-11-12-iam-staging-audit.md](reports/2026-11-12-iam-staging-audit.md)
  - [2026-11-12-phase-5-staging-report.md](reports/2026-11-12-phase-5-staging-report.md)
  - [2026-11-12-phase-5-regression.md](reports/2026-11-12-phase-5-regression.md)
The checkpoint is the commit containing this report.

Next: Phase 6 — Production Readiness, Migration Run & Cutover Plan.

## Phase 6 — Local Codebase Remediation & Final Verification

Status: **COMPLETE (Local Remediation, Post-Remediation Security Audit & Final Verification PASS; Live Production Provisioning & Cutover BLOCKED awaiting explicit owner approval)**.

- **Scope (Locally Executable Remediations & Final Verification Completed):**
  - **Single-Admin pinning across all enforcement layers (`ISS-001`, `ISS-002`, `PA-001`–`PA-004`):** Pinned sole admin UID (`y2umaD5NGygETtZEnuuUzus6j4i2`) in `src/utils/accessPolicy.js` (`resolveAccess` & `isTrustedSoleAdmin`), `firestore.rules:L5` (`admin()` via `firestore-rules-author`), Cloudflare Worker (`workers/images/src/metadata.js` & `workers/images/src/index.js`), `src/context/AuthContext.jsx`, `src/components/GlobalHeader.jsx` (`isSoleAdmin` and `'Red'` default badge fallback instead of `'Green'`), `src/components/AdminPanel.jsx` (`if (!isSoleAdmin) return null;`), `src/pages/Dashboard.jsx` & `src/pages/Workspace.jsx` (`has2809Access` UID pinning), plus read-only guard in `add-admin.mjs`. Both `users/{uid}.role = "Admin"` spoofing and spurious `admin: true` claims on any other UID are denied across client, rules, and Worker layers.
  - **Auth lifecycle, pre-auth lookup, verification & profile healing (`ISS-004`, `ISS-005`, `ISS-011`, `PA-004`, `PA-005`):**
    - Switched `src/context/AuthContext.jsx` to `onIdTokenChanged` (fallback `onAuthStateChanged`), exposed `emailVerified` and `refreshUser()`, added `pendingRegistrationRef` + `updateDoc` fallback to prevent missing-profile heal vs `register` race, enforced canonical `{ role: 'User', colorCode: 'Red' }` on `users/{uid}` creation, returned pre-login prompt for `SOLE_ADMIN_EMAIL` and `preAuthLookupRestricted: true` when unauthenticated Step-1 lookups hit `permission-denied` under hardened `firestore.rules`, and read canonical `user_access/{uid}` + `settings/auth`.
    - Updated `src/pages/Auth.jsx` (`getDoc` guard on `auth/email-already-in-use` heal, `activeUser` + `emailVerified` guard in `handleRequestAccess`, optional username & Forgot Password visibility when `preAuthLookupRestricted`), `src/utils/authActions.js` (80-char username slice in `register` & `requestAccess`), and `src/pages/Unauthorized.jsx` (in-app email verification via `sendEmailVerification` + `refreshUser`, `access_requests/{uid}` submission for `Gray`/`Blue`, and auto-redirect when upgraded out of `Red`).
    - Aligned `access_requests` writes/listeners/dismiss updates (including legacy `email`/`email.toLowerCase()` compatibility in `GlobalHeader.jsx`, `UserNotificationModal.jsx`, and UID-backed approval in `AdminPanel.jsx`), and capped `username` to 80 chars in `AIAssistant.jsx` and `LearningAIChat.jsx`.
  - **Feedback R2 ID, edit image preservation, Notes sequential sync & UI cleanup (`ISS-003`, `ISS-009`, `PA-005`):**
    - Fixed `src/components/FeedbackWidget.jsx` to reuse one `targetId` for R2 `parentId` and `doc(db, 'feedbacks', targetId)`, merged `existingImageIds` when editing existing feedback (max 3), suppressed legacy Base64 buttons only when `imageMigration?.status === 'verified' && imageIds?.length > 0 && isImagesConfigured()` in both `FeedbackWidget.jsx` and `AdminPanel.jsx`, added `URL.revokeObjectURL` cleanup via `filePreviews` and `openImagePreview`, sliced `senderName` to 80 chars, and surfaced clear permission-denied warning feedback on `handleDeleteFeedback`.
    - Serialized per-note Firestore writes/soft-deletes via `enqueueNoteSync`, capped `imageIds` to `200`, and propagated remote `deletedIds` in `src/utils/notesStorage.js`; updated `src/pages/Notes.jsx` to pass explicit `targetId` into `persist(nextNotes, targetId)` across `createNote`, `updateNote`, `insertImages`, `deleteNote`, `flush`, and `Ctrl+S` (and merge remote updates by `revision` / `deletedIds`).
  - **Config templates, policy confirmation & expanded test coverage (`ISS-006`, `ISS-012`):** Updated `workers/images/wrangler.jsonc.example` (`"name": "zerocoder-images"`), `workers/images/.env.example` (`FIREBASE_CLIENT_EMAIL`), removed dead `AdminPanel` state from `src/pages/Dashboard.jsx`, confirmed `feedbacks` `allow delete: if false;` (`firestore.rules:L120`) and `users/{uid}/notes` `allow read: if owner(uid);` (`firestore.rules:L44`), and expanded `tests/images/*`, `tests/integration/phase3-app.test.mjs`, `tests/regression/phase5-regression.test.mjs`, and `tests/firebase/security.test.mjs`.
- **Verification Status (`VERIFIED` / `NOT VERIFIED` / `BLOCKED`):**
  - **VERIFIED (Local — Final Verification Run After Last Code & Test Edits):**
    - Aggregated unit, Worker, integration, migration & regression suites (`node --test tests/images/*.test.mjs tests/integration/phase3-app.test.mjs tests/migration/phase4-migration.test.mjs tests/regression/phase5-regression.test.mjs`): **42/42 PASS** (`0` fail, `0` skipped, `3.75s`).
    - Offline math & guard suite (`npm run test:offline`): **15/15 PASS** (`0` fail, `0` skipped, `12.05s`).
    - Firebase Auth + Firestore Security Rules Emulator suite (`node tools/firebase/run.mjs`): **12/12 PASS** (`0` fail, `0` skipped, `30.66s` on `demo-zerocoder-r2`).
    - Linter (`npm run lint` / `oxlint`): **0 errors** (`110` warnings across `78` files, `890ms`).
    - Production build (`npm run build` / `vite build`): **PASS** (`2217` modules transformed, built in `37.91s`).
    - Single-Admin script check (`node add-admin.mjs` / `fake@example.com`): **PASS** (exit `0` for `y2umaD5NGygETtZEnuuUzus6j4i2`, exit `1` rejecting others).
    - Config link verification (`node tools/agents/check-config.mjs`): Re-verified after updating this ledger.
  - **NOT VERIFIED:**
    - `tests/integration/phase5-audit-extended.test.mjs` & Live Staging Cloudflare Worker Single-Admin enforcement (`zerocoder-images-staging.zerocoder-dev.workers.dev` remains on pre-pin Version `c18310c0-880f-41e7-84ba-76f56a6c86f5`, so re-running live Staging Worker tests would not test the local Worker changes without an explicit Staging redeploy).
    - Live Production runtime (`zerocoder-8cb6b`, Custom Claims, `zerocoder-images` Worker, private R2 bucket).
    - Real interactive browser E2E (`vite preview` click-through against live Identity Toolkit).
  - **BLOCKED (Zero Commits & Zero Cloud/Production Writes Executed):**
    - Git commit & Staging Worker redeploy: withheld per Phase 6 local-only instruction.
    - Phase 6.2–6.7: Production IAM (`iam.googleapis.com` currently `DISABLED`; awaiting explicit `APPROVE PHASE 6.2`), SA JSON key, Production Worker secrets/deploy, runtime verification, `y2umaD5NGygETtZEnuuUzus6j4i2` Custom Claim + approved `user_access/{uid}` backfill, `firestore.rules` cutover, Feedback `eRpyYBlZZ4QEDlWbB4JT` R2 migration, and Production frontend deploy.





## Phase 6 — Production Image Infrastructure, Feedback Migration & Complete Notes (Completed 2026-11-14)

- **Branch / Base HEAD:** `main` at `1cc19e8c51af249b33572036e09a4b4ad4885cf7` (uncommitted local Phase 6 changes + pre-existing untracked `docs/agents/reports/2026-11-13-phase-5-acceptance-audit.md` and `tests/integration/phase5-audit-extended.test.mjs` preserved; no `git commit` or `git push` run).
- **Local Implementation & Remediation:**
  - `src/utils/imageService.js`: Enforced cross-UID cache key isolation in `imageCache.get(uid, type, id)`.
  - `src/utils/notesImages.js`: Added `parentId` support in `storeNoteImage`, owner validation in `getNoteImage`, `syncPendingNoteImages(note, uid)`, and reference-aware `deleteUnusedNoteImages(notes, uid)`.
  - `src/utils/migration/legacyMigration.js`: Updated `migrateNotes` to rewrite legacy `data-image-id` attributes to canonical SHA-256 IDs in `content`, populate `imageCache.put`, and preserve idempotency.
  - `src/utils/notesStorage.js` & `src/pages/Notes.jsx`: Preserved `conflictOf`/`migrationId` on divergent revisions (`${id}-conflict-...`), cleared per-UID UI state on UID switch, wired `runCloudMigrationAndFlush`, `online` reconnect sync flush, and `deleteUnusedNoteImages`.
  - `workers/images/src/index.js` & `tests/images/worker.test.mjs`: Added cryptographic byte + SHA-256 verification and automatic `customMetadata` self-healing in R2 for REST-migrated objects lacking `customMetadata.sha256`, retaining `409` rejection on byte mismatch or corruption.
  - `.env`: Enabled `VITE_IMAGES_ENABLED=true` and `VITE_IMAGES_WORKER_URL=https://zerocoder-images.zerocoder-dev.workers.dev`.
- **Production Cloud & IAM (`zerocoder-8cb6b`, projectNumber `907038293031`):**
  - Enabled `iam.googleapis.com` (`state: ENABLED`, op `operations/acat.p2-907038293031-d2a37a0f-1fcf-416d-9c06-ae474dad4b9a`).
  - Created custom roles `projects/zerocoder-8cb6b/roles/zerocoderAuthLookupWorker` (`['firebaseauth.users.get']`) and `projects/zerocoder-8cb6b/roles/zerocoderImageMetadataWorker` (`['datastore.databases.get','datastore.entities.create','datastore.entities.get','datastore.entities.list','datastore.entities.update']`).
  - Created Service Account `zerocoder-images@zerocoder-8cb6b.iam.gserviceaccount.com` (`uniqueId: 100999932469161806657`), bound solely those 2 custom roles (`etag: BwZgOri0xOg=`), verified direct SA IAM policy `[]`, minted SA key (`79bfed776ae8b04af98a49db1f5b501f49b98e54`) into Worker secrets only (0 keys on disk).
- **Worker & Rules Deployments:**
  - Production Worker `zerocoder-images` (`workers/images/wrangler.jsonc`, R2 `zerocoder-images-private`) deployed at `https://zerocoder-images.zerocoder-dev.workers.dev` (initial `5674ec81-1bc0-4a00-b439-e9e500eef10e`, self-heal update `7cadf66d-fdea-4c91-977d-e18554bb30b1`).
  - Staging Worker `zerocoder-images-staging` (`workers/images/wrangler.staging.jsonc`) deployed at `https://zerocoder-images-staging.zerocoder-dev.workers.dev` (updated to `6f5c06ab-7f12-41f1-a448-8b150a421d4a`, `23/23` staging suite verified).
  - Production Firestore Rules (`firestore.rules`) deployed to `projects/zerocoder-8cb6b/releases/cloud.firestore` -> `projects/zerocoder-8cb6b/rulesets/17faacd2-137d-485c-9204-c41f93101025` (`updateTime: 2026-11-14T11:30:43.821475Z`, Sole Admin pinned to `y2umaD5NGygETtZEnuuUzus6j4i2`).
- **Single-Admin & Email/Password Access Alignment (`zerocoder-8cb6b`):**
  - Confirmed Sole Admin Zero (`y2umaD5NGygETtZEnuuUzus6j4i2`, `keieszero2412@gmail.com`) authenticates via Firebase Email/Password (`providerId: "password"`), not Google OAuth; restored `emailVerified: false` while preserving `customAttributes: "{\"admin\":true}"`, and verified `17` total Auth accounts with strictly `1` admin.
  - Audited previously backfilled `user_access/{uid}` grants against `authorized_emails`: kept strictly `9` substantiated documents (`6` Blue, `3` Gray, `0` Admin) and removed `7` unsubstantiated grants; set `authorized_emails/hello@gmail.com.code = "Gray"`; restored `settings/auth` (`schemaVersion: 2`, `bypassBlueCode: false`) and synced `authorized_emails/bypass@zerocoder.admin` (`bypassBlueCode: false`). Saved immutable pre/post remediation backup to `D:\PROJECT\ZEROCODER-RESEARCH\prod-auth-access-remediation-backup.json`.
  - Aligned `src/context/AuthContext.jsx` (`resolveAccess`, `emailVerified` gate before `authorized_emails` lookup, shared `syncUserState(user)`, removed `blueIdentifiers`/`hardcodedBlueEmails` and untrusted `users/{uid}.role`/`colorCode` overrides), fixed ESM import specifier `'./notesImages.js'` in `src/utils/notesExport.js`, and expanded tests in `tests/firebase/security.test.mjs`, `tests/integration/phase3-app.test.mjs`, and `tests/regression/phase5-regression.test.mjs`.
- **Production Data Backup & Feedback Migration:**
  - Saved immutable pre-migration backup snapshot to `D:\PROJECT\ZEROCODER-RESEARCH\prod-feedback-backup-eRpyYBlZZ4QEDlWbB4JT.json`.
  - Audited all 17 users (`notesInventory`: 1 note `note-1793984265504-jv4enj` under `y2umaD5NGygETtZEnuuUzus6j4i2` with `imageIds: []`, no images) and 2 `feedbacks` docs (`38Fs6YiWaMVvxS5awKiI` with 0 images; `eRpyYBlZZ4QEDlWbB4JT` owned by `BKCanQ05n0QITbhCXHVCoSIyr5i1` with 1 JPEG).
  - Migrated `feedbacks/eRpyYBlZZ4QEDlWbB4JT` JPEG (`3,256` bytes, SHA-256 `2da0887f87b0958152930a2e59eaad367289732655c90f4730f31b13f52704fd`) to `zerocoder-images-private` at `images/v1/BKCanQ05n0QITbhCXHVCoSIyr5i1/feedback/2da0887f87b0958152930a2e59eaad367289732655c90f4730f31b13f52704fd.jpg`, created `users/BKCanQ05n0QITbhCXHVCoSIyr5i1/images/2da0887f...`, updated `image_quotas` (`bytes: 3256`) & `image_budgets/global` (`bytes: 3256`), recorded `imageIds` + `imageMigration` (`runId: phase6-mig-1794656594262`, `status: 'verified'`) while preserving legacy `imageUrls` verbatim.
  - Verified R2 CLI download (`3,256` bytes, matching SHA-256), synthetic REST self-heal `200 OK` round-trip (twice), `403` cross-user denial on the migrated feedback image, and repeat-run idempotency (`IDEMPOTENT SKIP`).
- **Verification Summary (distinguishing `PASS` / `FAIL` / `NOT VERIFIED`):**
  - **PASS** — Local unit/integration/migration/regression (`node --test tests/images/*.test.mjs tests/integration/phase3-app.test.mjs tests/migration/phase4-migration.test.mjs tests/regression/phase5-regression.test.mjs`): `47/47` PASS (`0` fail, `0` skipped, `4934.38ms`).
  - **PASS** — Offline suite (`npm run test:offline`): `15/15` PASS (`0` fail, `0` skipped, `2885.79ms`).
  - **PASS** — Firebase Emulator suite (`node tools/firebase/run.mjs`): `14/14` PASS (`0` fail, `0` skipped, `41343.16ms` on `demo-zerocoder-r2`, covering Email/Password `email_verified: false` Sole Admin + `bypass OFF` rules and Notes Firestore E2E `conflictOf`).
  - **PASS** — Lint (`npm run lint`, `oxlint`): `0` errors, `108` warnings (`78` files in `2.5s`).
  - **PASS** — Production build (`npm run build`, `vite v8.2.2`): PASS (`18.99s` with `VITE_IMAGES_ENABLED=true`).
  - **PASS** — Staging Worker suite (`phase5-staging-smoke.test.mjs` + `phase5-audit-extended.test.mjs`): `23/23` PASS (`0` fail, `0` skipped, `110799.54ms`) on latest Staging Worker (`6f5c06ab-7f12-41f1-a448-8b150a421d4a`).
  - **PASS** — Live Production clean runtime & integrity check (`verify-prod-clean.mjs` + earlier `migrate-prod-feedback.mjs` / Worker `7cadf66d-...`): PASS (`authAccounts: 17`, `usersCount: 17`, `userAccessCount: 9` [`6` Blue, `3` Gray], `feedbacksCount: 2`, `quotasCount: 1`, `globalBudgetBytes: 3256`, `migratedFeedbackStatus: "verified"`, `zeroEmailVerified: false`, `zeroProviders: ["password"]`, `workerUnauthStatus: 401`, `workerBadOriginStatus: 403`).
  - **FAIL:** `0` failures in all executed automated checks.
  - **NOT VERIFIED** (no live interactive Chrome browser automation): Interactive browser DOM UI flows (live Email/Password sign-in UI for Zero, in-browser IndexedDB migration/re-sync runtime for Zero's `da91...`/`9c52...` blobs, 6-theme CSS dropdown/pointer drag resize rendering, and live Admin `GET ?owner=...` token fetch on `BKCanQ05n0QITbhCXHVCoSIyr5i1`; custom token minting via `signBlob` is unavailable with `roles/owner` only).
- **Phase 6 Notes Editor Remediation & Production Notes/R2 Image Audit (verified in current checkout):**
  - Fixed all 6 Notes Editor & R2 sync defects across [src/utils/imageStorage.js](../../src/utils/imageStorage.js) (`(...args) => globalThis.fetch(...args)` avoiding `Illegal invocation`), [src/utils/notesImages.js](../../src/utils/notesImages.js), [src/utils/notesStorage.js](../../src/utils/notesStorage.js) (`applyBlockFormatToEditor`, URL auto-link helpers, `computeEditorToolbarState`, `sanitizeNoteHtml` image/block attributes, `sessionSyncedState` sequential-save race fix), [src/utils/notesExport.js](../../src/utils/notesExport.js), [src/pages/Notes.jsx](../../src/pages/Notes.jsx) (H1/H2/H3, URL paste auto-link without `window.prompt`, `aria-pressed` toolbar sync, 4-corner drag resize, non-blocking pending IndexedDB R2 sync on hydration, `persist()` overwrite guard), [src/index.css](../../src/index.css) (`color-scheme` dark/light & readable `<select>`/`option`, heading sizes, resize handles), and [src/context/AuthContext.jsx](../../src/context/AuthContext.jsx) (forced token refresh when `SOLE_ADMIN_UID` lacks `admin` claim).
  - Live Production Firestore/R2 Audit (`zerocoder-8cb6b`, `https://zerocoder-images.zerocoder-dev.workers.dev`, `zerocoder-images-private`): confirmed `17` users, `4` Notes (all under `y2umaD5NGygETtZEnuuUzus6j4i2`), `0` Base64 images in Notes, `1` Feedback image (`2da0887f...`, `3256` bytes in Firestore + R2), and Zero's two note image refs (`da91...`, `9c52...`) absent from `users/.../images` and R2 (retained in browser IndexedDB from pre-fix `Illegal invocation` and preserved untouched). Production Notes E2E test (`verify-notes-r2-audit.mjs` + `verify-prod-clean.mjs`): **PASS** (`401` -> `400` -> `PUT 201` -> `GET 200` SHA-256 -> `403` cross-UID -> `409` linked -> `202` detach -> `200` purge; `globalBudgetBytes: 3256 -> 3323 -> 3256`, `r2CountAfter: 1`). Local verification post-edit: `51/51` unit/integration/regression, `15/15` offline, `14/14` Emulator, `0` lint errors (`109` warnings), `vite build` (`18.24s`), `check-config.mjs` (`0` errors).
  - Report: `D:\PROJECT\ZEROCODER-RESEARCH\phase6-final-completion-report.md`.

## 2026-12-21 · Task 0 · NOT VERIFIED — SQL catalog và timeout

- Bản sao cô lập main@4ebbc10 do checkout gốc đang được chỉnh song song. Kế thừa chẩn đoán, test và sửa đổi catalog đang có. Giữ riêng highlight. GitNexus analyze, impact và detect-changes không tải được libssl.3.dylib. Kiểm tra caller trực tiếp ở hai workspace và hook. Dùng using-superpowers, systematic-debugging, test-driven-development, verification-before-completion, ponytail và hướng dẫn GitNexus.
- Red 3 lỗi do thiếu API catalog/trạng thái, thêm Red cho DB đã tải khác DB đích. Green node --test tests/sql/sql-{client-storage,ui-helpers}.test.mjs 16/16. Worker mô phỏng đồng hồ cố định trả 60×200, 2×429 trước cache, 1×200 cho 31 cặp sau cache. Không suy diễn 429 của Quiz 11 từ mock.
- sqlDatasetClient giữ Promise theo user đăng nhập, bỏ cache khi lỗi hoặc retry. useSqlWorkspace dùng lại catalog. sqlUiHelpers và SqlMockTestWorkspace giải thích trạng thái khóa, chặn DB sai, hiển thị Retry. sql-playground-e2e ghi status, đỉnh theo phút, trạng thái và ảnh khi timeout. Không sửa Worker, timeout hay benchmark.
- node --test tests/sql/*.test.mjs 118/118. node --check E2E đạt. bash ../verify.sh BLOCKED tại Wrangler local listen EPERM 127.0.0.1, chưa có ba đỉnh/phút. Tiếp tục kiểm tra độc lập theo ngoại lệ sandbox. Hash từng checkpoint tra bằng git log --oneline trên bundle.

## 2026-12-21 · Task 1 · NOT VERIFIED — Highlight (Task 0 tại 47ec078)

- Dựa trên PRODUCT, DESIGN và impeccable context, giữ kiểu chữ và class có sẵn. Kế thừa mockTestHighlights.js, fixture Lecture và thay đổi SqlMockTestWorkspace, lectureHighlights, final-display, sql-playground-e2e. exerciseHighlights.js bổ sung 7 + 30 + 12 câu. Giữ nguyên 30 promptVn song ngữ và nguồn đề.
- Red db-ex1-q01 không có code. Green final-display 8/8, so khớp 66 trường Lecture. highlight-literals.test.mjs độc lập 872 kiểm tra trên 74 câu. node --test tests/sql/*.test.mjs 125/125. 1.180 lượt tách chuỗi Node p95 0,161 ms, tối đa 0,991 ms. Không đại diện cho DOM.
- GitNexus thiếu libssl, kiểm tra nguồn LecturePrompt. E2E bổ sung kiểm tra theo bộ. Sáu theme, mobile và 250 ms trên Chrome chưa xác minh vì sandbox.

## 2026-12-21 · Task 2 · Inventory trước sửa (Task 1 tại 1d31360)

212 Final, 49 Mid-term. Số trong cột Check là số bảng kết quả bắt buộc. Chuỗi so từng bảng theo vị trí. Cuối chỉ so bảng cuối. Cả hai so cột và dữ liệu, thứ tự dòng theo cờ. Không chứng minh cách viết, kể cả khi yêu cầu hai biểu thức trong cùng bảng. D là phần thảo luận đã có thông báo không chấm. Trước sửa, thiếu bảng chỉ báo số lượng. Không phát hiện câu buộc nộp nhiều cách viết có cùng đầu ra ngoài các yêu cầu cột trong một bảng.

| ID | Yêu cầu chính hoặc cột đầu ra | Check trước sửa | Giới hạn |
|---|---|---|---|
| db-mock1-q01 | Name, Color, ListPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q02 | Name, Color, ListPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q03 | Name, Color, ListPrice, StandardCost, Markup | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q04 | Name, CategoryName | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q05 | FirstName, LastName, City, CountryRegion | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q06 | FirstName, LastName, SalesOrderID, TotalDue | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q07 | CategoryName, ProductCount, AvgPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q08 | CategoryName, ProductCount, AvgPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q09 | Color, ProductCount, TotalValue, AvgPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q10 | Name, ListPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q11 | Category, Name, ListPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q12 | CategoryName, ProductCount, AvgPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q13 | Name, Color, ListPrice, ColorRank | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q14 | Name, ListPrice, OverallAvg, DiffFromAvg | Cuối 1 | một bảng, các điều kiện chung |
| db-mock1-q15 | Name, Color, ListPrice, PriceDrop | Cuối 1 | một bảng, các điều kiện chung |
| db-test1-q01 | EmployeeKey, ParentEmployeeKey, EmployeeNationalIDAlternateKey, ParentEmployeeNationalIDAlternateKey, SalesTerritoryKey… | Cuối 1 | một bảng, các điều kiện chung |
| db-test1-q02 | Title, EmployeeCount | Cuối 1 | một bảng, các điều kiện chung |
| db-test1-q03 | CustomerID, TotalFreight | Cuối 1 | một bảng, các điều kiện chung |
| db-test1-q04 | EmployeeKey, FullName | Cuối 1 | một bảng, các điều kiện chung |
| db-test1-q05 | EmployeeKey, BirthDate, Age | Cuối 1 | một bảng, các điều kiện chung |
| db-test1-q06 | EmployeeKey, BirthDate, HireDate, AgeAtHire | Cuối 1 | một bảng, các điều kiện chung |
| db-test1-q07 | AvgAge | Cuối 1 | một bảng, các điều kiện chung |
| db-test1-q08 | EmployeeKey, HireDate, EndDate, YearsOfService | Cuối 1 | một bảng, các điều kiện chung |
| db-test1-q09 | CustomerKey, FullName, TotalSales, OrderCount, AvgOrderValue | Cuối 1 | một bảng, các điều kiện chung |
| db-test1-q10 | CompanyName, ContactName, SalesOrderID, TotalDue | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz5-q01 | Name, Color, ListPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz5-q02 | Name | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz5-q03 | Name, ListPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz5-q04 | AddressLine1, City | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz5-q05 | FirstName, LastName | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz5-q06 | Name, StandardCost | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz5-q07 | Color | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz5-q08 | Name, Color | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz5-q09 | ProductID, Name, ProductNumber, Color, StandardCost… | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz5-q10 | FirstName, LastName | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz9-q01 | Name, ListPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz9-q02 | FirstName, LastName | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz9-q03 | FirstName | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz9-q04 | Name, OrderQty | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz9-q05 | SalesOrderID, LineTotal | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz9-q06 | Name | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz9-q07 | Name, Margin | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz9-q08 | FirstName, SalesOrderID | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz9-q09 | City | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz9-q10 | SalesOrderID, Tot | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz10-q01 | SalesOrderID, Name, OrderQty | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz10-q02 | FirstName, LastName | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz10-q03 | Name, OrderQty | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz10-q04 | SalesOrderID, ProductID, LineTotal | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz10-q05 | FirstName, LastName, City | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz10-q06 | Name | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz10-q07 | Name, Name | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz10-q08 | FirstName, TotalDue | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz10-q09 | FirstName, OrderDate, TotalDue | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz10-q10 | Name, ListPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz11-q01 | TotalProducts | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz11-q02 | AvgPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz11-q03 | MaxCost, MinCost | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz11-q04 | Color, ProductCount | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz11-q05 | CustomerID, GrandTotal | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz11-q06 | City, AddressCount | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz11-q07 | ProductID, AvgQty | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz11-q08 | CustomerID, Tot | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz11-q09 | ProductCategoryID, ProdCount | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz11-q10 | Revenue | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q01 | Name, ListPrice, RowNum | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q02-r2 | SalesOrderID, Freight, FreightRank | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q03-r2 | ProductID, Weight, WeightRank | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q04-r2 | AddressID, City, CountryRegion, CityRow | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q05-r2 | ProductID, Size, SizeCount | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q06-r2 | SalesOrderID, SalesOrderDetailID, OrderQty, OrderUnits | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q07-r2 | ProductID, Color, StandardCost, MeanCost | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q08-r2 | ProductID, ProductCategoryID, Weight, Lightest | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q09-r2 | SalesOrderDetailID, ProductID, OrderQty, LargestQty | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q10-r2 | ProductID, ProductModelID, ListPrice, PrevPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q11-r2 | ModelName, ProductID, StandardCost, NextCost | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q12-r2 | ProductID, Units, UnitRank | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q13-r2 | StateProvince, SalesOrderID, Freight | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q14-r2 | CategoryName, MaxWeight, WeightRank | Cuối 1 | một bảng, các điều kiện chung |
| db-quiz12-q15-r2 | SalesOrderID, Units, UnitChange | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-q01-r2 | ProductNumber, Size, ListPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-q02-r2 | ProductNumber, ModelName, Weight | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-q03-r2 | ProductModelID, Name | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-q04-r2 | CategoryName, MinCost, MaxCost | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-q05-r2 | Color, SalesOrderID, Units | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-q06-r2 | ProductNumber, Weight | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-q07-r2 | Size, Items | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-q08-r2 | ProductID, Size, Weight, LightRank | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-q09-r2 | ProductID, ModelName, Variants | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-q10-r2 | ProductCategoryID, LowCost, CostRank | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-2-q01-r2 | SalesOrderNumber, TaxAmt, Freight | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-2-q02-r2 | SalesOrderDetailID, UnitPrice, OrderQty | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-2-q03-r2 | SalesOrderNumber, CompanyName, Freight | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-2-q04-r2 | SalesOrderNumber, SalesOrderDetailID, UnitPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-2-q05-r2 | SalesOrderID, LineCount, PeakPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-2-q06-r2 | SalesOrderID, LowPrice, HighPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-2-q07-r2 | SalesOrderID, SalesOrderDetailID, UnitPriceDiscount | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-2-q08-r2 | SalesOrderNumber, PeakQty | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-2-q09-r2 | SalesOrderID, SalesOrderDetailID, UnitPrice, PriceRank | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-2-q10-r2 | SalesOrderID, PeakPrice, NextPeak | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-3-q01-r2 | AddressID, City, PostalCode | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-3-q02-r2 | CustomerID, CompanyName, LastName | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-3-q03-r2 | CustomerID, StateProvince, AddressType | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-3-q04-r2 | CustomerID, CompanyName | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-3-q05-r2 | CountryRegion, StateProvince, AddressCount | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-3-q06-r2 | LastName, People | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-3-q07-r2 | CustomerID, City, AddressLine1 | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-3-q08-r2 | FirstName, People | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-3-q09-r2 | CustomerID, SalesPerson, CompanyName, CompanyRow | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-3-q10-r2 | StateProvince, City, Addresses, CityRank | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-4-q01-r2 | ProductID, ProductNumber, StandardCost | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-4-q02-r2 | ProductCategoryID, Name | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-4-q03-r2 | CategoryName, ProductNumber, Size | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-4-q04-r2 | ModelName, ProductDescriptionID | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-4-q05-r2 | Size, LowPrice, HighPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-4-q06-r2 | ProductModelID, Items, MeanCost | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-4-q07-r2 | ProductNumber, Size | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-4-q08-r2 | ModelName, SizedItems | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-4-q09-r2 | ProductID, ProductModelID, Weight, MaxWeight | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-4-q10-r2 | Size, PeakWeight, SizeRank | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-5-q01-r2 | SalesOrderID, SubTotal, Freight | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-5-q02-r2 | SalesOrderDetailID, ProductID, OrderQty | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-5-q03-r2 | SalesOrderNumber, StateProvince, PostalCode | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-5-q04-r2 | SalesOrderDetailID, ProductNumber, UnitPrice, ListPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-5-q05-r2 | ProductID, MinPrice, Units | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-5-q06-r2 | StateProvince, Orders, MaxFreight | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-5-q07-r2 | SalesOrderDetailID, ProductNumber, OrderQty | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-5-q08-r2 | Name, LineCount | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-5-q09-r2 | SalesOrderDetailID, ProductID, UnitPrice, NextPrice | Cuối 1 | một bảng, các điều kiện chung |
| db-gen912-5-q10-r2 | StateProvince, TotalFreight, FreightRank | Cuối 1 | một bảng, các điều kiện chung |
| db-ex1-q01 | Title, FirstName, MiddleName, LastName, Suffix | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex1-q02 | SalesPerson, CustomerName, Phone | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex1-q03 | CustomerCompany | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex1-q04 | OrderRevision, OrderDate | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex1-q05 | CustomerName | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex1-q06 | CustomerID, PrimaryContact | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex1-q07-v2 | Đơn và trạng thái → đếm theo trạng thái | Chuỗi 2 | D, nhiều truy vấn |
| db-ex2-q01 | ProductAlternateKey, EnglishProductName, Color, ListPrice, StandardCost… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex2-q02 | Khách → Extra đếm khách | Chuỗi 2 | nhiều truy vấn |
| db-ex2-q03 | EnglishProductName, Color, Size, ListPrice, DealerPrice | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex2-q04 | ProductKey, EnglishProductName, Color, Size, Weight | Chuỗi 1 | D, một bảng, các điều kiện chung |
| db-ex2-q05-v2 | Top 10 → đồng hạng → trang 2 | Chuỗi 3 | D, nhiều truy vấn |
| db-ex2-q06 | FirstName, LastName, Title, DepartmentName, HireDate… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex2-q07 | OrderLines, Orders, Customers, Units, Revenue… | Chuỗi 1 | D, một bảng, các điều kiện chung |
| db-ex2-q08 | OrderYear, Orders, Customers, Revenue, GrossProfit… | Chuỗi 1 | D, một bảng, các điều kiện chung |
| db-ex2-q09-v2 | Theo tháng → ba tháng cao nhất | Chuỗi 2 | nhiều truy vấn |
| db-ex2-q10 | EnglishEducation, Gender, Customers, AvgIncome, MinIncome… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex2-q11 | CommuteDistance, Customers, AvgCars, HouseOwnerPct, AvgIncome | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex2-q12 | ProductLine, Class, Products, MinListPrice, MaxListPrice… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex2-q13 | EmployeeKey, Orders, Resellers, Revenue, GrossProfit… | Chuỗi 1 | D, một bảng, các điều kiện chung |
| db-ex2-q14 | PromotionKey, OrderLines, Units, Revenue, TotalDiscount… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex2-q15 | CustomerKey, Orders, TotalSpend, AOV, FirstPurchase… | Chuỗi 1 | D, một bảng, các điều kiện chung |
| db-ex2-q16 | ProductKey, Units, Revenue, GrossProfit, GrossMarginPct | Chuỗi 1 | D, một bảng, các điều kiện chung |
| db-ex2-q17 | BusinessType, ProductLine, Resellers, AvgAnnualSales, AvgEmployees… | Chuỗi 1 | D, một bảng, các điều kiện chung |
| db-ex2-q18 | Shift, WageType, DaysObserved, AvgOperators, TotalCalls… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex2-q19-v2 | ProductKey, TotalUnitsIn, TotalUnitsOut, NetChange, AvgUnitCost… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex2-q20 | SalesTier, OrderLines, Customers, Units, Revenue… | Chuỗi 1 | D, một bảng, các điều kiện chung |
| db-ex2-q21 | Danh bạ → loại trùng → đếm | Chuỗi 3 | D, nhiều truy vấn |
| db-ex2-q22 | Giá xe → Extra đếm thiếu màu | Chuỗi 2 | nhiều truy vấn |
| db-ex2-q23 | Độ đầy đủ → danh mục | Chuỗi 2 | D, nhiều truy vấn |
| db-ex2-q24 | Đơn hàng → tổng hợp giá trị | Chuỗi 2 | D, nhiều truy vấn |
| db-ex2-q25 | Theo sản phẩm → theo chiết khấu | Chuỗi 2 | nhiều truy vấn |
| db-ex2-q26 | DepartmentName, Headcount, SalariedStaff, AvgBaseRate, MaxBaseRate… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex2-q27 | Thực tế và dự toán → tên tài khoản | Chuỗi 2 | nhiều truy vấn |
| db-ex2-q28 | Biến động → tên tiền tệ | Chuỗi 2 | nhiều truy vấn |
| db-ex2-q29 | Quý tài chính → ngày đối chiếu | Chuỗi 2 | D, nhiều truy vấn |
| db-ex2-q30 | CustomerKey, FirstPurchase, LastPurchase, Recency, Frequency… | Chuỗi 1 | D, một bảng, các điều kiện chung |
| db-ex3-q01-v2 | EmployeeKey, ParentEmployeeKey, EmployeeNationalIDAlternateKey, ParentEmployeeNationalIDAlternateKey, SalesTerritoryKey… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex3-q02 | Title | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex3-q03 | SalesOrderID, CustomerID, OrderDate, SubTotal, TaxPercent | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex3-q04 | CustomerID, TotalShippingCost | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex3-q05 | CustomerID, AvgSubTotal, SumSubTotal | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex3-q06 | SalesOrderID, CustomerID, sum_subtotal | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex3-q07 | OrderYear, TotalSales | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex3-q08 | ProductKey, SumSalesAmount | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex3-q09 | OrderYear, TotalSales | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex3-q10 | SalesOrderID, TotalCost | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex3-q11 | CustomerKey, FirstName, LastName, Phone | Chuỗi 1 | một bảng, các điều kiện chung |
| db-ex3-q12-v2 | Hai cách ghép tên, tuổi và Username → ký tự thứ tám | Chuỗi 2 | nhiều truy vấn |
| db-lec10-q01 | EmployeeKey, FirstName, LastName, BaseRate, VacationHours… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec10-q02 | SalesOrderNumber, ProductKey, OrderDate, TotalRevenue, TotalCost… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec10-q03 | DateKey, ProductKey, EndOfDayQuantity, TotalCost | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec10-q04 | EnglishCountryRegionName, City, StateProvinceName | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec10-q05 | EnglishProductName | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec10-q06 | EmployeeKey, LoginID, Title | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec10-q07 | EmployeeKey, ParentEmployeeKey, EmployeeNationalIDAlternateKey, ParentEmployeeNationalIDAlternateKey, SalesTerritoryKey… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec10-q08 | ProductKey, OrderDateKey, DueDateKey, ShipDateKey, CustomerKey… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec10-q09 | ProductKey, ProductAlternateKey, EnglishProductName | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec10-q10 | ProductKey | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec10-q11 | ProductKey, OrderDateKey, DueDateKey, ShipDateKey, CustomerKey… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec11-q01 | CompanyName, SalesOrderID, TotalDue | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec11-q02 | CompanyName, SalesOrderID, TotalDue, AddressLine1, AddressLine2… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec11-q03 | CompanyName, FirstName, LastName, SalesOrderID, TotalDue | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec11-q04 | CustomerID, CompanyName, FirstName, LastName, Phone | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec11-q05 | SalesOrderNumber, SalesOrderLineNumber | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec11-q06 | SalesOrderNumber, SalesOrderLineNumber, ProductKey, Quantity, EnglishProductName… | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec11-q07 | DepartmentGroupName, ParentDepartmentGroupName | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec11-q08 | ProductKey, EnglishProductName | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec11-q09 | OrganizationKey, OrganizationName, ParentOrganizationKey, ParentOrganizationName, Amount | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec11-q10 | SalesOrderNumber, EnglishProductName, OrderQuantity, SalesAmount, Order Type | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q01 | City, StateProvince | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q02 | Name | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q03 | Name, Color, Size | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q04 | ProductNumber, Name | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q05 | ProductNumber, Name, ListPrice | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q06 | ProductNumber, Name, ListPrice | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q07 | CustomerKey, FullName, OrderCount | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q08 | Color_Group, TotalSalesAmount | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q09 | SalesOrderNumber, ProductKey, OrderDate, ShipDate, SalesType | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q10 | ProductKey, EnglishProductName, SalesType, TotalOrderQuantity | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q11 | Month, Year, Internet_SalesAmount, Reseller_SalesAmount | Chuỗi 1 | một bảng, các điều kiện chung |
| db-lec12-q12 | Year, Country, City, InternetSalesAmount, SalesAmountRankCountry | Chuỗi 1 | một bảng, các điều kiện chung |

Mid-term dùng bộ chấm riêng. db-quiz3-q11, db-quiz3-q12, db-quiz3-q21 chọn nhiều đáp án, db-quiz3-q13 và db-quiz3-q17 ghép cặp, db-quiz7-q05 sắp xếp. db-quiz3-q19 và db-quiz3-q20 tự luận chưa chấm. db-quiz1-q02 điền từ và 40 câu chọn một đáp án. Không yêu cầu nhiều truy vấn.

## 2026-12-21 · Task 2 · PASS — Local SQL

- 13 câu, 28 bảng. Đã có kiểm tra đúng thứ tự. Red db-ex1-q07-v2 chỉ báo số lượng thiếu. sqlResultComparator bổ sung số và cột của phần thiếu khi có duy nhất một khả năng, giữ nguyên logic PASS, tiến độ và AI. Đối chiếu caller handleCheck → checkVerdict khi GitNexus thiếu libssl.
- node --test tests/sql/{multi-output-execution,sql-result-comparator}.test.mjs 5/5. Test độc lập thực thi 13 đáp án và 28 lần bỏ riêng từng lệnh qua SQLite WASM, đối chiếu trực tiếp fixture. Test comparator kiểm tra đúng, đảo từng cặp, thừa, sai và thiếu từng bảng. node --test tests/sql/*.test.mjs 127/127. Không xác nhận kỹ thuật viết SQL hoặc browser.

## 2026-12-21 · Task 3 · NOT VERIFIED — cấp Gray khi đăng ký

- CRITICAL do ảnh hưởng xác thực. Đã rà Auth.jsx → AuthContext.register → Worker, metadata, accessPolicy, AdminPanel và member() của Rules. GitNexus trên checkout gốc có index bf47a6e cũ, analyze/impact/detect-changes không tải libssl.3.dylib. Kiểm tra caller bằng source, không kết luận graph sạch.
- Red trước sửa, node --test tests/images/registration.test.mjs có 3 lỗi/4 test, sau khóa nhận Red thay vì Gray. Green 5/5 trên Worker với mô phỏng Auth và Firestore, gồm retry sau lỗi, hai yêu cầu đồng thời, bật/tắt giữa chừng, grant hiện hữu, tài khoản cũ và backfill. Cùng auth-bypass-graycode và auth-flow-red-green đạt 9/9. Một lỗi hồi quy liên quan username được khắc phục và kiểm tra việc khôi phục hồ sơ chuyển vào AuthContext. phase5-regression 8/8.
- POST /v1/auth/complete-registration trên Worker images. Xác thực ID token và tài khoản hiện hành. Dùng createdAt của Firebase Auth làm readTime để lấy settings/auth hoặc cờ legacy khi tạo. Không tin ngày, UID hoặc quyền do client gửi. Không cấp nếu bằng chứng thiếu, quyền bị thu hồi, tài khoản không hợp lệ hoặc có grant khác. Không ghi đè. Ghi user_access/{uid} với code/accessCode Gray, grantedBy bypass và grantedAt (ms) cùng bản sao màu trong users bằng transaction. Không đổi Rules hoặc quyền Admin, Blue. Thời hạn truy vấn lịch sử dưới một giờ theo https://firebase.google.com/docs/firestore/reference/rest/v1/projects.databases.documents/batchGet. Sau đó cần xét riêng nếu chưa có grant.
- AuthContext chờ xác nhận trước khi công bố phiên, thử lại tối đa ba lần khi lỗi tạm thời. Auth.jsx bỏ nhánh đăng nhập bỏ qua hoàn tất đăng ký. Vite chuyển tiếp route emulator. Test localhost-auth-e2e và security bổ sung reload, đăng nhập lại, kiểm tra chặn tự cấp và giữ quyền sau khóa. Chưa chứng minh trên emulator thật hoặc UI Admin Panel. Chỉ kiểm soát quyền ứng dụng, không chặn API tạo Firebase Auth trực tiếp. Không tự cấp bù cho tài khoản cũ.
- Backfill chỉ demo loopback. File đầu vào là mảng JSON có uid, createdAt, openedAt, closedAt (ms), evidence (tham chiếu chứng cứ owner kiểm tra). Trình chạy đối chiếu UID, mốc tạo Auth, khoảng bật, hồ sơ và grant. Không tự xác thực nội dung tài liệu evidence. Không đưa dữ liệu thật vào repo. Mặc định chỉ liệt kê. Lệnh trong môi trường sạch với hai emulator demo đang chạy:

  `FIREBASE_PROJECT_ID=demo-zerocoder-r2 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node tools/firebase/backfill-gray.mjs /tmp/approved-demo.json --dry-run`

  Sau duyệt danh sách, thay --dry-run bằng --apply-emulator trên demo. Không có chế độ live. Không chạy backfill trên dữ liệu người dùng.

### Audit tích hợp tại bản giao

- Git main gốc 4ebbc10, giữ các file chưa commit và .claude/worktrees/. Bản giao trong checkout cô lập có thêm các test Retry và đỉnh theo phút được cập nhật song song. Hash cuối thay thế hash tạm, Task 0 47ec078, Task 1 1d31360, Task 2 ea52530. Task 3 là HEAD trong bundle (git bundle list-heads .local/zerocoder-4tasks/zero.bundle HEAD). Không merge, push, deploy hoặc ghi live.
- PASS node --test tests/sql/*.test.mjs tests/images/*.test.mjs tests/regression/*.test.mjs tests/integration/phase3-app.test.mjs 211/211, không bỏ qua. Python unittest discover tests/sql 6/6. database-cheatsheet-e2e --self-test 6/6. verify-database-cheatsheet-source.mjs --source ~/Downloads/sql-commands-cheatsheet-by-lecture.md --examples docs/database-cheatsheet/sql-commands-examples.md khớp 101/101 dòng và 101/101 ví dụ.
- npm run lint 0 lỗi, 116 cảnh báo. npm run build bị EnvGuard từ chối khi còn cờ emulator hoặc thiếu VITE_APP_ENV. Build tĩnh local với cấu hình production cho phép, VITE_IMAGES_ENABLED=true và không có cờ emulator đạt 2.488 module. Không khởi chạy bản build hay gọi dịch vụ live.
- FAIL npm run test:offline do Node 24 không nhận --experimental-permission. PASS 15/15 khi dùng --permission với cùng offline_guard.cjs và bốn test gốc, chỉ cho đọc checkout và node_modules cục bộ. Không sửa runner chung.
- BLOCKED node tools/firebase/run.mjs, database-cheatsheet-e2e.mjs và 3/3 lần sql-playground-e2e.mjs tại listen EPERM 127.0.0.1. Đỉnh từng lượt, ảnh, lỗi 429 thực và ngưỡng 250 ms NOT VERIFIED. firestore-database-rules.test.mjs, localhost-auth-e2e.mjs NOT RUN do thiếu emulator. Runner cục bộ: bash .local/zerocoder-4tasks/verify-local.sh. Chỉ chạy với emulator demo mới, các suite tự khởi tạo dữ liệu test. NOT RUN phase5-staging-smoke và phase5-audit-extended do dùng Staging.

## 2026-12-21 | Database Final Tests | Khôi phục khi Back | BLOCKED

- Local main d80cfd0, Git sạch trước sửa. Owner duyệt D1-D8, 8 ± 4 px dưới sticky trừ giới hạn cuối, chỉ Final. Không sửa CSS, Mid-term, history, Worker, dữ liệu, ngưỡng hoặc timeout. Không push/deploy. GitNexus index bf47a6e, context/impact/detect-changes --scope all BLOCKED do thiếu libssl.3.dylib. Truy vết thủ công theo duyệt. Đã đọc systematic-debugging, không tìm thấy ponytail.
- Baseline Dashboard.jsx:1545 → DatabaseTestsView.jsx:61,480–585,587–592,801. SqlMockTestWorkspace.jsx:483–489 gọi Back, DatabaseTestsView.jsx:574 xóa ID mà không giữ đích dù Next/Previous cập nhật nó ở 575–578. Danh sách bị thay bằng workspace. Tác động thực của đổi chiều cao lên scrollTop (Layout.jsx:8, database-tests.css:145–154,457–467) NOT VERIFIED.
- DatabaseTestsView.jsx lưu UID, ID câu và bộ đề bằng ref, chọn tiếp theo rồi trước đó trong bộ theo filter, hết bộ về đầu kết quả. useLayoutEffect gọi nhánh instant của scrollToListTarget, hiệu chỉnh đến khi ổn định, hủy khi có input. tests/sql/sql-playground-e2e.mjs bổ sung đo trước/trong/sau, ảnh, 17 tình huống, 11 tổ hợp kiểm từng đoạn EN/VI hiển thị đồng thời, reduced-motion, đỉnh cửa sổ 60 giây. Giữ phép kiểm theo phút cũ.
- Red/Green mô phỏng callback React với hooks và hình học giả lập. Q3 → Q7 → Back trước sửa FAIL (0 lệnh cuộn), sau sửa PASS (instant, hiệu chỉnh khi vị trí thay đổi, wheel hủy và render lại không cuộn tiếp). Kiểm hàm chọn đích PASS 849 assertion trên 212 câu và trường hợp mất bộ. Đồng hồ giả PASS phát hiện 60 request chia đều qua hai phút. Đây là kiểm tra ngoại tuyến, không phải số đo trình duyệt.
- Lượt đầu Node FAIL thiếu biến emulator và env-guard quét .claude/worktrees cùng build cũ trong .local/benchmark-q11. Giữ nguyên chúng. Trong bản sao Git sạch cùng diff và DB local, VITE_APP_ENV=local-emulator, VITE_USE_FIREBASE_EMULATOR=true, demo-zerocoder-r2, node --test tests/sql/*.test.mjs tests/regression/*.test.mjs PASS 151/151, 0 skip. python3 -m unittest discover tests/sql PASS 6/6. npm run lint PASS exit 0, 116 cảnh báo. Build đầu thiếu URL allowlist, sau bổ sung thông số build tĩnh cục bộ npm run build -- --outDir tạm PASS 2489 module, không chạy app live. git diff --check PASS.
- E2E Red và Green BLOCKED tại seedLocalSqlR2 (tools/sql/upload-local-r2.mjs:217), Wrangler local listen EPERM 127.0.0.1 cả khi chuyển log sang thư mục tạm. Kiểm riêng listen cổng 0 cũng EPERM, Chrome headless thoát khi mở. 17 ca, 11 tổ hợp, reduced-motion và benchmark trình duyệt NOT RUN. T-H, ảnh, đỉnh request thật, HTTP 429 NOT VERIFIED. Cần chạy lại node tests/sql/sql-playground-e2e.mjs trong môi trường cho phép localhost. Không kết luận nghiệm thu UI.
- .git/index.lock checkout gốc bị EPERM. Tạo một commit ở bản sao local và xuất bundle, giữ nguyên ba file sửa ở checkout gốc.

## 2026-12-21 | Thay dấu gạch trong nội dung hiển thị | BLOCKED

- Baseline main d80cfd0, ba file chưa commit khớp từng byte với commit Back SQL 0d3bf65. Bản sao local lấy 0d3bf65 làm cha, chỉ commit riêng task dấu gạch. Không ghi workers/, CSS, lock, dataset, notebook, Firestore hoặc dịch vụ live. Không push/deploy. GitNexus index bf47a6e, impact và detect-changes BLOCKED vì thiếu libssl.3.dylib. Truy vết thủ công DatabaseTestsView, finalSetLabel, DatabaseCheatsheetView, loadDatabaseTestAnswer, SqlMockTestWorkspace và compareSqlResultSequence.
- D1-D10. Script Python độc lập dùng git show và thư viện chuẩn đối chiếu từng ký tự, PASS 660 dấu trong 39 file ứng dụng (gồm 6 public/problems.json), 41 dấu test. Ngoài đổi dấu chỉ cập nhật kỳ vọng text test (hash thẻ cũ, checkpoint Exercise và Explain lec11 #18) và nhật ký này. 0 dấu còn lại trong phạm vi đã duyệt. 28 dấu giữ trong src gồm 22 dấu comment kỹ thuật/CSS, 3 regex tương thích, 3 comment SQL db-ex2-q08/q29. tools/sql/build-tests-index.mjs sinh lại index, PASS 18 bộ, 212 ID Final đúng thứ tự và 4 bộ Mid-term 49 câu.
- db-lec11-q10: sửa hai đề và 3 nhãn SQL. Chạy SQL đáp án qua SQLite WASM của web trên AdventureWorksDW2019.sqlite, SHA-256 7d0f3a0186341a4b4231de7d82a6da7bdc649c9956b64bc12c4e265933af2895 khớp manifest. Sinh từ EXECUTE 1662 dòng không cắt (20-29 có 181, 30-39 có 241, 10-19 có 0). Chạy lại SQL qua grader PASS với dấu mới, thử bản cũ bị từ chối. Thay đổi expected chỉ đúng 422 ký tự.
- Red FAIL trước sửa với test nhãn, 66 prompt và SQL Lecture 11. Sau sửa xuất hiện sai khác hash Cheatsheet, checkpoint Exercise và dòng Explain 18 Lecture 11. Cập nhật phía kỳ vọng theo dấu mới, giữ kiểm hash nguồn và toàn bộ assertion. Local demo node --test tests/sql/*.test.mjs tests/ai/*.test.mjs tests/regression/*.test.mjs PASS 176/176, 0 skip. Python SQL PASS 6/6. Cheatsheet self-test PASS 6/6, đối chiếu nguồn PASS 101/101 dòng sau quy đổi ô Explain nói trên và 101/101 ví dụ. Search ngoại tuyến PASS nhãn Quiz 11, Q10 EN và VI, 1-12, Lectures 01-11 và tách nhãn bằng cả ba dấu. Không thêm quy đổi query tìm kiếm nguyên văn dùng dấu cũ. Lint PASS exit 0, 116 cảnh báo. Build tĩnh local PASS 2489 module.
- SQL Playground, AI Panel BLOCKED tại Wrangler R2 local, Cheatsheet và Auth BLOCKED tại Firebase Emulator (listen EPERM 127.0.0.1). Chrome headless SIGABRT. Midnight 1280 và 375 EN/VI NOT VERIFIED. Chưa nghiệm thu trình duyệt.

## 2026-12-21 | SQL Playground E2E 08-unsolved | BLOCKED

- Baseline main 6795f3f (sau 0d3bf65), sạch trước sửa, ahead 2. Bằng chứng máy owner trước sửa: Back 01-07 PASS theo báo cáo (8,4-9,2 px và giới hạn đáy Lecture 12 Q12). 08 FAIL tại tests/sql/sql-playground-e2e.mjs:393-394. Đã đọc sql-back-81746/01-quiz11-during.png, 08-unsolved-before.png và .local/sql-e2e/timeout-1797864151055.png. Q3 hiện đúng, editor đã mount, con trỏ ở dòng 1, gợi ý hiện giống bước 01 trước khi có bước 07. Trạng thái owner ghi nhận adventureworks đã nạp, Run bật.
- Nguyên nhân script. Helper vốn dùng cho SqlPlaygroundView.jsx:614 (không khai báo placeholder) nay được gọi ở 08 cho SqlMockTestWorkspace.jsx:885. CodeMirror @codemirror/view/dist/index.js:10049-10060,10081-10090 chèn .cm-placeholder có text khi doc.length bằng 0. Đọc innerText cả editor khiến điều kiện rỗng sai trước insertText. Không có bằng chứng lỗi app ở timeout này. Không sửa app, filter, timeout, benchmark hay Worker.
- tests/sql/sql-playground-e2e.mjs:303-306,392-417 xác nhận qid và placeholder ở 08, chọn duy nhất editor khả dụng, đọc các dòng bỏ riêng widget trên bản sao, kiểm focus, kết nối DOM và nội dung sau nhập. Giữ 5000ms cho điều kiện xóa. Thêm captureMidnight ở Auth trước nhập mật khẩu, Tests, Lecture 11 Q10 hai đoạn EN/VI sau benchmark, About. Auth và About chỉ có giao diện tiếng Anh. 1280×800 và 375×812, khôi phục theme và viewport.
- Kiểm tra ngoại tuyến PASS 12 assertion cho điều kiện mới dùng EditorState và widget CodeMirror thật với DOM mô phỏng, bao gồm SQL trùng nguyên văn gợi ý, nhiều dòng, mất focus và tháo editor. SQL Q3 từ fixture chạy trên adventureworks.sqlite khớp SHA-256 manifest, grader PASS [2171.2942, 0.8565]. Hàm lọc Unsolved và chọn đích thực trong DatabaseTestsView cho Q3 trước giải, Q4 sau giải. Node SQL + AI + regression PASS 176/176, 0 skip. node --check và git diff --check PASS.
- npm run lint PASS exit 0 trên bản trích Git d80cfd0, 0d3bf65, 6795f3f và bản sửa, đều 116 cảnh báo. SHA-256 danh sách cảnh báo sắp xếp bỏ số dòng/cột giống nhau 522999e9aa7b2b04228c47ee90b8be7e6932f53b8df9102eba2298e649eabef6. GitNexus impact/detect-changes BLOCKED thiếu libssl.3.dylib, đã truy vết thủ công checkBack → visit → setEditorSql và runSql → setEditorSql.
- Bốn lần chạy đúng thứ tự SQL Playground → Database Cheatsheet → localhost Auth qua emulators:exec demo → AI Panel đều BLOCKED do listen EPERM trên 127.0.0.1 (Wrangler R2, Firebase 14400, Firebase 9099, Wrangler R2). Cổng ngẫu nhiên cũng EPERM, Chrome headless SIGABRT. Back 08 sau sửa, phần còn lại và ảnh mới NOT VERIFIED. Checkout gốc không ghi được .git/index.lock, commit riêng ở bản sao cùng diff, xuất bundle. Không push/deploy, không dùng live.

## 2026-12-21 | Nghiệm thu local và Firebase CLI cho AI Panel | BLOCKED

- Máy owner main 145c379: SQL Playground PASS gồm Back 17 tình huống, 11 tổ hợp, 08-unsolved về db-quiz11-q04 gap 8,421875 px, rollingPeak 6/60s, 0 Worker 4xx/5xx, 0 page error, benchmark PASS. Ảnh midnight-86345 và sql-back-86345. Database Cheatsheet PASS dashboard, modal Mid-term, modal SQL, Programming, copy/rerun và kiểm âm 409. Auth PASS 14 kiểm tra, exit 0.
- AI Panel máy owner FAIL trước kịch bản do MODULE_NOT_FOUND .../null. 145c379 tests/ai/ai-panel-e2e.mjs:73-78 chỉ tìm biến cấu hình hoặc đường dẫn Windows. Dòng 295-305 truyền null vào node, tiếp tục chờ 120s. Tái hiện trả null khi unset FIREBASE_CLI_PATH. Script sửa tìm firebase qua PATH trên POSIX, giữ ưu tiên đường dẫn đã cấu hình, báo sớm nếu thiếu hoặc tiến trình emulator dừng. Không đổi timeout.
- PASS thử resolver không biến môi trường (firebase --version 15.39.0 exit 0 từ thư mục tạm), đường dẫn tường minh, và trường hợp không có CLI. PASS node --check, 25/25 Node AI, lint exit 0 với 116 cảnh báo. AI E2E sandbox BLOCKED ở seed R2 local do listen EPERM 127.0.0.1, UI AI NOT VERIFIED. GitNexus thiếu libssl, rà caller thủ công. Git gốc bị chặn index.lock, commit riêng qua bundle. Không push, deploy hay gọi môi trường live.

## 2026-12-21 | Staging Preview | BLOCKED

- main sạch trước kiểm tra, HEAD afe7ee6. git fetch origin BLOCKED do .git/FETCH_HEAD EPERM, --no-write-fetch-head không phân giải được github.com. Đọc GitHub trực tiếp xác nhận claude/staging-preview-build = 1640d7303058ee0e14c0c36951497d1d04ff770a khớp ref local.
- git merge-base --is-ancestor origin/claude/staging-preview-build afe7ee6 FAIL (exit 1). Tổ tiên chung ecab8af, 79 commit riêng phía main và 3 phía Preview. git log afe7ee6..origin/claude/staging-preview-build --oneline --stat và git patch-id --stable xác nhận từng cặp bản vá tương đương: 1640d73/4a928fd (Vercel Preview), 6f7e467/a7bcd5b (AI proxy), 03b50cd/8b99b88 (Firebase Staging).
- Dừng theo mục 3. Không chạy test/lint/build, không push, merge, rebase, deploy hoặc thay đổi cấu hình. Nghiệm thu Preview NOT VERIFIED. Không có deployment mới để rollback.

## 22/12/2026 | Đồng bộ tiến độ | Đ1–Đ5 local | quyết định trước code
- Owner duyệt 01:47 VN. main 94d477a sạch. Đã đọc AGENTS, CLAUDE, contract, master plan, toàn bộ ledger và plan trong chat. Phạm vi riêng sau Session 1, không đổi quyết định cũ. GitNexus bf47a6e cũ 33 commit, thiếu libssl.3.dylib. Đã rà caller thủ công Dashboard, Workspace, DatabaseTestsView, MidtermQuizWorkspace, SqlMockTestWorkspace, SqlPlaygroundView, useSqlWorkspace, GlobalHeader, rules. Không tìm thấy using-superpowers, systematic-debugging, test-driven-development, verification-before-completion, ponytail, impeccable trong catalog và thư mục skills kiểm tra. Áp dụng kiểm thử đỏ rồi xanh, kiểm chứng lại, sửa tối thiểu.
- Theo phụ lục master plan. Transaction merge từng trường theo thời điểm thao tác + ID, số sai tuyệt đối. Mốc reset giữ solved hiện hữu. Legacy chỉ bổ sung thiếu. Hàng đợi IndexedDB project/UID qua reload vì giao dịch không chờ offline, giữ getFirestore. Đọc khi mở/focus để hạn chế quota. Draft xung đột lưu IndexedDB tải qua chỉ báo. Admin chỉ đọc tổng hợp mới. Đo emulator gồm tối đa 4 đọc member mỗi ghi. Đ6 chưa duyệt, rules trước code.

### Đồng bộ tiến độ Đ1 | local
- PASS 154/154, lint 0 lỗi 116 cảnh báo, build PASS. Red thiếu resolve.js, Green 3/3. Lần đầu thiếu biến môi trường, env-guard quét cả .local/benchmark-q11, bản sao cần GIT_DIR cho git show. Chạy lại với local-emulator và Git tạm. Thêm test rules riêng, chưa xác minh emulator.
- Kiểm tra bản sao sạch chỉ gồm file tracked + delta task, liên kết node_modules, SQLite local, Git lịch sử. Node --test tests/firebase/progress*.test.mjs tests/sql/*.test.mjs tests/regression/*.test.mjs, npm run lint, build local-benchmark, git diff --check. Emulator/security/E2E NOT RUN (listen EPERM). GitNexus detect-changes BLOCKED libssl, rà diff thủ công. Git gốc chặn index.lock nên commit riêng trong Git tạm cùng cây file, xuất bundle.

### Đồng bộ tiến độ Đ2 | local
- Sau 3a320f9. Mid-term, Final dùng cache theo field. Dữ liệu IDB cũ chỉ đọc khi nhập. JSON giữ cả matching/ordering. Reset giữ solved, mốc r_ chặn thao tác trước đó. Chỉ báo theo ngôn ngữ trình duyệt và tải conflict JSON. Test mới Red thiếu database.js, Green 155/155. Lint 0 lỗi 116 cảnh báo, build PASS. UI sáu theme/mobile NOT VERIFIED.
- Kiểm tra bản sao sạch chỉ gồm file tracked + delta task, liên kết node_modules, SQLite local, Git lịch sử. Node --test tests/firebase/progress*.test.mjs tests/sql/*.test.mjs tests/regression/*.test.mjs, npm run lint, build local-benchmark, git diff --check. Emulator/security/E2E NOT RUN (listen EPERM). GitNexus detect-changes BLOCKED libssl, rà diff thủ công. Git gốc chặn index.lock nên commit riêng trong Git tạm cùng cây file, xuất bundle.

### Đồng bộ tiến độ Đ3 | local
- Sau 87ffbac. Chỉ SqlPlaygroundView bật đồng bộ trong hook dùng chung, mỗi editor và saved query một document riêng. Lịch sử local. Đánh dấu xóa bằng null để chặn nhập lại. Test Red thiếu playground.js rồi Green 156/156, lint 0 lỗi 116 cảnh báo, build PASS.
- Kiểm tra bản sao sạch chỉ gồm file tracked + delta task, liên kết node_modules, SQLite local, Git lịch sử. Node --test tests/firebase/progress*.test.mjs tests/sql/*.test.mjs tests/regression/*.test.mjs, npm run lint, build local-benchmark, git diff --check. Emulator/security/E2E NOT RUN (listen EPERM). GitNexus detect-changes BLOCKED libssl, rà diff thủ công. Git gốc chặn index.lock nên commit riêng trong Git tạm cùng cây file, xuất bundle.

### Đồng bộ tiến độ Đ4 | local
- Sau 552c2d5. Programming giữ user_progress, code_drafts, bổ sung metadata, nhập solved thiếu và chỉ nhập cờ localStorage sau xác nhận. Không gán cờ chung tự động. Test Red thiếu programming.js, Green 186/186 (thêm tests/ai/*.test.mjs tests/editor/*.test.mjs), build PASS, lint 0 lỗi 114 cảnh báo sau sửa.
- Kiểm tra bản sao sạch chỉ gồm file tracked + delta task, liên kết node_modules, SQLite local, Git lịch sử. Node --test tests/firebase/progress*.test.mjs tests/sql/*.test.mjs tests/regression/*.test.mjs, npm run lint, build local-benchmark, git diff --check. Emulator/security/E2E NOT RUN (listen EPERM). GitNexus detect-changes BLOCKED libssl, rà diff thủ công. Git gốc chặn index.lock nên commit riêng trong Git tạm cùng cây file, xuất bundle.

### Đồng bộ tiến độ Đ5 | local
- Sau 978080f. Kiểm tra độc lập public API với SDK giả, không import thuật toán merge. Đã tái hiện Red và sửa lỗi đọc thành công che lỗi ghi, draft gặp đồng hồ chậm và thiếu mốc hoạt động khi chỉ chỉnh draft. Kiểm tra trường hợp thao tác cũ, hai thiết bị, UID, reset, reload, nhập lặp, retry và xung đột. Mốc hoạt động tối đa mỗi 5 phút theo course. Phụ thuộc đồng hồ máy, không đảm bảo thứ tự tuyệt đối nếu lệch giờ. Conflict cục bộ trong zerocoder_progress_v1/fields theo project + UID + course, nút tải JSON. Nếu IndexedDB không dùng được thì hiển thị lỗi, không bảo đảm khôi phục qua reload.
- PASS local 196/196 cùng lệnh Đ4, không cộng chồng các đợt. npm run lint 0 lỗi 114 cảnh báo. ZC_LOCAL_BENCHMARK_BUILD=true npm run build -- --mode local-benchmark --outDir thư mục tạm PASS. node --check hai file security và E2E PASS. git diff --check PASS.
- Đo SDK giả đọc/ghi (Database, Programming): danh sách 1/0, 2/0; mở draft 1/0; solved lần đầu kèm hoạt động 1/1, 1/2; lặp lại 0/0; flag, bỏ flag, sai, gõ rồi Back 1/1 mỗi thao tác; Mid-term 2/1; Playground editor 1/1 trong cửa sổ hoạt động. Cộng trần 4 đọc member mỗi ghi, chưa tính retry, migration, quay lại tab. Draft đầu tiên có thể thêm 1 đọc + 1 ghi hoạt động. Không phải số đo Firebase.
- NOT RUN emulator, security, E2E SQL/AI, UI, quota thật (probe listen 127.0.0.1 EPERM). Chạy với JAVA_HOME JDK 21, FIREBASE_CLI_PATH, WRANGLER_SEND_METRICS=false, VITE_APP_ENV=local-emulator, VITE_USE_FIREBASE_EMULATOR=true. firebase emulators:exec --only auth,firestore --project demo-zerocoder-r2 "node --test --test-concurrency=1 tests/firebase/security.test.mjs tests/integration/firestore-database-rules.test.mjs" rồi node tests/sql/sql-playground-e2e.mjs và node tests/ai/ai-panel-e2e.mjs. Đã thêm đo SDK trong test security, trần member là dự toán. Đ6 NOT RUN. Phải duyệt riêng, deploy rules trước code trên zerocoder-staging, nghiệm thu rồi mới xét Production theo cùng thứ tự.
- Kiểm tra bản sao sạch chỉ gồm file tracked + delta task, liên kết node_modules, SQLite local, Git lịch sử. Node --test tests/firebase/progress*.test.mjs tests/sql/*.test.mjs tests/regression/*.test.mjs, npm run lint, build local-benchmark, git diff --check. Emulator/security/E2E NOT RUN (listen EPERM). GitNexus detect-changes BLOCKED libssl, rà diff thủ công. Git gốc chặn index.lock nên commit riêng trong Git tạm cùng cây file, xuất bundle.

### Đồng bộ tiến độ | Sửa migration draft cũ trước Production | local
- Owner duyệt phạm vi 22/12/2026 17:35 VN (chỉ local, một commit, không push/deploy). Baseline 3936b5b sạch. GitNexus NOT RUN (môi trường không có CLI), rà caller thủ công: importTests ← DatabaseTestsView, importWorkspace ← useSqlWorkspace, load/loadWorkspace, createProgress ← client.js. Superpowers, ponytail không có trong môi trường, áp dụng đỏ rồi xanh và sửa tối thiểu.
- Nguyên nhân: engine.put bỏ qua dữ liệu cũ khi đã có dòng cùng khóa (`legacy && old`). Kho cũ đọc chậm hơn cloud thì draft trên máy mất dấu. Tái hiện trên trình duyệt ở 1000 và 3000 ms, không xảy ra ở 0 và 300 ms.
- Sửa: importOnce trong engine.js, mỗi nguồn (tests, playground) nhập một lần theo project + UID. Dòng nhập và dấu `imported_` ghi chung một giao dịch IndexedDB (cache.saveRows), chỉ ở máy. Draft khác nội dung vào vùng conflict hiện có, khóa cố định theo câu và nội dung. Bỏ qua mốc reset, giá trị đã xóa và SQL mẫu chưa sửa. load/loadWorkspace thêm strict để lỗi đọc hiện trạng thái lỗi và nhập lại khi thử lại. Caller khác giữ nguyên.
- PASS: Red 13 lỗi rồi Green 32/32 test progress, 212/212 node test (0 skip), rules emulator 16/16, lint 0 lỗi 114 cảnh báo (bằng trước sửa), build local-benchmark, SQL Playground E2E gồm ca mới kho cũ chậm 1000 ms. Chạy nâng cấp thật 94d477a sang bản này cùng origin và profile trên Chromium + emulator PASS 7/7.
- Không sửa: đáp án Mid-term dạng mảng/object ở 94d477a chưa từng được lưu nên không khôi phục được, không phải lỗi mới. Check sai của dữ liệu cũ vẫn theo máy ghi trước.
- Giới hạn: nếu rollback về frontend cũ rồi nâng cấp lại, dữ liệu làm trong lúc rollback không tự nhập vì đã có dấu, nhưng vẫn còn trong kho cũ. Trình duyệt từng mở 3936b5b (chỉ Staging) có thể sinh một lần bản xung đột cho draft đã sửa. Safari, máy thật, Staging, Production NOT VERIFIED.

### Đồng bộ tiến độ | Chuyển rồi dọn user_progress | local
- Owner yêu cầu 23/12/2026 01:13 VN: tự chép sang chỗ mới rồi xoá dữ liệu ở field cũ. Baseline 9cfab36. GitNexus NOT RUN (môi trường không có CLI), rà caller thủ công: progressBackend ← client.js và test, user_progress chỉ còn dùng trong firestore.js và rules.
- Khi đọc tổng hợp Programming, field cũ chỉ bị xoá nếu bản trong programming_progress vừa đọc từ server đã là true. Field chưa chép được nhập như trước và dọn ở lần đọc sau. Lỗi khi dọn không chặn việc đọc. App thôi ghi vào user_progress. firestore.rules không đổi, document rỗng được giữ vì rules cấm xoá document.
- PASS local: Red 4 lỗi rồi Green, rules emulator 17/17 (gồm ca chuyển mới), lint 0 lỗi 114 cảnh báo, build local-benchmark. Node test 192 đạt, 23 lỗi trùng danh sách với baseline (thiếu .local/sql-dbs), 3 bỏ qua.
- Giới hạn: sau khi dọn, rollback về 94d477a sẽ thiếu câu đã giải. Mốc rollback an toàn là 9cfab36 hoặc b6aede5. Người chưa mở lại Programming vẫn còn dữ liệu ở user_progress. Staging, Production NOT VERIFIED.

## 23/12/2026 | Theme Giáng sinh | local
- Owner duyệt triển khai 23/12/2026. Baseline 43ba820 sạch. Đã chốt: bật cho mọi người đã đăng nhập, bản sáng cho Daylight/Blush/Amber, bản tối cho Midnight/Oceanic/Carbon. GitNexus NOT RUN (môi trường không có CLI), rà caller thủ công: `settings.theme` chỉ được đọc ở SettingsContext, SettingsModal và `getCodeTheme` (bỏ qua tham số).
- Hiện từ 23/12/2026 đến hết 01/01/2027 theo giờ máy. `zerocoder_settings.theme` không bị ghi đè, lựa chọn Giáng sinh nằm ở `christmas` và `festiveDecor`, nên hết dịp hoặc rollback là về theme cũ. Gỡ sau dịp lễ: `christmas.css`, `FestiveDecor.jsx`, `christmasSeason.js` và các chỗ gọi.
- PASS local (Chromium, đăng nhập giả): Red rồi Green 5/5 test mới; 6 theme cũ giống từng pixel ở trang chủ và Database Cheatsheet khi tắt Giáng sinh; header không đổi ở 375/768/1280/1440 px; bấm được thẻ khóa học và Notes; Check đúng/sai chạy bằng Pyodide thật, phân biệt bằng chữ và biểu tượng.
- NOT VERIFIED: Firebase thật, Safari, máy thật, SQL Playground có dữ liệu, PDF, Admin, AI diff, Staging, Production.

### Theme Giáng sinh | Màu dark mới, lần vào đầu, ngày kết thúc | local
- Owner yêu cầu 23/12/2026: bản dark đổi sang xám đêm, nút đỏ (phương án A); mỗi user lần vào web kế tiếp mở trang chủ với theme Giáng sinh; theme chỉ chạy đến hết 31/12/2026 (thay mốc 01/01 ở trên); kiểm định UI bằng Impeccable. Baseline ee89666. GitNexus NOT RUN (môi trường không có CLI), rà caller thủ công: `ProtectedRoute` chỉ dùng trong App.jsx.
- Lần vào đầu: `ProtectedRoute` đưa về `/` một lần cho mỗi tài khoản trên mỗi trình duyệt, dấu ở localStorage `zerocoder_christmas_intro_2026:<uid>`. Ai đã tắt theme (`christmas: 'off'`) được bật lại đúng một lần này; công tắc trang trí giữ nguyên lựa chọn. Trình duyệt chặn localStorage không bị kẹt ở trang chủ.
- PASS local (Chromium, đăng nhập giả): regression 27/27, editor 4/4, lint 0 lỗi 114 cảnh báo, build local-benchmark; đi thử lần 1 về trang chủ, lần 2 mở đúng link, 01/01/2027 về theme cũ. Impeccable 4.13.20 (`audit`, chạy ngoài repo): 5 trang x 2 theme x 1280/390 px và bảng Settings; đã sửa chữ gợi ý ô tìm kiếm, màu Code trên nền sáng và `aria-pressed`. Phần có sẵn của app chưa sửa: nhãn ACTIVE 10.88px, nút đóng Settings 20px, cheatsheet nhảy từ h2 sang h4.
- NOT VERIFIED: Firebase thật, Safari, máy thật, SQL Playground có dữ liệu, PDF, Admin, AI diff, Staging, Production.

## 25/12/2026 | Notes: mở lại đúng note cũ, không sinh note trống | local
- Nguyên nhân: trình duyệt chưa có notes trong localStorage tạo một "New note" trống, chọn luôn note đó, rồi `pagehide`/migration đẩy nó lên Firestore. Mỗi trình duyệt mới hoặc lần xóa dữ liệu web thêm một note trống. Baseline d91862c. GitNexus NOT RUN (môi trường không có CLI), rà caller thủ công: `notesStorage` được dùng ở `Notes.jsx` và `legacyMigration.js`.
- Note tạm nay chỉ nằm trong bộ nhớ (`placeholder`) tới khi có sửa đổi. Note dùng gần nhất lưu theo uid ở localStorage `zerocoder_last_note_<uid>`; nếu không có thì mở note có nội dung sửa gần nhất. Note trống đã có trên cloud giữ nguyên.
- PASS local (Chromium, Firebase Emulator): `notes-panel-e2e` bước 6 Red trên d91862c (mỗi trình duyệt mới thêm 1 note), Green sau khi sửa; `notes-reopen` 5/5.
- NOT VERIFIED: Safari, máy thật, Staging, Production.

### Notes | Nút dọn note trống | local
- Owner yêu cầu 25/12/2026: thêm nút dọn hết note trống cũ. Thư viện Notes hiện "Delete N empty notes" khi có note trống; note có tiêu đề, chữ, tag hoặc ảnh được giữ. Có hỏi xác nhận, xóa mềm qua `deleteNoteInFirestore`, lỗi server thì khôi phục.
- Dòng note trong thư viện không còn bị bóp dẹt khi có nhiều note (`flex-shrink: 0`).
- PASS local (Chromium, Firebase Emulator): `notes-panel-e2e` bước 7, gồm hủy, xác nhận, giữ note có nội dung và không quay lại sau khi tải lại trang.
