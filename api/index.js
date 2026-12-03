const app = require('../src/app');
const { connectDB } = require('../src/db');

let ready;

async function ensureDatabase() {
  if (!ready) {
    ready = connectDB(process.env.MONGODB_URI).catch((error) => {
      ready = undefined;
      throw error;
    });
  }
  return ready;
}

module.exports = async (req, res) => {
  try {
    await ensureDatabase();
    return app(req, res);
  } catch (error) {
    console.error('Vercel function could not connect to MongoDB:', error.message);
    return res.status(503).json({ error: 'Dịch vụ dữ liệu tạm thời không khả dụng' });
  }
};
