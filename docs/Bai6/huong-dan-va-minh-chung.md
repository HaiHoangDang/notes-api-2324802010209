# Bài 6 — Giám sát, chịu lỗi và đảm bảo chất lượng dịch vụ

Tài liệu này hướng dẫn kiểm thử trên repo Notes API hiện tại. Các kết quả về độ trễ, tỉ lệ lỗi, uptime, MTTD và MTTR phải được ghi từ lần chạy thật; không điền số giả định.

## 1. Các thay đổi của Bài 6

- `src/db.js`: kết nối MongoDB có tối đa 5 lần thử ở môi trường local; thời gian chờ tăng theo cấp số nhân 1, 2, 4, 8 giây
- `src/app.js`: thêm `GET /health`, chỉ trả HTTP 200 khi ping MongoDB thành công; trả HTTP 503 và `status: degraded` khi không truy cập được MongoDB
- `src/middleware/database.js`: các API cần dữ liệu trả HTTP 503 khi không thể kết nối MongoDB
- `src/metrics.js`: thu thập số lượng request, độ trễ HTTP và các metric tiến trình bằng `prom-client`
- `/metrics` chỉ được tạo khi `ENABLE_METRICS=true`; Compose bật biến này, Vercel không bật
- `monitoring/prometheus.yml`, `docker-compose.yml`, `monitoring/load.js`: cấu hình Prometheus, Grafana và k6

Lưu ý: repo này dùng Express app trong `src/app.js`, không có thư mục `api/`; do đó health check và kết nối serverless được tích hợp vào app hiện tại, không tạo thêm `api/index.js`.

## 2. Đồng bộ Codespaces và kiểm tra trước khi chạy

Mở Codespace của repo, vào Terminal:

```bash
git status
git pull --ff-only origin main
npm ci
npm test
```

Kiểm tra các biến môi trường đã có mà không in giá trị bí mật:

```bash
for name in MONGODB_URI SUPABASE_URL SUPABASE_SERVICE_KEY JWT_SECRET; do
  if [ -n "${!name:-}" ]; then
    echo "$name: OK"
  else
    echo "$name: THIEU"
  fi
done
```

Nếu `MONGODB_URI` hoặc `JWT_SECRET` thiếu, kiểm tra Codespaces Secrets và quyền truy cập repo. Không chạy lệnh `printenv` hoặc `echo $MONGODB_URI` vì có thể làm lộ thông tin xác thực.

## 3. Chạy Docker Compose

Trong Terminal tại thư mục gốc repo:

```bash
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs api --tail 50
```

Mở tab **Ports** của Codespaces và kiểm tra các cổng sau, để chế độ Private:

- 3000 — Notes API
- 9090 — Prometheus
- 3001 — Grafana

Kiểm tra API:

```bash
curl -i http://localhost:3000/health
curl -s http://localhost:3000/metrics | head
```

Khi MongoDB hoạt động, `/health` phải trả HTTP 200 với `status: ok`, `db: up`. Endpoint `/metrics` phải trả các dòng metric, gồm `http_request_duration_seconds` và `process_resident_memory_bytes`.

Khi MongoDB mất kết nối, `/health` phải trả HTTP 503 với `status: degraded`, `db: down`. Tiến trình Express vẫn tiếp tục chạy để có thể báo trạng thái. API `/notes` có JWT hợp lệ trả HTTP 503 nếu không thể truy cập cơ sở dữ liệu; yêu cầu thiếu JWT vẫn bị từ chối bằng HTTP 401.

## 4. Kiểm tra Prometheus và Grafana

### Prometheus

Mở cổng 9090 từ tab Ports, vào **Status → Targets**. Job `notes-api` phải ở trạng thái **UP**.

Nếu Target DOWN, xem:
```bash
docker compose logs prometheus --tail 50
docker compose logs api --tail 50
```

### Grafana

Mở cổng 3001. Đăng nhập mặc định của lab:

- Username: `admin`
- Password: `admin123`

Nếu đã cấu hình `GRAFANA_ADMIN_PASSWORD` trong môi trường, dùng mật khẩu đó. Đây chỉ là thông tin dùng cho lab, không dùng trong môi trường thật.

Tạo nguồn dữ liệu:

1. **Connections → Data sources → Add data source**
2. Chọn **Prometheus**
3. URL: `http://prometheus:9090`
4. Chọn **Save & test**; phải xuất hiện thông báo kết nối thành công

Tạo dashboard bằng **Dashboards → New → New dashboard → Add visualization**. Tạo bốn panel, mỗi panel chọn nguồn Prometheus và dán một truy vấn:

| Panel | PromQL |
|---|---|
| Lưu lượng theo route (req/s) | `sum(rate(http_request_duration_seconds_count[1m])) by (route)` |
| Độ trễ p95 (giây) | `histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket[1m])) by (le))` |
| Tỉ lệ lỗi 5xx | `sum(rate(http_request_duration_seconds_count{status=~"5.."}[1m])) / sum(rate(http_request_duration_seconds_count[1m]))` |
| Bộ nhớ tiến trình (byte) | `process_resident_memory_bytes` |

Đặt tiêu đề từng panel như cột đầu tiên, chọn đơn vị phù hợp (req/s, seconds, percent, bytes), sau đó **Apply** và **Save dashboard**.

## 5. Kiểm thử tải bằng k6

### 5.1 Lấy JWT cho Compose

Dùng tài khoản đã đăng ký ở Bài 4. Không ghi mật khẩu trực tiếp vào câu lệnh hoặc commit vào repo:

```bash
read -r -p "Email: " EMAIL
read -r -s -p "Mat khau: " PASSWORD
echo
LOGIN_BODY=$(EMAIL="$EMAIL" PASSWORD="$PASSWORD" node -e 'process.stdout.write(JSON.stringify({email: process.env.EMAIL, password: process.env.PASSWORD}))')
TOKEN=$(curl -fsS -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d "$LOGIN_BODY" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const v=JSON.parse(s);if(!v.token)process.exit(1);process.stdout.write(v.token);})')
unset PASSWORD LOGIN_BODY
test -n "$TOKEN" && echo "Da lay JWT"
```

Nếu tài khoản chưa có dữ liệu, `GET /notes` vẫn có thể trả danh sách rỗng với HTTP 200.

### 5.2 Chạy k6 với Compose

```bash
docker run --rm -i --network host \
  -e BASE_URL=http://localhost:3000 \
  -e TOKEN="$TOKEN" \
  grafana/k6 run - < monitoring/load.js
```

Kịch bản chạy 70 giây: tăng lên 10 VU, giữ tải 40 giây rồi giảm về 0. Mỗi VU nghỉ 1 giây sau request. Ngưỡng đạt yêu cầu:

- `http_req_duration p(95) < 800 ms`
- `http_req_failed < 1%`

Chụp toàn bộ phần Summary của k6, nhất là `http_req_duration`, `http_req_failed` và dòng kết quả threshold. Đồng thời mở Grafana để chứng minh các panel có dữ liệu trong lúc chạy.

Nếu Docker báo không hỗ trợ `--network host`, giữ nguyên Compose đang chạy và chạy k6 từ Codespaces bằng cách dùng một container cùng Docker network của Compose; kiểm tra tên network bằng `docker network ls`, sau đó thay `--network host` bằng `--network <ten-network>` và dùng `BASE_URL=http://api:3000`.

### 5.3 Chạy k6 với Vercel

Đợi deployment từ commit Bài 6 hoàn tất ở Vercel. Lấy JWT mới bằng tài khoản Bài 4, thay URL đăng nhập và URL k6 bằng:

```bash
BASE_URL="https://notes-api-2324802010209.vercel.app"
```

Lệnh đăng nhập dùng cùng cấu trúc ở mục 5.1 nhưng thay `http://localhost:3000` bằng `$BASE_URL`. Sau đó chạy:

```bash
docker run --rm -i \
  -e BASE_URL="https://notes-api-2324802010209.vercel.app" \
  -e TOKEN="$TOKEN" \
  grafana/k6 run - < monitoring/load.js
```

Chụp Summary riêng cho Vercel. Không gộp số đo của Compose với Vercel. So sánh p95 và tỉ lệ lỗi theo kết quả thực tế.

## 6. UptimeRobot và Status page

1. Đăng nhập UptimeRobot
2. Chọn **Add New Monitor**
3. Monitor Type: **HTTP(s)**
4. Friendly Name: `Notes API - Bai 6`
5. URL: `https://notes-api-2324802010209.vercel.app/health`
6. Monitoring Interval: **5 minutes** (Free)
7. Chọn email cảnh báo và tạo monitor
8. Tạo **Status page**, thêm monitor vừa tạo và bật công khai
9. Lưu URL Status page để đưa vào báo cáo

Health endpoint trả 503 khi MongoDB không khả dụng nên monitor có thể phát hiện trạng thái degraded. Không công khai JWT, connection string hoặc service key trên Status page.

## 7. Diễn tập sự cố

### 7.1 Sự cố cục bộ — dừng API container

