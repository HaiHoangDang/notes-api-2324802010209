# Bài 5 – Triển khai qua các mô hình dịch vụ: PaaS, IaaS, SaaS

Repository: `HaiHoangDang/notes-api-2324802010209`

## A. Kiểm thử tự động và CI

Các ca kiểm thử ở `test/app.test.js` kiểm tra:
- `GET /` trả HTTP 200 và thông tin máy chủ
- `GET /notes` không có token trả HTTP 401
- Đăng nhập với email không phải chuỗi bị từ chối HTTP 401
- Header `X-Content-Type-Options` do Helmet thêm vào

Chạy tại Codespaces:

```bash
npm install -D supertest
npm test
```

Lệnh cài supertest cũng cập nhật `package-lock.json`. Commit cả `package.json` và `package-lock.json`. Sau khi lockfile đã đồng bộ, đổi bước cài dependency trong `.github/workflows/ci.yml` thành `npm ci` để CI cài đúng phiên bản đã khóa.

Pipeline chạy khi push lên `main` hoặc nhánh `bai5-* `, khi mở pull request và khi chạy thủ công. Pipeline cài Node.js 22, cài dependency, chạy test và audit dependency production.

### Chứng minh CI xanh/đỏ

1. Push code đúng lên GitHub, mở tab Actions, mở workflow CI và chụp run có trạng thái Success
2. Tạo nhánh thử nghiệm riêng, sửa tạm một assert trong `test/app.test.js` thành giá trị chắc chắn sai, ví dụ `assert.equal(200, 500)`
3. Commit và push nhánh thử nghiệm; mở Actions, chụp run có trạng thái Failure tại bước Run automated tests
4. Không merge nhánh lỗi. Xóa nhánh thử nghiệm hoặc khôi phục file, push commit sửa lại
5. Chụp run xanh mới nhất sau khi sửa

Không cố ý đưa assert sai vào `main`.

## B. PaaS/serverless trên Vercel

### 1. Cấu hình dự án

Vercel hiện hỗ trợ nhận diện ứng dụng Express trực tiếp từ entrypoint như `src/app.js`. Vì vậy repository xuất app Express từ `src/app.js`; không cần rewrite mọi URL về một đường dẫn `/api`. Cách này giữ nguyên đường dẫn `/`, `/auth/*` và `/notes/*` cho Express xử lý.

Khi biến hệ thống `VERCEL` có mặt, middleware ở đầu `src/app.js` gọi `connectDB`. Promise `dbReady` nằm ngoài middleware nên các request trên cùng một function instance dùng lại kết nối. Khi kết nối lỗi, Promise được xóa để lần gọi sau thử lại. Các test CI không có `VERCEL` nên không kết nối cơ sở dữ liệu.

`vercel.json` chọn region `sin1` (Singapore) để đặt function gần MongoDB Atlas Singapore.

### 2. Tạo deployment

1. Mở Vercel và đăng nhập bằng GitHub
2. Add New → Project → Import `HaiHoangDang/notes-api-2324802010209`
3. Framework Preset chọn Other; Root Directory để `./`
4. Thêm đủ Environment Variables cho Production, Preview và Development nếu cần:
   - `MONGODB_URI`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_KEY`
   - `JWT_SECRET`
5. Không đặt giá trị secret trong file, commit, log hoặc ảnh chụp
6. Nhấn Deploy, chờ trạng thái Ready rồi sao chép Production URL
7. Vào Project → Settings → Functions kiểm tra region Singapore nếu giao diện hiển thị; mỗi lần thay đổi Environment Variables cần redeploy

### 3. Kiểm tra API

Thay URL bằng Production URL thực tế:

```bash
export URL="https://TEN-PROJECT.vercel.app"

curl -i "$URL/"
curl -i "$URL/notes"
```

Kỳ vọng: `GET /` trả 200; `GET /notes` không token trả 401.

Đăng ký và đăng nhập:

```bash
curl -i -X POST "$URL/auth/register" \
  -H "Content-Type: application/json" \
  -d '{"email":"bai5-a@example.com","password":"Password-A-123"}'

