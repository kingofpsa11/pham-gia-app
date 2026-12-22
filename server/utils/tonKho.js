import { query, queryOne } from '../db.js';

/**
 * Ghi một bút toán kho và cập nhật vat_tu.ton_kho.
 * loai: 'nhap' cộng tồn, 'xuat' trừ tồn.
 * Nếu xuất làm âm kho và allowNegative=false → throw { status: 400, message }.
 * Phiếu giao hàng dùng allowNegative=true (cho phép xuất âm).
 */
export async function findVatTuIdByTenSanPham(tenSanPham) {
  const ten = String(tenSanPham || '').trim();
  if (!ten) return null;
  const row = await queryOne(
    `SELECT id FROM vat_tu
     WHERE LOWER(TRIM(COALESCE(ten_vat_tu, ''))) = LOWER(?)
        OR LOWER(TRIM(COALESCE(ten_theo_hop_dong_mua, ''))) = LOWER(?)
     ORDER BY
       CASE
         WHEN LOWER(TRIM(COALESCE(ten_vat_tu, ''))) = LOWER(?) THEN 0
         ELSE 1
       END,
       id ASC
     LIMIT 1`,
    [ten, ten, ten],
  );
  return row?.id ? Number(row.id) : null;
}

export async function applyTonKhoMovement({
  vatTuId,
  loai,
  soLuong,
  refType,
  refId,
  refChiTietId = null,
  ghiChu = '',
  allowNegative = false,
  taoLuc = null,
}) {
  const qty = Number(soLuong) || 0;
  if (!vatTuId || qty <= 0) return null;
  if (loai !== 'nhap' && loai !== 'xuat') {
    throw Object.assign(new Error('loai kho không hợp lệ'), { status: 400 });
  }

  const vt = await queryOne('SELECT id, ten_vat_tu, ton_kho FROM vat_tu WHERE id = ?', [vatTuId]);
  if (!vt) {
    throw Object.assign(new Error(`Không tìm thấy vật tư #${vatTuId}`), { status: 400 });
  }

  const current = Number(vt.ton_kho) || 0;
  const next = loai === 'nhap' ? current + qty : current - qty;
  if (!allowNegative && loai === 'xuat' && next < -1e-9) {
    throw Object.assign(
      new Error(
        `Không đủ tồn kho «${vt.ten_vat_tu}»: còn ${current}, cần xuất ${qty}`,
      ),
      { status: 400 },
    );
  }

  const luc = taoLuc ? String(taoLuc).trim() : '';
  const result = luc
    ? await query(
        `INSERT INTO ton_kho_phat_sinh
          (vat_tu_id, loai, so_luong, ref_type, ref_id, ref_chi_tiet_id, ghi_chu, tao_luc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [vatTuId, loai, qty, refType, refId, refChiTietId, ghiChu || '', luc],
      )
    : await query(
        `INSERT INTO ton_kho_phat_sinh
          (vat_tu_id, loai, so_luong, ref_type, ref_id, ref_chi_tiet_id, ghi_chu)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [vatTuId, loai, qty, refType, refId, refChiTietId, ghiChu || ''],
      );
  await query('UPDATE vat_tu SET ton_kho = ? WHERE id = ?', [next, vatTuId]);
  const insertId = Number(result?.insertId ?? result?.[0]?.insertId);
  return { id: insertId, vat_tu_id: vatTuId, loai, so_luong: qty, ton_kho_sau: next };
}

/** Đảo toàn bộ bút toán theo ref (nhập↔xuất) và cập nhật tồn. */
export async function revertTonKhoByRef(refType, refId) {
  const rows = await query(
    `SELECT * FROM ton_kho_phat_sinh WHERE ref_type = ? AND ref_id = ? ORDER BY id`,
    [refType, refId],
  );
  for (const row of rows) {
    const reverseLoai = row.loai === 'nhap' ? 'xuat' : 'nhap';
    // Đảo trực tiếp tồn rồi xóa sổ cũ (không tạo bút toán đảo để tránh nhân đôi lịch sử khi sửa)
    const vt = await queryOne('SELECT id, ton_kho FROM vat_tu WHERE id = ?', [row.vat_tu_id]);
    if (vt) {
      const current = Number(vt.ton_kho) || 0;
      const qty = Number(row.so_luong) || 0;
      const next = reverseLoai === 'nhap' ? current + qty : current - qty;
      await query('UPDATE vat_tu SET ton_kho = ? WHERE id = ?', [next, row.vat_tu_id]);
    }
    await query('DELETE FROM ton_kho_phat_sinh WHERE id = ?', [row.id]);
  }
  return rows.length;
}

