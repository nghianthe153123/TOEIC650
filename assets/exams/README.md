# Ngân hàng TOEIC Listening & Reading

Mở [ngan-hang-toeic.html](../../ngan-hang-toeic.html) bằng trình duyệt. Đề tự luyện chạy cục bộ, dùng giọng tiếng Anh do trình duyệt cung cấp. Không lưu bài nộp vào hồ sơ, không quy đổi sang thang 990. Để luyện theo trọng tâm nghe chi tiết kết hợp lịch, chọn 650 và Part 4, mở L650, nghe câu 6 cho nhóm 6–8.

## Danh mục

| Mức | Trọng tâm | Đề làm tại máy | Câu tự luyện | Câu mẫu ETS có lời giải |
|---|---|---|---:|---:|
| 450 | Thông tin trực tiếp, từ loại | P450, L450, G450, R450 | 24 | 17 |
| 550 | Ngữ cảnh, diễn đạt tương đương | L550, G550, R550 | 23 | 24 |
| 650 | Suy luận, ghép dữ kiện | L650, G650, R650 | 23 | 12 |
| 750 | Hàm ý, nhiều văn bản, cấu trúc phức tạp | L750, G750, R750 | 23 | 7 |

Theo [quy tắc luyện thích ứng](../../.agents/skills/toeic-adaptive-coach/SKILL.md), kỹ năng yếu dùng 450/550, đang phát triển dùng 550/650, vững dùng 650/750. Mức do người biên soạn ước lượng theo yêu cầu của bài, chưa hiệu chuẩn bằng kết quả thực nghiệm. Đề tự biên soạn dùng một mức chung cho từng đề. Các câu ST-05 được xếp riêng từng câu.

## Nguồn và phạm vi

- [ETS ST-05](https://www.jp.ets.org/pdfs/toeic/toeic-listening-reading-sample-test.pdf) gồm 30 câu nghe và 30 câu đọc có trong đề mẫu. Mở PDF để xem nội dung, hình, bảng và kịch bản. [st05.json](st05.json) giữ số câu gốc, đáp án đối chiếu với bảng cuối PDF và hướng dẫn giải tự viết. Không nhập tệp này như đề CBT.
- [IIBC](https://www.iibc-global.org/english/toeic/test/lr/about/format.html) cung cấp cấu trúc và ví dụ từng Part kèm âm thanh mẫu. Có thể trùng với PDF, không cộng vào số câu.
- [57 đề STUDY4 trong ngân hàng](../../ngan-hang-toeic.html#study4) gồm 20 đề [LR Collection 1–2](https://study4.com/tests/toeic/), 20 đề [LR Collection 3–4](https://study4.com/tests/toeic/?page=2), 10 đề [Sample TOEIC và 7 đề định dạng cũ](https://study4.com/tests/toeic/?page=3). Mỗi đề ghi 200 câu trong 120 phút. Chỉ dẫn liên kết, mức hỗn hợp, chưa xác minh lời giải từng câu hoặc độ trùng lặp nội dung. Có thể cần tài khoản.

## Dùng dữ liệu trong phòng thi

Các tệp [photos](photos.json), [listening](listening.json), [grammar](grammar.json) và [reading](reading.json) chứa mảng đề tự biên soạn. Chọn một đối tượng theo exam_id để truyền cho start_interactive_exam. Kiểm tra lịch sử nộp và used_in của ảnh trước khi giao, tránh giao lại câu đã làm. Giữ nguyên nhóm nghe 3–5 và 6–8 cùng đoạn đọc của mỗi đề.

Sau khi cập nhật dữ liệu, từ thư mục gốc chạy `rtk node --test scripts/bank.test.mjs` và `rtk node scripts/build_bank.mjs` để kiểm tra, tạo lại trang HTML có nhúng ảnh.
