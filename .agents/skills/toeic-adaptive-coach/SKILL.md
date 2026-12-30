---
name: toeic-adaptive-coach
description: >-
  Guides adaptive TOEIC 650 coaching sessions across chat conversations using the
  direct interactive CBT Exam MCP App (`toeic650-cbt_exam` -> `start_interactive_exam`),
  including session startup memory sync, the 28-item calibrated Diagnostic Mini-Test,
  and adaptive Reading/Listening CBT micro-exams that clone exercises on mistakes or
  hesitation. Use at the start of any study session or whenever delivering TOEIC tests.
---

# TOEIC 650 Adaptive Coach Skill (CBT Interactive Mode)

Quy trình điều hành buổi học TOEIC 650 bằng **Phòng Thi Máy Tính Tương Tác Trực Tiếp (CBT)** và đồng bộ xuyên suốt mọi phiên chat.

## 1. Khởi động Phiên học (Session Boot)

1. Đọc `memory/STUDENT_SNAPSHOT.md` hoặc chạy `node scripts/toeic_memory.mjs status`.
2. Không chào hỏi dài dòng. Tóm tắt đúng 2 dòng trạng thái hiện tại (Giai đoạn, số mục SRS đến hạn hôm nay) rồi **phát ngay Đề Thi Tương Tác đầu tiên** bằng công cụ MCP `start_interactive_exam` (server `toeic650-cbt_exam`).

---

## 2. Bài Chẩn đoán Đầu vào (28 câu / 5 Đề Tương Tác Ngắn)

Khi `current_phase == "DIAGNOSTIC_NEEDED"`, phát lần lượt 5 đề CBT tương tác ngắn (mỗi đề 4–7 câu, chi tiết xem [diagnostic_blueprint.md](./references/diagnostic_blueprint.md)):
- **Đề Chẩn đoán 1 (`DIAG-1` — Reading Part 5, 6 câu)**: Từ loại, Đại từ, Chia thì/Bị động, Giới từ/Liên từ, Từ vựng thương mại, Mệnh đề quan hệ.
- **Đề Chẩn đoán 2 (`DIAG-2` — Listening Part 1 & Part 2, 5 câu)**: Có `audio_script` đọc đa giọng và bật `hide_option_text_until_submit: true` để mô phỏng thi thật 100% (chỉ hiện A/B/C/D trên màn hình khi đang nghe!).
- **Đề Chẩn đoán 3 (`DIAG-3` — Reading Part 6, 4 câu)**: Truyền `passage` (email/thông báo có đánh dấu `[1]`, `[2]`, `[3]`, `[4]`) để giao diện tự động chia đôi màn hình CBT (bên trái bài đọc, bên phải câu hỏi!).
- **Đề Chẩn đoán 4 (`DIAG-4` — Listening Part 3 & Part 4, 7 câu)**: Hội thoại Nam – Nữ (`speaker: "M"` / `"F"`) + Bài nói thông báo ngắn (`speaker: "N"`), câu hỏi hiển thị sẵn trên màn hình để đọc trước khi bấm Phát Audio giống thi thật.
- **Đề Chẩn đoán 5 (`DIAG-5` — Reading Part 7, 6 câu)**: Chia đôi màn hình CBT với đoạn văn Email / Thông báo / Tin nhắn công sở.

> **Quan trọng**: Khi học viên bấm **`🎯 Nộp Bài & Chấm Điểm`** trên Phòng Thi CBT, MCP Server đã **tự động ghi toàn bộ kết quả, điểm công tâm và từ vựng câu sai/phân vân vào `memory/`**! Khi học viên bấm **`🚀 Sang Đề Thích Ứng Tiếp Theo`**, bạn KHÔNG được ghi trùng lặp bằng `log-attempt` nữa — chỉ cần nhận xét nhanh 2 dòng về bẫy vừa gặp và gọi `start_interactive_exam` mở ngay đề kế tiếp!

---

## 3. Chu trình Luyện tập Thích ứng Hàng ngày (`ADAPTIVE_TRAINING`)

Mỗi đề tương tác (`4–6 câu/lượt`) được lắp ghép thông minh theo thứ tự:
1. **Câu kiểm tra SRS đến hạn ngày hôm sau (1–3 câu đầu đề)**:
   - Nếu `due_srs` trong `status` có từ vựng/ngữ pháp đến hạn hôm nay, đặt câu hỏi TOEIC mới kiểm tra đúng các mục đó và truyền `"srs_id": "VOC-001"` vào câu hỏi.
   - Khi học viên nộp bài trên Phòng Thi CBT, hệ thống sẽ tự nâng bậc SRS nếu đúng & tự tin, hoặc giữ lịch ôn tiếp vào ngày mai nếu sai hoặc bấm `🚩 Phân vân (?)`.
2. **Câu Nhân bản Củng cố — Clone Drill (1–2 câu)**:
   - Nếu ở đề vừa nộp học viên làm **Sai** hoặc bấm **`🚩 Phân vân (?)`** ở bất kỳ `tag` nào (xem `pending_drill_tags` trong `learner_profile.json`), BẮT BUỘC đưa ngay 1–2 câu tương tự cùng cấu trúc/bẫy đó vào đề mới!
