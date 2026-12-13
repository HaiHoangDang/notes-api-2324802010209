require('dotenv').config();

const app = require('./app');
const { connectDB } = require('./db');

const PORT = process.env.PORT || 3000;
const jwtSecret = process.env.JWT_SECRET;

if (!jwtSecret || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
  console.error('JWT_SECRET chưa được cấu hình hoặc ngắn hơn 32 byte.');
  console.error('Tạo bằng: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
  process.exit(1);
}

// Mở HTTP server trước. Nếu MongoDB đang lỗi, /health vẫn có thể trả 503.
app.listen(PORT, () => {
  console.log(`API đang chạy tại cổng ${PORT}`);

  // Kết nối nền với tối đa 5 lần thử và exponential backoff.
  connectDB(process.env.MONGODB_URI, 5).catch((error) => {
    console.error('MongoDB chưa sẵn sàng; API tiếp tục chạy ở trạng thái degraded:', error.message);
  });
});