Trước khi dừng, mở Prometheus **Status → Targets** và Grafana dashboard. Trong Terminal:

```bash
date -Iseconds
docker compose stop api
```

Quan sát Target `notes-api` chuyển sang **DOWN**. Chụp ảnh Target DOWN và dashboard có khoảng trống/mất mẫu mới.

Khôi phục:

```bash
date -Iseconds
docker compose start api
docker compose ps
```

Chờ Target trở lại **UP**, chụp ảnh khôi phục. Ghi lại thời điểm dừng và thời điểm khôi phục; sự cố này là minh chứng bổ sung, không dùng thay cho T0/T1/T2 của sự cố cloud.

### 7.2 Sự cố cloud — chặn kết nối MongoDB Atlas

Thực hiện trong thời gian có thể khôi phục ngay. Không xóa các quy tắc Network Access khác. Nếu đang dùng `0.0.0.0/0` cho lab, chỉ xóa tạm quy tắc này và thêm lại ngay sau kiểm thử.

1. Mở Atlas → **Network Access**; ghi thời điểm T0 ngay khi xóa quy tắc `0.0.0.0/0`
2. Trong Terminal Codespaces, chạy vòng kiểm tra health:

```bash
BASE_URL="https://notes-api-2324802010209.vercel.app"
while true; do
  CODE=$(curl -sS -o /tmp/health-bai6.json -w "%{http_code}" "$BASE_URL/health")
  NOW=$(date -Iseconds)
  echo "$NOW HTTP=$CODE $(cat /tmp/health-bai6.json)"
  [ "$CODE" = "503" ] && break
  sleep 5
done
```

3. Chờ email cảnh báo UptimeRobot; thời gian nhận email là T1. Ghi thời gian trong phần chi tiết email
4. Thêm lại đúng quy tắc Network Access cần thiết trong Atlas
5. Tiếp tục kiểm tra `/health` cho đến khi nhận HTTP 200; thời điểm đó là T2

Lưu ý: Vercel có thể giữ kết nối MongoDB trong instance đang chạy, vì vậy việc xóa allow-list không nhất thiết làm mọi instance chuyển sang 503 ngay lập tức. Đề bài cũng lưu ý hiện tượng này. Chỉ ghi nhận T0/T1/T2 nếu quan sát thực tế; nếu không nhận được 503 hoặc email cảnh báo thì ghi sự cố chưa đo được, không tự đặt thời gian.

Công thức:

```text
MTTD = T1 - T0
MTTR = T2 - T0
```

Đổi khoảng thời gian về phút. Dùng cùng múi giờ cho T0, T1 và T2; nên lưu thời gian ISO bằng lệnh `date -Iseconds` và giữ nguyên timestamp email.

## 8. Bảng SLO để điền số liệu

| Chỉ tiêu | Mục tiêu | Compose (Codespace) | Vercel |
|---|---:|---:|---:|
| Độ trễ p95 (k6) | < 800 ms | Điền từ Summary k6 | Điền từ Summary k6 |
| Tỉ lệ lỗi (k6) | < 1% | Điền từ Summary k6 | Điền từ Summary k6 |
| Uptime 24 giờ (UptimeRobot) | ≥ 99% | – | Chỉ điền sau đủ 24 giờ giám sát |
| MTTD sự cố 2 | ≤ 10 phút | – | T1 − T0 |
| MTTR sự cố 2 | ≤ 15 phút | – | T2 − T0 |

Không lấy thời gian phản hồi đã đo ở Bài 5 làm p95 của Bài 6; p95 phải lấy từ Summary của k6.

## 9. Danh sách ảnh minh chứng cần nộp

| Mã | Ảnh cần chụp | Nội dung phải nhìn thấy |
|---|---|---|
| A1 | Terminal kiểm tra health bình thường | `GET /health` trả HTTP 200, `status: ok`, `db: up` |
| A2 | Terminal kiểm tra health khi DB lỗi | HTTP 503, `status: degraded`, `db: down`; tiến trình vẫn chạy |
| B1 | Prometheus Targets | Job `notes-api` ở trạng thái UP |
| B2 | Grafana dashboard | Đủ 4 panel; có dữ liệu trong/ sau lần chạy k6 |
| C1 | k6 Compose | Summary, p95, lỗi và threshold |
| C2 | k6 Vercel | Summary, p95, lỗi và threshold |
| D1 | UptimeRobot Monitor | URL /health, interval 5 phút và trạng thái monitor |
| D2 | Status page | Trang công khai có Notes API |
| D3 | Sự cố cục bộ | Prometheus Target DOWN và ảnh sau khi phục hồi UP |
| D4 | Sự cố cloud | T0, phản hồi 503, email cảnh báo T1, phản hồi 200 T2 |
| D5 | Bảng SLO | Các số đo thực tế và kết quả đạt/không đạt |

