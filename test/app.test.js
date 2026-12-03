const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../src/app');

test('GET / trả về thông tin máy chủ', async () => {
  const res = await request(app).get('/');
  assert.equal(res.status, 200);
  assert.ok(res.body.message);
});

test('GET /notes không có token bị từ chối', async () => {
  const res = await request(app).get('/notes');
  assert.equal(res.status, 401);
});

test('Đăng nhập với email sai kiểu dữ liệu bị từ chối', async () => {
  const res = await request(app)
    .post('/auth/login')
    .send({ email: { $gt: '' }, password: 'Password123' });
  assert.equal(res.status, 401);
});

test('Phản hồi có header bảo mật của Helmet', async () => {
  const res = await request(app).get('/');
  assert.ok(res.headers['x-content-type-options']);
});
