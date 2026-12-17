import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDongTienUpdatePayload,
  parseNgayHachToanFromBody,
} from './utils/dongTienPayload.js';

const existingImportedRow = {
  ngay_giao_dich: '2026-12-15 13:14:15',
  ngay_hach_toan: '2026-12-16',
  loai_giao_dich: 'thu',
  chieu_tien: null,
  tai_khoan_tien_id: 2,
  tai_khoan_nhan_id: null,
  so_tien: 1250000,
  doi_tuong_id: 42,
  khach_hang_id: 7,
  nha_cung_cap_id: null,
  don_vi_san_xuat: 'PG',
  hop_dong_id: 9,
  hop_dong_mua_id: null,
  hang_muc_thu_chi_id: 11,
  mo_ta_giao_dich: 'Thanh toán',
  so_tai_khoan_doi_ung: '0123456789',
  ten_tai_khoan_doi_ung: 'CTY ABC',
  so_du_sau_giao_dich: 987654321,
  ma_giao_dich_ngan_hang: 'BANK-REF-001',
  ghi_chu: 'imported',
  trang_thai: 'hoan_thanh',
};

test('cashflow update payload preserves omitted bank-import metadata', () => {
  const payload = buildDongTienUpdatePayload(
    {
      ngay_giao_dich: '2026-12-15',
      loai_giao_dich: 'thu',
      tai_khoan_tien_id: 2,
      so_tien: 2000000,
      ghi_chu: '',
    },
    existingImportedRow,
  );

  assert.equal(payload.ngay_giao_dich, '2026-12-15 13:14:15');
  assert.equal(payload.ngay_hach_toan, '2026-12-16');
  assert.equal(payload.so_du_sau_giao_dich, 987654321);
  assert.equal(payload.ma_giao_dich_ngan_hang, 'BANK-REF-001');
  assert.equal(payload.doi_tuong_id, 42);
  assert.equal(payload.so_tai_khoan_doi_ung, '0123456789');
  assert.equal(payload.ten_tai_khoan_doi_ung, 'CTY ABC');
  assert.equal(payload.ghi_chu, null);
});

test('cashflow update payload allows explicitly clearing imported metadata', () => {
  const payload = buildDongTienUpdatePayload(
    {
      so_du_sau_giao_dich: null,
      ma_giao_dich_ngan_hang: '',
      doi_tuong_id: '',
    },
    existingImportedRow,
  );

  assert.equal(payload.so_du_sau_giao_dich, null);
  assert.equal(payload.ma_giao_dich_ngan_hang, null);
  assert.equal(payload.doi_tuong_id, null);
});

test('cashflow update payload moves posting date with manual rows', () => {
  const payload = buildDongTienUpdatePayload(
    { ngay_giao_dich: '2026-12-20' },
    {
      ...existingImportedRow,
      ngay_giao_dich: '2026-12-15 09:10:11',
      ngay_hach_toan: '2026-12-15',
    },
  );

  assert.equal(payload.ngay_giao_dich, '2026-12-20 09:10:11');
  assert.equal(payload.ngay_hach_toan, '2026-12-20');
});

test('cashflow create/import payload honors explicit posting date', () => {
  assert.equal(
    parseNgayHachToanFromBody({
      ngay_giao_dich: '2026-12-15',
      ngay_hach_toan: '16/12/2026',
    }),
    '2026-12-16',
  );
  assert.equal(
    parseNgayHachToanFromBody({ ngay_giao_dich: '2026-12-15 13:14:15' }),
    '2026-12-15',
  );
});
