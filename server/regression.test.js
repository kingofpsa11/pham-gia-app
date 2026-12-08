import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import app from './index.js';
import { buildDongTienUpdate } from './routes/dong-tien-moi.js';
import { buildPhieuGiaoHangUpdate } from './routes/phieu-giao-hang.js';
import { findReusableHopDongFolder } from './utils/hopDongDrive.js';
import { getJwtSecret } from './utils/jwtSecret.js';

async function withTestServer(run) {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

test('private API routes reject unauthenticated requests before hitting handlers', async () => {
  await withTestServer(async (baseUrl) => {
    const privateRoute = await fetch(`${baseUrl}/api/dashboard-stats`);
    assert.equal(privateRoute.status, 401);

    const adminRoute = await fetch(`${baseUrl}/api/tables`);
    assert.equal(adminRoute.status, 401);

    const publicLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(publicLogin.status, 400);

    const publicDriveCallback = await fetch(`${baseUrl}/api/google-drive/callback`, {
      redirect: 'manual',
    });
    assert.equal(publicDriveCallback.status, 302);
  });
});

test('delivery-note sparse edits preserve persisted identifiers and creator', () => {
  const existing = {
    so_phieu: 'GH-001',
    ngay_giao: '2026-12-01',
    khach_hang_id: 11,
    hop_dong_id: 22,
    noi_dung: 'old note',
    nguoi_tao: 'Nguyen Van A',
  };

  const update = buildPhieuGiaoHangUpdate(existing, {
    ngay_giao: '2026-12-02',
    hop_dong_id: 22,
    noi_dung: 'new note',
  });

  assert.equal(update.so_phieu, 'GH-001');
  assert.equal(update.nguoi_tao, 'Nguyen Van A');
  assert.equal(update.khach_hang_id, 11);
  assert.equal(update.hasChiTiet, false);
});

test('cashflow sparse edits preserve bank metadata, balance, and existing time', () => {
  const existing = {
    ngay_giao_dich: '2026-12-01 14:23:45',
    loai_giao_dich: 'chuyen_khoan_noi_bo',
    chieu_tien: 'thu',
    tai_khoan_tien_id: 1,
    tai_khoan_nhan_id: 2,
    so_tien: 1000000,
    doi_tuong_id: 7,
    khach_hang_id: 8,
    nha_cung_cap_id: null,
    hop_dong_id: 9,
    hop_dong_mua_id: null,
    hang_muc_thu_chi_id: 10,
    mo_ta_giao_dich: 'old desc',
    so_tai_khoan_doi_ung: '123',
    ten_tai_khoan_doi_ung: 'Counterparty',
    so_du_sau_giao_dich: 9000000,
    ma_giao_dich_ngan_hang: 'FT123456',
    ghi_chu: 'old note',
    trang_thai: 'hoan_thanh',
  };

  const update = buildDongTienUpdate(existing, {
    ngay_giao_dich: '2026-12-02',
    so_tien: 1500000,
    ghi_chu: 'new note',
  });

  assert.equal(update.ngay_giao_dich, '2026-12-02 14:23:45');
  assert.equal(update.chieu_tien, 'thu');
  assert.equal(update.doi_tuong_id, 7);
  assert.equal(update.so_du_sau_giao_dich, 9000000);
  assert.equal(update.ma_giao_dich_ngan_hang, 'FT123456');
  assert.equal(update.so_tien, 1500000);
  assert.equal(update.ghi_chu, 'new note');
});

test('contract Drive folders are reused only by exact name', () => {
  const folders = [
    { id: 'old-folder', name: '01 Old Customer - Old Project' },
    { id: 'target-folder', name: '02 New Customer - New Project' },
  ];

  assert.equal(
    findReusableHopDongFolder(folders, '01 New Customer - New Project'),
    null,
  );
  assert.equal(
    findReusableHopDongFolder(folders, '02 New Customer - New Project')?.id,
    'target-folder',
  );
});

test('production refuses the built-in JWT secret', () => {
  const previousEnv = process.env.NODE_ENV;
  const previousSecret = process.env.JWT_SECRET;

  try {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    assert.throws(() => getJwtSecret(), /JWT_SECRET must be set in production/);

    process.env.JWT_SECRET = 'configured-secret';
    assert.equal(getJwtSecret(), 'configured-secret');
  } finally {
    if (previousEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnv;

    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