curl -i -X POST "$URL/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"bai5-a@example.com","password":"Password-A-123"}'
```

Lấy JWT từ response login, gán vào biến shell rồi tạo ghi chú:

```bash
export TOKEN="DAN_JWT_VAO_DAY"
curl -i -X POST "$URL/notes" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Bai 5 Vercel","content":"Kiem tra PaaS","tags":["bai5"]}'

curl -i "$URL/notes" -H "Authorization: Bearer $TOKEN"
```

Ghi lại `_id` của ghi chú để kiểm tra GET, PUT, DELETE và tải tệp. Tải tệp:

```bash
echo "tep kiem tra bai 5" > bai5.txt
curl -i -X POST "$URL/notes/NOTE_ID/attachment" \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@bai5.txt"
```

### 4. Đo độ trễ

Sau khi không gửi request khoảng 15 phút, chạy từ máy cá nhân hoặc Codespaces:

```bash
export URL="https://TEN-PROJECT.vercel.app"
for i in 1 2 3 4 5; do
  curl -sS -o /dev/null -w "%{time_total}\n" "$URL/"
done
```

Ghi nguyên 5 kết quả. Không khẳng định lần đầu chắc chắn là cold start: Vercel có thể giữ instance hoạt động, hoặc request đầu chịu thêm độ trễ mạng/TLS. Ghi thời điểm đo và thời gian nghỉ trước phép đo.

## C. IaaS Azure for Students (tùy chọn)

Chỉ thực hiện nếu subscription Azure for Students đã kích hoạt và còn tín dụng.

1. Build image từ commit Bài 5, tag `1.1`, push lên GHCR `ghcr.io/haihoangdang/notes-api:1.1`
2. Tạo VM Ubuntu Server 24.04 LTS, size B1s, SSH key, chỉ mở SSH 22 và HTTP 80
3. SSH vào VM, cài Docker, đăng nhập GHCR nếu package private
4. Tạo `app.env` chứa bốn biến môi trường; `chmod 600 app.env`; không commit file này
5. Chạy container map cổng 80 → 3000 và kiểm tra `http://IP_PUBLIC/`
6. Chạy cùng vòng lặp curl năm lần, lưu kết quả
7. Xóa Resource Group sau khi chụp minh chứng; kiểm tra Azure Portal không còn VM, disk, public IP hoặc tài nguyên phát sinh

Không ghi Azure VM là đã triển khai nếu chưa có subscription và IP public thực tế.

## D. Ma trận trách nhiệm chia sẻ

Quy ước: NCC = nhà cung cấp dịch vụ; Nhóm = nhóm sinh viên/người vận hành ứng dụng. Ma trận này phân công theo mô hình triển khai trong bài lab, không thay thế điều khoản dịch vụ thực tế.

| Lớp | Azure VM (IaaS) | Vercel (PaaS/FaaS) | MongoDB Atlas (DBaaS) | GitHub (SaaS) |
|---|---|---|---|---|
| Phần cứng, mạng vật lý | NCC | NCC | NCC | NCC |
| Ảo hóa | NCC | NCC | NCC | NCC |
| Hệ điều hành, vá lỗi | Nhóm | NCC | NCC | NCC |
| Runtime (Node.js, MongoDB server) | Nhóm | NCC | NCC | NCC |
| Mã ứng dụng | Nhóm | Nhóm | Nhóm | Nhóm |
| Dữ liệu và phân quyền truy cập | Nhóm | Nhóm | Nhóm | Nhóm |
| Co giãn khi tải tăng | Nhóm | NCC | Nhóm | NCC |

Giải thích:
- Azure VM: nhóm quản lý OS, Docker/Node runtime, ứng dụng, dữ liệu và cấu hình scale của VM
- Vercel: nhà cung cấp quản lý hạ tầng và runtime Function; nhóm quản lý mã nguồn, biến môi trường, logic và dữ liệu
- MongoDB Atlas: nhà cung cấp quản lý hạ tầng và MongoDB server; nhóm quản lý schema, dữ liệu, user/role, network access và lựa chọn cấu hình scale
- GitHub: nhà cung cấp vận hành SaaS; nhóm quản lý repository, quyền truy cập, workflow, secrets và dữ liệu đã đưa lên

