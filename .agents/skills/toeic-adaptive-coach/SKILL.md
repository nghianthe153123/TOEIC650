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
   - Điều chỉnh độ khó `band`: `weak -> 450/550`, `developing -> 550/650`, `solid -> 650/750`.

Luôn điền đầy đủ `explanation_vi` (giải thích rõ vì sao đúng + bẫy của đáp án nhiễu), **`full_sentence_vi`** (dịch nghĩa tiếng Việt trọn vẹn cả câu sau khi ghép đáp án đúng / câu chốt bài nghe-đọc), **`options_vi`** (giải nghĩa từng đáp án A/B/C/D để học viên không bị hoang mang trước từ lạ), và `key_vocab` cho MỌI câu hỏi khi gọi `start_interactive_exam`!

## 4. Quy tắc chống trùng lặp & dữ liệu rác (BẮT BUỘC)
- **Không bao giờ giao lại nguyên câu học viên đã nộp** (đã thấy đáp án và lời giải). Muốn luyện lại thì viết câu Clone mới: cùng chủ điểm, khác bối cảnh và khác đáp án.
- Câu **bỏ trống** không phải bằng chứng năng lực: Phòng Thi không ghi câu bỏ trống vào sổ điểm, không tự lưu vào SRS. Nếu tin nhắn kết quả ghi 'BỎ TRỐNG', đừng coi là câu sai.
- Ảnh Part 1 lấy từ `assets/part1/bank.json`; ảnh đã nằm trong `used_in` của đề đã nộp thì không dùng lại.

