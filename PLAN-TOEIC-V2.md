# Kế hoạch nâng cấp hệ thống đánh giá TOEIC 650

Ngày lập 30/12/2026 · Đã thống nhất định hướng · PR 1 và PR 2 (V2.0) xong ngày 30/12/2026 · Tiếp theo là PR 3

**Mục tiêu** là trả lời riêng ba câu hỏi của người học. Nếu thi độc lập, tôi làm được đến đâu? Kỹ năng nào đang tiến bộ? Sau một thời gian, tôi còn nhớ gì?

**Thứ tự phát hành** là V2.0 tách dữ liệu và cách tính → V2.1 đo điều kiện làm bài và ghi nhớ → V2.2 thi thử và kiểm chứng dự đoán. Giữ nguyên khả năng học hằng ngày trong suốt quá trình chuyển đổi.

## 1. Hiện trạng và quyết định thiết kế

Tại thời điểm lập kế hoạch, `memory/` có 200 câu đã chấm (108 Nghe, 92 Đọc), 80 mục SRS và 9 bản ghi phiên. Khi triển khai phải lấy lại số lượng thực tế vì người học vẫn có thể làm thêm bài.

Trong lượt P3-3012-L, cả 3 câu đều sai nhưng điểm Nghe tăng từ 330 lên 335. Cửa sổ 80 câu Nghe loại 3 câu Part 2 cũ, khiến Part 2 từ 12/13 thành 10/10. Đây là ca kiểm thử bắt buộc. Điểm 685 và khoảng ±20 hiện có chỉ được giữ trong lịch sử theo mô hình cũ.

| Chỉ số | Dữ liệu sử dụng | Cách hiển thị |
|---|---|---|
| Năng lực làm bài độc lập | Câu mới, có giới hạn thời gian, đủ bằng chứng về điều kiện làm bài | Đúng/tổng, độ phủ từng Part, thời gian, kết quả thi thử. Chỉ bật dự đoán thang TOEIC sau khi kiểm chứng |
| Mức thành thạo | Bài học, Clone, SRS và kiểm tra có gắn kỹ năng | Tách kết quả có hỗ trợ và độc lập, nêu số câu và mức tự tin |
| Khả năng ghi nhớ | Lượt ôn đến hạn trong ngữ cảnh mới | Tỷ lệ nhớ theo mốc ngày, tách nhận diện khi đọc, nghe và vận dụng |

### Quy tắc phân loại một lượt làm

| Chế độ | Hỗ trợ | Dùng để ước tính độc lập |
|---|---|---|
| Học tập (`learn`) | Từ khóa, nghe lại, giải thích | Không |
| Củng cố (`drill`) | Clone và ôn SRS | Không, kể cả khi đúng toàn bộ |
| Kiểm tra (`check`) | Câu mới, bấm giờ, nghe một lần | Có khi đủ bằng chứng |
| Thi thử (`mock`) | Đề đủ 200 câu, đúng thời lượng, chưa xem lời giải | Có khi hợp lệ. Báo riêng từng đề và ưu tiên khi đánh giá sẵn sàng |

Các lượt cũ hoặc thiếu trường bắt buộc nhận trạng thái `unknown`. Không suy đoán điều kiện từ tên đề. Chế độ được xác định trước khi làm. Nếu mở gợi ý, nghe lại hoặc mất dữ liệu xác minh, giữ kết quả học tập và nêu rõ lý do loại khỏi dự đoán. Không cho đổi một lượt luyện thành kiểm tra sau khi biết điểm.

## 2. V2.0 — Tách dữ liệu và sửa cách tính

### PR 1 · Bảo toàn lịch sử và chuẩn hóa đầu vào

