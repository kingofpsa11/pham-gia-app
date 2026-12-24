import { query, queryOne } from '../db.js';
import { applyTonKhoMovement, revertTonKhoByRef } from './tonKho.js';

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function nearlyEqual(a, b) {
  return Math.abs(num(a) - num(b)) < 1e-6;
}

function text(v) {
  return String(v || '').trim();
}

function httpError(message, status = 409) {
  return Object.assign(new Error(message), { status });
}

export async function loadLinkedChungTu(hdmId) {
  const id = Number(hdmId);
  const phieuNhap = await query(
    `SELECT DISTINCT pnh.id, pnh.so_phieu, pnh.ngay_nhap, pnh.ghi_chu
     FROM phieu_nhap_hang pnh
     LEFT JOIN phieu_nhap_hang_chi_tiet pnhct ON pnhct.phieu_nhap_hang_id = pnh.id
     LEFT JOIN hop_dong_mua_chi_tiet hdmct ON hdmct.id = pnhct.hop_dong_mua_chi_tiet_id
     WHERE pnh.hop_dong_mua_id = ?
        OR hdmct.hop_dong_mua_id = ?
     ORDER BY pnh.id`,
    [id, id],
  );
  const hoaDon = await query(
    `SELECT DISTINCT hdn.id, hdn.so_hoa_don, hdn.ngay_nhap, hdn.tong_tien, hdn.ghi_chu
     FROM hoa_don_nhap hdn
     LEFT JOIN hoa_don_nhap_chi_tiet ct ON ct.hoa_don_nhap_id = hdn.id
     LEFT JOIN hop_dong_mua_chi_tiet hdmct ON hdmct.id = ct.hop_dong_mua_chi_tiet_id
     WHERE hdn.hop_dong_mua_id = ?
        OR hdmct.hop_dong_mua_id = ?
     ORDER BY hdn.id`,
    [id, id],
  );
  return {
    phieu_nhap: phieuNhap || [],
    hoa_don_nhap: hoaDon || [],
  };
}

async function loadOldContractLines(hdmId) {
  return query(
    `SELECT ct.id, ct.vat_tu_id, ct.ten_san_pham, ct.ten_tren_hoa_don, ct.don_vi, ct.so_luong, ct.don_gia, ct.thue_suat,
            vt.ten_vat_tu, vt.don_vi_tinh
     FROM hop_dong_mua_chi_tiet ct
     LEFT JOIN vat_tu vt ON vt.id = ct.vat_tu_id
     WHERE ct.hop_dong_mua_id = ?
     ORDER BY ct.id`,
    [hdmId],
  );
}

/**
 * Ghép dòng chứng từ với dòng HĐ còn giữ lại.
 * Ưu tiên hop_dong_mua_chi_tiet_id. Nếu thiếu FK thì chỉ khớp khi mã vật tư cũ là duy nhất.
 */
function matchDocLine(docLine, oldLines, keepIds, usedOldIds) {
  const fk = Number(docLine.hop_dong_mua_chi_tiet_id) || 0;
  if (fk > 0) {
    const old = oldLines.find((l) => Number(l.id) === fk);
    if (!old) {
      return { ok: false, reason: `Dòng chứng từ đang gắn dòng HĐ #${fk} không thuộc hợp đồng này.` };
    }
    if (!keepIds.has(fk)) {
      return {
        ok: false,
        reason: `Dòng hợp đồng «${old.ten_san_pham || fk}» đang có trên phiếu/hóa đơn nên không thể xóa khi cập nhật chứng từ.`,
      };
    }
    return { ok: true, oldLine: old, hopDongChiTietId: fk };
  }

  const vt = Number(docLine.vat_tu_id) || 0;
  if (!(vt > 0)) {
    return { ok: false, reason: 'Có dòng chứng từ thiếu mã vật tư và không gắn dòng hợp đồng.' };
  }
  const candidates = oldLines.filter(
    (l) => keepIds.has(Number(l.id)) && Number(l.vat_tu_id) === vt && !usedOldIds.has(Number(l.id)),
  );
  if (candidates.length === 1) {
    return { ok: true, oldLine: candidates[0], hopDongChiTietId: Number(candidates[0].id) };
  }
  if (candidates.length > 1) {
    return {
      ok: false,
      reason: 'Có nhiều dòng hợp đồng cùng mã vật tư và chứng từ không gắn đúng dòng, nên không đoán để cập nhật.',
    };
  }
  // Hợp đồng đã đổi mã từ lần lưu trước, phiếu còn mã cũ và mất liên kết dòng.
  // Chỉ ghép khi hợp đồng còn đúng một dòng, để không đoán nhầm giữa nhiều dòng.
  const unused = oldLines.filter((l) => keepIds.has(Number(l.id)) && !usedOldIds.has(Number(l.id)));
  if (unused.length === 1) {
    return { ok: true, oldLine: unused[0], hopDongChiTietId: Number(unused[0].id) };
  }
  return {
    ok: false,
    reason: 'Có dòng phiếu/hóa đơn không gắn được với dòng hợp đồng (thiếu liên kết và mã vật tư không khớp duy nhất).',
  };
}