## E. Bảng số liệu thực nghiệm

Điền từ lần thao tác thật. Không dùng số giả định.

| Tiêu chí | Vercel | Azure VM |
|---|---|---|
| Số bước thao tác đến khi chạy được | Điền số bước thực tế | Điền số bước thực tế hoặc N/A |
| Độ trễ lần gọi đầu (giây) | Điền lần 1 | Điền lần 1 |
| Độ trễ trung bình 4 lần sau (giây) | (lần 2 + 3 + 4 + 5) / 4 | (lần 2 + 3 + 4 + 5) / 4 |
| Ai cập nhật Node.js khi có bản vá | Vercel quản lý runtime; nhóm cập nhật dependency ứng dụng | Nhóm cập nhật image/runtime trong VM |
| Chi phí trong tháng | Ghi gói, mức sử dụng và hóa đơn/usage thực tế | Ghi tín dụng Azure và chi phí phát sinh thực tế |

## F. Câu hỏi phản biện

### 1. Cửa hàng nhỏ tại Thủ Dầu Một, lưu lượng thấp và tập trung giờ trưa/tối

PaaS/serverless là phương án khởi đầu hợp lý nếu workload có khoảng thời gian ít request, vì nhóm không phải duy trì VM chạy liên tục và nền tảng quản lý triển khai/runtime. Tuy nhiên phải đối chiếu cold-start và độ trễ truy cập MongoDB/Supabase theo phép đo thực tế, cùng giới hạn và chi phí của gói Vercel. Nếu độ trễ cold-start ảnh hưởng trải nghiệm hoặc workload ổn định liên tục, cần so sánh với VM chạy thường trực. Không kết luận bằng số liệu chưa đo.

### 2. Vì sao giữ biến ready ngoài handler?

Một instance của function có thể xử lý nhiều invocation trong vòng đời của nó. Biến module-level giữ Promise kết nối, giúp các invocation trong cùng instance dùng lại kết nối đã thiết lập thay vì mở kết nối mới cho từng HTTP request. Nếu mỗi request mở một kết nối mới, số kết nối đồng thời tăng theo tốc độ request và số instance, có thể chạm giới hạn connection của cluster, gây timeout hoặc từ chối kết nối. Biến này không chia sẻ giữa các instance khác nhau; khi scale ngang vẫn có nhiều pool kết nối.

### 3. GitHub là SaaS, đồng thời cung cấp Actions và Codespaces

Ranh giới mô hình phụ thuộc dịch vụ cụ thể:
- GitHub web repository/issues là SaaS: người dùng sử dụng ứng dụng hoàn chỉnh
- GitHub Actions cung cấp môi trường chạy workflow do người dùng cấu hình, gần với dịch vụ nền tảng thực thi CI/CD
- Codespaces cung cấp môi trường phát triển cloud có thể cấu hình, gần với PaaS/dev environment
Một nhà cung cấp có thể cung cấp nhiều mô hình dịch vụ khác nhau trong cùng một sản phẩm.

## G. Danh sách ảnh minh chứng

1. GitHub repository hiển thị `test/app.test.js`, `.github/workflows/ci.yml`
2. Actions run xanh: mở run → job test → các bước install, npm test, npm audit
3. Actions run đỏ của nhánh thử nghiệm: hiển thị bước test thất bại
4. Vercel Project Overview hiển thị Deployment Ready và Production URL
5. Vercel Settings → Environment Variables hiển thị tên biến; che toàn bộ giá trị
6. Vercel Functions hiển thị region `sin1` nếu dashboard cung cấp
7. Terminal thể hiện `GET /` trả 200 và `GET /notes` không token trả 401
8. Terminal thể hiện register, login, tạo/lấy/cập nhật/xóa ghi chú và upload tệp
9. Bảng năm số đo Vercel có thời điểm đo và thời gian nghỉ
10. Nếu làm Azure: VM Overview/IP, Docker container đang chạy, kết quả curl, sau đó Resource Group đã xóa

Không chụp hoặc chia sẻ JWT, MongoDB URI, Supabase key, SSH private key hay nội dung `app.env`.