/** Kiểm tra đủ tồn cho danh sách nhu cầu { vat_tu_id, so_luong } trước khi xuất. */
export async function assertDuTonKho(requirements) {
  const need = new Map();
  for (const r of requirements || []) {
    const id = Number(r.vat_tu_id);
    const qty = Number(r.so_luong) || 0;
    if (!id || qty <= 0) continue;
    need.set(id, (need.get(id) || 0) + qty);
  }
  if (need.size === 0) return;
  for (const [vatTuId, qty] of need) {
    const vt = await queryOne('SELECT id, ten_vat_tu, ton_kho FROM vat_tu WHERE id = ?', [vatTuId]);
    if (!vt) {
      throw Object.assign(new Error(`Không tìm thấy vật tư #${vatTuId}`), { status: 400 });
    }
    const current = Number(vt.ton_kho) || 0;
    if (current < qty - 1e-9) {
      throw Object.assign(
        new Error(`Không đủ tồn kho «${vt.ten_vat_tu}»: còn ${current}, cần ${qty}`),
        { status: 400 },
      );
    }
  }
}

/**
 * Tính nhu cầu xuất kho từ dòng PGH + BOM HĐ.
 * Nếu dòng HĐ chưa có BOM: khớp vật tư theo tên sản phẩm (1 SP = 1 VT, ĐM = 1).
 * Nếu BOM trỏ vat_tu_id đã xóa: tự khớp lại theo hdct.vat_tu_id / tên SP.
 */
export async function calcXuatKhoFromPghChiTiet(chiTietRows, { seedBom = false } = {}) {
  const requirements = [];
  for (const ct of chiTietRows || []) {
    const hdctId = Number(ct.hop_dong_chi_tiet_id);
    const slGiao = Number(ct.so_luong_giao) || 0;
    if (!hdctId || slGiao <= 0) continue;
    let bom = await query(
      `SELECT tp.id AS tp_id, tp.vat_tu_id, tp.so_luong_dinh_muc
       FROM hop_dong_chi_tiet_thanh_phan tp
       WHERE tp.hop_dong_chi_tiet_id = ?`,
      [hdctId],
    );
    let fromFallback = false;

    // Sửa / bỏ BOM trỏ VT đã mất
    const healed = [];
    for (const b of bom) {
      const vtId = Number(b.vat_tu_id);
      const alive = vtId
        ? await queryOne('SELECT id FROM vat_tu WHERE id = ?', [vtId])
        : null;
      if (alive?.id) {
        healed.push(b);
        continue;
      }
      const hdct = await queryOne(
        'SELECT vat_tu_id, ten_san_pham, ten_theo_vat_tu FROM hop_dong_chi_tiet WHERE id = ?',
        [hdctId],
      );
      let replacement = Number(hdct?.vat_tu_id) || 0;
      if (replacement) {
        const ok = await queryOne('SELECT id FROM vat_tu WHERE id = ?', [replacement]);
        if (!ok?.id) replacement = 0;
      }
      if (!replacement) {
        replacement =
          (await findVatTuIdByTenSanPham(hdct?.ten_theo_vat_tu)) ||
          (await findVatTuIdByTenSanPham(hdct?.ten_san_pham)) ||
          0;
      }
      if (replacement) {
        if (b.tp_id) {
          await query(`UPDATE hop_dong_chi_tiet_thanh_phan SET vat_tu_id = ? WHERE id = ?`, [
            replacement,
            b.tp_id,
          ]);
        }
        healed.push({ ...b, vat_tu_id: replacement });
      } else if (b.tp_id) {
        await query(`DELETE FROM hop_dong_chi_tiet_thanh_phan WHERE id = ?`, [b.tp_id]);
      }
    }
    bom = healed;

    if (!bom.length) {
      const hdct = await queryOne(
        'SELECT vat_tu_id, ten_san_pham, ten_theo_vat_tu FROM hop_dong_chi_tiet WHERE id = ?',
        [hdctId],
      );
      let vatTuId = Number(hdct?.vat_tu_id) || 0;
      if (vatTuId) {
        const ok = await queryOne('SELECT id FROM vat_tu WHERE id = ?', [vatTuId]);
        if (!ok?.id) vatTuId = 0;
      }
      if (!vatTuId) {
        vatTuId =
          (await findVatTuIdByTenSanPham(hdct?.ten_theo_vat_tu)) ||
          (await findVatTuIdByTenSanPham(hdct?.ten_san_pham));
      }
      if (vatTuId) {
        if (seedBom) {
          await query(
            `INSERT INTO hop_dong_chi_tiet_thanh_phan
              (hop_dong_chi_tiet_id, vat_tu_id, so_luong_dinh_muc, ghi_chu)
             VALUES (?, ?, 1, ?)`,
            [hdctId, vatTuId, ''],
          );
        }
        bom = [{ vat_tu_id: vatTuId, so_luong_dinh_muc: 1 }];
        fromFallback = true;
      }
    }
    for (const b of bom) {
      const vatTuId = Number(b.vat_tu_id);
      if (!vatTuId) continue;
      requirements.push({
        vat_tu_id: vatTuId,
        so_luong: (Number(b.so_luong_dinh_muc) || 0) * slGiao,
        hop_dong_chi_tiet_id: hdctId,
        pgh_chi_tiet_hint: ct.id || null,
        from_fallback: fromFallback,
      });
    }
  }
  return requirements;
}

