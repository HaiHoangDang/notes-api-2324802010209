const express = require('express');
const os = require('os');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');
const mongoose = require('mongoose');
const { connectDB } = require('./db');
const { register, metricsMiddleware } = require('./metrics');
const notesRouter = require('./routes/notes');
const authRouter = require('./routes/auth');

mongoose.set('sanitizeFilter', true);

const app = express();

app.set('trust proxy', 1);
app.use(helmet());
app.use(metricsMiddleware);
app.use(express.json({ limit: '100kb' }));

let dbConnectionPromise;

mongoose.connection.on('disconnected', () => {
  dbConnectionPromise = undefined;
});

function ensureDatabaseConnection() {
  if (mongoose.connection.readyState === 1) {
    return Promise.resolve(mongoose.connection);
  }

  if (!dbConnectionPromise) {
    const retries = process.env.VERCEL ? 1 : 5;

    dbConnectionPromise = connectDB(process.env.MONGODB_URI, retries).catch((error) => {
      dbConnectionPromise = undefined;
      throw error;
    });
  }

  return dbConnectionPromise;
}

app.get('/', (req, res) => {
  res.json({
    message: 'Xin chào từ đám mây!',
    host: os.hostname(),
    platform: `${os.type()} ${os.release()}`,
    cpus: os.cpus().length,
    memoryGB: Number((os.totalmem() / 1024 ** 3).toFixed(1)),
    uptimeSec: Math.round(os.uptime()),
    time: new Date().toISOString()
  });
});

// Health check phụ thuộc MongoDB: 200 khi ping thành công, 503 khi DB không khả dụng.
app.get('/health', async (req, res) => {
  try {
    await ensureDatabaseConnection();
    await mongoose.connection.db.admin().ping();

    return res.status(200).json({
      status: 'ok',
      db: 'up',
      uptimeSec: Math.round(process.uptime()),
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'local'
    });
  } catch (error) {
    dbConnectionPromise = undefined;

    // Bỏ kết nối lỗi để request tiếp theo có thể thực hiện kết nối mới.
    try {
      await mongoose.disconnect();
    } catch {
      // Không làm mất phản hồi health check chỉ vì thao tác đóng kết nối lỗi.
    }

    console.error('Health check MongoDB thất bại:', error.message);

    return res.status(503).json({
      status: 'degraded',
      db: 'down',
      uptimeSec: Math.round(process.uptime()),
      version: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'local'
    });
  }
});

// Chỉ bật endpoint nội bộ trong môi trường lab Compose.
if (process.env.ENABLE_METRICS === 'true') {
  app.get('/metrics', async (req, res, next) => {
    try {
      res.set('Content-Type', register.contentType);
      return res.end(await register.metrics());
    } catch (error) {
      return next(error);
    }
  });
}

// API cần dữ liệu MongoDB trả 503 có cấu trúc thay vì làm dừng tiến trình.
app.use(['/auth', '/notes'], async (req, res, next) => {
  try {
    await ensureDatabaseConnection();
    return next();
  } catch (error) {
    console.error('MongoDB không khả dụng:', error.message);
    return res.status(503).json({
      status: 'degraded',
      db: 'down',
      error: 'Dịch vụ dữ liệu tạm thời không khả dụng'
    });
  }
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: 'Quá nhiều yêu cầu xác thực thất bại. Vui lòng thử lại sau 15 phút.' }
});

app.use('/auth', authLimiter, authRouter);
app.use('/notes', notesRouter);

// Express 5 tự chuyển lỗi từ route async đến middleware này.
app.use((err, req, res, next) => {
  console.error(err);

  if (err.code === 11000) {
    return res.status(409).json({ error: 'Tài khoản hoặc dữ liệu đã tồn tại' });
  }

  const databaseError = [
    'MongooseServerSelectionError',
    'MongoNetworkError',
    'MongoNetworkTimeoutError',
    'MongoTimeoutError',
    'MongoNotConnectedError'
  ].includes(err.name);

  if (databaseError) {
    return res.status(503).json({
      status: 'degraded',
      db: 'down',
      error: 'Dịch vụ dữ liệu tạm thời không khả dụng'
    });
  }

  const clientError = [
    'ValidationError',
    'CastError',
    'SyntaxError',
    'MulterError'
  ].includes(err.name)
    || err.code === 'LIMIT_FILE_SIZE'
    || err.status === 400;

  const status = clientError ? 400 : (err.status >= 400 && err.status < 500 ? err.status : 500);
  const message = status >= 500 && process.env.NODE_ENV === 'production'
    ? 'Lỗi máy chủ nội bộ'
    : err.message;

  return res.status(status).json({ error: message });
});

module.exports = app;
