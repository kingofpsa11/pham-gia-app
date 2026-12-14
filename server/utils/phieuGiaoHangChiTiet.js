import { query } from '../db.js';

export const CHI_TIET_SELECT = `
  SELECT pghct.*,
         hdct.ten_san_pham,
         hdct.gia_hop_dong, hdct.gia_ban_thuc_te,
         hdct.thue_suat, hdct.so_luong AS so_luong_hop_dong,
         hdct.vat_tu_id, vt.ma_vat_tu,
         COALESCE(NULLIF(TRIM(hdct.ten_theo_vat_tu), ''), vt.ten_vat_tu, vt.ten_theo_hop_dong_mua) AS ten_theo_vat_tu
  FROM phieu_giao_hang_chi_tiet pghct
  LEFT JOIN hop_dong_chi_tiet hdct ON hdct.id = pghct.hop_dong_chi_tiet_id
  LEFT JOIN vat_tu vt ON vt.id = hdct.vat_tu_id
`;

export async function loadHopDongChiTietOrdered(hopDongId) {
  if (!hopDongId) return [];
  return query(
    `SELECT hdct.id, hdct.ten_san_pham, hdct.ten_theo_vat_tu, hdct.gia_hop_dong, hdct.gia_ban_thuc_te,
            hdct.thue_suat, hdct.so_luong, hdct.don_vi, hdct.vat_tu_id, vt.ma_vat_tu,
            COALESCE(NULLIF(TRIM(hdct.ten_theo_vat_tu), ''), vt.ten_vat_tu, vt.ten_theo_hop_dong_mua) AS ten_theo_vat_tu_hien_thi
     FROM hop_dong_chi_tiet hdct
     LEFT JOIN vat_tu vt ON vt.id = hdct.vat_tu_id
     WHERE hdct.hop_dong_id = ? ORDER BY hdct.id`,
    [hopDongId],
  );
}

