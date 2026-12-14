import { Router } from 'express';
import { query, queryOne } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import { parsePaging, sqlLimitOffset } from '../utils/pagination.js';
import { nextMaVatTu } from '../utils/vatTuResolve.js';
import { toSqlLikePattern } from '../utils/searchLike.js';

const router = Router();

function insertId(result) {
  return Number(result?.insertId ?? result?.[0]?.insertId);
}

/** Chuẩn hóa tên vật tư (đồng bộ ten_vat_tu + ten_theo_hop_dong_mua). */
function normalizeTenFields(body, existing = {}) {
  const ten = String(
    body.ten_vat_tu ??
      body.ten_theo_hop_dong_mua ??
      existing.ten_vat_tu ??
      existing.ten_theo_hop_dong_mua ??
      '',
  ).trim();
  return {
    ten_vat_tu: ten,
    ten_theo_hop_dong_mua: ten || null,
  };
}

router.get('/vat-tu', async (req, res) => {
  try {
    const search = String(req.query.search || '');
    const sortByRaw = String(req.query.sort_by || 'ten_vat_tu').trim();
    const sortDirRaw = String(req.query.sort_dir || 'asc').trim().toLowerCase();
    const { page, limit, offset } = parsePaging(req.query);

    const sortMap = {
      ma_vat_tu: 'ma_vat_tu',
      ten_vat_tu: 'ten_vat_tu',
      don_vi_tinh: 'don_vi_tinh',
      ton_kho: 'ton_kho',
    };
    const sortExpr = sortMap[sortByRaw] || sortMap.ten_vat_tu;
    const sortDir = sortDirRaw === 'desc' ? 'DESC' : 'ASC';
    const sortBy = sortByRaw in sortMap ? sortByRaw : 'ten_vat_tu';

    const conditions = [];
    const params = [];
    const like = toSqlLikePattern(search);
    if (like) {
      conditions.push(
        `(ma_vat_tu LIKE ? OR ten_vat_tu LIKE ? OR ten_theo_hop_dong_mua LIKE ?
          OR ten_theo_hoa_don_mua LIKE ? OR ten_theo_hoa_don_ban LIKE ?)`,
      );
      params.push(like, like, like, like, like);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRow = await queryOne(`SELECT COUNT(*) AS total FROM vat_tu ${where}`, params);
    const rows = await query(
      `SELECT * FROM vat_tu ${where} ORDER BY ${sortExpr} ${sortDir}, id ASC ${sqlLimitOffset(limit, offset)}`,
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
    return dbErrorResponse(res, err, 'Không thể tải vật tư');
  }
});

/**
 * Vật tư dùng cho BOM HĐ bán: còn tồn kho HOẶC còn SL trên HĐ mua chưa xuất hết hóa đơn.
 * GET /vat-tu/cho-bom?search=
 */
router.get('/vat-tu/cho-bom', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const conditions = [
      `(vt.ton_kho > 0 OR COALESCE(hdm_con.con_lai, 0) > 0)`,
    ];
    const params = [];
    const like = toSqlLikePattern(search);
    if (like) {
      conditions.push(
        `(vt.ma_vat_tu LIKE ? OR vt.ten_vat_tu LIKE ? OR vt.ten_theo_hop_dong_mua LIKE ?)`,
      );
      params.push(like, like, like);
    }
    const where = `WHERE ${conditions.join(' AND ')}`;
    const rows = await query(
      `SELECT
         vt.*,
         COALESCE(hdm_con.con_lai, 0) AS so_luong_con_lai_hdm
       FROM vat_tu vt
       LEFT JOIN (
         SELECT
           ct.vat_tu_id,
           SUM(GREATEST(0, ct.so_luong - COALESCE(xuat.da_xuat, 0))) AS con_lai
         FROM hop_dong_mua_chi_tiet ct
         LEFT JOIN (
           SELECT hdnct.hop_dong_mua_chi_tiet_id, SUM(hdnct.so_luong) AS da_xuat
           FROM hoa_don_nhap_chi_tiet hdnct
           WHERE hdnct.hop_dong_mua_chi_tiet_id IS NOT NULL
           GROUP BY hdnct.hop_dong_mua_chi_tiet_id
         ) xuat ON xuat.hop_dong_mua_chi_tiet_id = ct.id
         WHERE ct.vat_tu_id IS NOT NULL
         GROUP BY ct.vat_tu_id
       ) hdm_con ON hdm_con.vat_tu_id = vt.id
       ${where}
       ORDER BY
         CASE WHEN vt.ton_kho > 0 THEN 0 ELSE 1 END,
         vt.ten_vat_tu ASC,
         vt.id ASC`,
      params,
    );
    return res.json({ data: rows || [], total: (rows || []).length });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải vật tư cho BOM');
  }
});

