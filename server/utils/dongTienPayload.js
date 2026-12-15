import { parseNgayGiaoDich, parseNgayHachToan } from './dongTienDate.js';

export function hasOwnField(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj || {}, key);
}

function fieldValue(patch, existing, key) {
  return hasOwnField(patch, key) ? patch[key] : existing?.[key];
}

function nullableText(value) {
  const text = String(value ?? '').trim();
  return text || null;
}

function nullableValue(value) {
  return value === '' || value === undefined ? null : value;
}

function nullableId(value) {
  return value ? value : null;
}

export function resolveDongTienDates(body) {
  const ngayGiaoDich = body?.ngay_giao_dich;
  const ngayHachToan = hasOwnField(body, 'ngay_hach_toan') && body.ngay_hach_toan
    ? body.ngay_hach_toan
    : ngayGiaoDich;

  return {
    ngayGD: parseNgayGiaoDich(ngayGiaoDich),
    ngayHT: parseNgayHachToan(ngayHachToan),
  };
}

export function buildDongTienUpdateValues(existing, patch) {
  const merged = {
    ngay_giao_dich: fieldValue(patch, existing, 'ngay_giao_dich'),
    ngay_hach_toan: fieldValue(patch, existing, 'ngay_hach_toan'),
    loai_giao_dich: fieldValue(patch, existing, 'loai_giao_dich'),
    chieu_tien: fieldValue(patch, existing, 'chieu_tien'),
    tai_khoan_tien_id: fieldValue(patch, existing, 'tai_khoan_tien_id'),
    tai_khoan_nhan_id: fieldValue(patch, existing, 'tai_khoan_nhan_id'),
    so_tien: fieldValue(patch, existing, 'so_tien'),
    doi_tuong_id: fieldValue(patch, existing, 'doi_tuong_id'),
    khach_hang_id: fieldValue(patch, existing, 'khach_hang_id'),
    nha_cung_cap_id: fieldValue(patch, existing, 'nha_cung_cap_id'),
    don_vi_san_xuat: fieldValue(patch, existing, 'don_vi_san_xuat'),
    hop_dong_id: fieldValue(patch, existing, 'hop_dong_id'),
    hop_dong_mua_id: fieldValue(patch, existing, 'hop_dong_mua_id'),
    hang_muc_thu_chi_id: fieldValue(patch, existing, 'hang_muc_thu_chi_id'),
    mo_ta_giao_dich: fieldValue(patch, existing, 'mo_ta_giao_dich'),
    so_tai_khoan_doi_ung: fieldValue(patch, existing, 'so_tai_khoan_doi_ung'),
    ten_tai_khoan_doi_ung: fieldValue(patch, existing, 'ten_tai_khoan_doi_ung'),
    so_du_sau_giao_dich: fieldValue(patch, existing, 'so_du_sau_giao_dich'),
    ma_giao_dich_ngan_hang: fieldValue(patch, existing, 'ma_giao_dich_ngan_hang'),
    ghi_chu: fieldValue(patch, existing, 'ghi_chu'),
    trang_thai: fieldValue(patch, existing, 'trang_thai'),
  };

  const dates = resolveDongTienDates(merged);

  return {
    ...dates,
    loai_giao_dich: merged.loai_giao_dich,
    chieu_tien: nullableId(merged.chieu_tien),
    tai_khoan_tien_id: merged.tai_khoan_tien_id,
    tai_khoan_nhan_id: nullableId(merged.tai_khoan_nhan_id),
    so_tien: Number(merged.so_tien) || 0,
    doi_tuong_id: nullableId(merged.doi_tuong_id),
    khach_hang_id: nullableId(merged.khach_hang_id),
    nha_cung_cap_id: Number(merged.nha_cung_cap_id) > 0 ? Number(merged.nha_cung_cap_id) : null,
    don_vi_san_xuat: nullableText(merged.don_vi_san_xuat),
    hop_dong_id: nullableId(merged.hop_dong_id),
    hop_dong_mua_id: nullableId(merged.hop_dong_mua_id),
    hang_muc_thu_chi_id: nullableId(merged.hang_muc_thu_chi_id),
    mo_ta_giao_dich: nullableText(merged.mo_ta_giao_dich),
    so_tai_khoan_doi_ung: nullableText(merged.so_tai_khoan_doi_ung),
    ten_tai_khoan_doi_ung: nullableText(merged.ten_tai_khoan_doi_ung),
    so_du_sau_giao_dich: nullableValue(merged.so_du_sau_giao_dich),
    ma_giao_dich_ngan_hang: nullableText(merged.ma_giao_dich_ngan_hang),
    ghi_chu: nullableText(merged.ghi_chu),
    trang_thai: merged.trang_thai || 'hoan_thanh',
  };
}
