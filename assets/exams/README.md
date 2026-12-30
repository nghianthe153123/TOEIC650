# Ngân hàng TOEIC Listening & Reading

Mở [ngan-hang-toeic.html](../../ngan-hang-toeic.html) bằng trình duyệt. Đề tự luyện chạy cục bộ, dùng giọng tiếng Anh do trình duyệt cung cấp. Không lưu bài nộp vào hồ sơ, không quy đổi sang thang 990. Để luyện theo trọng tâm nghe chi tiết kết hợp lịch, chọn 650 và Part 4, mở L650, nghe câu 6 cho nhóm 6–8.

## Danh mục

| Mức | Trọng tâm | Đề làm tại máy | Câu tự luyện | Câu mẫu ETS có lời giải |
|---|---|---|---:|---:|
| 450 | Thông tin trực tiếp, từ loại | 19 đề | 88 | 17 |
| 550 | Ngữ cảnh, diễn đạt tương đương | 18 đề | 87 | 24 |
| 650 | Suy luận, ghép dữ kiện | 18 đề | 87 | 12 |
| 750 | Hàm ý, nhiều văn bản, cấu trúc phức tạp | 18 đề | 87 | 7 |

Tổng cộng 73 đề tự biên soạn, 349 câu gồm 181 câu nghe và 168 câu đọc. Trong đó 60 đề bổ sung có 256 câu, mỗi câu có đáp án, bản dịch, lời giải và từ khóa ôn tập.

[Mở Part 1](../../ngan-hang-toeic.html#part1) để chọn 1 đề cũ hoặc 8 đề mới, mỗi đề mới có 5 ảnh. [Nguồn và giấy phép ảnh](../part1/CREDITS.md) ghi theo mã P1-007 đến P1-046. Các ảnh mới được nhúng trực tiếp trong HTML. Nghe bằng giọng tiếng Anh có sẵn trên thiết bị.

| Tệp mới | Mã ví dụ | Phần thi | Số câu |
|---|---|---|---:|
| [Mô tả tranh](photos_extra.json) | X1-550-1 | Part 1 | 40 |
| [Hỏi đáp](part2_extra.json) | X2-550-1 | Part 2 | 60 |
| [Hội thoại và bài nói](talks_extra.json) | X3-650-1, X4-650-1 | Part 3 và 4 | 24 + 24 |
| [Hoàn thành câu](part5_extra.json) | X5-650-1 | Part 5 | 60 |
| [Đọc văn bản](reading_extra.json) | XR-650-1 | Part 6 và 7 | 16 + 32 |

Theo [quy tắc luyện thích ứng](../../.agents/skills/toeic-adaptive-coach/SKILL.md), kỹ năng yếu dùng 450/550, đang phát triển dùng 550/650, vững dùng 650/750. Mức do người biên soạn ước lượng theo yêu cầu của bài, chưa hiệu chuẩn bằng kết quả thực nghiệm. Đề tự biên soạn dùng một mức chung cho từng đề. Các câu ST-05 được xếp riêng từng câu.

## Nguồn và phạm vi

- [Phiếu chấm Target TOEIC Second Edition](../../ngan-hang-toeic.html#target) dùng [đáp án do Compass Publishing công bố](https://compasspub.com/userfiles/downloads/Target_TOEIC_2e_Answer_Key.pdf). Chọn đề 1–6, nhập đáp án cả đề hoặc một Part theo số câu của bản cũ, dùng dấu - khi bỏ trống. Cần có sách và bài nghe tương ứng. 1.200 vị trí đáp án không tính vào 349 câu tự luyện. Không dùng khóa này cho STUDY4.

- [ETS ST-05](https://www.jp.ets.org/pdfs/toeic/toeic-listening-reading-sample-test.pdf) gồm 30 câu nghe và 30 câu đọc có trong đề mẫu. Mở PDF để xem nội dung, hình, bảng và kịch bản. [st05.json](st05.json) giữ số câu gốc, đáp án đối chiếu với bảng cuối PDF và hướng dẫn giải tự viết. Không nhập tệp này như đề CBT.
- [IIBC](https://www.iibc-global.org/english/toeic/test/lr/about/format.html) cung cấp cấu trúc và ví dụ từng Part kèm âm thanh mẫu. Có thể trùng với PDF, không cộng vào số câu.
- [57 đề STUDY4 trong ngân hàng](../../ngan-hang-toeic.html#study4) gồm 20 đề [LR Collection 1–2](https://study4.com/tests/toeic/), 20 đề [LR Collection 3–4](https://study4.com/tests/toeic/?page=2), 10 đề [Sample TOEIC và 7 đề định dạng cũ](https://study4.com/tests/toeic/?page=3). Mỗi đề ghi 200 câu trong 120 phút. Chỉ dẫn liên kết, mức hỗn hợp, chưa xác minh lời giải từng câu hoặc độ trùng lặp nội dung. Có thể cần tài khoản.

## Dùng dữ liệu trong phòng thi

Với các tệp `*_extra.json`, dùng nguyên từng đề, giữ từ khóa trong hướng dẫn và `audio_script` chung cho các đề X3, X4. Mỗi đề chỉ có một Part. Kiểm tra mã đề đã làm trước khi giao.

Các tệp [photos](photos.json), [listening](listening.json), [grammar](grammar.json) và [reading](reading.json) chứa mảng đề tự biên soạn. Chọn một đối tượng theo exam_id để truyền cho start_interactive_exam. Kiểm tra lịch sử nộp và used_in của ảnh trước khi giao, tránh giao lại câu đã làm. Giữ nguyên nhóm nghe 3–5 và 6–8 cùng đoạn đọc của mỗi đề.

Sau khi cập nhật dữ liệu, từ thư mục gốc chạy `rtk node --test scripts/bank.test.mjs` và `rtk node scripts/build_bank.mjs` để kiểm tra, tạo lại trang HTML có nhúng ảnh.