function normName(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Ghép dòng PGH với dòng HĐ.
 * Không fallback theo index (dễ lệch SP khi HĐ bị lưu lại / đổi ID).
 * Orphan: thử khớp theo tên, rồi theo SL HĐ == SL giao (duy nhất, chưa dùng).
 */
export function enrichPhieuChiTietRows(rows, hopDongChiTiet) {
  const list = hopDongChiTiet || [];
  const used = new Set();

  const resolved = (rows || []).map((row) => {
    const byId = row.hop_dong_chi_tiet_id
      ? list.find((h) => String(h.id) === String(row.hop_dong_chi_tiet_id))
      : null;
    if (byId) {
      used.add(String(byId.id));
      return { row, hd: byId, remapped: false };
    }
    return { row, hd: null, remapped: false };
  });

  for (const item of resolved) {
    if (item.hd) continue;
    const available = list.filter((h) => !used.has(String(h.id)));
    const name = normName(item.row.ten_san_pham);
    if (name) {
      const byName = available.filter((h) => normName(h.ten_san_pham) === name);
      if (byName.length === 1) {
        item.hd = byName[0];
        item.remapped = true;
        used.add(String(byName[0].id));
        continue;
      }
    }
    const qty = Number(item.row.so_luong_giao) || 0;
    if (qty > 0) {
      const byQty = available.filter((h) => Number(h.so_luong) === qty);
      if (byQty.length === 1) {
        item.hd = byQty[0];
        item.remapped = true;
        used.add(String(byQty[0].id));
      }
    }
  }

  // Ambiguous orphans: pick HD line whose id sits between already-matched neighbors
  for (let i = 0; i < resolved.length; i++) {
    const item = resolved[i];
    if (item.hd) continue;
    const qty = Number(item.row.so_luong_giao) || 0;
    if (qty <= 0) continue;
    const available = list.filter((h) => !used.has(String(h.id)) && Number(h.so_luong) === qty);
    if (available.length === 0) continue;

    let prevId = null;
    let nextId = null;
    for (let j = i - 1; j >= 0; j--) {
      if (resolved[j].hd) { prevId = Number(resolved[j].hd.id); break; }
    }
    for (let j = i + 1; j < resolved.length; j++) {
      if (resolved[j].hd) { nextId = Number(resolved[j].hd.id); break; }
    }
    const between = available.filter((h) => {
      const id = Number(h.id);
      if (prevId != null && id <= prevId) return false;
      if (nextId != null && id >= nextId) return false;
      return true;
    });
    const pick = between.length === 1 ? between[0] : (available.length === 1 ? available[0] : null);
    if (pick) {
      item.hd = pick;
      item.remapped = true;
      used.add(String(pick.id));
    }
  }

  return resolved.map(({ row, hd, remapped }) => {
    if (!hd) {
      return {
        ...row,
        /** Tên theo hợp đồng */
        ten_san_pham: row.ten_san_pham || '',
        /** Tên sản phẩm lưu CSDL / danh mục VT */
        ten_theo_vat_tu: row.ten_theo_vat_tu || '',
        thue_suat: row.thue_suat ?? 10,
        _orphan: true,
      };
    }

    const hasName = String(row.ten_san_pham || '').trim();
    const hasPrice = row.gia_hop_dong != null && Number(row.gia_hop_dong) > 0;
    const giaChuaVat = hasPrice ? row.gia_hop_dong : hd.gia_hop_dong;
    const tenCsdl =
      hd.ten_theo_vat_tu_hien_thi ||
      hd.ten_theo_vat_tu ||
      row.ten_theo_vat_tu ||
      '';

    return {
      ...row,
      hop_dong_chi_tiet_id: remapped ? hd.id : row.hop_dong_chi_tiet_id,
      // Luôn ưu tiên tên trên HĐ (dùng cho BBBG / cột «theo hợp đồng»)
      ten_san_pham: hasName ? row.ten_san_pham : hd.ten_san_pham,
      ten_theo_vat_tu: tenCsdl,
      vat_tu_id: row.vat_tu_id ?? hd.vat_tu_id ?? null,
      ma_vat_tu: row.ma_vat_tu || hd.ma_vat_tu || '',
      gia_hop_dong: giaChuaVat,
      gia_ban_thuc_te: row.gia_ban_thuc_te ?? hd.gia_ban_thuc_te,
      thue_suat: row.thue_suat ?? hd.thue_suat ?? 10,
      so_luong_hop_dong: hd.so_luong,
      don_vi: row.don_vi || hd.don_vi,
      _remapped: remapped || undefined,
    };
  });
}

/** Persist remapped FKs after enrich (fixes orphaned refs from HĐ delete+reinsert). */
export async function persistRemappedPhieuChiTiet(enrichedRows) {
  for (const row of enrichedRows || []) {
    if (!row._remapped || !row.id || !row.hop_dong_chi_tiet_id) continue;
    await query(
      'UPDATE phieu_giao_hang_chi_tiet SET hop_dong_chi_tiet_id = ? WHERE id = ?',
      [row.hop_dong_chi_tiet_id, row.id],
    );
  }
}

/** Đơn giá chưa VAT dùng cho PGH (ưu tiên giá hợp đồng). */
export function donGiaChuaVat(ct) {
  return Number(ct.gia_hop_dong) || Number(ct.gia_ban_thuc_te) || 0;
}

export function calcTotalsFromPhieuChiTiet(rows) {
  let tongTruocVAT = 0;
  let vat8 = 0;
  let vat10 = 0;
  for (const ct of rows || []) {
    const sl = Number(ct.so_luong_giao) || 0;
    const gia = donGiaChuaVat(ct);
    const tien = sl * gia;
    const thue = Number(ct.thue_suat) || 10;
    tongTruocVAT += tien;
    if (thue === 8) vat8 += tien * 0.08;
    else if (thue === 10) vat10 += tien * 0.1;
  }
  return {
    tongTruocVAT,
    vat8,
    vat10,
    tongSauThue: tongTruocVAT + vat8 + vat10,
  };
}

export async function calcGiaTriGhiNoFromChiTiet(chiTiet, hopDongId = null) {
  const hdRows = hopDongId ? await loadHopDongChiTietOrdered(hopDongId) : [];
  const enriched = enrichPhieuChiTietRows(chiTiet, hdRows);
  return calcTotalsFromPhieuChiTiet(enriched).tongSauThue;
}