function intendedKeepIds(chiTietPayload, oldLines) {
  const oldIds = new Set((oldLines || []).map((l) => Number(l.id)));
  const keep = new Set();
  for (const ct of chiTietPayload || []) {
    const id = Number(ct.id) || 0;
    if (id > 0 && oldIds.has(id)) keep.add(id);
  }
  return keep;
}

function payloadLineById(chiTietPayload) {
  const map = new Map();
  for (const ct of chiTietPayload || []) {
    const id = Number(ct.id) || 0;
    if (id > 0) map.set(id, ct);
  }
  return map;
}

async function loadPhieuLines(pnhId) {
  return query(
    `SELECT id, vat_tu_id, hop_dong_mua_chi_tiet_id, so_luong, don_gia, ghi_chu
     FROM phieu_nhap_hang_chi_tiet
     WHERE phieu_nhap_hang_id = ?
     ORDER BY id`,
    [pnhId],
  );
}

async function loadHoaDonLines(hdnId) {
  return query(
    `SELECT id, vat_tu_id, hop_dong_mua_chi_tiet_id, ten_tren_hoa_don, don_vi, so_luong, don_gia, thue_suat, thanh_tien
     FROM hoa_don_nhap_chi_tiet
     WHERE hoa_don_nhap_id = ?
     ORDER BY id`,
    [hdnId],
  );
}

/** Sổ tồn của phiếu còn mã hoặc số lượng khác dòng phiếu hiện tại. */
async function phieuStockLechDongPhieu(pnhId, lines) {
  const ledger = await query(
    `SELECT vat_tu_id, so_luong, ref_chi_tiet_id
     FROM ton_kho_phat_sinh
     WHERE ref_type = 'phieu_nhap_hang' AND ref_id = ? AND loai = 'nhap'
     ORDER BY id`,
    [pnhId],
  );
  const sumByVt = (rows, vtKey, qtyKey) => {
    const bag = new Map();
    for (const row of rows || []) {
      const vt = Number(row[vtKey]) || 0;
      const qty = num(row[qtyKey]);
      if (!(vt > 0) || !(qty > 0)) continue;
      bag.set(vt, (bag.get(vt) || 0) + qty);
    }
    return bag;
  };
  const expected = sumByVt(lines, 'vat_tu_id', 'so_luong');
  const actual = sumByVt(ledger, 'vat_tu_id', 'so_luong');
  if (expected.size !== actual.size) return true;
  for (const [vt, qty] of expected) {
    if (!nearlyEqual(qty, actual.get(vt) || 0)) return true;
  }
  return false;
}

/**
 * Kiểm tra trước khi lưu: mọi dòng phiếu nhập / hóa đơn nhập phải ghép được 1-1 với dòng HĐ còn lại.
 */
export async function linkedContractPriceOrQtyChanged(hdmId, chiTietPayload) {
  const oldLines = await loadOldContractLines(hdmId);
  const oldById = new Map((oldLines || []).map((l) => [Number(l.id), l]));
  for (const ct of chiTietPayload || []) {
    const id = Number(ct.id) || 0;
    const old = oldById.get(id);
    if (!old) continue;
    if (!nearlyEqual(ct.so_luong, old.so_luong) || !nearlyEqual(ct.don_gia, old.don_gia)) {
      return true;
    }
  }
  return false;
}

/**
 * Dòng vật tư cũ có số lượng sau khi sửa lớn hơn số lượng trên hóa đơn nhập liên kết.
 * Chỉ so dòng cũ. Dòng mới không làm hóa đơn bị xóa hay phải chọn.
 */
