import { Router } from 'express';
import { query, queryOne } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import { parsePaging, sqlLimitOffset } from '../utils/pagination.js';
import { resolveVatTuIdForChiTiet } from '../utils/vatTuResolve.js';
import { nextSoChungTu } from '../utils/soChungTu.js';
import { applyTonKhoMovement } from '../utils/tonKho.js';
import { toSqlLikePattern } from '../utils/searchLike.js';

const router = Router();

function insertId(result) {
  return Number(result?.insertId ?? result?.[0]?.insertId);
}

/**
 * Khi sửa HĐN: chỉ cập nhật tên/ĐV/vat_tu trên dòng HĐM liên kết.
 * Không đồng bộ phiếu nhập (HĐN ↔ HĐM; PNH độc lập qua HĐM).
 */
async function syncLinkedHdmLinesFromHdn(chiTiet) {
  const lines = (chiTiet || []).filter(
    (ct) => Number(ct.vat_tu_id) > 0 && Number(ct.hop_dong_mua_chi_tiet_id) > 0,
  );
  for (const ct of lines) {
    const hdmctId = Number(ct.hop_dong_mua_chi_tiet_id);
    const donVi = String(ct.don_vi || '').trim();
    const tenHdn = String(ct.ten_tren_hoa_don || '').trim();
    await query(
      `UPDATE hop_dong_mua_chi_tiet
       SET vat_tu_id = ?,
           don_vi = CASE WHEN ? <> '' THEN ? ELSE don_vi END,
           ten_tren_hoa_don = CASE WHEN ? <> '' THEN ? ELSE ten_tren_hoa_don END
       WHERE id = ?`,
      [Number(ct.vat_tu_id), donVi, donVi, tenHdn, tenHdn, hdmctId],
    );
  }
  return { synced_hdm_lines: lines.length };
}

/**
 * Chặn gắn dòng HĐN sang HĐM khác trong khi HĐ header còn cùng VT chưa xuất hết.
 * (Tránh HĐN 1 mã VT hiện trên 2 HĐ mua vì header ≠ dòng chi tiết.)
 */
async function assertHdnHeaderLineConsistency(headerHdmId, chiTiet, excludeHdnId = null) {
  const headerId = Number(headerHdmId) || 0;
  if (!(headerId > 0)) return;

  const exclude = Number(excludeHdnId) > 0 ? Number(excludeHdnId) : 0;
  for (const ct of chiTiet || []) {
    const hdmctId = Number(ct.hop_dong_mua_chi_tiet_id);
    if (!(hdmctId > 0)) continue;

    const row = await queryOne(
      `SELECT ct.id, ct.hop_dong_mua_id, ct.vat_tu_id, ct.ten_san_pham, hdm.so_hop_dong
       FROM hop_dong_mua_chi_tiet ct
       INNER JOIN hop_dong_mua hdm ON hdm.id = ct.hop_dong_mua_id
       WHERE ct.id = ?`,
      [hdmctId],
    );
    if (!row) {
      const err = new Error(`Không tìm thấy dòng HĐ mua #${hdmctId}`);
      err.status = 400;
      throw err;
    }
    if (Number(row.hop_dong_mua_id) === headerId) continue;
    if (!(Number(row.vat_tu_id) > 0)) continue;

    const alt = await queryOne(
      `SELECT
         ct.id,
         ct.ten_san_pham,
         hdm.so_hop_dong,
         COALESCE(nhap.da_nhap, 0) - COALESCE(xuat.da_xuat, 0) AS con_lai
       FROM hop_dong_mua_chi_tiet ct
       INNER JOIN hop_dong_mua hdm ON hdm.id = ct.hop_dong_mua_id
       LEFT JOIN (
         SELECT pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id, SUM(pnhct.so_luong) AS da_nhap
         FROM phieu_nhap_hang_chi_tiet pnhct
         WHERE pnhct.hop_dong_mua_chi_tiet_id IS NOT NULL
         GROUP BY pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id
       ) nhap ON nhap.hop_dong_mua_chi_tiet_id = ct.id AND nhap.vat_tu_id <=> ct.vat_tu_id
       LEFT JOIN (
         SELECT hdnct.hop_dong_mua_chi_tiet_id, SUM(hdnct.so_luong) AS da_xuat
         FROM hoa_don_nhap_chi_tiet hdnct
         WHERE hdnct.hop_dong_mua_chi_tiet_id IS NOT NULL
           ${exclude > 0 ? 'AND hdnct.hoa_don_nhap_id <> ?' : ''}
         GROUP BY hdnct.hop_dong_mua_chi_tiet_id
       ) xuat ON xuat.hop_dong_mua_chi_tiet_id = ct.id
       WHERE ct.hop_dong_mua_id = ?
         AND ct.vat_tu_id = ?
         AND ct.id <> ?
       HAVING con_lai > 1e-9
       LIMIT 1`,
      exclude > 0
        ? [exclude, headerId, Number(row.vat_tu_id), hdmctId]
        : [headerId, Number(row.vat_tu_id), hdmctId],
    );
    if (alt) {
      const ten = row.ten_san_pham || `#${hdmctId}`;
      const err = new Error(
        `Dòng «${ten}» đang gắn HĐ ${row.so_hop_dong} nhưng HĐ đang chọn (${alt.so_hop_dong}) còn cùng vật tư chưa xuất hết. Hãy gắn đúng dòng của HĐ đang chọn (hoặc bỏ HĐ header nếu cố ý bổ sung HĐ khác).`,
      );
      err.status = 400;
      throw err;
    }
  }
}

