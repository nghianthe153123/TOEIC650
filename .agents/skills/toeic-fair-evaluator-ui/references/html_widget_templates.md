# Mẫu Phòng Thi TOEIC CBT Tương Tác Toàn Diện (`<agent-embed>`)

Mẫu dưới đây dùng cho **MỌI đề thi Reading (Part 5, 6, 7) và Listening (Part 1, 2, 3, 4)** khi nhúng trực tiếp bằng `<agent-embed>`. Chỉ cần thay đối tượng `EXAM_DATA` trong thẻ `<script>`:
- Hỗ trợ chuyển câu `[1] [2] [3]...` chuẩn máy thi CBT (chiều cao gọn `~420px`, không bị cuộn dọc khó chịu).
- Bấm chọn đáp án A/B/C/D, nút `✕` gạch loại trừ đáp án nhiễu, nút `🚩 Phân vân (?)`.
- Hỗ trợ chia đôi màn hình đoạn văn (`passage`) cho Part 6 & Part 7, và phát Audio đa giọng Mỹ/Anh/Úc (`audio_script`) cho Part 1–4.
- **Bôi đen bất kỳ từ/cụm từ nào trên đề** để bấm lưu 1 chạm vào giỏ **Kho SRS ngày mai** (hoặc nhập vào ô lưu nhanh).
- Bấm **`🎯 Nộp Bài & Xem Giải Thích`** để chấm điểm ngay tại chỗ, mở khóa lời giải chi tiết + bẫy TOEIC.
- **QUY TẮC COPY TRONG SANDBOX `<agent-embed>` (BẮT BUỘC)**: Tuyệt đối KHÔNG chỉ dùng `navigator.clipboard.writeText()` (vì iframe sandbox sẽ chặn quyền clipboard async). Luôn dùng `document.execCommand('copy')` trên thẻ `<textarea>` tạm KÈM THEO một ô `<input readonly value="[CBT ...]" onclick="this.select()" />` hiển thị trực tiếp chuỗi kết quả đã được bôi đen sẵn để học viên luôn bấm `Ctrl+C` được 100% nếu đang dùng chế độ dự phòng `<agent-embed>`. (Ưu tiên số 1 vẫn luôn là gọi MCP App `toeic650-cbt_exam` -> `start_interactive_exam` vì MCP App tự lưu thẳng xuống đĩa và tự gửi tin nhắn bằng `app.sendMessage` không cần copy-paste!).

*(Xem file mẫu thực tế giống hệt cấu trúc `cbt_diag_stage_1.html` — giữ nguyên khung giao diện và chỉ thay `EXAM_DATA` theo nội dung từng đề).*
