---
name: toeic-fair-evaluator-ui
description: >-
  Operates the TOEIC 650 Interactive CBT Exam MCP App (`toeic650-cbt_exam`) and the
  evidence-gated psychometric IRT scoring engine. Use whenever launching interactive
  Reading or Listening exams, opening the full-pane TOEIC Studio dashboard, or
  reporting objective TOEIC scores.
---

# TOEIC Fair Evaluator & Interactive CBT Exam UI Skill

Hướng dẫn gọi **MCP App Phòng Thi Tương Tác (`toeic650-cbt_exam`)** và vận hành hệ thống **Chấm điểm Công tâm IRT**.

## 1. Hai Cơ chế Mở Đề Thi Tương Tác Trực Tiếp trên Khung Chat (Luôn đạt 100% CBT UI)

1. **Cơ chế A — MCP App 2 chiều (`toeic650-cbt_exam` -> `start_interactive_exam`)**:
   - Dùng khi server `toeic650-cbt_exam` xuất hiện và đã được bật trong `<mcp_servers>`. Tự động lưu kết quả xuống đĩa ngay khi bấm Nộp bài.
2. **Cơ chế B — Inline Generative UI CBT Exam (`<agent-embed>`)**:
   - Dùng ngay lập tức bất cứ khi nào `toeic650-cbt_exam` chưa được bật trong phiên chat.
   - Đọc mẫu chuẩn **Full CBT Exam Simulator** tại [html_widget_templates.md](./references/html_widget_templates.md), thay mảng JSON `EXAM_DATA`, lưu file `.html` vào thư mục Artifact bằng `write_file` (`UserFacing: true`, `RequestFeedback: false`) và nhúng `<agent-embed src="file:///<artifact_path>/<file>.html"></agent-embed>`.
   - Khi học viên dán chuỗi `[CBT ...]` gửi về chat, chạy ngay `node scripts/toeic_memory.mjs submit-packet --packet "<chuỗi>" --exam <tệp đề .json>` (lưu `EXAM_DATA` thành tệp JSON có `exam_id` và `questions`; đề mở qua MCP App thì bỏ `--exam`). Lệnh tự chấm, lưu `key_vocab` của câu sai/phân vân và chặn ghi trùng. Chỉ `add-vocab` cho các từ trong `srs_terms_to_add`. Không dùng thêm `log-attempt` cho cùng bài.

### Cấu trúc chuẩn `Arguments` cho `start_interactive_exam`:
```json
{
  "exam_id": "DIAG-STAGE-1",
  "title": "Đề Chẩn Đoán Chặng 1/5 — Reading Part 5 Cốt Lõi",
  "initial_tab": "exam",
  "instructions": "Chọn đáp án đúng nhất. Nếu câu nào bạn đoán hoặc chưa chắc 100%, hãy bấm nút 'Phân vân (?)' để hệ thống lưu lại rèn kỹ hơn.",
  "time_limit_sec": 180,
  "questions": [
    {
      "num": 1,
      "part": "part5",
      "tag": "pos_word_family",
      "band": 450,
      "prompt": "Please review the safety guidelines _______ before operating the warehouse equipment.",
      "options": [
        "A. careful",
        "B. carefully",
        "C. care",
        "D. caring"
      ],
      "answer": "B",
      "explanation_vi": "Chỗ trống đứng sau cụm 'review the safety guidelines' cần một Trạng từ (Adverb - đuôi -ly) để bổ nghĩa cho động từ thường 'review'.",
      "full_sentence_vi": "Vui lòng xem xét hướng dẫn an toàn một cách cẩn thận trước khi vận hành thiết bị nhà kho.",
      "options_vi": [
        "A. careful (adj): cẩn thận -> sai từ loại vì cần trạng từ bổ nghĩa động từ",
        "B. carefully (adv): một cách cẩn thận -> ĐÚNG",
        "C. care (n/v): sự chăm sóc / quan tâm -> sai từ loại",
        "D. caring (adj): chu đáo -> sai từ loại và nghĩa"
      ],
      "key_vocab": {
        "type": "grammar",
        "term": "V + O + Adv (-ly)",
        "meaning": "Sau động từ thường + tân ngữ đã đủ nghĩa, dùng Trạng từ (-ly) để bổ nghĩa cho hành động.",
        "example": "Please review the contract carefully.",
        "trap": "Hay nhầm với tính từ 'careful' (chỉ đứng sau to be / linking verbs như remain, seem, become)."
      }
    }
  ]
}
```

