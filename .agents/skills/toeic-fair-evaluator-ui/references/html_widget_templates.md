# Mẫu Phòng Thi TOEIC CBT Tương Tác Toàn Diện (`<agent-embed>`)

Mẫu dưới đây dùng cho **MỌI đề thi Reading (Part 5, 6, 7) và Listening (Part 1, 2, 3, 4)** khi nhúng trực tiếp bằng `<agent-embed>`. Chỉ cần thay đối tượng `EXAM_DATA` (và đồng bộ dữ liệu thật cho `STUDENT_DASHBOARD` + `VAULT_ITEMS`) trong thẻ `<script>`:
- **BẮT BUỘC đủ 3 Tab trên thanh Header**: `📝 Phòng Thi CBT` · `📊 Tiến Độ & Điểm` (hiển thị ba chỉ số trong `report` của lệnh `status`: kiểm tra độc lập, mức thành thạo theo Part 1–7, khả năng ghi nhớ; không ghi điểm thang 990 và bản đồ Skill Tags) · `🗂️ Kho SRS` (danh sách thẻ Flashcard lật nghĩa + lọc + tìm kiếm).
- **Quy tắc tách bài nghe Part 3 & Part 4 (BẮT BUỘC)**: Mỗi đề Part 3 hoặc Part 4 chỉ chứa **đúng 1 đoạn hội thoại / 1 bài nói duy nhất (3 câu hỏi)** — tuyệt đối KHÔNG gộp 2 bài nghe khác nhau vào chung 1 đề!
- **Quy tắc Transcript rõ ràng (BẮT BUỘC)**: Thanh Audio luôn phải có nút **`📜 Xem Transcript`** (hỗ trợ song ngữ Anh – Việt từng câu thoại + nút `🔊` bấm nghe lại từng câu, và **tự động mở sẵn Transcript** ngay khi học viên bấm Nộp bài).
- Hỗ trợ chuyển câu `[1] [2] [3]...` hoặc bật `📜 Xem toàn bộ câu hỏi cùng lúc`, nút `✕` gạch loại trừ đáp án nhiễu, nút `🚩 Phân vân (?)`.
- Hỗ trợ chia đôi màn hình đoạn văn (`passage`) cho Part 6 & Part 7, và phát Audio đa giọng Mỹ/Anh/Úc (`audio_script`) cho Part 1–4.
- **Bôi đen bất kỳ từ/cụm từ nào trên đề hoặc trong Transcript** để bấm lưu 1 chạm vào giỏ **Kho SRS ngày mai** (hoặc nhập vào ô lưu nhanh).
- Bấm **`🎯 Nộp Bài & Mở Giải Thích`** để chấm điểm ngay tại chỗ, mở khóa Transcript song ngữ + lời giải chi tiết 4 tầng (`full_sentence_vi`, `explanation_vi`, `options_vi`, `key_vocab`).
- **QUY TẮC COPY TRONG SANDBOX `<agent-embed>` (BẮT BUỘC)**: Tuyệt đối KHÔNG chỉ dùng `navigator.clipboard.writeText()` (vì iframe sandbox sẽ chặn quyền clipboard async). Luôn dùng `document.execCommand('copy')` trên thẻ `<textarea>` tạm KÈM THEO một ô `<input readonly value="[CBT ...]" onclick="this.select()" />` hiển thị trực tiếp chuỗi kết quả đã được bôi đen sẵn để học viên luôn bấm `Ctrl+C` được 100% nếu đang dùng chế độ dự phòng `<agent-embed>`. (Ưu tiên số 1 vẫn luôn là gọi MCP App `toeic650-cbt_exam` -> `start_interactive_exam` vì MCP App tự lưu thẳng xuống đĩa và tự gửi tin nhắn bằng `app.sendMessage` không cần copy-paste!).

*(Xem file mẫu thực tế giống hệt cấu trúc `cbt_diag_stage_1.html` — giữ nguyên khung giao diện và chỉ thay `EXAM_DATA` theo nội dung từng đề).*