/**
 * Mọi dòng HĐN có SL > 0 phải gắn hop_dong_mua_chi_tiet_id.
 * Khi sửa hóa đơn cũ: giữ dòng chưa gắn nếu tổng SL theo vat_tu_id không tăng.
 */
async function assertHdnLinesLinked(chiTiet, excludeHdnId) {
  const unlinkedByVt = new Map();
  for (const ct of chiTiet || []) {
    const sl = Number(ct.so_luong) || 0;
    if (!(sl > 0)) continue;
    if (Number(ct.hop_dong_mua_chi_tiet_id) > 0) continue;
    const vtKey = Number(ct.vat_tu_id) || 0;
    unlinkedByVt.set(vtKey, (unlinkedByVt.get(vtKey) || 0) + sl);
  }
  if (!unlinkedByVt.size) return;

  const exclude = Number(excludeHdnId) || 0;
  if (!(exclude > 0)) {
    const err = new Error(
      'Mỗi dòng hóa đơn nhập có số lượng lớn hơn 0 phải gắn dòng hợp đồng mua',
    );
    err.status = 400;
    throw err;
  }

  const oldRows = await query(
    `SELECT vat_tu_id, COALESCE(SUM(so_luong), 0) AS so_luong
     FROM hoa_don_nhap_chi_tiet
     WHERE hoa_don_nhap_id = ?
       AND (hop_dong_mua_chi_tiet_id IS NULL OR hop_dong_mua_chi_tiet_id <= 0)
       AND so_luong > 0
     GROUP BY vat_tu_id`,
    [exclude],
  );
  const oldByVt = new Map();
  for (const r of oldRows || []) {
    oldByVt.set(Number(r.vat_tu_id) || 0, Number(r.so_luong) || 0);
  }
  for (const [vtKey, qty] of unlinkedByVt.entries()) {
    const oldQty = oldByVt.get(vtKey) || 0;
    if (qty > oldQty + 1e-9) {
      const err = new Error(
        'Không thể thêm mới hoặc tăng số lượng dòng hóa đơn chưa gắn dòng hợp đồng mua. Hãy gắn dòng HĐ mua trước.',
      );
      err.status = 400;
      throw err;
    }
  }
}

/**
 * SL HĐN trên mỗi dòng HĐM ≤ đã nhập (PNH) − đã xuất HĐN (trừ hóa đơn đang sửa).
 */
async function assertHdnQtyWithinNhap(chiTiet, excludeHdnId = null) {
  const byLine = new Map();
  for (const ct of chiTiet || []) {
    const hdmctId = Number(ct.hop_dong_mua_chi_tiet_id);
    if (!(hdmctId > 0)) continue;
    const sl = Number(ct.so_luong) || 0;
    if (sl <= 0) continue;
    byLine.set(hdmctId, (byLine.get(hdmctId) || 0) + sl);
  }
  if (!byLine.size) return;

  const exclude = Number(excludeHdnId) > 0 ? Number(excludeHdnId) : 0;
  for (const [hdmctId, need] of byLine) {
    const row = await queryOne(
      `SELECT
         ct.ten_san_pham,
         hdm.so_hop_dong,
         COALESCE(nhap.da_nhap, 0) AS da_nhap,
         COALESCE(xuat.da_xuat, 0) AS da_xuat
       FROM hop_dong_mua_chi_tiet ct
       INNER JOIN hop_dong_mua hdm ON hdm.id = ct.hop_dong_mua_id
       LEFT JOIN (
         SELECT pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id, SUM(pnhct.so_luong) AS da_nhap
         FROM phieu_nhap_hang_chi_tiet pnhct
         INNER JOIN phieu_nhap_hang pnh ON pnh.id = pnhct.phieu_nhap_hang_id
         WHERE pnhct.hop_dong_mua_chi_tiet_id IS NOT NULL
         GROUP BY pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id
       ) nhap ON nhap.hop_dong_mua_chi_tiet_id = ct.id AND nhap.vat_tu_id <=> ct.vat_tu_id
       LEFT JOIN (
         SELECT hdnct.hop_dong_mua_chi_tiet_id, SUM(hdnct.so_luong) AS da_xuat
         FROM hoa_don_nhap_chi_tiet hdnct
         WHERE hdnct.hop_dong_mua_chi_tiet_id IS NOT NULL
           ${exclude > 0 ? 'AND hdnct.hoa_don_nhap_id <> ?' : ''}
         GROUP BY hdnct.hop_dong_mua_chi_tiet_id
       ) xuat ON xuat.hop_dong_mua_chi_tiet_id = ct.id
       WHERE ct.id = ?`,
      exclude > 0 ? [exclude, hdmctId] : [hdmctId],
    );
    if (!row) {
      const err = new Error(`Không tìm thấy dòng HĐ mua #${hdmctId}`);
      err.status = 400;
      throw err;
    }
    const available = Math.max(0, (Number(row.da_nhap) || 0) - (Number(row.da_xuat) || 0));
    if (need > available + 1e-9) {
      const ten = row.ten_san_pham || `#${hdmctId}`;
      const err = new Error(
        `Dòng «${ten}» (HĐ ${row.so_hop_dong}): SL hóa đơn ${need} vượt quá còn xuất được ${available} (đã nhập − đã xuất HĐN)`,
      );
      err.status = 400;
      throw err;
    }
  }
}