/**
 * Gộp nhiều mã vật tư → 1 mã (keep_id).
 * Body: { source_ids, keep_id, ma_vat_tu?, ten_vat_tu?, ten_theo_hop_dong_mua?, don_vi_tinh? }
 */
router.post('/vat-tu/gop-ma', async (req, res) => {
  try {
    const body = req.body || {};
    const keepId = Number(body.keep_id);
    const sourceIds = [...new Set((body.source_ids || []).map((x) => Number(x)).filter((id) => id > 0))];

    if (!(keepId > 0) || !sourceIds.includes(keepId)) {
      return res.status(400).json({ error: 'Thiếu mã đích (keep_id) trong danh sách gộp' });
    }
    if (sourceIds.length < 2) {
      return res.status(400).json({ error: 'Cần chọn ít nhất 2 mã vật tư để gộp' });
    }

    const placeholders = sourceIds.map(() => '?').join(',');
    const rows = await query(
      `SELECT * FROM vat_tu WHERE id IN (${placeholders})`,
      sourceIds,
    );
    if (!rows || rows.length !== sourceIds.length) {
      return res.status(400).json({ error: 'Một hoặc nhiều mã vật tư không tồn tại' });
    }

    const keep = rows.find((r) => Number(r.id) === keepId);
    if (!keep) return res.status(400).json({ error: 'Không tìm thấy mã đích' });

    const removeIds = sourceIds.filter((id) => id !== keepId);
    const tongTon = rows.reduce((s, r) => s + (Number(r.ton_kho) || 0), 0);

    const ma = String(body.ma_vat_tu ?? keep.ma_vat_tu ?? '').trim();
    const tens = normalizeTenFields(
      {
        ten_vat_tu: body.ten_vat_tu,
        ten_theo_hop_dong_mua:
          body.ten_theo_hop_dong_mua ?? body.ten_vat_tu ?? keep.ten_theo_hop_dong_mua,
      },
      keep,
    );
    const dvt =
      body.don_vi_tinh !== undefined
        ? String(body.don_vi_tinh || '').trim()
        : String(keep.don_vi_tinh || '').trim();
    if (!ma || !tens.ten_vat_tu) {
      return res.status(400).json({ error: 'Thiếu mã hoặc tên vật tư đích' });
    }

    const dup = await queryOne(
      'SELECT id FROM vat_tu WHERE ma_vat_tu = ? AND id <> ? LIMIT 1',
      [ma, keepId],
    );
    if (dup && !removeIds.includes(Number(dup.id))) {
      return res.status(409).json({ error: `Mã «${ma}» đã tồn tại trên vật tư khác` });
    }

    const remPh = removeIds.map(() => '?').join(',');
    const allPh = placeholders;

    // Chốt tên trên HĐ trước khi đổi vat_tu_id
    await query(
      `UPDATE hoa_don_nhap_chi_tiet ct
       INNER JOIN vat_tu vt ON vt.id = ct.vat_tu_id
       SET ct.ten_tren_hoa_don = COALESCE(
         NULLIF(TRIM(ct.ten_tren_hoa_don), ''),
         NULLIF(TRIM(vt.ten_vat_tu), ''),
         NULLIF(TRIM(vt.ten_theo_hop_dong_mua), '')
       )
       WHERE ct.vat_tu_id IN (${allPh})
         AND (ct.ten_tren_hoa_don IS NULL OR TRIM(ct.ten_tren_hoa_don) = '')`,
      sourceIds,
    );
    await query(
      `UPDATE hop_dong_mua_chi_tiet ct
       INNER JOIN vat_tu vt ON vt.id = ct.vat_tu_id
       SET ct.ten_tren_hoa_don = COALESCE(
         NULLIF(TRIM(ct.ten_tren_hoa_don), ''),
         NULLIF(TRIM(vt.ten_vat_tu), ''),
         NULLIF(TRIM(vt.ten_theo_hop_dong_mua), '')
       )
       WHERE ct.vat_tu_id IN (${allPh})
         AND (ct.ten_tren_hoa_don IS NULL OR TRIM(ct.ten_tren_hoa_don) = '')`,
      sourceIds,
    );

    const childTables = [
      'hoa_don_nhap_chi_tiet',
      'phieu_nhap_hang_chi_tiet',
      'hop_dong_mua_chi_tiet',
      'hop_dong_chi_tiet_thanh_phan',
      'ton_kho_phat_sinh',
    ];
    for (const table of childTables) {
      await query(
        `UPDATE ${table} SET vat_tu_id = ? WHERE vat_tu_id IN (${remPh})`,
        [keepId, ...removeIds],
      );
    }

    // Remap bao_gia / hop_dong nếu có cột vat_tu_id
    try {
      await query(
        `UPDATE hop_dong_chi_tiet SET vat_tu_id = ? WHERE vat_tu_id IN (${remPh})`,
        [keepId, ...removeIds],
      );
    } catch {
      /* cột có thể chưa có trên môi trường cũ */
    }
    try {
      await query(
        `UPDATE bao_gia_chi_tiet SET vat_tu_id = ? WHERE vat_tu_id IN (${remPh})`,
        [keepId, ...removeIds],
      );
    } catch {
      /* optional */
    }

    const bomDupes = await query(
      `SELECT hop_dong_chi_tiet_id, vat_tu_id, MIN(id) AS keep_row, SUM(so_luong_dinh_muc) AS tong_sl
       FROM hop_dong_chi_tiet_thanh_phan
       WHERE vat_tu_id = ?
       GROUP BY hop_dong_chi_tiet_id, vat_tu_id
       HAVING COUNT(*) > 1`,
      [keepId],
    );
    for (const d of bomDupes || []) {
      await query(
        `UPDATE hop_dong_chi_tiet_thanh_phan SET so_luong_dinh_muc = ? WHERE id = ?`,
        [Number(d.tong_sl) || 0, d.keep_row],
      );
      await query(
        `DELETE FROM hop_dong_chi_tiet_thanh_phan
         WHERE hop_dong_chi_tiet_id = ? AND vat_tu_id = ? AND id <> ?`,
        [d.hop_dong_chi_tiet_id, keepId, d.keep_row],
      );
    }

    await query(
      `UPDATE vat_tu
       SET ma_vat_tu = ?, ten_vat_tu = ?, ten_theo_hop_dong_mua = ?,
           don_vi_tinh = ?, ton_kho = ?
       WHERE id = ?`,
      [ma, tens.ten_vat_tu, tens.ten_theo_hop_dong_mua, dvt, tongTon, keepId],
    );
    await query(`DELETE FROM vat_tu WHERE id IN (${remPh})`, removeIds);

    const result = await queryOne('SELECT * FROM vat_tu WHERE id = ?', [keepId]);
    return res.json({
      data: result,
      merged_count: removeIds.length,
      source_ids: sourceIds,
      keep_id: keepId,
    });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Mã vật tư đích bị trùng' });
    }
    return dbErrorResponse(res, err, 'Không thể gộp mã vật tư');
  }
});

