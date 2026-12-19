import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeDongTienUpdate } from './routes/dong-tien-moi.js';
import { mergePhieuGiaoHangUpdate } from './routes/phieu-giao-hang.js';

test('cashflow update preserves omitted payment metadata and transfer direction', () => {
  const merged = mergeDongTienUpdate(
    {
      ngay_giao_dich: '2026-12-01 08:15:00',
      loai_giao_dich: 'chuyen_khoan_noi_bo',
      chieu_tien: 'thu',
      tai_khoan_tien_id: 3,
      tai_khoan_nhan_id: 4,
      so_tien: 1200000,
      doi_tuong_id: 9,
      khach_hang_id: 7,
      nha_cung_cap_id: null,
      don_vi_san_xuat: 'Xuong A',
      hop_dong_id: 11,
      hop_dong_mua_id: null,
      hang_muc_thu_chi_id: 5,
      mo_ta_giao_dich: 'old',
      so_tai_khoan_doi_ung: '123',
      ten_tai_khoan_doi_ung: 'Nguyen Van A',
      so_du_sau_giao_dich: 9900000,
      ma_giao_dich_ngan_hang: 'TPB-001',
      ghi_chu: 'old note',
      trang_thai: 'hoan_thanh',
    },
    { mo_ta_giao_dich: 'updated note' },
  );

  assert.equal(merged.chieu_tien, 'thu');
  assert.equal(merged.so_du_sau_giao_dich, 9900000);
  assert.equal(merged.ma_giao_dich_ngan_hang, 'TPB-001');
  assert.equal(merged.doi_tuong_id, 9);
  assert.equal(merged.hop_dong_id, 11);
  assert.equal(merged.mo_ta_giao_dich, 'updated note');
});

test('delivery-note update preserves creator and debt value when details are omitted', () => {
  const merged = mergePhieuGiaoHangUpdate(
    {
      so_phieu: 'PGH-001',
      ngay_giao: '2026-12-02',
      khach_hang_id: 7,
      hop_dong_id: 11,
      gia_tri_ghi_no: 5500000,
      noi_dung: 'old content',
      nguoi_tao: 'Tran Thi B',
    },
    { noi_dung: 'updated content' },
  );

  assert.equal(merged.so_phieu, 'PGH-001');
  assert.equal(merged.gia_tri_ghi_no, 5500000);
  assert.equal(merged.nguoi_tao, 'Tran Thi B');
  assert.equal(merged.noi_dung, 'updated content');
});
