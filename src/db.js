const mongoose = require('mongoose');

let connectionPromise;

const sleep = (milliseconds) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

async function connectDB(uri, retries = 5) {
  if (!uri) {
    throw new Error('Thiếu biến môi trường MONGODB_URI');
  }

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  // Dùng chung một promise để các request đồng thời không mở nhiều kết nối.
  if (connectionPromise) {
    return connectionPromise;
  }

  const maxAttempts = Math.max(1, Number.isInteger(retries) ? retries : 5);

  connectionPromise = (async () => {
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        await mongoose.connect(uri, {
          serverSelectionTimeoutMS: 5000,
          connectTimeoutMS: 5000,
          maxPoolSize: 5,
          minPoolSize: 0
        });

        console.log('Đã kết nối MongoDB Atlas');
        return mongoose.connection;
      } catch (error) {
        if (attempt === maxAttempts) {
          throw error;
        }

        const wait = 500 * 2 ** attempt;
        console.warn(
          `Kết nối MongoDB lần ${attempt}/${maxAttempts} thất bại (${error.message}); thử lại sau ${wait} ms`
        );
        await sleep(wait);
      }
    }

    throw new Error('Không thể kết nối MongoDB sau nhiều lần thử');
  })();

  try {
    return await connectionPromise;
  } finally {
    connectionPromise = undefined;
  }
}

module.exports = { connectDB };
