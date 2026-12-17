import type { TaiKhoanTien } from '../types';

/** Quy tắc bắt buộc mã GD ngân hàng + số dư cho tài khoản TP (cá nhân / công ty). */

function normalizeTkName(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** TP Cá nhân / TPBank cty — nhận diện theo tên (hoặc ngân hàng), loại ngân hàng. */
export function isTpBankAccount(
  tk: Pick<TaiKhoanTien, 'ten_tai_khoan' | 'loai_tai_khoan'> & { ngan_hang?: string } | null | undefined,
): boolean {
  if (!tk) return false;
  if (tk.loai_tai_khoan && tk.loai_tai_khoan !== 'ngan_hang') return false;
  const ten = normalizeTkName(tk.ten_tai_khoan);
  const nh = normalizeTkName(tk.ngan_hang || '');
  return (
    /(^|\s)tp(\s|$)/.test(ten)
    || ten.includes('tpbank')
    || ten.startsWith('tp')
    || nh.includes('tpbank')
    || nh.includes('tp bank')
    || /(^|\s)tp(\s|$)/.test(nh)
  );
}

/** @returns thông báo lỗi, hoặc null nếu OK / không áp dụng */
export function validateTpBankRequiredFields(opts: {
  taiKhoan: Parameters<typeof isTpBankAccount>[0];
  maGiaoDichNganHang?: string | null;
  soDuSau?: number | string | null;
}): string | null {
  if (!isTpBankAccount(opts.taiKhoan)) return null;
  const ma = String(opts.maGiaoDichNganHang || '').trim();
  if (!ma) {
    return 'Tài khoản TP (cá nhân/công ty) bắt buộc có mã giao dịch ngân hàng';
  }
  if (opts.soDuSau === null || opts.soDuSau === undefined || opts.soDuSau === '') {
    return 'Tài khoản TP (cá nhân/công ty) bắt buộc có số dư sau giao dịch';
  }
  if (!Number.isFinite(Number(opts.soDuSau))) {
    return 'Số dư sau giao dịch không hợp lệ';
  }
  return null;
}
