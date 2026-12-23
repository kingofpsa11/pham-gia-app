import pool from '../db.js';
import { calcTongThanhToanHopDong } from './baoGiaCalc.js';

export function padSoPhuLuc(n) {
  return String(n).padStart(2, '0');
}

export function loaiTuDelta(delta, isNew) {
  if (isNew) return 'moi';
  return Number(delta) < 0 ? 'giam' : 'tang';
}

export function dieu1TieuDe(items) {
  const deltas = (items || []).map((i) => Number(i.so_luong_thay_doi) || 0);
  const hasTang = deltas.some((d) => d > 0);
  const hasGiam = deltas.some((d) => d < 0);
  if (hasTang && hasGiam) {
    return 'ĐIỀU CHỈNH TĂNG/GIẢM NỘI DUNG CÔNG VIỆC VÀ GIÁ TRỊ HỢP ĐỒNG';
  }
  if (hasGiam && !hasTang) {
    return 'ĐIỀU CHỈNH GIẢM NỘI DUNG CÔNG VIỆC VÀ GIÁ TRỊ HỢP ĐỒNG';
  }
  return 'ĐIỀU CHỈNH TĂNG NỘI DUNG CÔNG VIỆC VÀ GIÁ TRỊ HỢP ĐỒNG';
}

export async function withTx(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

export async function q(conn, sql, params = []) {
  const [rows] = await conn.query(sql, params);
  return rows;
}

export async function qOne(conn, sql, params = []) {
  const rows = await q(conn, sql, params);
  return rows[0] ?? null;
}

export async function loadDaGiaoMap(connOrNull, hopDongId) {
  const sql = `
    SELECT pghct.hop_dong_chi_tiet_id AS id, SUM(pghct.so_luong_giao) AS da_giao
    FROM phieu_giao_hang_chi_tiet pghct
    JOIN phieu_giao_hang pgh ON pgh.id = pghct.phieu_giao_hang_id
    WHERE pgh.hop_dong_id = ?
      AND pghct.hop_dong_chi_tiet_id IS NOT NULL
    GROUP BY pghct.hop_dong_chi_tiet_id
  `;
  const rows = connOrNull
    ? await q(connOrNull, sql, [hopDongId])
    : (await pool.query(sql, [hopDongId]))[0];
  const map = {};
  for (const r of rows) map[String(r.id)] = Number(r.da_giao) || 0;
  return map;
}

export function normalizeChiTietInput(bodyLines, hdChiTiet) {
  const byId = new Map((hdChiTiet || []).map((r) => [String(r.id), r]));
  const out = [];
  for (const raw of bodyLines || []) {
    const hdctId = raw.hop_dong_chi_tiet_id ? Number(raw.hop_dong_chi_tiet_id) : null;
    const existing = hdctId ? byId.get(String(hdctId)) : null;
    const isNew = !existing;
    const delta = Number(raw.so_luong_thay_doi);
    if (!Number.isFinite(delta) || delta === 0) continue;

    const soLuongCu = existing ? Number(existing.so_luong) || 0 : 0;
    const soLuongMoi = soLuongCu + delta;
    const ten = String(raw.ten_san_pham || existing?.ten_san_pham || '').trim();
    if (!ten) throw new Error('Thiếu tên sản phẩm trên một dòng phụ lục');
    if (soLuongMoi < 0) {
      throw new Error(`Số lượng mới của "${ten}" không được âm`);
    }

    const vatTuIdRaw = isNew ? Number(raw.vat_tu_id) : Number(existing?.vat_tu_id);
    out.push({
      hop_dong_chi_tiet_id: existing ? Number(existing.id) : null,
      loai: loaiTuDelta(delta, isNew),
      ten_san_pham: ten,
      vat_tu_id: vatTuIdRaw > 0 ? vatTuIdRaw : null,
      ten_theo_vat_tu: isNew
        ? String(raw.ten_theo_vat_tu || ten).trim()
        : String(existing?.ten_theo_vat_tu || '').trim(),
      don_vi: String(raw.don_vi || existing?.don_vi || ''),
      so_luong_cu: soLuongCu,
      so_luong_thay_doi: delta,
      so_luong_moi: soLuongMoi,
      don_gia_von: Number(raw.don_gia_von ?? existing?.don_gia_von) || 0,
      gia_ban_thuc_te: Number(raw.gia_ban_thuc_te ?? existing?.gia_ban_thuc_te) || 0,
      thue_suat: Number(raw.thue_suat ?? existing?.thue_suat) || 10,
      chenh_lech_phan_tram: Number(raw.chenh_lech_phan_tram ?? existing?.chenh_lech_phan_tram) || 0,
      gia_hop_dong: Number(raw.gia_hop_dong ?? existing?.gia_hop_dong) || 0,
    });
  }
  if (out.length === 0) {
    throw new Error('Phụ lục phải có ít nhất một dòng tăng/giảm khối lượng');
  }
  return out;
}

export function calcGiaTriPhuLuc(lines) {
  return calcTongThanhToanHopDong(
    lines.map((l) => ({
      so_luong: l.so_luong_thay_doi,
      gia_hop_dong: l.gia_hop_dong,
      thue_suat: l.thue_suat,
    })),
    0,
    0,
  );
}

function httpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export async function laterAppendixUsingLine(conn, hopDongId, phuLucId, hopDongChiTietId) {
  if (!hopDongChiTietId) return null;
  return qOne(
    conn,
    `SELECT pl.id, pl.so_phu_luc
     FROM phu_luc_hop_dong_chi_tiet plct
     JOIN phu_luc_hop_dong pl ON pl.id = plct.phu_luc_id
     WHERE pl.hop_dong_id = ? AND pl.id > ? AND plct.hop_dong_chi_tiet_id = ?
     LIMIT 1`,
    [hopDongId, phuLucId, hopDongChiTietId],
  );
}

export async function assertContractQtyAllowed(ten, soLuongMoi, daGiao) {
  if (soLuongMoi < -1e-9) {
    throw httpError(`"${ten}": số lượng mới không được âm`);
  }
  if (soLuongMoi + 1e-9 < daGiao) {
    throw httpError(
      `Không thể giảm "${ten}": số lượng mới (${soLuongMoi}) nhỏ hơn đã giao (${daGiao}) trên phiếu giao hàng`,
    );
  }
}

/** Hoàn tác một dòng phụ lục trên hợp đồng. Không đụng phiếu giao hay tồn kho đã ghi. */
export async function reverseAppendixLine(conn, { hopDongId, phuLucId, line, daGiaoMap }) {
  const hdctId = Number(line.hop_dong_chi_tiet_id) || 0;
  const ten = String(line.ten_san_pham || '').trim() || 'dòng phụ lục';
  if (!hdctId) return;

  const hdct = await qOne(conn, 'SELECT * FROM hop_dong_chi_tiet WHERE id = ? AND hop_dong_id = ?', [
    hdctId,
    hopDongId,
  ]);
  if (!hdct) return;

  const daGiao = Number(daGiaoMap[String(hdctId)] || 0);
  const later = await laterAppendixUsingLine(conn, hopDongId, phuLucId, hdctId);

  if (line.loai === 'moi') {
    if (daGiao > 0) {
      throw httpError(
        `Không thể xóa "${ten}": đã có phiếu giao hàng (đã giao ${daGiao}). Hãy sửa hoặc xóa phiếu giao trước. Tồn kho đã ghi không bị xóa tự động.`,
      );
    }
    if (later) {
      throw httpError(
        `Không thể xóa "${ten}": phụ lục ${later.so_phu_luc} đã điều chỉnh dòng này. Hãy xóa hoặc sửa phụ lục sau trước.`,
      );
    }
    await q(conn, 'DELETE FROM hop_dong_chi_tiet_thanh_phan WHERE hop_dong_chi_tiet_id = ?', [hdctId]);
    await q(conn, 'DELETE FROM hop_dong_chi_tiet WHERE id = ? AND hop_dong_id = ?', [hdctId, hopDongId]);
    return;
  }

  const restored = (Number(hdct.so_luong) || 0) - (Number(line.so_luong_thay_doi) || 0);
  await assertContractQtyAllowed(ten, restored, daGiao);
  await q(conn, 'UPDATE hop_dong_chi_tiet SET so_luong = ? WHERE id = ? AND hop_dong_id = ?', [
    restored,
    hdctId,
    hopDongId,
  ]);
}

export async function applyAppendixLineDelta(conn, { hopDongId, line, oldDelta, newDelta, daGiaoMap }) {
  const hdctId = Number(line.hop_dong_chi_tiet_id) || 0;
  const ten = String(line.ten_san_pham || '').trim() || 'dòng phụ lục';
  if (!hdctId) throw httpError(`"${ten}": thiếu dòng hợp đồng`);
  const hdct = await qOne(conn, 'SELECT * FROM hop_dong_chi_tiet WHERE id = ? AND hop_dong_id = ?', [
    hdctId,
    hopDongId,
  ]);
  if (!hdct) throw httpError(`"${ten}": không tìm thấy dòng hợp đồng`);
  const daGiao = Number(daGiaoMap[String(hdctId)] || 0);
  const nextQty = (Number(hdct.so_luong) || 0) - (Number(oldDelta) || 0) + (Number(newDelta) || 0);
  await assertContractQtyAllowed(ten, nextQty, daGiao);
  if (line.loai === 'moi' && nextQty <= 1e-9 && daGiao > 0) {
    throw httpError(
      `Không thể xóa "${ten}": đã có phiếu giao hàng. Hãy sửa hoặc xóa phiếu giao trước. Tồn kho đã ghi không bị xóa tự động.`,
    );
  }
  await q(conn, 'UPDATE hop_dong_chi_tiet SET so_luong = ? WHERE id = ? AND hop_dong_id = ?', [
    nextQty,
    hdctId,
    hopDongId,
  ]);
  return nextQty;
}