Ảnh phải chụp từ môi trường đang thực thi. Không dùng ảnh giao diện trống hoặc dữ liệu mẫu để thay thế kết quả thực nghiệm.

## 10. Trả lời câu hỏi phản biện

### Câu 1. Chu kỳ 5 phút của UptimeRobot miễn phí giới hạn MTTD thế nào?

Gói Free kiểm tra mỗi 5 phút nên thời gian chờ đến lần kiểm tra kế tiếp có thể gần 5 phút nếu sự cố xảy ra ngay sau lần kiểm tra trước. UptimeRobot còn có bước kiểm tra lại từ data center khác trước khi gửi cảnh báo, vì vậy thời gian email thực tế có thể dài hơn 5 phút. Chu kỳ 5 phút không bảo đảm MTTD tối đa bằng 5 phút. Muốn chu kỳ 1 phút cần gói Solo trả phí; tại thời điểm tra cứu, bảng giá UptimeRobot hiển thị mức bắt đầu từ 144 USD/năm khi thanh toán theo năm.

### Câu 2. Vì sao health check chỉ kiểm tra MongoDB mà không gọi Supabase?

MongoDB là phụ thuộc bắt buộc cho đăng nhập và thao tác ghi chú. Supabase Storage chỉ được dùng khi tải tệp đính kèm. Nếu Supabase tạm lỗi nhưng MongoDB vẫn hoạt động, các chức năng đăng nhập và CRUD ghi chú vẫn có thể phục vụ. Nếu health check gộp mọi dịch vụ phụ vào một trạng thái duy nhất, một phụ thuộc tùy chọn bị lỗi có thể khiến toàn bộ API bị đánh dấu không sẵn sàng dù chức năng chính còn hoạt động. Với hệ thống lớn, nên tách trạng thái liveness, readiness và trạng thái từng phụ thuộc.

### Câu 3. Exponential backoff giúp gì và có thể gây hại gì?

Exponential backoff tăng khoảng nghỉ giữa các lần kết nối thất bại (1, 2, 4, 8 giây), tránh gửi yêu cầu liên tục đến Atlas đang quá tải hoặc mất kết nối. Tuy nhiên, nếu hàng nghìn instance cùng bắt đầu thử lại theo lịch cố định, các yêu cầu có thể dồn vào cùng thời điểm và tạo hiệu ứng thundering herd. Có thể cải tiến bằng random jitter, giới hạn số lần thử, circuit breaker, retry budget và chỉ thử lại lỗi tạm thời. Không nên tự động thử lại các thao tác ghi không idempotent nếu chưa có cơ chế chống ghi trùng.


## 11. Ghi chú CI — cập nhật MongoDB driver bảo mật

Lần chạy GitHub Actions hiện tại (run #47) có 5/5 test ứng dụng đạt, nhưng bước `npm audit --omit=dev --audit-level=critical` thất bại do phiên bản MongoDB Node.js driver mà Mongoose 8 kéo vào nằm trong dải bị cảnh báo. Không tắt bước audit và không dùng `npm audit fix --force` mà chưa kiểm tra thay đổi major.

Bản vá được advisory hiện hành nêu cho MongoDB Node.js driver là 7.8.0 trở lên; cảnh báo OIDC mới hơn được vá từ 7.9.0. Mongoose 9.13.4 yêu cầu Node.js >=20.19.0 và phụ thuộc nhánh driver 7.9.x, phù hợp với Node.js 22 của Dockerfile/CI. Mongoose 9 là major upgrade nên phải kiểm thử ứng dụng trước khi coi là hoàn tất.

Trong Codespaces, thực hiện tuần tự:

```bash
node -v
npm install mongoose@9.13.4
npm test
npm list mongoose mongodb
npm audit --omit=dev --audit-level=critical
```

Chỉ khi test và audit đạt mới ghi nhận kết quả. Sau đó kiểm tra login, tạo/đọc/cập nhật/xóa note và upload tệp trên môi trường lab, rồi commit lockfile mới:

```bash
git add package.json package-lock.json
git commit -m "fix: update mongoose and MongoDB driver security patches"
git push origin main
```

Nếu kiểm thử không tương thích, không triển khai phiên bản major mới; giữ bản triển khai hiện tại, xem hướng dẫn migration của Mongoose và xử lý từng lỗi trước khi deploy.
