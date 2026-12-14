import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { buildDongTienUpdate } from './routes/dong-tien-moi.js';
import { mergePhieuGiaoHangUpdate } from './routes/phieu-giao-hang.js';
import { DEFAULT_JWT_SECRET, getJwtSecret } from './utils/jwtSecret.js';

test('API routes are protected behind the global auth boundary', async () => {
  const source = await readFile(new URL('./index.js', import.meta.url), 'utf8');
  const authMount = source.indexOf("app.use('/api/auth', authRouter)");
  const driveMount = source.indexOf("app.use('/api', googleDriveRouter)");
  const boundary = source.indexOf("app.use('/api', requireAuth)");
  const dashboardMount = source.indexOf("app.use('/api', dashboardRouter)");

  assert.match(source, /app\.get\('\/api\/tables', requireAdmin,/);
  assert.ok(authMount >= 0 && authMount < boundary);
  assert.ok(driveMount >= 0 && driveMount < boundary);
  assert.ok(boundary >= 0 && boundary < dashboardMount);
});

test('production does not accept the default JWT secret', () => {
  const oldNodeEnv = process.env.NODE_ENV;
  const oldJwtSecret = process.env.JWT_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    assert.throws(() => getJwtSecret(), /JWT_SECRET must be set/);

    process.env.JWT_SECRET = DEFAULT_JWT_SECRET;
    assert.throws(() => getJwtSecret(), /JWT_SECRET must be set/);
  } finally {
    if (oldNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldNodeEnv;
    if (oldJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldJwtSecret;
  }
});

test('cashflow sparse updates preserve stored financial metadata', () => {
  const existing = {
    ngay_giao_dich: '2026-05-10 14:30:00',
    loai_giao_dich: 'thu',
    chieu_tien: 'vao',
    tai_khoan_tien_id: 3,
    tai_khoan_nhan_id: 4,
    so_tien: 1500000,
    doi_tuong_id: 22,
    khach_hang_id: 7,
    nha_cung_cap_id: null,
    hop_dong_id: 9,
    hop_dong_mua_id: null,
    hang_muc_thu_chi_id: 5,
    mo_ta_giao_dich: 'old memo',
    so_tai_khoan_doi_ung: '123',
    ten_tai_khoan_doi_ung: 'counterparty',
    so_du_sau_giao_dich: 9900000,
    ma_giao_dich_ngan_hang: 'BANK-001',
    ghi_chu: 'keep',
    trang_thai: 'hoan_thanh',
  };

  const merged = buildDongTienUpdate(
    { ngay_giao_dich: '2026-05-10', hang_muc_thu_chi_id: 8 },
    existing,
  );

  assert.equal(merged.ngay_giao_dich, '2026-05-10 14:30:00');
  assert.equal(merged.hang_muc_thu_chi_id, 8);
  assert.equal(merged.chieu_tien, 'vao');
  assert.equal(merged.doi_tuong_id, 22);
  assert.equal(merged.so_du_sau_giao_dich, 9900000);
  assert.equal(merged.ma_giao_dich_ngan_hang, 'BANK-001');
});

test('delivery-note sparse updates preserve stored fields and totals', async () => {
  const existing = {
    so_phieu: 'GH001',
    ngay_giao: '2026-05-01',
    khach_hang_id: 12,
    hop_dong_id: 34,
    gia_tri_ghi_no: 4500000,
    noi_dung: 'old content',
    nguoi_tao: 'Nguyen Van A',
  };

  const merged = await mergePhieuGiaoHangUpdate(existing, { ngay_giao: '2026-05-02' });

  assert.equal(merged.so_phieu, 'GH001');
  assert.equal(merged.ngay_giao, '2026-05-02');
  assert.equal(merged.khach_hang_id, 12);
  assert.equal(merged.hop_dong_id, 34);
  assert.equal(merged.gia_tri_ghi_no, 4500000);
  assert.equal(merged.nguoi_tao, 'Nguyen Van A');
});