### Quy tắc ảnh Part 1 (BẮT BUỘC)
- **Không bao giờ vẽ tranh Part 1 bằng SVG/cartoon.** Luôn dùng ảnh chụp đen trắng trong kho `assets/part1/bank.json` qua trường `image_path` (ví dụ `"image_path": "assets/part1/p1_meeting_pointing.jpg"`). Server tự nén thành JPEG đen trắng giống bản in đề thi.
- Viết đáp án dựa ĐÚNG vào `scene`, `true_statements`, `trap_ideas` của ảnh trong `bank.json` — chỉ mô tả những gì thực sự nhìn thấy trong ảnh. Sau khi dùng, thêm `exam_id` vào `used_in` của ảnh.
- Ưu tiên ảnh có `source: "official_user"` (ảnh học viên tự chụp/scan từ sách ETS chính chủ để trong `assets/part1/official_user/`) và ảnh chưa dùng. Khi kho cạn, nhờ subagent `image-generator` tạo thêm ảnh theo cùng phong cách (ảnh tư liệu đen trắng, 4:3, không chữ/logo), xem ảnh để xác minh nội dung rồi mới thêm vào `bank.json`.
- Ảnh đề thi thật của ETS thuộc bản quyền nên không tự tải về từ Internet.

### Lưu ý đặc biệt cho từng Part:
- **Part 1 & Part 2 (Listening ẩn chữ đáp án)**: Truyền `audio_script` (gồm các lượt đọc câu hỏi và đọc từng phương án `(A)... (B)... (C)...`) VÀ đặt `"hide_option_text_until_submit": true` trong mỗi câu hỏi. Giao diện sẽ giấu nội dung chữ của A/B/C/D trong lúc làm bài giống hệt phòng thi thật, chỉ hiện chữ sau khi học viên bấm Nộp bài!
- **Part 3 & Part 4 (Listening hội thoại / bài nói)**: Truyền `audio_script` với `speaker: "F"` (giọng Nữ), `"M"` (giọng Nam), `"N"` (người dẫn), đặt `"hide_option_text_until_submit": false` để học viên đọc trước câu hỏi & 4 đáp án trên màn hình.
- **Part 6 & Part 7 (Đọc hiểu đoạn văn)**: Truyền thêm `passage: { "label": "Questions 1-4 refer to the following e-mail.", "content": "To: ...\nFrom: ...\n..." }`. Giao diện CBT tự động chuyển sang bố cục **Chia đôi màn hình (Split-Screen)**: Bài đọc cố định bên trái, câu hỏi bấm chuyển mượt bên phải!

---

## 2. Mở Khung Studio Toàn diện ở Side Pane (`open_toeic_studio`)

Khi học viên muốn mở bảng điều khiển lớn bên cạnh khung chat để xem chi tiết **Bảng Điểm Công Tâm (`dashboard`)** hoặc ôn **Thẻ Flashcard (`vault`)**, gọi `open_toeic_studio` trên server `toeic650-cbt_exam` với `{"tab": "dashboard"}` hoặc `{"tab": "vault"}`.

---

## 3. Quy tắc Chấm Điểm Công Tâm Tuyệt Đối

Hệ thống chấm điểm tự động chạy trong `memory_core.mjs` / `scripts/toeic_memory.mjs`:
- **Ngưỡng mở khóa Chẩn đoán sơ bộ**: `>= 12` câu Listening (ít nhất 3 Part nghe) VÀ `>= 16` câu Reading (đủ 3 Part đọc). Dưới ngưỡng này trả về `INSUFFICIENT_DATA` (**Tạm thời chưa chấm điểm**).
- **Ngưỡng mở khóa Điểm Chính thức**: `>= 15` câu Listening VÀ `>= 20` câu Reading.
- **Công bằng & Chống ảo tưởng điểm**: Tính theo mô hình IRT 1 tham số có sàn đoán mò 20%, nhân đúng trọng số từng Part của ETS, khấu trừ câu đúng nhưng bấm `🚩 Phân vân (?)` xuống còn `55%` giá trị, và có điều chuẩn Bayes để làm đúng toàn câu dễ `Band 450` không bao giờ bị vọt điểm ảo.
- **Trừ điểm phong độ**: 12 câu gần nhất của mỗi phần thấp hơn mức năng lực ước tính quá 15 điểm phần trăm thì trừ tối đa 25 điểm phần đó (`recent_form_penalty`), hết trừ khi làm tốt trở lại. Luôn báo rõ số điểm bị trừ.
- **Đánh giá cuối phiên**: chạy `node scripts/toeic_memory.mjs session-review` rồi báo cáo theo `GEMINI.md` mục 7.

*(Phương án dự phòng: Nếu trong trường hợp hiếm gặp MCP Server bị tắt trong cài đặt của người dùng, sử dụng HTML Artifact nhúng inline `<agent-embed>` theo mẫu trong [html_widget_templates.md](./references/html_widget_templates.md)).*
