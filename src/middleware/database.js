const { connectDB } = require('../db');

async function requireDatabase(req, res, next) {
  try {
    await connectDB(process.env.MONGODB_URI, process.env.VERCEL ? 1 : 5);
    return next();
  } catch (error) {
    console.error('MongoDB không khả dụng:', error.message);
    return res.status(503).json({
      status: 'degraded',
      db: 'down',
      error: 'Dịch vụ dữ liệu tạm thời không khả dụng'
    });
  }
}

module.exports = requireDatabase;