export async function applyXuatKhoForPgh(
  pghId,
  chiTietRows,
  { allowNegative = false, taoLuc = null, seedBom = false } = {},
) {
  const requirements = await calcXuatKhoFromPghChiTiet(chiTietRows, { seedBom });
  if (!allowNegative) {
    await assertDuTonKho(requirements.filter((r) => !r.from_fallback));
  }
  for (const r of requirements) {
    await applyTonKhoMovement({
      vatTuId: r.vat_tu_id,
      loai: 'xuat',
      soLuong: r.so_luong,
      refType: 'phieu_giao_hang',
      refId: pghId,
      refChiTietId: r.pgh_chi_tiet_hint,
      ghiChu: `Xuất theo PGH #${pghId} / HĐCT #${r.hop_dong_chi_tiet_id}`,
      allowNegative: allowNegative || !!r.from_fallback,
      taoLuc,
    });
  }
  return requirements.length;
}

/** Tính lại xuất kho các PGH (theo vật tư / BOM hiện tại của dòng HĐ), ghi theo ngày giao. */
export async function tinhLaiXuatKhoPgh(pghIds) {
  let movements = 0;
  for (const rawId of pghIds || []) {
    const pghId = Number(rawId);
    if (!pghId) continue;
    const pgh = await queryOne('SELECT id, ngay_giao FROM phieu_giao_hang WHERE id = ?', [pghId]);
    if (!pgh) continue;
    await revertTonKhoByRef('phieu_giao_hang', pghId);
    const chiTiet = await query(
      `SELECT id, hop_dong_chi_tiet_id, so_luong_giao
       FROM phieu_giao_hang_chi_tiet WHERE phieu_giao_hang_id = ?`,
      [pghId],
    );
    if (!chiTiet.length) continue;
    const ngay = pgh.ngay_giao ? String(pgh.ngay_giao).slice(0, 10) : null;
    movements += await applyXuatKhoForPgh(pghId, chiTiet, {
      allowNegative: true,
      taoLuc: /^\d{4}-\d{2}-\d{2}$/.test(ngay || '') ? `${ngay} 12:00:00` : null,
    });
  }
  return movements;
}

export async function tinhLaiXuatKhoTheoHopDong(hopDongId) {
  const rows = await query('SELECT id FROM phieu_giao_hang WHERE hop_dong_id = ?', [hopDongId]);
  return tinhLaiXuatKhoPgh(rows.map((r) => r.id));
}

/** Đồng bộ lại toàn bộ xuất kho từ phiếu giao hàng (ghi theo ngày giao). */
export async function dongBoTonKhoTuPhieuGiaoHang() {
  const phieuList = await query(
    `SELECT id, so_phieu, ngay_giao FROM phieu_giao_hang ORDER BY ngay_giao ASC, id ASC`,
  );
  let processed = 0;
  let movements = 0;
  let skipped = 0;

  for (const pgh of phieuList || []) {
    const pghId = Number(pgh.id);
    await revertTonKhoByRef('phieu_giao_hang', pghId);
    const chiTiet = await query(
      `SELECT id, hop_dong_chi_tiet_id, so_luong_giao
       FROM phieu_giao_hang_chi_tiet WHERE phieu_giao_hang_id = ?`,
      [pghId],
    );
    if (!chiTiet.length) {
      skipped += 1;
      continue;
    }
    const ngay = pgh.ngay_giao ? String(pgh.ngay_giao).slice(0, 10) : null;
    const taoLuc = ngay ? `${ngay} 12:00:00` : null;
    const n = await applyXuatKhoForPgh(pghId, chiTiet, {
      allowNegative: true,
      taoLuc,
      seedBom: true,
    });
    processed += 1;
    movements += n;
    if (n === 0) skipped += 1;
  }

  return {
    total_phieu: (phieuList || []).length,
    processed,
    movements,
    skipped,
  };
}