- [x] Viết kiểm thử tái hiện lỗi P3-3012-L trên bản sao tạm trước khi sửa. Lưu kết quả V1 làm đối chứng.
- [x] Mở rộng cấu trúc dữ liệu có phiên bản. Mỗi lượt có `attempt_id`, `exam_id`, chế độ, nguồn nộp, thời điểm bắt đầu/kết thúc và phiên bản quy tắc. Mỗi câu có `question_id` ổn định, mã đoạn nghe/đọc chung, nguồn, Part, kỹ năng, độ khó, lựa chọn, đáp án, trạng thái bỏ trống và tự tin. Phân biệt mã câu với mã lượt làm.
- [x] Dùng chung một đường ghi nhận cho MCP, CLI và gói kết quả từ chat. Giữ khả năng đọc chuỗi CBT cũ. Gói mới mang mã lượt, phiên bản và lựa chọn, đối chiếu với đề đã lưu khi có. Không lấy nhãn đúng/sai do giao diện gửi làm căn cứ duy nhất.
- [x] Nộp lại cùng mã lượt chỉ ghi một lần, kể cả khi gửi qua hai kênh. Nếu cùng mã nhưng đáp án khác, báo xung đột. Không cập nhật SRS hoặc điểm lần hai.
- [x] Viết lệnh chuyển dữ liệu có chế độ chạy thử, sao lưu ngoài Git và kiểm tra trước khi thay thế. Bảo toàn thứ tự, điểm cũ, lịch ôn, phiên đã lưu và bài đang làm. Chạy lần hai cho cùng kết quả. Không tự tạo dữ liệu thời gian hoặc mức hỗ trợ cho bài cũ.

**Nghiệm thu** khi đối chiếu trước và sau không mất hay nhân đôi bản ghi, phục hồi được bản sao và vẫn mở được đề Part 3 đang tạm dừng. Nếu thiếu điều kiện kiểm tra, đề này tiếp tục ở chế độ củng cố.

**Kết quả ngày 30/12/2026**

- Sổ điểm ở cấu trúc 2.0.0, gồm 200 câu và 50 lượt. Điểm 685, 80 mục SRS và 9 phiên giữ nguyên. Lượt cũ mang chế độ `unknown`, không có thời gian. Bản sao trước khi chuyển nằm trong `backups/` (ngoài Git). Phục hồi bằng cách chép đè lên `memory/`, chỉ khi chưa làm thêm bài mới.
- Lệnh mới là `submit-packet` (ghi gói CBT) và `migrate` (mặc định chạy thử, thêm `--apply` để ghi). Đề đã mở lưu trong `memory/opened_exams.json`, giữ 30 lần gần nhất, ngoài Git.
- Thời điểm bắt đầu hiện là lúc mở đề. Gói từ chat không có thời điểm nộp. Đo thời gian thật thuộc PR 3.
- Lỗi P3-3012-L có kiểm thử đối chứng V1 (330 lên 335). PR 2 đã sửa ở V2.
- Nội dung đề P3-3012-R1 đang tạm dừng không có trên máy, chỉ còn mã đề trong phần bàn giao, nên chưa kiểm tra mở lại được chính đề này. Đã kiểm tra với đề đang lưu LIS-P3-CLONE-12. Cần soạn lại P3-3012-R1 khi học tiếp.

### PR 2 · Tách báo cáo và cách tính theo Part

- [x] Thay cửa sổ dùng chung bằng các cửa sổ riêng cho từng Part. Giới hạn bên dưới là đề xuất ban đầu có thể điều chỉnh sau kiểm chứng, không phải ngưỡng tối thiểu để học tiếp.

| Part | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Số câu hợp lệ gần nhất | 20 | 50 | 60 | 45 | 50 | 32 | 60 |
| Trọng số trong từng phần (%) | 6 | 25 | 39 | 30 | 30 | 16 | 54 |

- [x] Tính tỷ lệ đúng riêng từng Part rồi tổng hợp theo trọng số trong phần Nghe hoặc Đọc. Không tự tăng trọng số Part khác khi thiếu dữ liệu. Hiện rõ số câu, số đoạn độc lập và Part còn thiếu. Chưa đủ dữ liệu thì chỉ hiện kết quả quan sát được.
- [x] Với kiểm tra độc lập, câu đúng được tính trọn điểm ngay cả khi phân vân. Tỷ lệ đúng có điều chỉnh tự tin chỉ dùng trong báo cáo học tập. Giữ kết quả thô và công thức riêng để giải thích được từng thay đổi.
- [x] Đưa cảnh báo phong độ 12 câu gần nhất sang báo cáo riêng V2. Không trừ lần hai vào kết quả thi thử. Giữ nguyên phép tính và mức trừ khi xem lại V1.
- [x] Hiển thị riêng ba chỉ số trong CBT, `status`, `roadmap`, `session-review` và snapshot. Tách lượt vừa làm khỏi tổng cả ngày. Khi không có mẫu mới đủ điều kiện, hiện “Chưa có dữ liệu kiểm tra độc lập” cùng lý do.

