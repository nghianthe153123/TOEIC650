---
name: toeic-srs-vault
description: >-
  Manages the Spaced Repetition System (SRS) vocabulary and grammar vault integrated
  directly into the Interactive CBT Exam UI and chat sessions, scheduling uncertain
  or newly saved items for next-day contextual testing via `srs_id` in interactive
  exams. Use whenever handling vocabulary/grammar questions, SRS reviews, or vault checks.
---

# TOEIC SRS Knowledge Vault Skill (Interactive CBT Integrated)

Quản lý trọn vòng đời ghi nhớ **Từ vựng, Cụm từ (Collocations) và Ngữ pháp TOEIC** kết nối trực tiếp với Phòng Thi CBT.

## 1. Bốn Kênh Lưu Kiến thức Tự động vào Kho SRS (Hẹn ôn ngày mai)

1. **Bôi đen 1 chạm hoặc Gõ nhanh ngay trên Phòng Thi CBT**:
   - Học viên bôi đen bất kỳ từ/cụm từ nào khi đang làm đề (hoặc gõ vào thanh dưới chân đề) -> Nút **`📌 Lưu ngay vào SRS`** trên giao diện gọi thẳng `app_save_vocab` ghi vào `memory/knowledge_vault.json` với `srs_stage = 1` và `next_review_date = ngày mai`.
2. **Tự động bắt lỗi & câu phân vân khi Nộp bài CBT**:
   - Mọi câu hỏi trong `start_interactive_exam` đều đính kèm trường `key_vocab: { type, term, meaning, example, trap }`.
   - Khi học viên làm **SAI** hoặc gắn cờ **`🚩 Phân vân (?)`** câu đó, nút Nộp bài tự động đẩy `key_vocab` vào `knowledge_vault.json` để kiểm tra lại vào ngày hôm sau!
3. **Học viên hỏi hoặc gõ `+ <từ/cấu trúc>` trên khung chat**:
   - Giải thích ngắn gọn, thực chiến đúng ngữ cảnh TOEIC, rồi lưu bằng:
     ```powershell
     node scripts/toeic_memory.mjs add-vocab --type "vocab" --term "tentative" --meaning "dự kiến, tạm thời (chưa chốt chính thức)" --example "Here is the tentative schedule for the conference." --trap "Hay paraphrase với 'subject to change' trong Part 3, 4, 7." --source "user_question"
     ```

---

## 2. Đưa Từ vựng & Ngữ pháp vào Đề Thi Ngày Hôm Sau (`srs_id`)

Khi kiểm tra `node scripts/toeic_memory.mjs due-srs` thấy có mục đến hạn (`count > 0`):
- **KHÔNG hỏi vẹt nghĩa rời rạc**.
- Đưa trực tiếp từ/ngữ pháp đó vào câu hỏi trắc nghiệm mới trong `start_interactive_exam` và gắn đúng mã `srs_id` (ví dụ `"srs_id": "VOC-001"`):
  - Học viên chọn **Đúng & Không gắn cờ Phân vân** -> Hệ thống tự chấm `pass_confident` -> Tăng bậc SRS (`1 -> 3 -> 7 -> 14 -> 30 ngày`).
  - Học viên chọn **Đúng nhưng gắn cờ `🚩 Phân vân (?)`** -> Hệ thống tự chấm `pass_hesitant` -> **Giữ nguyên bậc SRS, hẹn ngày mai kiểm tra tiếp** bằng câu hỏi khác!
  - Học viên chọn **Sai** -> Hệ thống tự chấm `fail` -> **Reset về Bậc 1 (ngày mai)** và yêu cầu giao câu tương tự!

---

## 3. Mở Tab Thẻ Lật Flashcard Trực tiếp

Học viên có thể chuyển ngay sang tab **`🗂️ Kho SRS`** nằm sẵn ở thanh trên cùng của mọi Phòng Thi CBT (hoặc bạn có thể gọi `open_toeic_studio` với `tab: "vault"` để mở toàn màn hình ở khung Side Pane).
