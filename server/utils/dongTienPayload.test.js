import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDongTienUpdateValues,
  resolveDongTienDates,
} from './dongTienPayload.js';

test('resolveDongTienDates stores an explicit posting date from bank imports', () => {
  const dates = resolveDongTienDates({
    ngay_giao_dich: '01/12/2026 08:15:30',
    ngay_hach_toan: '02/12/2026',
  });

  assert.equal(dates.ngayGD, '2026-12-01 08:15:30');
  assert.equal(dates.ngayHT, '2026-12-02');
});

test('buildDongTienUpdateValues preserves omitted bank reconciliation fields', () => {
  const existing = {
    ngay_giao_dich: '2026-12-01 08:15:30',
    ngay_hach_toan: '2026-12-02',
    loai_giao_dich: 'thu',
    chieu_tien: null,
    tai_khoan_tien_id: 3,
    tai_khoan_nhan_id: null,
    so_tien: '1250000.00',
    doi_tuong_id: 44,
    khach_hang_id: 12,
    nha_cung_cap_id: null,
    don_vi_san_xuat: 'Xuong A',
    hop_dong_id: 9,
    hop_dong_mua_id: null,
    hang_muc_thu_chi_id: null,
    mo_ta_giao_dich: 'UNC thanh toan',
    so_tai_khoan_doi_ung: '0123456789',
    ten_tai_khoan_doi_ung: 'CTY DOI UNG',
    so_du_sau_giao_dich: '987654321.00',
    ma_giao_dich_ngan_hang: 'FT2633667890',
    ghi_chu: 'old note',
    trang_thai: 'cho_doi_soat',
  };

  const values = buildDongTienUpdateValues(existing, {
    hang_muc_thu_chi_id: 7,
    ghi_chu: '',
  });

  assert.equal(values.ngayHT, '2026-12-02');
  assert.equal(values.so_du_sau_giao_dich, '987654321.00');
  assert.equal(values.ma_giao_dich_ngan_hang, 'FT2633667890');
  assert.equal(values.doi_tuong_id, 44);
  assert.equal(values.hang_muc_thu_chi_id, 7);
  assert.equal(values.ghi_chu, null);
});

test('buildDongTienUpdateValues allows explicit clearing of bank transaction code', () => {
  const values = buildDongTienUpdateValues(
    {
      ngay_giao_dich: '2026-12-01 00:00:00',
      ngay_hach_toan: '2026-12-01',
      loai_giao_dich: 'chi',
      tai_khoan_tien_id: 1,
      so_tien: 10,
      ma_giao_dich_ngan_hang: 'OLD-CODE',
      trang_thai: 'hoan_thanh',
    },
    { ma_giao_dich_ngan_hang: null },
  );

  assert.equal(values.ma_giao_dich_ngan_hang, null);
});