**Nghiệm thu** khi thêm 3 câu Part 3 sai không ảnh hưởng Part 2 và không làm tăng tỷ lệ đúng Part 3 hoặc điểm tổng hợp với cùng trọng số, độ phủ và quy tắc. Đúng 5/5 Clone chỉ cập nhật học tập. Không lấy 685 làm điểm khởi tạo V2.

**Kết quả ngày 30/12/2026**

| Cùng 200 câu | V1 | V2 (mức thành thạo) |
|---|---|---|
| Nghe, trước và sau P3-3012-L | 330 lên 335 | 70,8% xuống 69,2% |
| Đọc | 350 | 77,1% |
| Kiểm tra độc lập | Không tách | Chưa có dữ liệu, 200 câu cũ không rõ điều kiện |

- V2 đã là mặc định trong CBT, `status`, `roadmap`, `session-review` và snapshot. Điểm 685 được chốt trong `history_snapshots`. Lệnh `score --model v1` tính lại V1 mà không ghi gì.
- Ghi nhớ hiện có 16/29 lượt nhớ sau 1 ngày. Lượt cũ suy từ khoảng cách ngày. Lượt mới ghi rõ có đúng hạn hay không. Tách đọc, nghe và vận dụng thuộc PR 4.
- Kiểm tra độc lập đã có luật lọc theo `conditions` (bấm giờ, không trợ giúp, nghe một lần) và loại câu đã gặp. Chưa kênh nào ghi `conditions`, việc này thuộc PR 3.

**Giới hạn phát hành** đến khi V2.1 xác minh được thời gian và hỗ trợ, mọi lượt thiếu bằng chứng chỉ được dùng cho học tập. Được phép hiển thị kết quả thô của từng đề.

## 3. V2.1 — Ghi nhận điều kiện làm bài và nguyên nhân sai

### PR 3 · Đồng hồ, âm thanh và khôi phục bài

- [ ] Ghi thời lượng từng câu, thời gian chung của đoạn, thời gian toàn bài, số lần phát theo đoạn, lần mở gợi ý, xem transcript, trạng thái hết giờ và sự cố âm thanh. Không nhân ba thời lượng một hội thoại có ba câu.
- [ ] Chế độ kiểm tra và thi thử khóa gợi ý, transcript, lời giải và lần phát thứ hai đến khi nộp. Một đoạn Part 3–4 chỉ phát một lần cho cả nhóm. Nếu âm thanh lỗi, đánh dấu sự cố và cho làm lại bằng đoạn mới, không kết luận người học nghe kém.
- [ ] Lưu mốc hết giờ khi tải lại hoặc mở tiếp. Khi hết giờ, chốt câu đã trả lời. Câu bỏ trống trong bài kiểm tra đã hết giờ tính vào mẫu số, tách khỏi sai kiến thức. Bài học tạm dừng không bị tính sai. Bài thi bỏ dở có báo cáo riêng, không tính như đề hoàn chỉnh.
- [ ] Gói chat không xác minh được thời gian hoặc số lần nghe phải ghi rõ giới hạn. Giữ chế độ học dự phòng. Trang ngân hàng HTML độc lập tiếp tục không ghi điểm.
- [ ] Đặt mốc luyện ban đầu cho Reading là 25 giây/câu Part 5, 35 giây/câu Part 6 và khoảng 59 giây/câu Part 7 kể cả đọc. Dùng làm hướng dẫn phân bổ, không tự khóa từng câu. Theo dõi tỷ lệ hoàn thành và độ chính xác cuối bài.

**Nghiệm thu** bằng thử nghiệm nộp bài, mở lại, tải lại giữa giờ, nghe lỗi, hết giờ, mất kết nối và gửi lại gói CBT. Không có đường tắt làm mới đồng hồ hoặc ghi nhận nghe lại thành thi độc lập.

### PR 4 · Phân tích lỗi và SRS