async function findHoaDonNhapTrungSo(soHoaDon, nhaCungCapId, excludeId = null) {
  const so = String(soHoaDon || '').trim();
  if (!so) return null;
  const conditions = ['TRIM(hdn.so_hoa_don) = ?'];
  const params = [so];
  const nccId = Number(nhaCungCapId);
  if (nccId > 0) {
    conditions.push('hdn.nha_cung_cap_id = ?');
    params.push(nccId);
  }
  if (excludeId != null && Number(excludeId) > 0) {
    conditions.push('hdn.id <> ?');
    params.push(Number(excludeId));
  }
  return queryOne(
    `SELECT hdn.id, hdn.so_hoa_don, hdn.ngay_nhap, hdn.nha_cung_cap_id
     FROM hoa_don_nhap hdn
     WHERE ${conditions.join(' AND ')}
     LIMIT 1`,
    params,
  );
}

async function insertChiTiet(hdnId, chiTiet) {
  for (const ct of chiTiet || []) {
    const hdmctId = Number(ct.hop_dong_mua_chi_tiet_id) > 0 ? Number(ct.hop_dong_mua_chi_tiet_id) : null;
    const tenHdn = String(ct.ten_tren_hoa_don || '').trim() || null;
    const donVi = String(ct.don_vi || '').trim() || null;
    const thueSuat = ct.thue_suat != null && ct.thue_suat !== '' ? Number(ct.thue_suat) : 10;
    await query(
      `INSERT INTO hoa_don_nhap_chi_tiet
        (hoa_don_nhap_id, vat_tu_id, hop_dong_mua_chi_tiet_id, ten_tren_hoa_don, don_vi, so_luong, don_gia, thue_suat, thanh_tien)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        hdnId,
        ct.vat_tu_id,
        hdmctId,
        tenHdn,
        donVi,
        ct.so_luong || 0,
        ct.don_gia || 0,
        Number.isFinite(thueSuat) ? thueSuat : 10,
        ct.thanh_tien || 0,
      ],
    );
    // Cập nhật tên trên HĐ (không đụng tên theo hợp đồng)
    if (hdmctId && tenHdn) {
      await query(
        `UPDATE hop_dong_mua_chi_tiet SET ten_tren_hoa_don = ? WHERE id = ?`,
        [tenHdn, hdmctId],
      );
    }
  }
}

/** Chỉ chứng từ giá/VAT — không đụng tồn kho. */
router.get('/hoa-don-nhap', async (req, res) => {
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
      ngay_nhap: 'UNIX_TIMESTAMP(hdn.ngay_nhap)',
      so_hoa_don: 'hdn.so_hoa_don',
      ten_nha_cung_cap: 'ncc.ten_nha_cung_cap',
      so_hop_dong_mua: 'hdm.so_hop_dong',
      ten_du_an: 'hdm.ten_du_an',
      tong_tien: 'hdn.tong_tien',
    };
    const sortExpr = sortMap[sortByRaw] || sortMap.ngay_nhap;
    const sortDir = sortDirRaw === 'asc' ? 'ASC' : 'DESC';

    const conditions = [];
    const params = [];
    const like = toSqlLikePattern(search);
    if (like) {
      conditions.push('hdn.so_hoa_don LIKE ?');
      params.push(like);
    }
    if (nccId) {
      conditions.push('hdn.nha_cung_cap_id = ?');
      params.push(nccId);
    }
    if (hdmId) {
      // Header HĐ chính hoặc dòng bổ sung thuộc HĐ này
      conditions.push(`(
        hdn.hop_dong_mua_id = ?
        OR EXISTS (
          SELECT 1
          FROM hoa_don_nhap_chi_tiet hdnct
          INNER JOIN hop_dong_mua_chi_tiet ct ON ct.id = hdnct.hop_dong_mua_chi_tiet_id
          WHERE hdnct.hoa_don_nhap_id = hdn.id AND ct.hop_dong_mua_id = ?
        )
      )`);
      params.push(hdmId, hdmId);
    }
    if (dateFrom) {
      conditions.push('hdn.ngay_nhap >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push('hdn.ngay_nhap <= ?');
      params.push(dateTo);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countRow = await queryOne(
      `SELECT COUNT(*) AS total
       FROM hoa_don_nhap hdn
       LEFT JOIN nha_cung_cap ncc ON hdn.nha_cung_cap_id = ncc.id
       LEFT JOIN hop_dong_mua hdm ON hdn.hop_dong_mua_id = hdm.id
       ${where}`,
      params,
    );
    const rows = await query(
      `SELECT hdn.*, ncc.ten_nha_cung_cap, hdm.so_hop_dong AS so_hop_dong_mua,
              hdm.ten_du_an AS ten_du_an,
              (
                SELECT GROUP_CONCAT(DISTINCT hdm2.so_hop_dong ORDER BY hdm2.id SEPARATOR ', ')
                FROM hoa_don_nhap_chi_tiet hdnct
                INNER JOIN hop_dong_mua_chi_tiet ct ON ct.id = hdnct.hop_dong_mua_chi_tiet_id
                INNER JOIN hop_dong_mua hdm2 ON hdm2.id = ct.hop_dong_mua_id
                WHERE hdnct.hoa_don_nhap_id = hdn.id
              ) AS so_hop_dong_mua_lien_quan,
              (
                SELECT GROUP_CONCAT(DISTINCT hdm2.id ORDER BY hdm2.id SEPARATOR ',')
                FROM hoa_don_nhap_chi_tiet hdnct
                INNER JOIN hop_dong_mua_chi_tiet ct ON ct.id = hdnct.hop_dong_mua_chi_tiet_id
                INNER JOIN hop_dong_mua hdm2 ON hdm2.id = ct.hop_dong_mua_id
                WHERE hdnct.hoa_don_nhap_id = hdn.id
              ) AS hop_dong_mua_ids_lien_quan
       FROM hoa_don_nhap hdn
       LEFT JOIN nha_cung_cap ncc ON hdn.nha_cung_cap_id = ncc.id
       LEFT JOIN hop_dong_mua hdm ON hdn.hop_dong_mua_id = hdm.id
       ${where}
       ORDER BY ${sortExpr} ${sortDir}, hdn.id DESC
       ${sqlLimitOffset(limit, offset)}`,
      params,
    );
    return res.json({
      data: rows,
      total: countRow?.total || 0,
      page,
      limit,
      sort_by: sortByRaw in sortMap ? sortByRaw : 'ngay_nhap',
      sort_dir: sortDir.toLowerCase(),
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải hóa đơn nhập');
  }
});

router.get('/hoa-don-nhap-by', async (req, res) => {
  try {
    const nccId = String(req.query.nha_cung_cap_id || '');
    if (!nccId) return res.json({ data: [] });
    const rows = await query(
      `SELECT hdn.*, ncc.ten_nha_cung_cap
       FROM hoa_don_nhap hdn
       LEFT JOIN nha_cung_cap ncc ON hdn.nha_cung_cap_id = ncc.id
       WHERE hdn.nha_cung_cap_id = ?
       ORDER BY UNIX_TIMESTAMP(hdn.ngay_nhap) DESC, hdn.id DESC`,
      [nccId],
    );
    return res.json({ data: rows });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải hóa đơn nhập theo NCC');
  }
});

/** Kiểm tra số hóa đơn đã tồn tại chưa (trước khi lưu). */
router.get('/hoa-don-nhap/kiem-tra-so', async (req, res) => {
  try {
    const so = String(req.query.so_hoa_don || req.query.so || '').trim();
    const excludeId = req.query.exclude_id ? Number(req.query.exclude_id) : null;
    const nccId = req.query.nha_cung_cap_id ? Number(req.query.nha_cung_cap_id) : null;
    if (!so) return res.json({ exists: false, data: null });

    const conditions = ['TRIM(hdn.so_hoa_don) = ?'];
    const params = [so];
    if (nccId > 0) {
      conditions.push('hdn.nha_cung_cap_id = ?');
      params.push(nccId);
    }
    if (excludeId > 0) {
      conditions.push('hdn.id <> ?');
      params.push(excludeId);
    }

    const row = await queryOne(
      `SELECT hdn.id, hdn.so_hoa_don, hdn.ngay_nhap, hdn.nha_cung_cap_id, ncc.ten_nha_cung_cap
       FROM hoa_don_nhap hdn
       LEFT JOIN nha_cung_cap ncc ON ncc.id = hdn.nha_cung_cap_id
       WHERE ${conditions.join(' AND ')}
       LIMIT 1`,
      params,
    );
    return res.json({ exists: !!row, data: row || null });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể kiểm tra số hóa đơn nhập');
  }
});

router.get('/hoa-don-nhap/:id', async (req, res) => {
  try {
    const hdn = await queryOne(
      `SELECT hdn.*, ncc.ten_nha_cung_cap, hdm.so_hop_dong AS so_hop_dong_mua
       FROM hoa_don_nhap hdn
       LEFT JOIN nha_cung_cap ncc ON hdn.nha_cung_cap_id = ncc.id
       LEFT JOIN hop_dong_mua hdm ON hdn.hop_dong_mua_id = hdm.id
       WHERE hdn.id = ?`,
      [req.params.id],
    );
    if (!hdn) return res.status(404).json({ error: 'Not found' });
    const chiTiet = await query(
      `SELECT ct.*,
              vt.ma_vat_tu, vt.ten_vat_tu, vt.don_vi_tinh, vt.ton_kho,
              COALESCE(NULLIF(ct.don_vi, ''), vt.don_vi_tinh, hdmct.don_vi, '') AS don_vi_hien_thi,
              hdmct.ten_san_pham AS ten_theo_hop_dong,
              hdmct.hop_dong_mua_id,
              hdm.so_hop_dong
       FROM hoa_don_nhap_chi_tiet ct
       LEFT JOIN vat_tu vt ON vt.id = ct.vat_tu_id
       LEFT JOIN hop_dong_mua_chi_tiet hdmct ON hdmct.id = ct.hop_dong_mua_chi_tiet_id
       LEFT JOIN hop_dong_mua hdm ON hdm.id = hdmct.hop_dong_mua_id
       WHERE ct.hoa_don_nhap_id = ?
       ORDER BY ct.id`,
      [req.params.id],
    );
    const shaped = chiTiet.map((ct) => ({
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
    }));
    // PNH liên kết qua HĐM (không còn hoa_don_nhap_id 1-1)
    const phieuNhapList = hdn.hop_dong_mua_id
      ? await query(
          `SELECT id, so_phieu, ngay_nhap, hop_dong_mua_id, ghi_chu
           FROM phieu_nhap_hang
           WHERE hop_dong_mua_id = ?
           ORDER BY ngay_nhap DESC, id DESC`,
          [hdn.hop_dong_mua_id],
        )
      : [];
    return res.json({
      data: {
        ...hdn,
        nha_cung_cap: hdn.ten_nha_cung_cap
          ? { id: hdn.nha_cung_cap_id, ten_nha_cung_cap: hdn.ten_nha_cung_cap }
          : undefined,
        chi_tiet: shaped,
        phieu_nhap_hang: null,
        phieu_nhap_hang_list: phieuNhapList || [],
      },
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải hóa đơn nhập');
  }
});

function foldTenHang(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function tenSimilarity(a, b) {
  const fa = foldTenHang(a);
  const fb = foldTenHang(b);
  if (!fa || !fb) return 0;
  if (fa === fb) return 1;
  if (fa.includes(fb) || fb.includes(fa)) {
    const shorter = Math.min(fa.length, fb.length);
    const longer = Math.max(fa.length, fb.length);
    return 0.55 + 0.35 * (shorter / longer);
  }
  const wa = new Set(fa.split(' ').filter(Boolean));
  const wb = new Set(fb.split(' ').filter(Boolean));
  if (!wa.size || !wb.size) return 0;
  let inter = 0;
  for (const w of wa) if (wb.has(w)) inter += 1;
  return (inter / Math.max(wa.size, wb.size)) * 0.7;
}

/**
 * Gợi ý HĐ mua khớp XML theo NCC + tên hàng (còn SL = đã nhập − đã xuất HĐN).
 * POST /hoa-don-nhap/goi-y-lien-ket
 * Body: { nha_cung_cap_id, chi_tiet: [{ ten, so_luong, don_gia }] }
 */
router.post('/hoa-don-nhap/goi-y-lien-ket', async (req, res) => {
  try {
    const body = req.body || {};
    const nccId = Number(body.nha_cung_cap_id);
    if (!(nccId > 0)) {
      return res.status(400).json({ error: 'Thiếu nhà cung cấp' });
    }
    const xmlLines = (body.chi_tiet || [])
      .map((ct, idx) => ({
        idx,
        ten: String(ct.ten || ct.ten_tren_hoa_don || ct.ten_san_pham || '').trim(),
        so_luong: Number(ct.so_luong) || 0,
        don_gia: Number(ct.don_gia) || 0,
      }))
      .filter((ct) => ct.ten);

    const hdms = await query(
      `SELECT hdm.id, hdm.so_hop_dong, hdm.ngay_ky, hdm.nha_cung_cap_id
       FROM hop_dong_mua hdm
       WHERE hdm.nha_cung_cap_id = ?
       ORDER BY hdm.ngay_ky DESC, hdm.id DESC
       LIMIT 40`,
      [nccId],
    );

    const suggestions = [];
    /** HĐ mua khớp tên XML nhưng chưa nhập kho (không còn SL xuất HĐN). */
    const canhBaoChuaNhap = [];

    function matchLinesAgainst(pool, xmlLinesIn) {
      const used = new Set();
      const lineMatches = [];
      let scoreSum = 0;
      for (const xl of xmlLinesIn) {
        let best = null;
        for (const ct of pool) {
          if (used.has(ct.hop_dong_mua_chi_tiet_id)) continue;
          const candidates = [ct.ten_tren_hoa_don, ct.ten_san_pham, ct.ten_vat_tu].filter(Boolean);
          let sim = 0;
          for (const name of candidates) sim = Math.max(sim, tenSimilarity(xl.ten, name));
          if (sim < 0.45) continue;
          const daNhap = Number(ct.so_luong_da_nhap) || 0;
          const daXuat = Number(ct.so_luong_da_xuat_hoa_don) || 0;
          const conLai = Math.max(0, daNhap - daXuat);
          const slXml = xl.so_luong || 0;
          let qtyBonus = 0;
          if (slXml > 0 && conLai > 0) {
            const ratio = Math.min(slXml, conLai) / Math.max(slXml, conLai);
            qtyBonus = ratio >= 0.95 ? 0.15 : ratio >= 0.7 ? 0.08 : 0;
          }
          const score = Math.min(1, sim + qtyBonus);
          if (!best || score > best.score) {
            best = {
              score,
              xml_idx: xl.idx,
              xml_ten: xl.ten,
              xml_so_luong: xl.so_luong,
              xml_don_gia: xl.don_gia,
              hop_dong_mua_chi_tiet_id: Number(ct.hop_dong_mua_chi_tiet_id),
              vat_tu_id: ct.vat_tu_id ? Number(ct.vat_tu_id) : null,
              ten_theo_hop_dong: ct.ten_san_pham || '',
              ten_tren_hoa_don: ct.ten_tren_hoa_don || '',
              don_vi: ct.don_vi || '',
              so_luong_con_lai: conLai,
              so_luong_da_nhap: daNhap,
              ma_vat_tu: ct.ma_vat_tu || '',
            };
          }
        }
        if (best) {
          used.add(best.hop_dong_mua_chi_tiet_id);
          lineMatches.push(best);
          scoreSum += best.score;
        }
      }
      const coverage = xmlLinesIn.length ? lineMatches.length / xmlLinesIn.length : 0;
      const avg = scoreSum / Math.max(lineMatches.length, 1);
      const score = Math.max(0, coverage * 0.55 + avg * 0.45);
      return { lineMatches, coverage, score };
    }

    for (const hdm of hdms || []) {
      const chiTiet = await query(
        `SELECT
           ct.id AS hop_dong_mua_chi_tiet_id,
           ct.vat_tu_id,
           ct.ten_san_pham,
           ct.ten_tren_hoa_don,
           ct.don_vi,
           ct.so_luong,
           ct.don_gia,
           ct.thue_suat,
           vt.ma_vat_tu,
           vt.ten_vat_tu,
           COALESCE(nhap.da_nhap, 0) AS so_luong_da_nhap,
           COALESCE(xuat.da_xuat, 0) AS so_luong_da_xuat_hoa_don
         FROM hop_dong_mua_chi_tiet ct
         LEFT JOIN vat_tu vt ON vt.id = ct.vat_tu_id
         LEFT JOIN (
           SELECT pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id, SUM(pnhct.so_luong) AS da_nhap
           FROM phieu_nhap_hang_chi_tiet pnhct
           INNER JOIN phieu_nhap_hang pnh ON pnh.id = pnhct.phieu_nhap_hang_id
           WHERE pnhct.hop_dong_mua_chi_tiet_id IS NOT NULL
           GROUP BY pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id
         ) nhap ON nhap.hop_dong_mua_chi_tiet_id = ct.id AND nhap.vat_tu_id <=> ct.vat_tu_id
         LEFT JOIN (
           SELECT hdnct.hop_dong_mua_chi_tiet_id, SUM(hdnct.so_luong) AS da_xuat
           FROM hoa_don_nhap_chi_tiet hdnct
           WHERE hdnct.hop_dong_mua_chi_tiet_id IS NOT NULL
           GROUP BY hdnct.hop_dong_mua_chi_tiet_id
         ) xuat ON xuat.hop_dong_mua_chi_tiet_id = ct.id
         WHERE ct.hop_dong_mua_id = ?
         ORDER BY ct.id`,
        [hdm.id],
      );
      if (!chiTiet.length || !xmlLines.length) continue;

      const hdmChiTiet = chiTiet.map((r) => {
        const daNhap = Number(r.so_luong_da_nhap) || 0;
        const daXuat = Number(r.so_luong_da_xuat_hoa_don) || 0;
        const sl = Number(r.so_luong) || 0;
        const dg = Number(r.don_gia) || 0;
        return {
          id: Number(r.hop_dong_mua_chi_tiet_id),
          ma_vat_tu: r.ma_vat_tu || '',
          ten_vat_tu: r.ten_vat_tu || '',
          ten_san_pham: r.ten_san_pham || '',
          ten_tren_hoa_don: r.ten_tren_hoa_don || '',
          don_vi: r.don_vi || '',
          so_luong: sl,
          don_gia: dg,
          thue_suat: r.thue_suat != null ? Number(r.thue_suat) : 10,
          thanh_tien: sl * dg,
          vat_tu_id: r.vat_tu_id ? Number(r.vat_tu_id) : null,
          so_luong_da_nhap: daNhap,
          so_luong_da_xuat_hoa_don: daXuat,
          so_luong_con_lai: Math.max(0, daNhap - daXuat),
        };
      });

      const tongDaNhap = chiTiet.reduce((s, ct) => s + (Number(ct.so_luong_da_nhap) || 0), 0);
      const usable = chiTiet.filter(
        (ct) =>
          Math.max(0, (Number(ct.so_luong_da_nhap) || 0) - (Number(ct.so_luong_da_xuat_hoa_don) || 0)) >
          1e-9,
      );

      // Khớp tên trên toàn bộ dòng HĐ (kể cả chưa nhập) để cảnh báo
      const nameOnly = matchLinesAgainst(chiTiet, xmlLines);
      if (nameOnly.score >= 0.35 && nameOnly.lineMatches.length > 0 && usable.length === 0) {
        canhBaoChuaNhap.push({
          id: Number(hdm.id),
          so_hop_dong: hdm.so_hop_dong || '',
          ngay_ky: hdm.ngay_ky || null,
          coverage: Math.round(nameOnly.coverage * 1000) / 1000,
          score: Math.round(nameOnly.score * 1000) / 1000,
          tong_da_nhap: tongDaNhap,
          ly_do:
            tongDaNhap <= 1e-9
              ? 'chua_phieu_nhap'
              : 'het_sl_xuat_hoa_don',
          message:
            tongDaNhap <= 1e-9
              ? `HĐ mua ${hdm.so_hop_dong} khớp tên hàng nhưng chưa có phiếu nhập — hãy tạo phiếu nhập trước, không tạo HĐ mua mới.`
              : `HĐ mua ${hdm.so_hop_dong} khớp tên hàng nhưng đã xuất hết HĐN theo số lượng đã nhập.`,
          line_matches: nameOnly.lineMatches,
        });
        continue;
      }

      if (!usable.length) continue;

      const { lineMatches, coverage, score } = matchLinesAgainst(usable, xmlLines);
      if (score < 0.35 || lineMatches.length === 0) continue;

      suggestions.push({
        score: Math.round(score * 1000) / 1000,
        coverage: Math.round(coverage * 1000) / 1000,
        hop_dong_mua: {
          id: Number(hdm.id),
          so_hop_dong: hdm.so_hop_dong || '',
          ngay_ky: hdm.ngay_ky || null,
          chi_tiet: hdmChiTiet,
        },
        line_matches: lineMatches,
      });
    }

    suggestions.sort((a, b) => b.score - a.score);
    canhBaoChuaNhap.sort((a, b) => b.score - a.score);
    const top = suggestions.slice(0, 8);
    return res.json({
      data: top,
      goi_y_tao_moi: top.length === 0 || (top[0]?.score || 0) < 0.55,
      canh_bao_chua_nhap: canhBaoChuaNhap.slice(0, 8),
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể gợi ý liên kết HĐ mua');
  }
});

/**
 * Tạo đồng thời: HĐ mua → phiếu nhập (tăng tồn) → hóa đơn nhập.
 * POST /hoa-don-nhap/tao-dong-thoi
 */
router.post('/hoa-don-nhap/tao-dong-thoi', async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.nha_cung_cap_id) {
      return res.status(400).json({ error: 'Thiếu nhà cung cấp' });
    }
    if (!String(body.so_hoa_don || '').trim()) {
      return res.status(400).json({ error: 'Thiếu số hóa đơn' });
    }
    const trungCombo = await findHoaDonNhapTrungSo(body.so_hoa_don, body.nha_cung_cap_id);
    if (trungCombo) {
      return res.status(409).json({
        error: `Số hóa đơn «${String(body.so_hoa_don).trim()}» đã tồn tại trong hệ thống`,
        data: trungCombo,
      });
    }
    const ngay = body.ngay_nhap || new Date().toISOString().slice(0, 10);
    const lines = (body.chi_tiet || []).filter((ct) => {
      const ten = String(ct.ten_tren_hoa_don || ct.ten_san_pham || ct.ten_theo_hop_dong || '').trim();
      return ten && Number(ct.so_luong) > 0;
    });
    if (!lines.length) {
      return res.status(400).json({ error: 'Cần ít nhất một dòng vật tư' });
    }

    const resolved = [];
    for (const ct of lines) {
      const tenHd = String(ct.ten_theo_hop_dong || ct.ten_san_pham || ct.ten_tren_hoa_don || '').trim();
      const tenHdn = String(ct.ten_tren_hoa_don || tenHd).trim();
      const sl = Number(ct.so_luong) || 0;
      const dg = Number(ct.don_gia) || 0;
      const thue = ct.thue_suat != null && ct.thue_suat !== '' ? Number(ct.thue_suat) : 10;
      const thanhTienTruocThue = sl * dg;
      const thanhTienSauThue = thanhTienTruocThue * (1 + (Number.isFinite(thue) ? thue : 10) / 100);
      const vatTuId = await resolveVatTuIdForChiTiet({
        vat_tu_id: ct.vat_tu_id,
        ten_san_pham: tenHd,
        don_vi: ct.don_vi,
      });
      if (!vatTuId) {
        return res.status(400).json({ error: `Không tạo được vật tư cho «${tenHd}»` });
      }
      resolved.push({
        ten_san_pham: tenHd,
        ten_tren_hoa_don: tenHdn,
        vat_tu_id: vatTuId,
        don_vi: String(ct.don_vi || '').trim(),
        so_luong: sl,
        don_gia: dg,
        thue_suat: Number.isFinite(thue) ? thue : 10,
        thanh_tien_truoc_thue: thanhTienTruocThue,
        thanh_tien_sau_thue: thanhTienSauThue,
      });
    }

    const tongSauThue = resolved.reduce((s, r) => s + r.thanh_tien_sau_thue, 0);
    const soHopDong =
      String(body.so_hop_dong || '').trim() ||
      `HDM${ngay.replace(/-/g, '').slice(0, 6)}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`;

    // 1) Hợp đồng mua
    const hdmResult = await query(
      `INSERT INTO hop_dong_mua (so_hop_dong, ngay_ky, nha_cung_cap_id, tong_gia_tri, ghi_chu)
       VALUES (?, ?, ?, ?, ?)`,
      [
        soHopDong,
        ngay,
        body.nha_cung_cap_id,
        tongSauThue,
        body.ghi_chu || `Tạo kèm HĐN ${body.so_hoa_don}`,
      ],
    );
    const hdmId = insertId(hdmResult);
    const hdmctIds = [];
    for (const r of resolved) {
      const ctRes = await query(
        `INSERT INTO hop_dong_mua_chi_tiet
          (hop_dong_mua_id, ten_san_pham, ten_tren_hoa_don, vat_tu_id, don_vi, so_luong, don_gia, thue_suat, thanh_tien)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          hdmId,
          r.ten_san_pham,
          r.ten_tren_hoa_don,
          r.vat_tu_id,
          r.don_vi,
          r.so_luong,
          r.don_gia,
          r.thue_suat,
          r.thanh_tien_sau_thue,
        ],
      );
      hdmctIds.push(insertId(ctRes));
    }

    // 2) Phiếu nhập hàng + tăng tồn (chưa gắn HĐN)
    const nam = parseInt(String(ngay).slice(0, 4), 10) || new Date().getFullYear();
    const soPhieu =
      String(body.so_phieu || '').trim() ||
      (await nextSoChungTu(query, {
        table: 'phieu_nhap_hang',
        column: 'so_phieu',
        dateColumn: 'ngay_nhap',
        kyHieu: 'NH',
        nam,
      }));
    const pnhResult = await query(
      `INSERT INTO phieu_nhap_hang
        (so_phieu, ngay_nhap, nha_cung_cap_id, hop_dong_mua_id, hoa_don_nhap_id, ghi_chu)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        soPhieu,
        ngay,
        body.nha_cung_cap_id,
        hdmId,
        null,
        `Nhập theo HĐ ${soHopDong}`,
      ],
    );
    const pnhId = insertId(pnhResult);
    for (let i = 0; i < resolved.length; i++) {
      const r = resolved[i];
      const pnhctRes = await query(
        `INSERT INTO phieu_nhap_hang_chi_tiet
          (phieu_nhap_hang_id, vat_tu_id, hop_dong_mua_chi_tiet_id, so_luong, don_gia, ghi_chu)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [pnhId, r.vat_tu_id, hdmctIds[i], r.so_luong, null, ''],
      );
      const pnhctId = insertId(pnhctRes);
      await applyTonKhoMovement({
        vatTuId: r.vat_tu_id,
        loai: 'nhap',
        soLuong: r.so_luong,
        refType: 'phieu_nhap_hang',
        refId: pnhId,
        refChiTietId: pnhctId,
        ghiChu: `Nhập theo phiếu #${pnhId} (HĐM → PNH → HĐN)`,
      });
    }

    // 3) Hóa đơn nhập rồi gắn vào phiếu nhập
    const hdnResult = await query(
      `INSERT INTO hoa_don_nhap
        (so_hoa_don, ngay_nhap, nha_cung_cap_id, hop_dong_mua_id, tong_tien, ghi_chu)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        String(body.so_hoa_don).trim(),
        ngay,
        body.nha_cung_cap_id,
        hdmId,
        tongSauThue,
        body.ghi_chu || '',
      ],
    );
    const hdnId = insertId(hdnResult);
    const hdnChiTietPayload = resolved.map((r, i) => ({
      vat_tu_id: r.vat_tu_id,
      hop_dong_mua_chi_tiet_id: hdmctIds[i],
      ten_tren_hoa_don: r.ten_tren_hoa_don,
      don_vi: r.don_vi,
      so_luong: r.so_luong,
      don_gia: r.don_gia,
      thue_suat: r.thue_suat,
      thanh_tien: r.thanh_tien_truoc_thue,
    }));
    // PNH vừa tạo → da_nhap đã đủ; không gắn hoa_don_nhap_id
    await assertHdnQtyWithinNhap(hdnChiTietPayload, null);
    await insertChiTiet(hdnId, hdnChiTietPayload);

    const [hdm, hdn, pnh] = await Promise.all([
      queryOne('SELECT * FROM hop_dong_mua WHERE id = ?', [hdmId]),
      queryOne('SELECT * FROM hoa_don_nhap WHERE id = ?', [hdnId]),
      queryOne('SELECT * FROM phieu_nhap_hang WHERE id = ?', [pnhId]),
    ]);

    return res.json({
      data: {
        hop_dong_mua: hdm,
        hoa_don_nhap: hdn,
        phieu_nhap_hang: pnh,
      },
    });
  } catch (err) {
    if (err?.status) return res.status(err.status).json({ error: err.message });
    return dbErrorResponse(res, err, 'Không thể tạo đồng thời HĐ mua / phiếu nhập / HĐN');
  }
});

router.post('/hoa-don-nhap', async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.nha_cung_cap_id) {
      return res.status(400).json({ error: 'Thiếu nhà cung cấp' });
    }
    if (!String(body.so_hoa_don || '').trim()) {
      return res.status(400).json({ error: 'Thiếu số hóa đơn' });
    }
    const trung = await findHoaDonNhapTrungSo(body.so_hoa_don, body.nha_cung_cap_id);
    if (trung) {
      return res.status(409).json({
        error: `Số hóa đơn «${String(body.so_hoa_don).trim()}» đã tồn tại trong hệ thống`,
        data: trung,
      });
    }

    await assertHdnLinesLinked(body.chi_tiet, null);
    await assertHdnQtyWithinNhap(body.chi_tiet, null);
    await assertHdnHeaderLineConsistency(body.hop_dong_mua_id, body.chi_tiet, null);

    const result = await query(
      `INSERT INTO hoa_don_nhap
        (so_hoa_don, ngay_nhap, nha_cung_cap_id, hop_dong_mua_id, tong_tien, ghi_chu)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        body.so_hoa_don,
        body.ngay_nhap,
        body.nha_cung_cap_id,
        body.hop_dong_mua_id || null,
        body.tong_tien || 0,
        body.ghi_chu || '',
      ],
    );
    const hdnId = insertId(result);
    await insertChiTiet(hdnId, body.chi_tiet);

    const newRow = await queryOne('SELECT * FROM hoa_don_nhap WHERE id = ?', [hdnId]);
    return res.json({ data: newRow });
  } catch (err) {
    if (err?.status) return res.status(err.status).json({ error: err.message });
    return dbErrorResponse(res, err, 'Không thể tạo hóa đơn nhập');
  }
});