export async function linkedOldLineQtyOverInvoice(hdmId, chiTietPayload) {
  const linked = await loadLinkedChungTu(hdmId);
  const items = [];
  if (!linked.hoa_don_nhap.length) return { over: false, items };

  const oldLines = await loadOldContractLines(hdmId);
  const keepIds = intendedKeepIds(chiTietPayload, oldLines);
  const payloadById = payloadLineById(chiTietPayload);

  for (const hdn of linked.hoa_don_nhap) {
    const lines = await loadHoaDonLines(hdn.id);
    const used = new Set();
    for (const line of lines || []) {
      const matched = matchDocLine(line, oldLines, keepIds, used);
      if (!matched.ok) continue;
      used.add(matched.hopDongChiTietId);
      const next = payloadById.get(matched.hopDongChiTietId);
      if (!next) continue;
      const nextQty = num(next.so_luong);
      const invoiceQty = num(line.so_luong);
      if (nextQty - invoiceQty > 1e-6) {
        items.push({
          hop_dong_mua_chi_tiet_id: matched.hopDongChiTietId,
          ten_san_pham: text(next.ten_san_pham) || text(matched.oldLine.ten_san_pham),
          so_luong_moi: nextQty,
          so_luong_hoa_don: invoiceQty,
          so_hoa_don: hdn.so_hoa_don || `#${hdn.id}`,
        });
      }
    }
  }

  return { over: items.length > 0, items };
}

export async function deleteLinkedHoaDonNhap(hoaDonList) {
  const deleted = [];
  for (const hdn of hoaDonList || []) {
    const id = Number(hdn.id);
    if (!(id > 0)) continue;
    await query(`UPDATE phieu_nhap_hang SET hoa_don_nhap_id = NULL WHERE hoa_don_nhap_id = ?`, [id]);
    await query(`DELETE FROM hoa_don_nhap_chi_tiet WHERE hoa_don_nhap_id = ?`, [id]);
    await query(`DELETE FROM hoa_don_nhap WHERE id = ?`, [id]);
    deleted.push(hdn.so_hoa_don || `#${id}`);
  }
  return deleted;
}

export async function assertCanSyncLinkedChungTu(hdmId, chiTietPayload, options = {}) {
  const linked = await loadLinkedChungTu(hdmId);
  const oldLines = await loadOldContractLines(hdmId);
  if (!linked.phieu_nhap.length && !linked.hoa_don_nhap.length) {
    return { linked, oldLines };
  }

  const keepIds = intendedKeepIds(chiTietPayload, oldLines);
  const payloadById = payloadLineById(chiTietPayload);
  const problems = [];

  for (const pnh of linked.phieu_nhap) {
    const lines = await loadPhieuLines(pnh.id);
    const used = new Set();
    for (const line of lines || []) {
      const matched = matchDocLine(line, oldLines, keepIds, used);
      if (!matched.ok) {
        problems.push(`Phiếu ${pnh.so_phieu || '#' + pnh.id}: ${matched.reason}`);
        continue;
      }
      used.add(matched.hopDongChiTietId);
      const next = payloadById.get(matched.hopDongChiTietId);
      const nextVt = Number(next?.vat_tu_id) || 0;
      if (!(nextVt > 0)) {
        problems.push(
          `Phiếu ${pnh.so_phieu || '#' + pnh.id}: dòng hợp đồng sau khi sửa chưa có mã sản phẩm nên không cập nhật được phiếu nhập.`,
        );
      }
      const nextQty = num(next?.so_luong);
      const oldQty = num(matched.oldLine.so_luong);
      const pnhQty = num(line.so_luong);
      const nextPnhQty = nearlyEqual(pnhQty, oldQty) ? nextQty : pnhQty;
      if (nextPnhQty - nextQty > 1e-6) {
        problems.push(
          `Phiếu ${pnh.so_phieu || '#' + pnh.id}: số lượng nhập ${nextPnhQty} sẽ vượt số lượng hợp đồng mới ${nextQty}.`,
        );
      }
    }
  }

  if (!options.skipInvoiceChecks) {
    for (const hdn of linked.hoa_don_nhap) {
      const lines = await loadHoaDonLines(hdn.id);
      const used = new Set();
      for (const line of lines || []) {
        const matched = matchDocLine(line, oldLines, keepIds, used);
        if (!matched.ok) {
          problems.push(`Hóa đơn ${hdn.so_hoa_don || '#' + hdn.id}: ${matched.reason}`);
          continue;
        }
        used.add(matched.hopDongChiTietId);
        const next = payloadById.get(matched.hopDongChiTietId);
        const nextVt = Number(next?.vat_tu_id) || 0;
        if (!(nextVt > 0)) {
          problems.push(
            `Hóa đơn ${hdn.so_hoa_don || '#' + hdn.id}: dòng hợp đồng sau khi sửa chưa có mã sản phẩm nên không cập nhật được hóa đơn nhập.`,
          );
        }
      }
    }
  }

  if (linked.phieu_nhap.length) {
    const oldIds = new Set((oldLines || []).map((l) => Number(l.id)));
    for (const ct of chiTietPayload || []) {
      const id = Number(ct.id) || 0;
      if (id > 0 && oldIds.has(id)) continue;
      const ten = text(ct.ten_san_pham) || text(ct.ten_vat_tu) || text(ct.ten_theo_vat_tu) || 'dòng mới';
      if (!(Number(ct.vat_tu_id) > 0)) {
        problems.push(`Dòng mới «${ten}» chưa có mã sản phẩm nên không thêm được vào phiếu nhập.`);
      }
      if (!(num(ct.so_luong) > 0)) {
        problems.push(`Dòng mới «${ten}» phải có số lượng lớn hơn 0 để thêm vào phiếu nhập.`);
      }
    }
  }

  if (problems.length) {
    throw httpError(
      `Không cập nhật được phiếu nhập / hóa đơn nhập cho khớp hợp đồng. ${problems[0]} Hãy sửa liên kết chứng từ trước rồi lưu lại.`,
    );
  }

  return { linked, oldLines };
}