- [ ] Cho chọn mức tự tin trước khi nộp. Giữ lựa chọn “Phân vân” cũ. Chưa chọn mức tự tin được lưu riêng, không tự xem là “rất tự tin”.
- [ ] Sau khi chấm, cho xác nhận nguyên nhân bằng một lần bấm. Nhóm lỗi gồm từ vựng, nhận âm, diễn đạt tương đương, ngữ pháp, ghi nhớ chi tiết, bẫy, thiếu giờ và sơ suất. Có lựa chọn “Chưa rõ”. Lưu riêng gợi ý của hệ thống và câu trả lời của người học.
- [ ] Ưu tiên sai nhưng tự tin và lỗi lặp lại. Nếu chưa rõ nguyên nhân, kiểm tra bằng câu ngắn trước khi gán bài. Ví dụ với *out of service*, kiểm tra đọc hiểu cụm từ rồi mới kiểm tra nhận âm.
- [ ] Giữ các mốc 1, 3, 7, 14, 30 ngày. Tách kết quả đọc, nghe và vận dụng theo từng mục. Câu Clone làm ngay sau lời giải chỉ ghi nhận đã hiểu. Chỉ nâng mức ghi nhớ dài hạn khi ôn đến hạn, độc lập và đúng trong ngữ cảnh mới. Ôn sớm không tự dời ngày đến hạn.
- [ ] Hiển thị các mức đã học, đã hiểu, đã nhớ, đã vận dụng và thành thạo. Đúng nhưng phân vân giữ bậc, sai quay về bậc đầu, hẹn ngày hôm sau. Không thay đổi lịch hiện có khi chuyển phiên bản.

**Nghiệm thu** khi cùng một từ có thể đạt ở phần đọc nhưng còn yếu ở phần nghe. Nộp lại không tăng bậc hai lần. Câu hết giờ không tự tạo thẻ lỗi từ vựng.

## 4. V2.2 — Thi thử và kiểm chứng điểm dự đoán

### PR 5 · Thi thử đủ 200 câu

- [ ] Kiểm kê nguồn đề, quyền sử dụng, âm thanh, đáp án và bảng quy đổi riêng từng đề. Kho hiện có 349 câu tự luyện (181 nghe, 168 đọc) và 60 lời giải tham chiếu ST-05. Các liên kết ngoài chưa phải dữ liệu đề đã nhập. Không ghép câu đã luyện thành đề thi độc lập.
- [ ] Hỗ trợ nhập kết quả thi thử từ nguồn hợp lệ khi chưa có đủ đề chạy ngay trong CBT. Lưu mã đề, lần làm, điều kiện thi, đúng/tổng từng Part, điểm nguồn nếu có và mức xác minh. Phân biệt người học tự báo với bài chạy trong hệ thống.
- [ ] Kiểm tra cấu trúc 100 câu Nghe và 100 câu Đọc, lần lượt 6/25/39/30 và 30/16/54 câu. Phần Nghe chạy theo âm thanh đề, phần Đọc 75 phút. Hỗ trợ nhóm câu chung tài liệu và nhiều đoạn liên tiếp trong chế độ thi thử. Giữ quy tắc luyện ngắn một đoạn mỗi lượt cho bài học Part 3–4.
- [ ] Báo số câu đúng, bỏ trống, thời gian và kết quả từng Part. Chỉ quy đổi khi có bảng phù hợp với chính đề đó. Không mặc định tỷ lệ đúng nhân 990.

### PR 6 · Đối chiếu dự đoán với kết quả độc lập

- [ ] Ghi dự đoán trước khi mở đề kiểm chứng, khóa phiên bản mô hình và tập dữ liệu lúc dự đoán. Đề kiểm chứng không được tham gia tính dự đoán của chính nó.
- [ ] So sánh dự đoán và điểm thực tế theo từng đề, theo dõi sai số tuyệt đối trung bình, xu hướng dự đoán cao hoặc thấp và số đề kiểm chứng. Phân biệt nhiều câu cùng đoạn với các mẫu độc lập.
- [ ] Hiện mức bằng chứng thấp khi chủ yếu học có hỗ trợ, trung bình khi kiểm tra độc lập đủ Part, khá khi có một đề đầy đủ và cao khi có nhiều đề độc lập ổn định. Luôn nêu số đề và điều kiện làm bài. Không tự sinh khoảng ±20 chỉ dựa trên số câu.
- [ ] Chỉ bật dự đoán thang TOEIC sau khi có dữ liệu kiểm chứng ngoài mẫu và tiêu chí sai số được ghi rõ trong báo cáo phát hành. Nếu chưa đủ, tiếp tục dùng điểm từng đề và tỷ lệ đúng. Ba đề cá nhân dùng để theo dõi mức sẵn sàng, chưa đủ để xác lập khoảng tin cậy thống kê.

**Tiêu chí sẵn sàng đề xuất cho mục tiêu 650** là 3 đề gần nhất khác nhau, đủ 200 câu, đúng giờ, không trợ giúp, có quy đổi hợp lệ, mỗi đề từ 650 và trung bình từ 680. Đây là mục tiêu luyện tập cá nhân. Hiện riêng mức Nghe 345 và Đọc 305 để định hướng ôn tập.