router.put('/hoa-don-nhap/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const body = req.body || {};
    if (!String(body.so_hoa_don || '').trim()) {
      return res.status(400).json({ error: 'Thiếu số hóa đơn' });
    }
    const trungPut = await findHoaDonNhapTrungSo(
      body.so_hoa_don,
      body.nha_cung_cap_id,
      id,
    );
    if (trungPut) {
      return res.status(409).json({
        error: `Số hóa đơn «${String(body.so_hoa_don).trim()}» đã tồn tại trong hệ thống`,
        data: trungPut,
      });
    }
    if (body.chi_tiet) {
      await assertHdnLinesLinked(body.chi_tiet, id);
      await assertHdnQtyWithinNhap(body.chi_tiet, id);
      await assertHdnHeaderLineConsistency(body.hop_dong_mua_id, body.chi_tiet, id);
    }
    await query(
      `UPDATE hoa_don_nhap
       SET so_hoa_don=?, ngay_nhap=?, nha_cung_cap_id=?, hop_dong_mua_id=?, tong_tien=?, ghi_chu=?
       WHERE id=?`,
      [
        body.so_hoa_don,
        body.ngay_nhap,
        body.nha_cung_cap_id,
        body.hop_dong_mua_id || null,
        body.tong_tien || 0,
        body.ghi_chu || '',
        id,
      ],
    );
    if (body.chi_tiet) {
      await query('DELETE FROM hoa_don_nhap_chi_tiet WHERE hoa_don_nhap_id = ?', [id]);
      await insertChiTiet(id, body.chi_tiet);
      const sync = await syncLinkedHdmLinesFromHdn(body.chi_tiet);
      return res.json({ success: true, sync });
    }
    return res.json({ success: true });
  } catch (err) {
    if (err?.status) return res.status(err.status).json({ error: err.message });
    return dbErrorResponse(res, err, 'Không thể cập nhật hóa đơn nhập');
  }
});

router.delete('/hoa-don-nhap/:id', async (req, res) => {
  try {
    const id = req.params.id;
    await query('DELETE FROM hoa_don_nhap_chi_tiet WHERE hoa_don_nhap_id = ?', [id]);
    await query('DELETE FROM hoa_don_nhap WHERE id = ?', [id]);
    return res.json({ success: true });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể xóa hóa đơn nhập');
  }
});

export default router;