/** Dòng hợp đồng vừa thêm, chưa có trong bản trước khi lưu. */
export function addedContractLines(oldLines, newLines) {
  const oldIds = new Set((oldLines || []).map((l) => Number(l.id)));
  return (newLines || []).filter((l) => !oldIds.has(Number(l.id)));
}

/**
 * Hợp đồng có nhiều phiếu thì chỉ thêm dòng mới vào phiếu mới nhất,
 * để không nhân số lượng nhập và tồn kho.
 */
export function receiptsForAddedLines(phieuNhap) {
  const list = [...(phieuNhap || [])];
  if (list.length <= 1) return list;
  list.sort((a, b) => Number(a.id) - Number(b.id));
  return [list[list.length - 1]];
}

function nextNameFromContract(oldLine, nextLine) {
  return (
    text(nextLine.ten_san_pham) ||
    text(nextLine.ten_vat_tu) ||
    text(nextLine.ten_theo_vat_tu) ||
    text(oldLine.ten_san_pham)
  );
}

function shouldSyncInvoiceName(hdnLine, oldLine) {
  const current = text(hdnLine.ten_tren_hoa_don);
  if (!current) return true;
  return (
    current === text(oldLine.ten_san_pham) ||
    current === text(oldLine.ten_tren_hoa_don) ||
    current === text(oldLine.ten_vat_tu)
  );
}

function shouldSyncUnit(currentUnit, oldUnit) {
  const current = text(currentUnit);
  if (!current) return true;
  return current === text(oldUnit);
}

async function rebuildPhieuStock(pnhId) {
  await revertTonKhoByRef('phieu_nhap_hang', pnhId);
  const lines = await loadPhieuLines(pnhId);
  for (const ct of lines || []) {
    const vatTuId = Number(ct.vat_tu_id);
    const qty = num(ct.so_luong);
    if (!vatTuId || qty <= 0) continue;
    await applyTonKhoMovement({
      vatTuId,
      loai: 'nhap',
      soLuong: qty,
      refType: 'phieu_nhap_hang',
      refId: pnhId,
      refChiTietId: ct.id || null,
      ghiChu: `Nhập theo phiếu #${pnhId}`,
    });
  }
}

/**
 * Sau khi lưu HĐ: cập nhật mã SP và các trường chứng từ đang lấy từ dòng HĐ.
 * Giữ số phiếu, số hóa đơn, ngày và ghi chú.
 */