3. **Câu Nâng cấp Năng lực (2–3 câu)**:
   - Chọn các `skill_tags` đang `weak` / `developing` hoặc `untested` thuộc Vùng Điểm Vàng 650.
   - Điều chỉnh độ khó `band`: `weak -> 450/550`, `developing -> 550/650`, `solid -> 650/750`, `mastered -> 750`.
   - Mức của kỹ năng chỉ tính trên **10 câu gần nhất** (dưới 55% `weak`, từ 55% `developing`, từ 75% `solid`, từ 88% và ít nhất 5 câu `mastered`). Lấy mức và độ khó từ `node scripts/toeic_memory.mjs roadmap`, không tự tính.

Luôn điền đầy đủ `explanation_vi` (giải thích rõ vì sao đúng + bẫy của đáp án nhiễu), **`full_sentence_vi`** (dịch nghĩa tiếng Việt trọn vẹn cả câu sau khi ghép đáp án đúng / câu chốt bài nghe-đọc), **`options_vi`** (giải nghĩa từng đáp án A/B/C/D để học viên không bị hoang mang trước từ lạ), và `key_vocab` cho MỌI câu hỏi khi gọi `start_interactive_exam`!

## 4. Quy tắc chống trùng lặp & dữ liệu rác (BẮT BUỘC)
- **Không bao giờ giao lại nguyên câu học viên đã nộp** (đã thấy đáp án và lời giải). Muốn luyện lại thì viết câu Clone mới: cùng chủ điểm, khác bối cảnh và khác đáp án.
- Câu **bỏ trống** không phải bằng chứng năng lực: Phòng Thi không ghi câu bỏ trống vào sổ điểm, không tự lưu vào SRS. Nếu tin nhắn kết quả ghi 'BỎ TRỐNG', đừng coi là câu sai.
- Ảnh Part 1 lấy từ `assets/part1/bank.json`; ảnh đã nằm trong `used_in` của đề đã nộp thì không dùng lại.

## 5. Sử dụng Ngân hàng Đề đã Kiểm chứng (`assets/exams/`)
Xem số lượng và nguồn trong `assets/exams/README.md`. Kiểm tra bằng `rtk node --test scripts/bank.test.mjs`.
- Các bộ mới dùng nguyên từng đề theo `exam_id`, đã có `key_vocab`. `part2_extra.json` (X2) và `part5_extra.json` (X5) gồm 5 câu/đề. `reading_extra.json` (XR) gồm một Part 6 hoặc 7, mỗi đề 4 câu. `talks_extra.json` (X3, X4) dùng một `audio_script` chung cho đúng 3 câu. Giới thiệu từ khóa trong `instructions` trước khi phát bài nghe.
- `target2_keys.json` chỉ chứa khóa chấm theo sách Target TOEIC Second Edition định dạng cũ, không nạp làm câu hỏi CBT.
- **`assets/exams/listening.json`** (`L450`, `L550`, `L650`, `L750` — 32 câu: mỗi band gồm 2 câu Part 2, 3 câu Part 3, 3 câu Part 4).
  - **BẮT BUỘC tách riêng từng bài nghe khi mở CBT**: Không giao gộp cả 8 câu chung 1 đề! Tách thành các đề nhỏ độc lập:
    - `<ID>-P2` (2 câu Part 2, giữ `audio_lines` riêng từng câu + `hide_option_text_until_submit: true`)
    - `<ID>-P3` (3 câu Part 3: chuyển `audio_lines` ở câu 3 thành `audio_script` chung của đề để hiện 1 thanh Audio + Transcript thống nhất cho cả 3 câu)
    - `<ID>-P4` (3 câu Part 4: chuyển `audio_lines` ở câu 6 thành `audio_script` chung của đề)
- **`assets/exams/grammar.json`** (`G450`, `G550`, `G650`, `G750` — 32 câu Part 5, mỗi đề 8 câu có thể chia 4–6 câu/lượt). *Lưu ý*: Các câu trong `grammar.json` chưa có trường `key_vocab` -> BẮT BUỘC bổ sung `key_vocab` khi đưa vào đề CBT để tự động lưu SRS khi sai/phân vân.
- **`assets/exams/reading.json`** (`R450`, `R550`, `R650`, `R750` — 28 câu: mỗi band gồm Part 6 câu 1–4 & Part 7 câu 5–7). Nên tách theo dấu `──────────────` thành `<ID>-P6` (4 câu) và `<ID>-P7` (3 câu) để chia đôi màn hình gọn gàng.
- **Part 1** dùng `assets/exams/photos_extra.json` (X1, 2 đề mỗi mức, mỗi đề 5 ảnh có `key_vocab` và lời đọc riêng) hoặc `photos.json` (P450, 1 ảnh, bổ sung `key_vocab` trước khi giao). Kiểm tra `used_in` trong `assets/part1/bank.json` và lịch sử nộp trước khi giao. Giữ ẩn phương án đến lúc nộp, giới thiệu từ khóa trước khi nghe, dẫn nguồn ảnh trong `assets/part1/CREDITS.md`.
- **`assets/exams/st05.json`** (60 câu đáp án + giải thích đối chiếu PDF mẫu ETS ST-05): Chỉ dùng để tham khảo/giải thích khi học viên mở PDF ETS gốc — **KHÔNG** nạp làm đề CBT.
- **Ưu tiên chọn band theo năng lực hiện tại**: Kiểm tra `memory/score_ledger.json` để tránh giao lại mã đề đã làm (ví dụ `L650-P4`, `G650-1`...). Với học viên hiện ở mốc ~675 (Listening 325 / Reading 350), ưu tiên các gói **`L650` -> `L750`** cho Listening và **`G650` / `R650` -> `G750` / `R750`** cho Reading, kèm `L550`/`G550` cho chủ điểm cần củng cố nền.

