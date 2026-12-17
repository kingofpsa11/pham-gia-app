import { parseNgayGiaoDich, parseNgayHachToan } from './dongTienDate.js';

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj || {}, key);
}

function valueFromBodyOrExisting(body, existing, key, normalize = (value) => value) {
  if (hasOwn(body, key)) return normalize(body[key]);
  return existing?.[key] ?? null;
}

function nullableText(value) {
  if (value == null) return null;
  const text = String(value).trim();
  return text || null;
}

function nullableId(value) {
  const n = Number(value);
  return n > 0 ? n : null;
}

function nullableMoney(value) {
  return value ?? null;
}

function moneyOrZero(value) {
  return Number(value) || 0;
}

function isDateOnly(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '').trim());
}

function timePart(raw) {
  const match = String(raw || '').trim().match(/^\d{4}-\d{2}-\d{2}[ T](\d{2}:\d{2}:\d{2})/);
  return match?.[1] || '';
}

function parseNgayGiaoDichForUpdate(value, existingValue) {
  if (!isDateOnly(value)) return parseNgayGiaoDich(value);
  const parsed = parseNgayGiaoDich(value);
  const existingTime = timePart(existingValue);
  return existingTime ? `${parsed.slice(0, 10)} ${existingTime}` : parsed;
}

function datePart(raw) {
  const match = String(raw || '').trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] || '';
}

function parseNgayHachToanForUpdate(body, existing) {
  if (hasOwn(body, 'ngay_hach_toan')) {
    return body.ngay_hach_toan ? parseNgayHachToan(body.ngay_hach_toan) : null;
  }
  if (!hasOwn(body, 'ngay_giao_dich')) return existing?.ngay_hach_toan ?? null;

  const existingGiaoDichDate = datePart(existing?.ngay_giao_dich);
  const existingHachToanDate = datePart(existing?.ngay_hach_toan);
  if (existingHachToanDate && existingHachToanDate !== existingGiaoDichDate) {
    return existingHachToanDate;
  }
  return parseNgayHachToan(body.ngay_giao_dich);
}

export function parseNgayHachToanFromBody(body) {
  return hasOwn(body, 'ngay_hach_toan') && body.ngay_hach_toan
    ? parseNgayHachToan(body.ngay_hach_toan)
    : parseNgayHachToan(body?.ngay_giao_dich);
}

export function buildDongTienUpdatePayload(body, existing) {
  return {
    ngay_giao_dich: hasOwn(body, 'ngay_giao_dich')
      ? parseNgayGiaoDichForUpdate(body.ngay_giao_dich, existing?.ngay_giao_dich)
      : existing?.ngay_giao_dich ?? null,
    ngay_hach_toan: parseNgayHachToanForUpdate(body, existing),
    loai_giao_dich: valueFromBodyOrExisting(body, existing, 'loai_giao_dich'),
    chieu_tien: valueFromBodyOrExisting(body, existing, 'chieu_tien', nullableText),
    tai_khoan_tien_id: valueFromBodyOrExisting(body, existing, 'tai_khoan_tien_id'),
    tai_khoan_nhan_id: valueFromBodyOrExisting(body, existing, 'tai_khoan_nhan_id', nullableId),
    so_tien: valueFromBodyOrExisting(body, existing, 'so_tien', moneyOrZero),
    doi_tuong_id: valueFromBodyOrExisting(body, existing, 'doi_tuong_id', nullableId),
    khach_hang_id: valueFromBodyOrExisting(body, existing, 'khach_hang_id', nullableId),
    nha_cung_cap_id: valueFromBodyOrExisting(body, existing, 'nha_cung_cap_id', nullableId),
    don_vi_san_xuat: valueFromBodyOrExisting(body, existing, 'don_vi_san_xuat', nullableText),
    hop_dong_id: valueFromBodyOrExisting(body, existing, 'hop_dong_id', nullableId),
    hop_dong_mua_id: valueFromBodyOrExisting(body, existing, 'hop_dong_mua_id', nullableId),
    hang_muc_thu_chi_id: valueFromBodyOrExisting(body, existing, 'hang_muc_thu_chi_id', nullableId),
    mo_ta_giao_dich: valueFromBodyOrExisting(body, existing, 'mo_ta_giao_dich', nullableText),
    so_tai_khoan_doi_ung: valueFromBodyOrExisting(body, existing, 'so_tai_khoan_doi_ung', nullableText),
    ten_tai_khoan_doi_ung: valueFromBodyOrExisting(body, existing, 'ten_tai_khoan_doi_ung', nullableText),
    so_du_sau_giao_dich: valueFromBodyOrExisting(body, existing, 'so_du_sau_giao_dich', nullableMoney),
    ma_giao_dich_ngan_hang: valueFromBodyOrExisting(body, existing, 'ma_giao_dich_ngan_hang', nullableText),
    ghi_chu: valueFromBodyOrExisting(body, existing, 'ghi_chu', nullableText),
    trang_thai: valueFromBodyOrExisting(body, existing, 'trang_thai') || 'hoan_thanh',
  };
}
