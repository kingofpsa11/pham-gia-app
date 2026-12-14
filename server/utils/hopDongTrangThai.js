import { query, queryOne } from '../db.js';
import { calcTongThanhToanHopDong } from './baoGiaCalc.js';

const EPS = 0.0001;
const TIEN_EPS = 1;

/** Mọi dòng có số lượng > 0 đều đã giao đủ. Không có dòng thì không còn hàng cần giao. */
export async function hopDongDaGiaoHet(hopDongId) {
  const lines = await query(
    `SELECT hdct.so_luong, COALESCE(SUM(pghct.so_luong_giao), 0) AS da_giao
     FROM hop_dong_chi_tiet hdct
     LEFT JOIN phieu_giao_hang_chi_tiet pghct ON pghct.hop_dong_chi_tiet_id = hdct.id
     WHERE hdct.hop_dong_id = ?
     GROUP BY hdct.id, hdct.so_luong`,
    [hopDongId],
  );
  if (!lines.length) return true;
  const tongSl = lines.reduce((sum, row) => sum + (Number(row.so_luong) || 0), 0);
  if (tongSl <= EPS) return true;
  return lines.every((row) => (Number(row.da_giao) || 0) + EPS >= (Number(row.so_luong) || 0));
}

/** Tiền thu gắn với hợp đồng đã đủ tổng thanh toán (giá HĐ + VAT + phí VC riêng). */
export async function hopDongDaThuDu(hopDongId) {
  const hd = await queryOne(
    'SELECT che_do_van_chuyen, phi_van_chuyen FROM hop_dong WHERE id = ?',
    [hopDongId],
  );
  if (!hd) return false;
  const lines = await query(
    'SELECT so_luong, gia_hop_dong, thue_suat FROM hop_dong_chi_tiet WHERE hop_dong_id = ?',
    [hopDongId],
  );
  const phaiThu = calcTongThanhToanHopDong(lines, hd.che_do_van_chuyen, hd.phi_van_chuyen);
  const row = await queryOne(
    `SELECT COALESCE(SUM(so_tien), 0) AS da_thu
     FROM dong_tien_moi
     WHERE hop_dong_id = ?
       AND (
         loai_giao_dich = 'thu'
         OR (loai_giao_dich = 'chuyen_khoan_noi_bo' AND chieu_tien = 'thu')
       )`,
    [hopDongId],
  );
  const daThu = Number(row?.da_thu) || 0;
  return daThu + TIEN_EPS >= phaiThu;
}

/**
 * Hoàn thành khi không có chi tiết, hoặc đã giao hết và khách đã chuyển đủ tiền.
 * Không đổi Thanh lý / Hủy. Còn thiếu thì Hoàn thành trở lại Hiệu lực.
 */
export async function syncHopDongTrangThaiGiaoHang(hopDongId) {
  const id = Number(hopDongId);
  if (!id) return null;
  const hd = await queryOne('SELECT id, trang_thai, giu_trang_thai FROM hop_dong WHERE id = ?', [id]);
  if (!hd) return null;
  if (Number(hd.giu_trang_thai) === 1) return hd.trang_thai;
  if (hd.trang_thai === 'Huy' || hd.trang_thai === 'Thanh ly') return hd.trang_thai;

  const soDong = await queryOne(
    'SELECT COUNT(*) AS n FROM hop_dong_chi_tiet WHERE hop_dong_id = ?',
    [id],
  );
  const khongCoChiTiet = Number(soDong?.n) === 0;
  const xong = khongCoChiTiet || ((await hopDongDaGiaoHet(id)) && (await hopDongDaThuDu(id)));

  if (xong && hd.trang_thai !== 'Hoan thanh') {
    await query("UPDATE hop_dong SET trang_thai = 'Hoan thanh' WHERE id = ?", [id]);
    return 'Hoan thanh';
  }
  if (!xong && hd.trang_thai === 'Hoan thanh') {
    await query("UPDATE hop_dong SET trang_thai = 'Hieu luc' WHERE id = ?", [id]);
    return 'Hieu luc';
  }
  return hd.trang_thai;
}

export async function syncAllHopDongTrangThaiGiaoHang() {
  const rows = await query(
    "SELECT id, trang_thai FROM hop_dong WHERE trang_thai IN ('Hieu luc', 'Hoan thanh')",
  );
  let changed = 0;
  for (const row of rows) {
    const next = await syncHopDongTrangThaiGiaoHang(row.id);
    if (next && next !== row.trang_thai) changed += 1;
  }
  if (changed > 0) {
    console.log(`Schema: cập nhật ${changed} hợp đồng theo giao hàng và thanh toán`);
  }
  return changed;
}
