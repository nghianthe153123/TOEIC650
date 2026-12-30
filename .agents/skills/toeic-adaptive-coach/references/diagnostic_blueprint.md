# Bản Thiết Kế Đề Chẩn Đoán Đầu Vào (28 Câu Chuẩn Hóa TOEIC 650)

Đề chẩn đoán được thiết kế cân bằng ở các mức độ khó `450`, `550`, `650`, `750` để phân hóa chính xác năng lực từ mất gốc đến tiệm cận 650+.

## Phân bổ 5 Chặng (12 Listening + 16 Reading = 28 câu)

### Chặng 1: Reading Part 5 — Ngữ pháp & Từ vựng Cốt lõi (6 câu - Markdown)
1. **Câu 1 (`Band 450`, tag: `pos_word_family`)**: Chọn từ loại cơ bản (Danh từ / Trạng từ sau giới từ hoặc bổ nghĩa động từ).
2. **Câu 2 (`Band 450`, tag: `pronouns_possessives`)**: Đại từ nhân xưng / Tính từ sở hữu / Đại từ phản thân.
3. **Câu 3 (`Band 550`, tag: `verb_tense_voice`)**: Chia thì hoặc Bị động có dấu hiệu thời gian/bối cảnh rõ.
4. **Câu 4 (`Band 550`, tag: `prepositions_conjunctions`)**: Phân biệt Liên từ + Mệnh đề vs. Giới từ + Cụm danh từ (`although/despite`, `because/due to`, `while/during`).
5. **Câu 5 (`Band 650`, tag: `vocab_business_collocation`)**: Từ vựng thương mại tần suất cao (hợp đồng, nhân sự, lịch trình, bảo trì).
6. **Câu 6 (`Band 650`, tag: `relative_clauses_participles`)**: Mệnh đề quan hệ hoặc Rút gọn mệnh đề quan hệ (`V-ing` vs `V-ed`).

### Chặng 2: Listening Part 1 & Part 2 — Phản xạ Nghe Ngắn (5 câu - HTML Audio Widget)
- **Câu 1 (Part 1, `Band 450`, tag: `part1_action_state`)**: Hiển thị khung mô tả bức tranh văn phòng/nhà kho đơn giản (bằng SVG minh họa gọn hoặc khung mô tả cảnh vật trực quan không lộ từ khóa đáp án) + phát 4 đáp án A/B/C/D qua Audio Widget.
- **Câu 2 (Part 2, `Band 450`, tag: `part2_wh_questions`)**: Câu hỏi `When` hoặc `Where` trực tiếp (3 lựa chọn A/B/C).
- **Câu 3 (Part 2, `Band 550`, tag: `part2_wh_questions`)**: Câu hỏi `Who` hoặc `How` có bẫy lặp từ/đồng âm.
- **Câu 4 (Part 2, `Band 650`, tag: `part2_indirect_responses`)**: Câu trả lời gián tiếp kiểu *"I'm not sure / Let me check the schedule"*.
- **Câu 5 (Part 2, `Band 650`, tag: `part2_indirect_responses`)**: Câu hỏi đề nghị / lựa chọn (`Would you like...` hoặc `Why don't we...`).

### Chặng 3: Reading Part 6 — Hoàn thành Đoạn văn (4 câu - Markdown)
Một email hoặc thông báo nội bộ (~110–130 từ) gồm 4 chỗ trống:
- **Câu 1 (`Band 550`, tag: `verb_tense_voice` hoặc `gerunds_infinitives`)**
- **Câu 2 (`Band 550`, tag: `vocab_business_collocation`)**
- **Câu 3 (`Band 650`, tag: `prepositions_conjunctions` - trạng từ liên kết `Therefore / However / Moreover`)**
- **Câu 4 (`Band 650`, tag: `part6_context_insertion` - điền 1 câu hoàn chỉnh khớp mạch văn)**

### Chặng 4: Listening Part 3 & Part 4 — Hội thoại & Bài nói (7 câu - HTML Audio Widget)
- **Đoạn Hội thoại Part 3 (3 câu: `Band 550`, `Band 650`, `Band 650`, tag: `part3_4_gist_detail`)**: Hội thoại Nam – Nữ công sở (~4 lượt lời, dùng 2 giọng đọc khác nhau trên Web Speech API): 1 câu hỏi ý chính/bối cảnh, 1 câu chi tiết paraphrase, 1 câu hành động tiếp theo (`What will the man probably do next?`).
- **Bài nói ngắn Part 4 (4 câu: `Band 550`, `Band 650`, `Band 650`, `Band 750`, tag: `part3_4_gist_detail`)**: Thông báo sự kiện/chuyến bay/bảo trì (~75–90 từ) kèm 1 bảng thông tin nhỏ (Graphic question) để kiểm tra kỹ năng vừa nghe vừa nhìn bảng biểu.

### Chặng 5: Reading Part 7 — Đọc hiểu Thực chiến (6 câu - Markdown)
- **Đoạn 1 (2 câu: `Band 450`, `Band 550`, tag: `part7_scanning_detail`)**: Tin nhắn/Thông báo ngắn (~70 từ).
- **Đoạn 2 (4 câu: `Band 550`, `Band 650`, `Band 650`, `Band 750`, tags: `part7_scanning_detail`, `part7_paraphrase_inference`)**: Email khách hàng hoặc thông cáo công ty (~150–180 từ) gồm câu tìm chi tiết, câu `NOT mentioned`, và câu suy luận/đồng nghĩa.
