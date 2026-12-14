/** Chuẩn hóa MST để so sánh: bỏ khoảng trắng, dấu chấm, gạch ngang. */
export function normalizeMaSoThue(mst) {
  return String(mst || '').replace(/[\s.\-]/g, '').trim();
}

export async function findKhachHangTrungMst(queryOne, maSoThue, excludeId) {
  const normalized = normalizeMaSoThue(maSoThue);
  if (!normalized) return null;
  const normSql = `REPLACE(REPLACE(REPLACE(TRIM(ma_so_thue), ' ', ''), '-', ''), '.', '')`;
  if (excludeId) {
    return queryOne(
      `SELECT id, ten_cong_ty, ma_so_thue FROM khach_hang
       WHERE ${normSql} = ? AND id != ? LIMIT 1`,
      [normalized, excludeId],
    );
  }
  return queryOne(
    `SELECT id, ten_cong_ty, ma_so_thue FROM khach_hang
     WHERE ${normSql} = ? LIMIT 1`,
    [normalized],
  );
}

export function messageKhachHangTrungMst(maSoThue, tenCongTy) {
  const mst = String(maSoThue || '').trim();
  const ten = String(tenCongTy || '').trim();
  if (ten) {
    return `Mã số thuế "${mst}" đã tồn tại (khách hàng: ${ten}). Vui lòng kiểm tra lại.`;
  }
  return `Mã số thuế "${mst}" đã tồn tại. Vui lòng kiểm tra lại.`;
}
