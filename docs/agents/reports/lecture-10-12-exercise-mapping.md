# Đối chiếu đề SQL Lecture 10–12

Phạm vi gồm 40 mục trong 8 file đề của 3 ZIP Lecture 10–12, tạo 33 câu mới. Hai mục đã có trong Exercise 3 và năm mục trùng giữa Lecture 11 và 12 được dẫn chiếu. Mã L10, L11 và L12 trong bảng chỉ thứ tự câu ở từng bộ. Lecture 11 đã có đủ 10 câu. Mã L11.06 được bổ sung bằng commit riêng sau khi chủ dự án duyệt đổi lý do sang Promotion. Lecture 12 đã thêm đủ 12 câu trong đợt riêng.

| Lecture | File trong ZIP | Mục gốc | Xử lý | Lý do |
|---|---|---|---|---|
| 10 | `Ex01_Req_SELECT statement.sql` | Ex1 | L10.01 · Tiền nghỉ phép | Giữ phép tính theo giờ và lương cơ bản. |
| 10 | `Ex01_Req_SELECT statement.sql` | Ex2 | L10.02 · Doanh thu, chi phí, lãi | Giữ công thức của đề, giới hạn kỳ chấm tháng 01/2013. |
| 10 | `Ex01_Req_SELECT statement.sql` | Ex3 | L10.03 · Tồn cuối ngày | Giữ công thức tồn kho, chấm ngày 28/01/2014. |
| 10 | `Ex01_Req_SELECT statement.sql` | Ex4 | L10.04 · Địa danh duy nhất | Giữ `DISTINCT` và hai khóa sắp xếp, thêm bang/tỉnh để phá hòa. |
| 10 | `Ex01_Req_SELECT statement.sql` | Ex5 | L10.05 · Top 10% theo giá | Loại giá NULL, làm tròn lên và phá hòa theo ProductKey. |
| 10 | `Ex02_Req_WHERE statement.sql` | Ex1 | L10.06 · Kỹ sư R&D | Giữ tên chức danh và ba cột đề yêu cầu. |
| 10 | `Ex02_Req_WHERE statement.sql` | Ex2 | L10.07 · Điều kiện lọc nhân viên | Nhóm ba điều kiện OR, áp dụng VacationHours > 10 cho cả nhóm. |
| 10 | `Ex02_Req_WHERE statement.sql` | Ex3 | L10.08 · Đơn giao năm 2011 | Chốt OrderDate từ 01/01/2011 và ShipDate trong năm 2011. |
| 10 | `Ex02_Req_WHERE statement.sql` | Ex4 | L10.09 · Mẫu mã và màu | Giữ mẫu BK-, ký tự khác T, hậu tố hai chữ số và ba màu. |
| 10 | `Ex02_Req_WHERE statement.sql` | Ex5 | L10.10 · Mã sản phẩm đỏ | Giữ bộ lọc màu và cột ProductKey. |
| 10 | `Ex02_Req_WHERE statement.sql` | Ex6 | L10.11 · Dòng đơn bán sản phẩm đỏ | Giữ đầy đủ dòng và cột giao dịch, dùng bộ chấm kết quả lớn. |
| 10 | `Ex03_Req_Datatype functions.sql` | Ex1 | Dẫn chiếu Exercise 3 câu 12(a) | Đã chấm tên, tuổi tại hai thời điểm và username. |
| 10 | `Ex03_Req_Datatype functions.sql` | Ex2 | Dẫn chiếu Exercise 3 câu 12(b) | Đã chấm lọc theo ký tự thứ tám. |
| 11 | `Ex01_Req_JOINS and CTEs.sql` | Task 1.1 | L11.01 · Hóa đơn | Giữ kết nối khách hàng và đơn bán. |
| 11 | `Ex01_Req_JOINS and CTEs.sql` | Task 1.2 | L11.02 · Hóa đơn và Main Office | Giữ địa chỉ chính qua bảng liên kết khách hàng–địa chỉ. |
| 11 | `Ex01_Req_JOINS and CTEs.sql` | Task 2.1 | L11.03 · Khách có hoặc chưa có đơn | Giữ khách chưa có đơn và xếp nhóm đó cuối. |
| 11 | `Ex01_Req_JOINS and CTEs.sql` | Task 2.2 | L11.04 · Khách chưa có địa chỉ | Giữ bài anti-join theo địa chỉ. |
| 11 | `Ex02_Req_Join Practices and Subqueries.sql` | Task 1 | L11.05 · Lý do mua 2 hoặc 5 | Giữ khóa ghép số đơn và dòng, chấm trên kỳ giới hạn nêu trong đề. |
| 11 | `Ex02_Req_Join Practices and Subqueries.sql` | Task 2 | L11.06 · Lý do bán xe đạp | DW2019 gốc trả 0 dòng với Marketing. Chủ dự án duyệt dùng Promotion, giữ ghi chú nguồn trong đề. Fixture web chấm đủ 3.515 dòng. |
| 11 | `Ex02_Req_Join Practices and Subqueries.sql` | Task 3 | L11.07 · Phòng ban cha | Giữ bài self-join theo mã cha. |
| 11 | `Ex02_Req_Join Practices and Subqueries.sql` | Task 4 | L11.08 · Xe đạp chưa bán online | Giữ anti-join và danh mục Bikes. |
| 11 | `Ex02_Req_Join Practices and Subqueries.sql` | Task 5 | L11.09 · Chi phí Actual | Giữ dòng tài chính và tổ chức cha, chấm trong tháng 01/2013. |
| 11 | `Ex03_Req_Joins and CTE.sql` | Ex1 | Dẫn chiếu L12.07 | Lecture 12 làm rõ đếm số đơn duy nhất. |
| 11 | `Ex03_Req_Joins and CTE.sql` | Ex2 | Dẫn chiếu L12.08 | Cùng quy tắc nhóm màu Basic và tổng doanh số. |
| 11 | `Ex03_Req_Joins and CTE.sql` | Ex3 | L11.10 · Các mức giá trị dòng đơn | Bài CASE riêng; giữ các ngưỡng trên giá trị thập phân. |
| 11 | `Ex03_Req_Joins and CTE.sql` | Ex4 | Dẫn chiếu L12.09 | Cùng hợp nhất dòng đơn tháng 10/2011 theo kênh. |
| 11 | `Ex03_Req_Joins and CTE.sql` | Ex5 | Dẫn chiếu L12.10 | Cùng tổng lượng bán ở London theo sản phẩm/kênh. |
| 11 | `Ex03_Req_Joins and CTE.sql` | Ex6 | Dẫn chiếu L12.11 | Lecture 12 nêu bốn cột báo cáo tháng rõ ràng. |
| 12 | `Ex01_Req_Sort and Filter.sql` | Task 1.1 | L12.01 · Thành phố và bang/tỉnh | Giữ DISTINCT và sắp theo thành phố. |
| 12 | `Ex01_Req_Sort and Filter.sql` | Task 1.2 | L12.02 · Top 10% theo trọng lượng | Loại trọng lượng NULL, làm tròn lên, dùng ProductID phá hòa. |
| 12 | `Ex01_Req_Sort and Filter.sql` | Task 2.1 | L12.03 · Mẫu sản phẩm 1 | Giữ bộ lọc mã mẫu và ba cột yêu cầu. |
| 12 | `Ex01_Req_Sort and Filter.sql` | Task 2.2 | L12.04 · Màu và kích cỡ | Giữ đồng thời ba màu và size S/M. |
| 12 | `Ex01_Req_Sort and Filter.sql` | Task 2.3 | L12.05 · Mã xe đạp BK- | Giữ bộ lọc tiền tố và ba cột yêu cầu. |
| 12 | `Ex01_Req_Sort and Filter.sql` | Task 2.4 | L12.06 · Mã BK- theo mẫu | Giữ ký tự khác R và hậu tố hai chữ số. |
| 12 | `Ex02_Req_Aggregate and Window Functions.sql` | Task 1 | L12.07 · Số đơn mỗi khách | Bản chuẩn đếm SalesOrderNumber duy nhất, chấm quý I/2013 để giới hạn bảng kết quả. |
| 12 | `Ex02_Req_Aggregate and Window Functions.sql` | Task 2 | L12.08 · Doanh số theo nhóm màu | Bản chuẩn giữ nhóm Basic và các màu gốc. |
| 12 | `Ex02_Req_Aggregate and Window Functions.sql` | Task 3 | L12.09 · Hai kênh tháng 10/2011 | Bản chuẩn giữ dòng hai nguồn và nhãn kênh. |
| 12 | `Ex02_Req_Aggregate and Window Functions.sql` | Task 4 | L12.10 · Sản lượng tại London | Bản chuẩn giữ London, quý III/2013 và địa lý theo kênh. |
| 12 | `Ex02_Req_Aggregate and Window Functions.sql` | Task 5 | L12.11 · Doanh số tháng hai kênh | Bản chuẩn giữ mọi tháng có doanh số, dùng 0 cho kênh thiếu. |
| 12 | `Ex02_Req_Aggregate and Window Functions.sql` | Task 6 | L12.12 · Top 5 thành phố mỗi quốc gia/năm | Giữ mục tiêu xếp hạng và chốt khóa phá hòa. |

Hai file Lecture 12 nằm ngoài 40 mục đề. `Classnote 01_Req_Aggregate and Window Fuctions.sql` có 10 ví dụ kèm lời giải. `DDL, DML sample_code.sql` là mẫu thao tác ghi cho SQL Server, được giữ làm tham khảo.

## Việc riêng của SQL transpiler

`TOP … PERCENT` có thể bị dịch sai. Ví dụ `SELECT TOP (10) PERCENT Name FROM SalesLT.Product ORDER BY Weight DESC` hiện thành `SELECT PERCENT Name FROM Product ORDER BY Weight DESC LIMIT 10`. Việc riêng cần tái hiện, xác định quy tắc làm tròn và đồng hạng, rồi bảo đảm SQL được dịch đúng hoặc bị từ chối với chẩn đoán rõ. Lecture 10 và 12 dùng truy vấn tương đương, với mẫu số đã loại NULL và khóa phá hòa được ghi rõ trong đề.
