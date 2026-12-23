import { Router } from 'express';
import { query, queryOne } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import { parsePaging, sqlLimitOffset } from '../utils/pagination.js';
import { nextSoChungTu } from '../utils/soChungTu.js';
import { applyTonKhoMovement, revertTonKhoByRef } from '../utils/tonKho.js';
import { toSqlLikePattern } from '../utils/searchLike.js';

const router = Router();

function insertId(result) {
  return Number(result?.insertId ?? result?.[0]?.insertId);
}

function tonKhoError(res, err, fallback) {
  if (err?.status) return res.status(err.status).json({ error: err.message });
  return dbErrorResponse(res, err, fallback);
}

async function applyNhapForPhieu(pnhId, chiTietRows) {
  for (const ct of chiTietRows || []) {
    const vatTuId = Number(ct.vat_tu_id);
    const qty = Number(ct.so_luong) || 0;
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
 * Khi HĐ mua bị sửa (xóa/tạo lại dòng → id mới), PNH còn trỏ id cũ.
 * Ghép lại theo vat_tu_id (rồi theo tên) trên cùng HĐ mua.
 */
async function rematchChiTietToHopDong(chiTiet, hopDongMuaId) {
  const hdmId = Number(hopDongMuaId);
  if (!hdmId || !(chiTiet || []).length) return chiTiet || [];

  const hdLines = await query(
    `SELECT id, vat_tu_id, ten_san_pham, so_luong, don_vi
     FROM hop_dong_mua_chi_tiet
     WHERE hop_dong_mua_id = ?
     ORDER BY id`,
    [hdmId],
  );
  const byId = new Map((hdLines || []).map((l) => [Number(l.id), l]));
  const byVatTu = new Map();
  for (const l of hdLines || []) {
    const vt = Number(l.vat_tu_id);
    if (!(vt > 0)) continue;
    if (!byVatTu.has(vt)) byVatTu.set(vt, []);
    byVatTu.get(vt).push(l);
  }

  const used = new Set();
  return (chiTiet || []).map((ct) => {
    let hdmctId = Number(ct.hop_dong_mua_chi_tiet_id) || 0;
    if (hdmctId > 0 && byId.has(hdmctId)) {
      used.add(hdmctId);
      const line = byId.get(hdmctId);
      return {
        ...ct,
        hop_dong_mua_chi_tiet_id: hdmctId,
        // Giữ mã đã ghi trên phiếu. Đổi mã phải đi cùng tính lại tồn, không làm khi chỉ mở phiếu.
        vat_tu_id: Number(ct.vat_tu_id) || Number(line.vat_tu_id) || null,
      };
    }

    const vtId = Number(ct.vat_tu_id) || 0;
    const vtCandidates = (byVatTu.get(vtId) || []).filter((l) => !used.has(Number(l.id)));
    if (vtCandidates.length > 0) {
      const pick = vtCandidates[0];
      used.add(Number(pick.id));
      return {
        ...ct,
        hop_dong_mua_chi_tiet_id: Number(pick.id),
        vat_tu_id: vtId || Number(pick.vat_tu_id) || null,
      };
    }

    const ten = String(ct.ten_vat_tu || ct.ten_san_pham || '')
      .trim()
      .toLowerCase();
    if (ten) {
      const tenCandidates = (hdLines || []).filter(
        (l) =>
          !used.has(Number(l.id)) &&
          String(l.ten_san_pham || '')
            .trim()
            .toLowerCase() === ten,
      );
      if (tenCandidates.length > 0) {
        const pick = tenCandidates[0];
        used.add(Number(pick.id));
        return {
          ...ct,
          hop_dong_mua_chi_tiet_id: Number(pick.id),
          vat_tu_id: vtId || Number(pick.vat_tu_id) || null,
        };
      }
    }

    return ct;
  });
}

async function assertHopDongMuaTonTai(hopDongMuaId) {
  const hdmId = Number(hopDongMuaId);
  if (!(hdmId > 0)) {
    const err = new Error('Hợp đồng mua không tồn tại (có thể đã bị xóa)');
    err.status = 400;
    throw err;
  }
  const hdm = await queryOne(`SELECT id FROM hop_dong_mua WHERE id = ?`, [hdmId]);
  if (!hdm) {
    const err = new Error('Hợp đồng mua không tồn tại (có thể đã bị xóa)');
    err.status = 400;
    throw err;
  }
  return hdmId;
}

/**
 * SL nhập ≤ SL HĐ − đã nhập (trừ phiếu đang sửa).
 * Mỗi dòng phải gắn hop_dong_mua_chi_tiet_id thuộc đúng HĐ mua của phiếu.
 */
async function assertChiTietTrongHanMucHd(chiTiet, excludePnhId = 0, hopDongMuaId = 0) {
  const hdmId = Number(hopDongMuaId) || 0;
  const byLine = new Map();
  for (const ct of chiTiet || []) {
    const hdmctId = Number(ct.hop_dong_mua_chi_tiet_id);
    if (!(hdmctId > 0)) {
      const err = new Error('Mỗi dòng phải chọn từ hợp đồng mua');
      err.status = 400;
      throw err;
    }
    const qty = Number(ct.so_luong) || 0;
    byLine.set(hdmctId, (byLine.get(hdmctId) || 0) + qty);
  }

  for (const [hdmctId, qtyNhap] of byLine.entries()) {
    const line = await queryOne(
      `SELECT ct.id, ct.so_luong, ct.ten_san_pham, ct.vat_tu_id, ct.hop_dong_mua_id
       FROM hop_dong_mua_chi_tiet ct WHERE ct.id = ?`,
      [hdmctId],
    );
    if (!line) {
      const err = new Error(
        `Không tìm thấy dòng hợp đồng #${hdmctId}. Hãy mở lại phiếu và kế thừa lại từ HĐ mua.`,
      );
      err.status = 400;
      throw err;
    }
    if (hdmId > 0 && Number(line.hop_dong_mua_id) !== hdmId) {
      const ten = line.ten_san_pham || `#${hdmctId}`;
      const err = new Error(
        `Dòng «${ten}» không thuộc hợp đồng mua của phiếu nhập. Hãy kế thừa lại từ HĐ mua.`,
      );
      err.status = 400;
      throw err;
    }
    const daNhapRow = await queryOne(
      `SELECT COALESCE(SUM(pnhct.so_luong), 0) AS da_nhap
       FROM phieu_nhap_hang_chi_tiet pnhct
       INNER JOIN phieu_nhap_hang pnh ON pnh.id = pnhct.phieu_nhap_hang_id
       WHERE pnhct.hop_dong_mua_chi_tiet_id = ?
         AND pnhct.vat_tu_id <=> ?
         ${excludePnhId > 0 ? 'AND pnh.id <> ?' : ''}`,
      excludePnhId > 0 ? [hdmctId, line.vat_tu_id, excludePnhId] : [hdmctId, line.vat_tu_id],
    );
    const daNhap = Number(daNhapRow?.da_nhap) || 0;
    const slHd = Number(line.so_luong) || 0;
    const conLai = Math.max(0, slHd - daNhap);
    if (qtyNhap > conLai + 1e-9) {
      const ten = line.ten_san_pham || `#${hdmctId}`;
      const err = new Error(
        `«${ten}»: SL nhập ${qtyNhap} vượt quá còn lại ${conLai} (HĐ ${slHd} − đã nhập ${daNhap})`,
      );
      err.status = 400;
      throw err;
    }
  }
}

router.get('/phieu-nhap-hang/so-tiep-theo', async (req, res) => {
  try {
    const nam = parseInt(String(req.query.nam || ''), 10) || new Date().getFullYear();
    const so = await nextSoChungTu(query, {
      table: 'phieu_nhap_hang',
      column: 'so_phieu',
      dateColumn: 'ngay_nhap',
      kyHieu: 'NH',
      nam,
    });
    return res.json({ data: { so, nam } });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể lấy số phiếu nhập tiếp theo');
  }
});

router.get('/phieu-nhap-hang', async (req, res) => {
  try {
    const search = String(req.query.search || '');
    const nccId = String(req.query.nha_cung_cap_id || '');
    const hdmId = String(req.query.hop_dong_mua_id || '');
    const dateFrom = String(req.query.date_from || '');
    const dateTo = String(req.query.date_to || '');
    const sortByRaw = String(req.query.sort_by || 'ngay_nhap').trim();
    const sortDirRaw = String(req.query.sort_dir || 'desc').trim().toLowerCase();
    const { page, limit, offset } = parsePaging(req.query);

    const sortMap = {
      so_phieu: 'pnh.so_phieu',
      ngay_nhap: 'UNIX_TIMESTAMP(pnh.ngay_nhap)',
      ten_nha_cung_cap: 'ncc.ten_nha_cung_cap',
      so_hop_dong_mua: 'hdm.so_hop_dong',
      so_hoa_don: 'hdn.so_hoa_don',
    };
    const sortExpr = sortMap[sortByRaw] || sortMap.ngay_nhap;
    const sortDir = sortDirRaw === 'asc' ? 'ASC' : 'DESC';
    const sortBy = sortByRaw in sortMap ? sortByRaw : 'ngay_nhap';

    const conditions = [];
    const params = [];
    const like = toSqlLikePattern(search);
    if (like) {
      conditions.push('pnh.so_phieu LIKE ?');
      params.push(like);
    }
    if (nccId) {
      conditions.push('pnh.nha_cung_cap_id = ?');
      params.push(nccId);
    }
    if (hdmId) {
      conditions.push('pnh.hop_dong_mua_id = ?');
      params.push(hdmId);
    }
    if (dateFrom) {
      conditions.push('pnh.ngay_nhap >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push('pnh.ngay_nhap <= ?');
      params.push(dateTo);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRow = await queryOne(
      `SELECT COUNT(*) AS total FROM phieu_nhap_hang pnh ${where}`,
      params,
    );
    const rows = await query(
      `SELECT pnh.*, ncc.ten_nha_cung_cap, hdm.so_hop_dong AS so_hop_dong_mua,
              (
                SELECT GROUP_CONCAT(DISTINCT hdn.so_hoa_don ORDER BY hdn.ngay_nhap DESC, hdn.id DESC SEPARATOR ', ')
                FROM hoa_don_nhap hdn
                WHERE hdn.hop_dong_mua_id = pnh.hop_dong_mua_id
              ) AS so_hoa_don,
              (
                SELECT GROUP_CONCAT(DISTINCT hdn.id ORDER BY hdn.ngay_nhap DESC, hdn.id DESC SEPARATOR ',')
                FROM hoa_don_nhap hdn
                WHERE hdn.hop_dong_mua_id = pnh.hop_dong_mua_id
              ) AS hoa_don_nhap_ids
       FROM phieu_nhap_hang pnh
       LEFT JOIN nha_cung_cap ncc ON pnh.nha_cung_cap_id = ncc.id
       LEFT JOIN hop_dong_mua hdm ON pnh.hop_dong_mua_id = hdm.id
       ${where}
       ORDER BY ${sortExpr} ${sortDir}, pnh.id DESC
       ${sqlLimitOffset(limit, offset)}`,
      params,
    );
    return res.json({
      data: rows,
      total: countRow?.total || 0,
      page,
      limit,
      sort_by: sortBy,
      sort_dir: sortDir.toLowerCase(),
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải phiếu nhập hàng');
  }
});

router.get('/phieu-nhap-hang/:id', async (req, res) => {
  try {
    const pnh = await queryOne(
      `SELECT pnh.*, ncc.ten_nha_cung_cap, hdm.so_hop_dong AS so_hop_dong_mua,
              (
                SELECT GROUP_CONCAT(DISTINCT hdn.so_hoa_don ORDER BY hdn.ngay_nhap DESC, hdn.id DESC SEPARATOR ', ')
                FROM hoa_don_nhap hdn
                WHERE hdn.hop_dong_mua_id = pnh.hop_dong_mua_id
              ) AS so_hoa_don
       FROM phieu_nhap_hang pnh
       LEFT JOIN nha_cung_cap ncc ON pnh.nha_cung_cap_id = ncc.id
       LEFT JOIN hop_dong_mua hdm ON pnh.hop_dong_mua_id = hdm.id
       WHERE pnh.id = ?`,
      [req.params.id],
    );
    if (!pnh) return res.status(404).json({ error: 'Not found' });
    const chiTietRaw = await query(
      `SELECT ct.*, vt.ma_vat_tu, vt.ten_vat_tu, vt.don_vi_tinh, vt.ton_kho
       FROM phieu_nhap_hang_chi_tiet ct
       LEFT JOIN vat_tu vt ON vt.id = ct.vat_tu_id
       WHERE ct.phieu_nhap_hang_id = ?
       ORDER BY ct.id`,
      [req.params.id],
    );
    // Ghép lại id dòng HĐ nếu HĐ đã bị sửa (id cũ mất)
    const chiTiet = await rematchChiTietToHopDong(
      (chiTietRaw || []).map((ct) => ({
        ...ct,
        ten_vat_tu: ct.ten_vat_tu || '',
      })),
      pnh.hop_dong_mua_id,
    );
    // Chỉ gắn lại FK. Không đổi mã vật tư khi mở phiếu: báo cáo đọc sổ tồn, không đọc dòng phiếu.
    for (const ct of chiTiet) {
      const oldId = Number(
        (chiTietRaw || []).find((r) => Number(r.id) === Number(ct.id))?.hop_dong_mua_chi_tiet_id,
      );
      const newId = Number(ct.hop_dong_mua_chi_tiet_id);
      if (ct.id && newId > 0 && oldId !== newId) {
        await query(
          `UPDATE phieu_nhap_hang_chi_tiet
           SET hop_dong_mua_chi_tiet_id = ?
           WHERE id = ?`,
          [newId, ct.id],
        );
      }
    }
    return res.json({
      data: {
        ...pnh,
        chi_tiet: chiTiet.map((ct) => ({
          ...ct,
          vat_tu: ct.vat_tu_id
            ? {
                id: ct.vat_tu_id,
                ma_vat_tu: ct.ma_vat_tu,
                ten_vat_tu: ct.ten_vat_tu,
                don_vi_tinh: ct.don_vi_tinh,
                ton_kho: ct.ton_kho,
              }
            : undefined,
        })),
      },
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải phiếu nhập hàng');
  }
});

router.post('/phieu-nhap-hang', async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.nha_cung_cap_id) {
      return res.status(400).json({ error: 'Thiếu nhà cung cấp' });
    }
    if (!body.hop_dong_mua_id) {
      return res.status(400).json({ error: 'Thiếu hợp đồng mua' });
    }
    await assertHopDongMuaTonTai(body.hop_dong_mua_id);
    const validItems = (body.chi_tiet || []).filter(
      (ct) =>
        Number(ct.vat_tu_id) > 0 &&
        Number(ct.so_luong) > 0 &&
        Number(ct.hop_dong_mua_chi_tiet_id) > 0,
    );
    if (!validItems.length) {
      return res.status(400).json({ error: 'Cần kế thừa ít nhất một dòng từ hợp đồng' });
    }
    await assertChiTietTrongHanMucHd(validItems, 0, body.hop_dong_mua_id);

    const result = await query(
      `INSERT INTO phieu_nhap_hang
        (so_phieu, ngay_nhap, nha_cung_cap_id, hop_dong_mua_id, hoa_don_nhap_id, ghi_chu)
       VALUES (?, ?, ?, ?, NULL, ?)`,
      [
        body.so_phieu,
        body.ngay_nhap,
        body.nha_cung_cap_id,
        body.hop_dong_mua_id || null,
        body.ghi_chu || '',
      ],
    );
    const pnhId = insertId(result);
    const inserted = [];
    for (const ct of validItems) {
      const r = await query(
        `INSERT INTO phieu_nhap_hang_chi_tiet
          (phieu_nhap_hang_id, vat_tu_id, hop_dong_mua_chi_tiet_id, so_luong, don_gia, ghi_chu)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          pnhId,
          ct.vat_tu_id,
          ct.hop_dong_mua_chi_tiet_id || null,
          ct.so_luong || 0,
          ct.don_gia ?? null,
          ct.ghi_chu || '',
        ],
      );
      inserted.push({ ...ct, id: insertId(r) });
    }

    await applyNhapForPhieu(pnhId, inserted);
    const newRow = await queryOne('SELECT * FROM phieu_nhap_hang WHERE id = ?', [pnhId]);
    return res.json({ data: newRow });
  } catch (err) {
    return tonKhoError(res, err, 'Không thể tạo phiếu nhập hàng');
  }
});

router.put('/phieu-nhap-hang/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body || {};
    const existing = await queryOne('SELECT * FROM phieu_nhap_hang WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const hdmId =
      body.hop_dong_mua_id !== undefined ? body.hop_dong_mua_id || null : existing.hop_dong_mua_id;
    if (!hdmId) {
      return res.status(400).json({ error: 'Thiếu hợp đồng mua' });
    }
    await assertHopDongMuaTonTai(hdmId);

    const doiHopDongMua = Number(hdmId) !== Number(existing.hop_dong_mua_id);
    if (doiHopDongMua && body.chi_tiet == null) {
      return res.status(400).json({ error: 'Đổi hợp đồng mua cần kế thừa lại dòng từ HĐ mua' });
    }

    let validItems = [];
    if (body.chi_tiet) {
      // Cho phép dòng còn id HĐ cũ — rematch trước khi lọc/validate
      const rematched = await rematchChiTietToHopDong(body.chi_tiet, hdmId);
      validItems = rematched.filter(
        (ct) =>
          Number(ct.vat_tu_id) > 0 &&
          Number(ct.so_luong) > 0 &&
          Number(ct.hop_dong_mua_chi_tiet_id) > 0,
      );
      if (!validItems.length) {
        return res.status(400).json({
          error:
            'Không khớp được dòng với hợp đồng mua. Hãy kế thừa lại từ HĐ mua rồi lưu.',
        });
      }
      await assertChiTietTrongHanMucHd(validItems, id, hdmId);
    } else {
      const existingLines = await query(
        `SELECT pnhct.hop_dong_mua_chi_tiet_id, ct.hop_dong_mua_id, ct.ten_san_pham
         FROM phieu_nhap_hang_chi_tiet pnhct
         LEFT JOIN hop_dong_mua_chi_tiet ct ON ct.id = pnhct.hop_dong_mua_chi_tiet_id
         WHERE pnhct.phieu_nhap_hang_id = ?`,
        [id],
      );
      for (const row of existingLines || []) {
        const hdmctId = Number(row.hop_dong_mua_chi_tiet_id);
        if (!(hdmctId > 0)) continue;
        if (Number(row.hop_dong_mua_id) !== Number(hdmId)) {
          const ten = row.ten_san_pham || `#${hdmctId}`;
          return res.status(400).json({
            error: `Dòng «${ten}» không thuộc hợp đồng mua của phiếu nhập. Hãy kế thừa lại từ HĐ mua.`,
          });
        }
      }
    }

    await query(
      `UPDATE phieu_nhap_hang
       SET so_phieu=?, ngay_nhap=?, nha_cung_cap_id=?, hop_dong_mua_id=?, hoa_don_nhap_id=NULL, ghi_chu=?
       WHERE id=?`,
      [
        body.so_phieu ?? existing.so_phieu,
        body.ngay_nhap ?? existing.ngay_nhap,
        body.nha_cung_cap_id ?? existing.nha_cung_cap_id,
        hdmId,
        body.ghi_chu !== undefined ? body.ghi_chu || '' : existing.ghi_chu,
        id,
      ],
    );

    if (body.chi_tiet) {
      await revertTonKhoByRef('phieu_nhap_hang', id);
      await query('DELETE FROM phieu_nhap_hang_chi_tiet WHERE phieu_nhap_hang_id = ?', [id]);
      const inserted = [];
      for (const ct of validItems) {
        const r = await query(
          `INSERT INTO phieu_nhap_hang_chi_tiet
            (phieu_nhap_hang_id, vat_tu_id, hop_dong_mua_chi_tiet_id, so_luong, don_gia, ghi_chu)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            id,
            ct.vat_tu_id,
            ct.hop_dong_mua_chi_tiet_id || null,
            ct.so_luong || 0,
            ct.don_gia ?? null,
            ct.ghi_chu || '',
          ],
        );
        inserted.push({ ...ct, id: insertId(r) });
      }
      await applyNhapForPhieu(id, inserted);
    }

    return res.json({ success: true });
  } catch (err) {
    return tonKhoError(res, err, 'Không thể cập nhật phiếu nhập hàng');
  }
});

router.delete('/phieu-nhap-hang/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    await revertTonKhoByRef('phieu_nhap_hang', id);
    await query('DELETE FROM phieu_nhap_hang_chi_tiet WHERE phieu_nhap_hang_id = ?', [id]);
    await query('DELETE FROM phieu_nhap_hang WHERE id = ?', [id]);
    return res.json({ success: true });
  } catch (err) {
    return tonKhoError(res, err, 'Không thể xóa phiếu nhập hàng');
  }
});

export default router;