function foldVtName(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Đồng bộ danh mục vật tư từ tên sản phẩm trên hợp đồng bán,
 * rồi gắn vat_tu_id / ten_theo_vat_tu vào các dòng hop_dong_chi_tiet còn thiếu.
 */
router.post('/vat-tu/dong-bo-tu-hop-dong-ban', async (_req, res) => {
  try {
    const products = await query(
      `SELECT
         TRIM(ct.ten_san_pham) AS ten,
         MAX(NULLIF(TRIM(ct.don_vi), '')) AS don_vi,
         COUNT(*) AS so_lan
       FROM hop_dong_chi_tiet ct
       WHERE ct.ten_san_pham IS NOT NULL AND TRIM(ct.ten_san_pham) <> ''
       GROUP BY TRIM(ct.ten_san_pham)
       ORDER BY so_lan DESC, ten ASC`,
    );

    let updated = 0;
    let created = 0;
    let skipped = 0;
    const createdRows = [];

    for (const p of products) {
      const ten = String(p.ten || '').trim();
      if (!ten) continue;
      const donVi = String(p.don_vi || '').trim();

      const found = await queryOne(
        `SELECT id, don_vi_tinh FROM vat_tu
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

      if (found?.id) {
        const curDvt = String(found.don_vi_tinh || '').trim();
        if (!curDvt && donVi) {
          await query(`UPDATE vat_tu SET don_vi_tinh = ? WHERE id = ?`, [donVi, found.id]);
          updated += 1;
        } else {
          skipped += 1;
        }
        continue;
      }

      let ma = await nextMaVatTu();
      let newId = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const result = await query(
            `INSERT INTO vat_tu
              (ma_vat_tu, ten_vat_tu, ten_theo_hop_dong_mua, ten_theo_hoa_don_mua, ten_theo_hoa_don_ban, don_vi_tinh, ton_kho)
             VALUES (?, ?, ?, NULL, NULL, ?, 0)`,
            [ma, ten, ten, donVi],
          );
          newId = insertId(result);
          break;
        } catch (err) {
          if (err?.code === 'ER_DUP_ENTRY') {
            ma = `VT${Date.now().toString().slice(-8)}${attempt}`;
            continue;
          }
          throw err;
        }
      }
      if (newId) {
        created += 1;
        createdRows.push({ id: newId, ma_vat_tu: ma, ten });
      }
    }

    // Gắn vat_tu_id vào dòng HĐ bán còn thiếu
    const vatTuRows = await query(
      `SELECT id, ma_vat_tu, ten_vat_tu, ten_theo_hop_dong_mua FROM vat_tu`,
    );
    const byFold = new Map();
    for (const vt of vatTuRows || []) {
      const ten = String(vt.ten_vat_tu || '').trim();
      const tenHd = String(vt.ten_theo_hop_dong_mua || '').trim();
      const entry = { id: Number(vt.id), ten: ten || tenHd };
      for (const key of [foldVtName(ten), foldVtName(tenHd)]) {
        if (key && !byFold.has(key)) byFold.set(key, entry);
      }
    }

    const lines = await query(
      `SELECT id, ten_san_pham, ten_theo_vat_tu
       FROM hop_dong_chi_tiet
       WHERE (vat_tu_id IS NULL OR vat_tu_id = 0)
         AND TRIM(IFNULL(ten_san_pham, '')) <> ''`,
    );

    let linked = 0;
    let unmatched = 0;
    for (const line of lines || []) {
      const candidates = [
        String(line.ten_theo_vat_tu || '').trim(),
        String(line.ten_san_pham || '').trim(),
      ].filter(Boolean);
      let hit = null;
      for (const name of candidates) {
        hit = byFold.get(foldVtName(name));
        if (hit) break;
      }
      if (!hit) {
        unmatched += 1;
        continue;
      }
      await query(
        `UPDATE hop_dong_chi_tiet
         SET vat_tu_id = ?,
             ten_theo_vat_tu = COALESCE(NULLIF(TRIM(ten_theo_vat_tu), ''), ?)
         WHERE id = ?`,
        [hit.id, hit.ten, line.id],
      );
      linked += 1;
    }

    return res.json({
      success: true,
      total_products: products.length,
      updated,
      created,
      skipped,
      linked,
      unmatched,
      created_rows: createdRows,
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể đồng bộ vật tư từ hợp đồng bán');
  }
});

/** Mã vật tư tiếp theo (VT0001, VT0002, …) */
router.get('/vat-tu/ma-tiep-theo', async (_req, res) => {
  try {
    const ma = await nextMaVatTu();
    return res.json({ data: { ma_vat_tu: ma } });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể lấy mã vật tư tiếp theo');
  }
});

router.get('/vat-tu/:id', async (req, res) => {
  try {
    const row = await queryOne('SELECT * FROM vat_tu WHERE id = ?', [req.params.id]);
    if (!row) return res.status(404).json({ error: 'Not found' });
    return res.json({ data: row });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải vật tư');
  }
});

router.post('/vat-tu', async (req, res) => {
  try {
    const body = req.body || {};
    // Mã luôn do server sinh — bỏ qua ma_vat_tu từ client
    const ma = await nextMaVatTu();
    const tens = normalizeTenFields(body);
    const dvt = String(body.don_vi_tinh || '').trim();
    if (!tens.ten_vat_tu) {
      return res.status(400).json({ error: 'Thiếu tên vật tư' });
    }
    if (!dvt) {
      return res.status(400).json({ error: 'Thiếu đơn vị tính' });
    }
    const result = await query(
      `INSERT INTO vat_tu
        (ma_vat_tu, ten_vat_tu, ten_theo_hop_dong_mua, ten_theo_hoa_don_mua, ten_theo_hoa_don_ban, don_vi_tinh, ton_kho)
       VALUES (?, ?, ?, NULL, NULL, ?, ?)`,
      [ma, tens.ten_vat_tu, tens.ten_theo_hop_dong_mua, dvt, Number(body.ton_kho) || 0],
    );
    const id = insertId(result);
    const row = await queryOne('SELECT * FROM vat_tu WHERE id = ?', [id]);
    return res.json({ data: row });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Mã vật tư đã tồn tại' });
    }
    return dbErrorResponse(res, err, 'Không thể tạo vật tư');
  }
});

router.put('/vat-tu/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const body = req.body || {};
    const existing = await queryOne('SELECT * FROM vat_tu WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });

    // Không cho đổi mã qua form sửa — giữ mã hiện có
    const ma = String(existing.ma_vat_tu || '').trim();
    const tens = normalizeTenFields(body, existing);
    const dvt = String(
      body.don_vi_tinh !== undefined ? body.don_vi_tinh : existing.don_vi_tinh || '',
    ).trim();
    if (!tens.ten_vat_tu) {
      return res.status(400).json({ error: 'Thiếu tên vật tư' });
    }
    if (!dvt) {
      return res.status(400).json({ error: 'Thiếu đơn vị tính' });
    }

    const tonKho =
      body.ton_kho !== undefined ? Number(body.ton_kho) || 0 : Number(existing.ton_kho) || 0;

    await query(
      `UPDATE vat_tu
       SET ten_vat_tu=?, ten_theo_hop_dong_mua=?,
           don_vi_tinh=?, ton_kho=?
       WHERE id=?`,
      [tens.ten_vat_tu, tens.ten_theo_hop_dong_mua, dvt, tonKho, id],
    );
    return res.json({ success: true });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Mã vật tư đã tồn tại' });
    }
    return dbErrorResponse(res, err, 'Không thể cập nhật vật tư');
  }
});

router.delete('/vat-tu/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const used = await queryOne(
      `SELECT
         (SELECT COUNT(*) FROM hoa_don_nhap_chi_tiet WHERE vat_tu_id = ?) +
         (SELECT COUNT(*) FROM phieu_nhap_hang_chi_tiet WHERE vat_tu_id = ?) +
         (SELECT COUNT(*) FROM hop_dong_mua_chi_tiet WHERE vat_tu_id = ?) +
         (SELECT COUNT(*) FROM hop_dong_chi_tiet_thanh_phan WHERE vat_tu_id = ?) +
         (SELECT COUNT(*) FROM ton_kho_phat_sinh WHERE vat_tu_id = ?) AS cnt,
         (SELECT COALESCE(ton_kho, 0) FROM vat_tu WHERE id = ?) AS ton_kho`,
      [id, id, id, id, id, id],
    );
    if (Number(used?.cnt) > 0 || Math.abs(Number(used?.ton_kho) || 0) > 1e-9) {
      return res.status(400).json({
        error:
          'Không thể xóa: vật tư đã có phát sinh nhập/xuất hoặc đang gắn hóa đơn / phiếu nhập / hợp đồng',
      });
    }
    await query('DELETE FROM vat_tu WHERE id = ?', [id]);
    return res.json({ success: true });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể xóa vật tư');
  }
});

export default router;
