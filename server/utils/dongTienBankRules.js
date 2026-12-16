/** Quy tắc bắt buộc mã GD ngân hàng + số dư cho tài khoản TP (cá nhân / công ty). */

function normalizeTkName(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * TP Cá nhân / TPBank cty — nhận diện theo tên (hoặc ngân hàng), loại ngân hàng.
 * @param {{ ten_tai_khoan?: string, ngan_hang?: string, loai_tai_khoan?: string } | null | undefined} tk
 */
export function isTpBankAccount(tk) {
  if (!tk) return false;
  if (String(tk.loai_tai_khoan || '') && String(tk.loai_tai_khoan) !== 'ngan_hang') {
    return false;
  }
  const ten = normalizeTkName(tk.ten_tai_khoan);
  const nh = normalizeTkName(tk.ngan_hang);
  // "TP Cá nhân", "TPBank cty", "TP Bank..."
  return (
    /(^|\s)tp(\s|$)/.test(ten)
    || ten.includes('tpbank')
    || ten.startsWith('tp')
    || nh.includes('tpbank')
    || nh.includes('tp bank')
    || /(^|\s)tp(\s|$)/.test(nh)
  );
}

/**
 * @returns {string|null} thông báo lỗi, hoặc null nếu OK / không áp dụng
 */
export function validateTpBankRequiredFields({
  taiKhoan,
  maGiaoDichNganHang,
  soDuSau,
}) {
  if (!isTpBankAccount(taiKhoan)) return null;
  const ma = String(maGiaoDichNganHang || '').trim();
  if (!ma) {
    return 'Tài khoản TP (cá nhân/công ty) bắt buộc có mã giao dịch ngân hàng';
  }
  if (soDuSau === null || soDuSau === undefined || soDuSau === '') {
    return 'Tài khoản TP (cá nhân/công ty) bắt buộc có số dư sau giao dịch';
  }
  if (!Number.isFinite(Number(soDuSau))) {
    return 'Số dư sau giao dịch không hợp lệ';
  }
  return null;
}