export async function syncLinkedChungTuFromHopDongMua(hdmId, oldLines, options = {}) {
  const linked = await loadLinkedChungTu(hdmId);
  const newLines = await query(
    `SELECT ct.id, ct.vat_tu_id, ct.ten_san_pham, ct.ten_tren_hoa_don, ct.don_vi, ct.so_luong, ct.don_gia, ct.thue_suat,
            vt.ten_vat_tu, vt.don_vi_tinh
     FROM hop_dong_mua_chi_tiet ct
     LEFT JOIN vat_tu vt ON vt.id = ct.vat_tu_id
     WHERE ct.hop_dong_mua_id = ?
     ORDER BY ct.id`,
    [hdmId],
  );
  const newById = new Map((newLines || []).map((l) => [Number(l.id), l]));
  const oldById = new Map((oldLines || []).map((l) => [Number(l.id), l]));
  const keepIds = new Set((newLines || []).map((l) => Number(l.id)));

  let phieuUpdated = 0;
  let hoaDonUpdated = 0;

  for (const pnh of linked.phieu_nhap) {
    const lines = await loadPhieuLines(pnh.id);
    const used = new Set();
    let changedStock = false;
    for (const line of lines || []) {
      const matched = matchDocLine(line, oldLines, keepIds, used);
      if (!matched.ok) {
        throw httpError(`Phiếu ${pnh.so_phieu || '#' + pnh.id}: ${matched.reason}`);
      }
      used.add(matched.hopDongChiTietId);
      const next = newById.get(matched.hopDongChiTietId);
      const old = oldById.get(matched.hopDongChiTietId) || matched.oldLine;
      if (!next) {
        throw httpError(`Phiếu ${pnh.so_phieu || '#' + pnh.id}: không tìm thấy dòng hợp đồng sau khi lưu.`);
      }
      const nextVt = Number(next.vat_tu_id) || 0;
      if (!(nextVt > 0)) {
        throw httpError(`Phiếu ${pnh.so_phieu || '#' + pnh.id}: dòng hợp đồng thiếu mã sản phẩm.`);
      }

      const oldQty = num(old.so_luong);
      const nextQty = nearlyEqual(line.so_luong, oldQty) ? num(next.so_luong) : num(line.so_luong);
      const oldPrice = old.don_gia;
      const priceWasFromContract =
        line.don_gia == null || line.don_gia === '' || nearlyEqual(line.don_gia, oldPrice);
      const nextPrice = priceWasFromContract ? next.don_gia : line.don_gia;

      const vtChanged = Number(line.vat_tu_id) !== nextVt;
      const qtyChanged = !nearlyEqual(line.so_luong, nextQty);
      const priceChanged = !nearlyEqual(line.don_gia, nextPrice);
      const fkChanged = Number(line.hop_dong_mua_chi_tiet_id) !== matched.hopDongChiTietId;
      if (vtChanged || qtyChanged || priceChanged || fkChanged) {
        await query(
          `UPDATE phieu_nhap_hang_chi_tiet
           SET vat_tu_id = ?, hop_dong_mua_chi_tiet_id = ?, so_luong = ?, don_gia = ?
           WHERE id = ?`,
          [nextVt, matched.hopDongChiTietId, nextQty, nextPrice, line.id],
        );
        if (vtChanged || qtyChanged) changedStock = true;
      }
    }
    const linesAfter = await loadPhieuLines(pnh.id);
    if (changedStock || (await phieuStockLechDongPhieu(pnh.id, linesAfter))) {
      await rebuildPhieuStock(pnh.id);
    }
    phieuUpdated += 1;
  }

  const addedLines = addedContractLines(oldLines, newLines);
  if (addedLines.length) {
    for (const pnh of receiptsForAddedLines(linked.phieu_nhap)) {
      let inserted = false;
      for (const line of addedLines) {
        const vatTuId = Number(line.vat_tu_id) || 0;
        const qty = num(line.so_luong);
        if (!(vatTuId > 0) || !(qty > 0)) {
          throw httpError(
            `Phiếu ${pnh.so_phieu || '#' + pnh.id}: dòng mới «${text(line.ten_san_pham) || line.id}» thiếu mã sản phẩm hoặc số lượng.`,
          );
        }
        const existing = await queryOne(
          `SELECT id FROM phieu_nhap_hang_chi_tiet
           WHERE phieu_nhap_hang_id = ? AND hop_dong_mua_chi_tiet_id = ?
           LIMIT 1`,
          [pnh.id, line.id],
        );
        if (existing?.id) continue;
        await query(
          `INSERT INTO phieu_nhap_hang_chi_tiet
            (phieu_nhap_hang_id, vat_tu_id, hop_dong_mua_chi_tiet_id, so_luong, don_gia, ghi_chu)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [pnh.id, vatTuId, line.id, qty, line.don_gia ?? null, ''],
        );
        inserted = true;
      }
      if (inserted) {
        await rebuildPhieuStock(pnh.id);
      }
    }
  }

  // Hóa đơn nhập chỉ cập nhật dòng đã có. Dòng sản phẩm mới không được thêm vào hóa đơn.
  // Đổi đơn giá hoặc số lượng thì hóa đơn bị xóa sau khi phiếu nhập đã cập nhật.
  if (!options.skipInvoice) {
  for (const hdn of linked.hoa_don_nhap) {
    const lines = await loadHoaDonLines(hdn.id);
    const used = new Set();
    let headerChanged = false;
    for (const line of lines || []) {
      const matched = matchDocLine(line, oldLines, keepIds, used);
      if (!matched.ok) {
        throw httpError(`Hóa đơn ${hdn.so_hoa_don || '#' + hdn.id}: ${matched.reason}`);
      }
      used.add(matched.hopDongChiTietId);
      const next = newById.get(matched.hopDongChiTietId);
      const old = oldById.get(matched.hopDongChiTietId) || matched.oldLine;
      if (!next) {
        throw httpError(`Hóa đơn ${hdn.so_hoa_don || '#' + hdn.id}: không tìm thấy dòng hợp đồng sau khi lưu.`);
      }
      const nextVt = Number(next.vat_tu_id) || 0;
      if (!(nextVt > 0)) {
        throw httpError(`Hóa đơn ${hdn.so_hoa_don || '#' + hdn.id}: dòng hợp đồng thiếu mã sản phẩm.`);
      }

      const productChanged = Number(old.vat_tu_id) !== Number(next.vat_tu_id);
      const nextName = shouldSyncInvoiceName(line, old)
        ? nextNameFromContract(old, next) || (productChanged ? text(next.ten_vat_tu) : '')
        : line.ten_tren_hoa_don;
      const nextUnit = shouldSyncUnit(line.don_vi, old.don_vi)
        ? text(next.don_vi) || (productChanged ? text(next.don_vi_tinh) : '') || line.don_vi
        : line.don_vi;
      const nextQty = nearlyEqual(line.so_luong, old.so_luong) ? num(next.so_luong) : num(line.so_luong);
      const nextPrice = nearlyEqual(line.don_gia, old.don_gia) ? num(next.don_gia) : num(line.don_gia);
      const nextThanhTien = nextQty * nextPrice;

      await query(
        `UPDATE hoa_don_nhap_chi_tiet
         SET vat_tu_id = ?, hop_dong_mua_chi_tiet_id = ?, ten_tren_hoa_don = ?, don_vi = ?,
             so_luong = ?, don_gia = ?, thanh_tien = ?
         WHERE id = ?`,
        [
          nextVt,
          matched.hopDongChiTietId,
          nextName || null,
          nextUnit || null,
          nextQty,
          nextPrice,
          nextThanhTien,
          line.id,
        ],
      );
      headerChanged = true;
    }
    if (headerChanged) {
      const sumRow = await queryOne(
        `SELECT COALESCE(SUM(thanh_tien * (1 + COALESCE(thue_suat, 0) / 100)), 0) AS tong
         FROM hoa_don_nhap_chi_tiet
         WHERE hoa_don_nhap_id = ?`,
        [hdn.id],
      );
      await query(`UPDATE hoa_don_nhap SET tong_tien = ? WHERE id = ?`, [num(sumRow?.tong), hdn.id]);
    }
    hoaDonUpdated += 1;
  }
  }

  return {
    phieu_nhap: phieuUpdated,
    hoa_don_nhap: hoaDonUpdated,
    so_phieu: linked.phieu_nhap.map((p) => p.so_phieu),
    so_hoa_don: linked.hoa_don_nhap.map((h) => h.so_hoa_don),
  };
}