## 5. Phạm vi file và kiểm thử

| Thành phần | Điểm bắt đầu trong repo |
|---|---|
| Tính điểm, SRS, tổng kết và chống ghi trùng | [memory_core.mjs](mcp-app/memory_core.mjs) |
| Báo cáo V2, cửa sổ và trọng số từng Part | [report_v2.mjs](mcp-app/report_v2.mjs) |
| Cấu trúc lượt làm, chấm bài và gói CBT, chuyển dữ liệu | [attempt_log.mjs](mcp-app/attempt_log.mjs), [submission.js](mcp-app/src/submission.js), [migrate.mjs](mcp-app/migrate.mjs) |
| Cấu trúc đề, khởi tạo và nộp bài MCP | [server.mjs](mcp-app/server.mjs) |
| Phòng thi, âm thanh, lưu trạng thái | [app.js](mcp-app/src/app.js), [progress.js](mcp-app/src/progress.js) |
| CLI và gói kết quả chat | [toeic_memory.mjs](scripts/toeic_memory.mjs), [mẫu CBT](.agents/skills/toeic-fair-evaluator-ui/references/html_widget_templates.md) |
| Dữ liệu đề và phân loại nguồn | [Danh mục ngân hàng](assets/exams/README.md) |
| Quy tắc vận hành | [GEMINI.md](GEMINI.md), ba skill TOEIC và lệnh [lộ trình](.claude/commands/lo-trinh.md) |

Mỗi PR thêm ca kiểm thử thất bại ở phiên bản trước rồi mới sửa. Dùng workspace tạm như trong `scripts/toeic_memory.test.mjs`. Mở rộng cả `exam_server.test.mjs`, `exam_progress.test.mjs` và `bank.test.mjs` theo phạm vi. Nếu thêm module, cập nhật các bản sao tạm trong bộ kiểm thử.

Lệnh kiểm tra dự kiến từ thư mục gốc sau khi cài phụ thuộc của MCP:

```powershell
rtk npm --prefix mcp-app run build
rtk node --test scripts/toeic_memory.test.mjs scripts/exam_server.test.mjs scripts/exam_progress.test.mjs scripts/bank.test.mjs scripts/attempts_v2.test.mjs scripts/submission.test.mjs scripts/report_v2.test.mjs
rtk git status -sb
```

Không sửa tay `mcp-app/dist/exam.html`. Khi giao diện thay đổi, build lại và kiểm tra cả phòng thi MCP lẫn phiên bản chat. Kiểm tra thủ công điện thoại, máy tính, âm thanh, bộ đếm giờ, gửi kết quả và tiếp tục bài.

## 6. Phát hành và quay lui

1. **Trước PR 1** ghi lại số bản ghi, lịch đến hạn, mã đề đang dở và kết quả lệnh hiện tại. Tạo bản sao phục hồi riêng. Chạy thử trên dữ liệu sao chép.
2. **Sau PR 2** đối chiếu V1 và V2 trên cùng dữ liệu. Hiển thị nhãn phiên bản rõ ràng. Chỉ chuyển mặc định sau khi kiểm tra bảo toàn lịch sử, điểm và giao diện. Đồng bộ quy tắc trong `GEMINI.md` và các skill cùng đợt phát hành, không chép lại sang `AGENTS.md`.
3. **Sau PR 4** thử trọn một buổi học, gồm ôn SRS, kiểm tra độc lập trước gợi ý, luyện lỗi và tổng kết. Xác minh người học vẫn tiếp tục được ở phiên chat khác.
4. **Sau PR 6** công bố mức kiểm chứng thực tế và các giới hạn còn lại. Nếu thiếu đề hợp lệ, giữ chức năng thi thử và báo cáo thô, để dự đoán ở trạng thái chưa đủ dữ liệu.
5. **Khi có lỗi** dừng ghi theo phiên bản lỗi, lưu riêng các lượt phát sinh sau chuyển đổi, chuyển về chế độ đọc tương thích và khôi phục trên bản sao. Đối chiếu, nhập lại các lượt mới theo mã duy nhất rồi mới thay dữ liệu chính. Không ghi đè tiến độ mới bằng bản sao cũ.

**Việc tiếp theo** là PR 3, ghi thời gian, số lần nghe và lần mở gợi ý vào `conditions` của từng lượt để mục kiểm tra độc lập bắt đầu có dữ liệu.
