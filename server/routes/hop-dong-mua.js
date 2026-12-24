import { Router } from 'express';
import { query, queryOne } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import { parsePaging, sqlLimitOffset } from '../utils/pagination.js';
import { resolveVatTuIdForChiTiet } from '../utils/vatTuResolve.js';
import { toSqlLikePattern } from '../utils/searchLike.js';
import {
  loadLinkedChungTu,
  assertCanSyncLinkedChungTu,
  syncLinkedChungTuFromHopDongMua,
  linkedContractPriceOrQtyChanged,
  linkedOldLineQtyOverInvoice,
  deleteLinkedHoaDonNhap,
} from '../utils/hopDongMuaSyncChungTu.js';

const router = Router();

function insertId(result) {
  return Number(result?.insertId ?? result?.[0]?.insertId);
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/** Khi đã có phiếu nhập hoặc hóa đơn nhập: được sửa đơn giá, số lượng, đơn vị. VAT dòng cũ và xóa dòng cũ vẫn khóa. */
export async function assertLinkedLineFieldsLocked(hdmId, chiTiet) {
  const linked = await loadLinkedChungTu(hdmId);
  if (!linked.phieu_nhap.length && !linked.hoa_don_nhap.length) return;

  const oldRows = await query(
    `SELECT id, thue_suat
     FROM hop_dong_mua_chi_tiet
     WHERE hop_dong_mua_id = ?`,
    [hdmId],
  );
  const oldById = new Map((oldRows || []).map((r) => [Number(r.id), r]));
  const seen = new Set();
  const message =
    'Hợp đồng mua đã có phiếu nhập hoặc hóa đơn nhập. Không được sửa VAT dòng cũ hoặc xóa dòng cũ. Được sửa đơn giá, số lượng, đơn vị và thêm dòng mới.';

  for (const ct of chiTiet || []) {
    const id = Number(ct.id) || 0;
    if (!(id > 0)) continue;
    if (!oldById.has(id) || seen.has(id)) {
      throw httpError(400, message);
    }
    seen.add(id);
    const old = oldById.get(id);
    if (Number(ct.thue_suat ?? 10) !== Number(old.thue_suat ?? 10)) {
      throw httpError(400, message);
    }
  }

  if (seen.size !== oldById.size) {
    throw httpError(400, message);
  }
}

async function enrichChiTietWithNhap(hdmId, chiTiet) {
  if (!chiTiet?.length) return [];
  const nhapRows = await query(
    `SELECT pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id, SUM(pnhct.so_luong) AS so_luong_da_nhap
     FROM phieu_nhap_hang_chi_tiet pnhct
     INNER JOIN phieu_nhap_hang pnh ON pnh.id = pnhct.phieu_nhap_hang_id
     WHERE pnh.hop_dong_mua_id = ?
     GROUP BY pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id`,
    [hdmId],
  );
  const byHdmctVt = new Map();
  const byVatTu = new Map();
  for (const r of nhapRows) {
    const qty = Number(r.so_luong_da_nhap) || 0;
    if (r.hop_dong_mua_chi_tiet_id) {
      const k = `${Number(r.hop_dong_mua_chi_tiet_id)}:${Number(r.vat_tu_id) || 0}`;
      byHdmctVt.set(k, (byHdmctVt.get(k) || 0) + qty);
    } else if (r.vat_tu_id) {
      const k = Number(r.vat_tu_id);
      byVatTu.set(k, (byVatTu.get(k) || 0) + qty);
    }
  }

  return chiTiet.map((ct) => {
    const fromLine = byHdmctVt.get(`${Number(ct.id)}:${Number(ct.vat_tu_id) || 0}`) || 0;
    const fromVt = ct.vat_tu_id ? byVatTu.get(Number(ct.vat_tu_id)) || 0 : 0;
    // Chỉ tính phiếu cùng dòng HĐ và cùng mã vật tư; phiếu mã cũ không cộng vào dòng mã mới
    const soLuongDaNhap = fromLine > 0 ? fromLine : fromVt;
    const soLuong = Number(ct.so_luong) || 0;
    return {
      ...ct,
      so_luong_da_nhap: soLuongDaNhap,
      so_luong_con_lai: Math.max(0, soLuong - soLuongDaNhap),
    };
  });
}

router.get('/hop-dong-mua', async (req, res) => {
  try {
    const search = String(req.query.search || '');
    const nccId = String(req.query.nha_cung_cap_id || '');
    const dateFrom = String(req.query.date_from || '');
    const dateTo = String(req.query.date_to || '');
    const chuaXuatHoaDon =
      String(req.query.chua_xuat_hoa_don || '') === '1' ||
      String(req.query.chua_xuat_hoa_don || '').toLowerCase() === 'true';
    const chuaNhapHet =
      String(req.query.chua_nhap_het || '') === '1' ||
      String(req.query.chua_nhap_het || '').toLowerCase() === 'true';
    const trangThaiHoaDon = String(req.query.trang_thai_hoa_don || '')
      .trim()
      .toLowerCase();
    const excludeHdnId = Number(req.query.exclude_hoa_don_nhap_id) || 0;
    const excludePnhId = Number(req.query.exclude_phieu_nhap_hang_id) || 0;
    const sortByRaw = String(req.query.sort_by || 'ngay_ky').trim();
    const sortDirRaw = String(req.query.sort_dir || 'desc').trim().toLowerCase();
    const { page, limit, offset } = parsePaging(req.query);

    /**
     * Còn ít nhất 1 dòng HĐ: đã nhập (PNH) > đã xuất HĐN.
     * Liên kết qua hop_dong_mua_chi_tiet_id (không qua PNH.hoa_don_nhap_id).
     */
    const sqlConDongChuaXuatHet = `EXISTS (
        SELECT 1
        FROM hop_dong_mua_chi_tiet ct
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
        WHERE ct.hop_dong_mua_id = hdm.id
          AND COALESCE(nhap.da_nhap, 0) > COALESCE(xuat.da_xuat, 0)
      )`;
    /** Đã có ít nhất 1 hóa đơn nhập gắn HĐ (header hoặc dòng) */
    const sqlDaCoHoaDon = `(
        EXISTS (SELECT 1 FROM hoa_don_nhap hdn WHERE hdn.hop_dong_mua_id = hdm.id)
        OR EXISTS (
          SELECT 1
          FROM hoa_don_nhap_chi_tiet hdnct
          INNER JOIN hop_dong_mua_chi_tiet ct ON ct.id = hdnct.hop_dong_mua_chi_tiet_id
          WHERE ct.hop_dong_mua_id = hdm.id
        )
      )`;

    const conditions = [];
    const params = [];
    const like = toSqlLikePattern(search);
    if (like) {
      conditions.push('(hdm.so_hop_dong LIKE ? OR hdm.ten_du_an LIKE ?)');
      params.push(like, like);
    }
    if (nccId) {
      conditions.push('hdm.nha_cung_cap_id = ?');
      params.push(nccId);
    }
    if (dateFrom) {
      conditions.push('hdm.ngay_ky >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push('hdm.ngay_ky <= ?');
      params.push(dateTo);
    }
    if (trangThaiHoaDon === 'chua') {
      conditions.push(`NOT ${sqlDaCoHoaDon}`);
    } else if (trangThaiHoaDon === 'mot_phan') {
      conditions.push(`${sqlDaCoHoaDon} AND ${sqlConDongChuaXuatHet}`);
    } else if (trangThaiHoaDon === 'het') {
      conditions.push(`${sqlDaCoHoaDon} AND NOT ${sqlConDongChuaXuatHet}`);
    }
    if (chuaXuatHoaDon) {
      // HĐ còn ít nhất 1 dòng: đã nhập > đã xuất HĐN
      conditions.push(`EXISTS (
        SELECT 1
        FROM hop_dong_mua_chi_tiet ct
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
            ${excludeHdnId > 0 ? 'AND hdnct.hoa_don_nhap_id <> ?' : ''}
          GROUP BY hdnct.hop_dong_mua_chi_tiet_id
        ) xuat ON xuat.hop_dong_mua_chi_tiet_id = ct.id
        WHERE ct.hop_dong_mua_id = hdm.id
          AND COALESCE(nhap.da_nhap, 0) > COALESCE(xuat.da_xuat, 0)
      )`);
      if (excludeHdnId > 0) params.push(excludeHdnId);
    }
    if (chuaNhapHet) {
      // HĐ còn ít nhất 1 dòng VT chưa nhập hết kho (phiếu nhập)
      conditions.push(`EXISTS (
        SELECT 1
        FROM hop_dong_mua_chi_tiet ct
        LEFT JOIN (
          SELECT pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id, SUM(pnhct.so_luong) AS da_nhap
          FROM phieu_nhap_hang_chi_tiet pnhct
          INNER JOIN phieu_nhap_hang pnh ON pnh.id = pnhct.phieu_nhap_hang_id
          WHERE pnhct.hop_dong_mua_chi_tiet_id IS NOT NULL
            ${excludePnhId > 0 ? 'AND pnh.id <> ?' : ''}
          GROUP BY pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id
        ) nhap ON nhap.hop_dong_mua_chi_tiet_id = ct.id AND nhap.vat_tu_id <=> ct.vat_tu_id
        WHERE ct.hop_dong_mua_id = hdm.id
          AND ct.vat_tu_id IS NOT NULL
          AND ct.so_luong > COALESCE(nhap.da_nhap, 0)
      )`);
      if (excludePnhId > 0) params.push(excludePnhId);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const trangThaiHoaDonOrder = `CASE
                WHEN NOT ${sqlDaCoHoaDon} THEN 0
                WHEN ${sqlConDongChuaXuatHet} THEN 1
                ELSE 2
              END`;
    const sortMap = {
      so_hop_dong: 'hdm.so_hop_dong',
      ten_du_an: 'hdm.ten_du_an',
      ngay_ky: 'UNIX_TIMESTAMP(hdm.ngay_ky)',
      ten_nha_cung_cap: 'ncc.ten_nha_cung_cap',
      trang_thai_hoa_don: trangThaiHoaDonOrder,
      so_hoa_don_nhap: 'so_hoa_don_nhap',
      so_phieu_nhap: 'so_phieu_nhap',
      tong_gia_tri: 'hdm.tong_gia_tri',
      ghi_chu: 'hdm.ghi_chu',
    };
    const sortBy = sortByRaw in sortMap ? sortByRaw : 'ngay_ky';
    const sortExpr = sortMap[sortBy];
    const sortDir = sortDirRaw === 'asc' ? 'ASC' : 'DESC';
    const orderSecondary =
      sortBy === 'ngay_ky'
        ? 'hdm.id DESC'
        : 'UNIX_TIMESTAMP(hdm.ngay_ky) DESC, hdm.id DESC';
    const countRow = await queryOne(
      `SELECT COUNT(*) AS total FROM hop_dong_mua hdm ${where}`,
      params
    );
    const rows = await query(
      `SELECT hdm.*, ncc.ten_nha_cung_cap,
              (
                SELECT GROUP_CONCAT(DISTINCT hdn.so_hoa_don ORDER BY hdn.ngay_nhap DESC, hdn.id DESC SEPARATOR ', ')
                FROM hoa_don_nhap hdn
                WHERE hdn.hop_dong_mua_id = hdm.id
                   OR EXISTS (
                     SELECT 1
                     FROM hoa_don_nhap_chi_tiet hdnct
                     INNER JOIN hop_dong_mua_chi_tiet ct ON ct.id = hdnct.hop_dong_mua_chi_tiet_id
                     WHERE hdnct.hoa_don_nhap_id = hdn.id AND ct.hop_dong_mua_id = hdm.id
                   )
              ) AS so_hoa_don_nhap,
              (
                SELECT GROUP_CONCAT(DISTINCT hdn.id ORDER BY hdn.ngay_nhap DESC, hdn.id DESC SEPARATOR ',')
                FROM hoa_don_nhap hdn
                WHERE hdn.hop_dong_mua_id = hdm.id
                   OR EXISTS (
                     SELECT 1
                     FROM hoa_don_nhap_chi_tiet hdnct
                     INNER JOIN hop_dong_mua_chi_tiet ct ON ct.id = hdnct.hop_dong_mua_chi_tiet_id
                     WHERE hdnct.hoa_don_nhap_id = hdn.id AND ct.hop_dong_mua_id = hdm.id
                   )
              ) AS hoa_don_nhap_ids,
              (
                SELECT GROUP_CONCAT(pnh.so_phieu ORDER BY pnh.ngay_nhap DESC, pnh.id DESC SEPARATOR ', ')
                FROM phieu_nhap_hang pnh
                WHERE pnh.hop_dong_mua_id = hdm.id
              ) AS so_phieu_nhap,
              (
                SELECT GROUP_CONCAT(pnh.id ORDER BY pnh.ngay_nhap DESC, pnh.id DESC SEPARATOR ',')
                FROM phieu_nhap_hang pnh
                WHERE pnh.hop_dong_mua_id = hdm.id
              ) AS phieu_nhap_hang_ids,
              CASE
                WHEN NOT ${sqlDaCoHoaDon} THEN 'chua'
                WHEN ${sqlConDongChuaXuatHet} THEN 'mot_phan'
                ELSE 'het'
              END AS trang_thai_hoa_don
       FROM hop_dong_mua hdm
       LEFT JOIN nha_cung_cap ncc ON hdm.nha_cung_cap_id = ncc.id
       ${where} ORDER BY ${sortExpr} ${sortDir}, ${orderSecondary} ${sqlLimitOffset(limit, offset)}`,
      params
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
    return dbErrorResponse(res, err, 'Không thể tải hợp đồng mua');
  }
});

/**
 * Dòng HĐ mua còn SL chưa nhập kho (phiếu nhập).
 * GET /hop-dong-mua/dong-chua-nhap?hop_dong_mua_id=&exclude_phieu_nhap_hang_id=
 */
router.get('/hop-dong-mua/dong-chua-nhap', async (req, res) => {
  try {
    const hdmId = String(req.query.hop_dong_mua_id || '');
    const excludePnhId = Number(req.query.exclude_phieu_nhap_hang_id) || 0;
    if (!hdmId) {
      return res.status(400).json({ error: 'Cần hop_dong_mua_id' });
    }

    const hdm = await queryOne(
      `SELECT hdm.*, ncc.ten_nha_cung_cap
       FROM hop_dong_mua hdm
       LEFT JOIN nha_cung_cap ncc ON ncc.id = hdm.nha_cung_cap_id
       WHERE hdm.id = ?`,
      [hdmId],
    );
    if (!hdm) return res.status(404).json({ error: 'Not found' });

    const rows = await query(
      `SELECT
         ct.id AS hop_dong_mua_chi_tiet_id,
         ct.hop_dong_mua_id,
         hdm.so_hop_dong,
         ct.ten_san_pham,
         ct.ten_tren_hoa_don,
         ct.vat_tu_id,
         ct.don_vi,
         ct.so_luong AS so_luong_hop_dong,
         vt.ma_vat_tu,
         vt.ten_vat_tu,
         vt.don_vi_tinh,
         COALESCE(nhap.da_nhap, 0) AS so_luong_da_nhap
       FROM hop_dong_mua_chi_tiet ct
       INNER JOIN hop_dong_mua hdm ON hdm.id = ct.hop_dong_mua_id
       LEFT JOIN vat_tu vt ON vt.id = ct.vat_tu_id
       LEFT JOIN (
         SELECT pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id, SUM(pnhct.so_luong) AS da_nhap
         FROM phieu_nhap_hang_chi_tiet pnhct
         INNER JOIN phieu_nhap_hang pnh ON pnh.id = pnhct.phieu_nhap_hang_id
         WHERE pnhct.hop_dong_mua_chi_tiet_id IS NOT NULL
           ${excludePnhId > 0 ? 'AND pnh.id <> ?' : ''}
         GROUP BY pnhct.hop_dong_mua_chi_tiet_id, pnhct.vat_tu_id
       ) nhap ON nhap.hop_dong_mua_chi_tiet_id = ct.id AND nhap.vat_tu_id <=> ct.vat_tu_id
       WHERE ct.hop_dong_mua_id = ?
       ORDER BY ct.id ASC`,
      excludePnhId > 0 ? [excludePnhId, hdmId] : [hdmId],
    );

    const data = (rows || [])
      .map((r) => {
        const slHd = Number(r.so_luong_hop_dong) || 0;
        const daNhap = Number(r.so_luong_da_nhap) || 0;
        const conLai = Math.max(0, slHd - daNhap);
        return {
          ...r,
          so_luong_hop_dong: slHd,
          so_luong_da_nhap: daNhap,
          so_luong_con_lai: conLai,
          ten_hien_thi: r.ten_san_pham || r.ten_vat_tu || '',
          don_vi_hien_thi: r.don_vi || r.don_vi_tinh || '',
        };
      })
      .filter((r) => r.so_luong_con_lai > 1e-9 && Number(r.vat_tu_id) > 0);

    return res.json({
      data,
      hop_dong_mua: {
        id: hdm.id,
        so_hop_dong: hdm.so_hop_dong,
        nha_cung_cap_id: hdm.nha_cung_cap_id,
        ten_nha_cung_cap: hdm.ten_nha_cung_cap,
        ngay_ky: hdm.ngay_ky,
      },
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải dòng chưa nhập kho');
  }
});

/** Dòng HĐ mua còn SL chưa xuất hóa đơn nhập — lọc theo NCC / HĐ. */
router.get('/hop-dong-mua/dong-chua-xuat-hoa-don', async (req, res) => {
  try {
    const nccId = String(req.query.nha_cung_cap_id || '');
    const hdmId = String(req.query.hop_dong_mua_id || '');
    const excludeHdnId = Number(req.query.exclude_hoa_don_nhap_id) || 0;
    if (!nccId && !hdmId) {
      return res.status(400).json({ error: 'Cần nha_cung_cap_id hoặc hop_dong_mua_id' });
    }

    const conditions = [];
    const params = [];
    if (nccId) {
      conditions.push('hdm.nha_cung_cap_id = ?');
      params.push(nccId);
    }
    if (hdmId) {
      conditions.push('hdm.id = ?');
      params.push(hdmId);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    // Còn xuất HĐN = đã nhập (PNH) − đã xuất HĐN (không còn gắn 1-1 PNH↔HĐN)
    const rows = await query(
      `SELECT
         ct.id AS hop_dong_mua_chi_tiet_id,
         ct.hop_dong_mua_id,
         hdm.so_hop_dong,
         hdm.ngay_ky,
         ct.ten_san_pham,
         ct.ten_tren_hoa_don,
         ct.vat_tu_id,
         ct.don_vi,
         ct.so_luong AS so_luong_hop_dong,
         ct.don_gia,
         ct.thue_suat,
         vt.ma_vat_tu,
         vt.ten_vat_tu,
         COALESCE(nhap.da_nhap, 0) AS so_luong_da_nhap,
         COALESCE(xuat.da_xuat, 0) AS so_luong_da_xuat_hoa_don
       FROM hop_dong_mua_chi_tiet ct
       INNER JOIN hop_dong_mua hdm ON hdm.id = ct.hop_dong_mua_id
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
           ${excludeHdnId > 0 ? 'AND hdnct.hoa_don_nhap_id <> ?' : ''}
         GROUP BY hdnct.hop_dong_mua_chi_tiet_id
       ) xuat ON xuat.hop_dong_mua_chi_tiet_id = ct.id
       ${where}
       ORDER BY UNIX_TIMESTAMP(hdm.ngay_ky) DESC, hdm.id DESC, ct.id ASC`,
      excludeHdnId > 0 ? [excludeHdnId, ...params] : params,
    );

    const data = rows
      .map((r) => {
        const slHd = Number(r.so_luong_hop_dong) || 0;
        const daNhap = Number(r.so_luong_da_nhap) || 0;
        const daXuat = Number(r.so_luong_da_xuat_hoa_don) || 0;
        const conLai = Math.max(0, daNhap - daXuat);
        return {
          ...r,
          so_luong_hop_dong: slHd,
          so_luong_da_nhap: daNhap,
          so_luong_da_xuat_hoa_don: daXuat,
          so_luong_con_lai: conLai,
          ten_hien_thi_hoa_don: r.ten_tren_hoa_don || r.ten_san_pham || r.ten_vat_tu || '',
        };
      })
      .filter((r) => r.so_luong_con_lai > 1e-9);

    return res.json({ data });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải dòng chưa xuất hóa đơn');
  }
});

router.get('/hop-dong-mua/:id', async (req, res) => {
  try {
    const hdm = await queryOne(
      `SELECT hdm.*, ncc.ten_nha_cung_cap FROM hop_dong_mua hdm
       LEFT JOIN nha_cung_cap ncc ON hdm.nha_cung_cap_id = ncc.id WHERE hdm.id = ?`,
      [req.params.id]
    );
    if (!hdm) return res.status(404).json({ error: 'Not found' });
    const chiTietRaw = await query(
      `SELECT ct.*, vt.ma_vat_tu, vt.ten_vat_tu, vt.ten_vat_tu AS vat_tu_ten, vt.don_vi_tinh AS vat_tu_don_vi
       FROM hop_dong_mua_chi_tiet ct
       LEFT JOIN vat_tu vt ON vt.id = ct.vat_tu_id
       WHERE ct.hop_dong_mua_id = ?
       ORDER BY ct.id`,
      [req.params.id],
    );
    const chiTiet = await enrichChiTietWithNhap(req.params.id, chiTietRaw);
    const phieuNhap = await query(
      `SELECT DISTINCT pnh.*, ncc.ten_nha_cung_cap
       FROM phieu_nhap_hang pnh
       LEFT JOIN nha_cung_cap ncc ON pnh.nha_cung_cap_id = ncc.id
       LEFT JOIN phieu_nhap_hang_chi_tiet pnhct ON pnhct.phieu_nhap_hang_id = pnh.id
       LEFT JOIN hop_dong_mua_chi_tiet hdmct ON hdmct.id = pnhct.hop_dong_mua_chi_tiet_id
       WHERE pnh.hop_dong_mua_id = ?
          OR hdmct.hop_dong_mua_id = ?
       ORDER BY UNIX_TIMESTAMP(pnh.ngay_nhap) DESC, pnh.id DESC`,
      [req.params.id, req.params.id],
    );
    const linked = await loadLinkedChungTu(req.params.id);
    const hoaDonDong = linked.hoa_don_nhap.length
      ? await query(
          `SELECT ct.hoa_don_nhap_id, hdn.so_hoa_don, ct.hop_dong_mua_chi_tiet_id, ct.vat_tu_id, ct.so_luong
           FROM hoa_don_nhap_chi_tiet ct
           INNER JOIN hoa_don_nhap hdn ON hdn.id = ct.hoa_don_nhap_id
           WHERE ct.hoa_don_nhap_id IN (${linked.hoa_don_nhap.map(() => '?').join(',')})
           ORDER BY ct.hoa_don_nhap_id, ct.id`,
          linked.hoa_don_nhap.map((h) => h.id),
        )
      : [];
    return res.json({
      data: {
        ...hdm,
        chi_tiet: chiTiet,
        phieu_nhap_lien_quan: phieuNhap,
        hoa_don_lien_quan: linked.hoa_don_nhap,
        hoa_don_nhap_dong: hoaDonDong || [],
      },
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải hợp đồng mua');
  }
});

router.post('/hop-dong-mua', async (req, res) => {
  try {
    const body = req.body || {};
    const result = await query(
      `INSERT INTO hop_dong_mua (so_hop_dong, ten_du_an, ngay_ky, nha_cung_cap_id, tong_gia_tri, ghi_chu)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        body.so_hop_dong,
        String(body.ten_du_an || '').trim() || null,
        body.ngay_ky,
        body.nha_cung_cap_id,
        body.tong_gia_tri || 0,
        body.ghi_chu || '',
      ]
    );
    const hdmId = insertId(result);
    if (body.chi_tiet?.length) {
      for (const ct of body.chi_tiet) {
        const vatTuId = await resolveVatTuIdForChiTiet(ct);
        const tenCsdl = String(ct.ten_vat_tu || ct.ten_theo_vat_tu || '').trim();
        const tenHd = String(ct.ten_san_pham || '').trim() || tenCsdl;
        if (!tenHd) {
          return res.status(400).json({ error: 'Có dòng thiếu tên theo hợp đồng / tên CSDL' });
        }
        if (!(Number(ct.so_luong) > 0) || !(Number(ct.don_gia) > 0)) {
          return res.status(400).json({ error: `Dòng «${tenHd}»: số lượng và đơn giá phải lớn hơn 0` });
        }
        const tenHoaDon = String(ct.ten_tren_hoa_don || '').trim() || tenHd || null;
        await query(
          `INSERT INTO hop_dong_mua_chi_tiet
            (hop_dong_mua_id, ten_san_pham, ten_tren_hoa_don, vat_tu_id, don_vi, so_luong, don_gia, thue_suat, thanh_tien)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            hdmId,
            tenHd,
            tenHoaDon,
            vatTuId,
            ct.don_vi || '',
            ct.so_luong || 0,
            ct.don_gia || 0,
            ct.thue_suat || 10,
            ct.thanh_tien || 0,
          ]
        );
      }
    }
    const newRow = await queryOne('SELECT * FROM hop_dong_mua WHERE id = ?', [hdmId]);
    return res.json({ data: newRow });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tạo hợp đồng mua');
  }
});

router.put('/hop-dong-mua/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const body = req.body || {};
    let capNhatChungTu = Boolean(body.cap_nhat_chung_tu_lien_quan);
    let oldLinesForSync = [];
    if (body.chi_tiet) {
      const prepared = [];
      for (const ct of body.chi_tiet) {
        const vatTuId = await resolveVatTuIdForChiTiet(ct);
        prepared.push({ ...ct, vat_tu_id: vatTuId });
      }
      // Có phiếu nhập hoặc hóa đơn nhập liên kết thì luôn cập nhật chứng từ và tồn kho.
      const linked = await loadLinkedChungTu(id);
      if (linked.phieu_nhap.length || linked.hoa_don_nhap.length) {
        capNhatChungTu = true;
      }
      await assertLinkedLineFieldsLocked(id, prepared);
      if (capNhatChungTu) {
        const priceOrQtyChanged =
          linked.hoa_don_nhap.length > 0 && (await linkedContractPriceOrQtyChanged(id, prepared));
        const qtyOverInvoice = priceOrQtyChanged
          ? await linkedOldLineQtyOverInvoice(id, prepared)
          : { over: false, items: [] };
        const invoiceChoice = String(body.hoa_don_nhap_khi_tang_sl || '').trim();
        let xoaHoaDon = false;
        let giuHoaDon = false;
        if (priceOrQtyChanged && qtyOverInvoice.over) {
          if (invoiceChoice !== 'giu' && invoiceChoice !== 'xoa') {
            const first = qtyOverInvoice.items[0];
            const err = httpError(
              409,
              `Số lượng sau khi sửa của «${first.ten_san_pham || 'vật tư cũ'}» là ${first.so_luong_moi}, lớn hơn số lượng ${first.so_luong_hoa_don} trên hóa đơn ${first.so_hoa_don}. Hãy chọn giữ hóa đơn hoặc xóa hóa đơn rồi lưu lại.`,
            );
            err.code = 'HOA_DON_NHAP_CAN_LUA_CHON';
            throw err;
          }
          xoaHoaDon = invoiceChoice === 'xoa';
          giuHoaDon = invoiceChoice === 'giu';
        } else if (priceOrQtyChanged) {
          xoaHoaDon = true;
        }
        const check = await assertCanSyncLinkedChungTu(id, prepared, {
          skipInvoiceChecks: xoaHoaDon || giuHoaDon,
        });
        oldLinesForSync = check.oldLines || [];
        req.hdmXoaHoaDon = xoaHoaDon;
        req.hdmGiuHoaDon = giuHoaDon;
        req.hdmHoaDonCanXoa = xoaHoaDon ? check.linked.hoa_don_nhap : [];
      }
    }
    await query(
      `UPDATE hop_dong_mua
       SET so_hop_dong=?, ten_du_an=?, ngay_ky=?, nha_cung_cap_id=?, tong_gia_tri=?, ghi_chu=?
       WHERE id=?`,
      [
        body.so_hop_dong,
        String(body.ten_du_an || '').trim() || null,
        body.ngay_ky,
        body.nha_cung_cap_id,
        body.tong_gia_tri || 0,
        body.ghi_chu || '',
        id,
      ]
    );
    if (body.chi_tiet) {
      const oldRows = await query(
        `SELECT ct.id, ct.vat_tu_id, ct.ten_san_pham, ct.ten_tren_hoa_don, ct.don_vi,
                vt.ten_vat_tu, vt.don_vi_tinh
         FROM hop_dong_mua_chi_tiet ct
         LEFT JOIN vat_tu vt ON vt.id = ct.vat_tu_id
         WHERE ct.hop_dong_mua_id = ?`,
        [id],
      );
      const oldById = new Map((oldRows || []).map((r) => [Number(r.id), r]));
      const keepIds = new Set();

      for (const ct of body.chi_tiet) {
        const vatTuId = await resolveVatTuIdForChiTiet(ct);
        const tenCsdl = String(ct.ten_vat_tu || ct.ten_theo_vat_tu || '').trim();
        let tenHd = String(ct.ten_san_pham || '').trim() || tenCsdl;
        if (!tenHd) {
          return res.status(400).json({ error: 'Có dòng thiếu tên theo hợp đồng / tên CSDL' });
        }
        if (!(Number(ct.so_luong) > 0) || !(Number(ct.don_gia) > 0)) {
          return res.status(400).json({ error: `Dòng «${tenHd}»: số lượng và đơn giá phải lớn hơn 0` });
        }
        let tenHoaDon = String(ct.ten_tren_hoa_don || '').trim() || tenHd || null;
        let donVi = ct.don_vi || '';
        const existingId = Number(ct.id) || 0;
        const old = existingId > 0 ? oldById.get(existingId) : null;
        if (old && Number(old.vat_tu_id) !== Number(vatTuId) && Number(vatTuId) > 0) {
          const newVt = await queryOne(
            `SELECT ten_vat_tu, don_vi_tinh FROM vat_tu WHERE id = ?`,
            [vatTuId],
          );
          const oldCatalog = String(old.ten_vat_tu || '').trim();
          const oldName = String(old.ten_san_pham || '').trim();
          const nameStillFromOldProduct = tenHd === oldName && (!oldCatalog || oldName === oldCatalog);
          if (nameStillFromOldProduct && newVt?.ten_vat_tu) {
            tenHd = String(newVt.ten_vat_tu).trim();
            tenHoaDon = tenHd;
          }
          const oldUnit = String(old.don_vi || '').trim();
          const oldCatalogUnit = String(old.don_vi_tinh || '').trim();
          const unitStillFromOldProduct =
            String(donVi || '').trim() === oldUnit && (!oldCatalogUnit || oldUnit === oldCatalogUnit);
          if (!capNhatChungTu && unitStillFromOldProduct && newVt?.don_vi_tinh) {
            donVi = String(newVt.don_vi_tinh).trim();
          }
        }
        const fields = [
          tenHd,
          tenHoaDon,
          vatTuId,
          donVi,
          ct.so_luong || 0,
          ct.don_gia || 0,
          ct.thue_suat || 10,
          ct.thanh_tien || 0,
        ];

        if (existingId > 0 && oldById.has(existingId)) {
          await query(
            `UPDATE hop_dong_mua_chi_tiet
             SET ten_san_pham=?, ten_tren_hoa_don=?, vat_tu_id=?, don_vi=?, so_luong=?, don_gia=?, thue_suat=?, thanh_tien=?
             WHERE id=? AND hop_dong_mua_id=?`,
            [...fields, existingId, id],
          );
          keepIds.add(existingId);
        } else {
          const result = await query(
            `INSERT INTO hop_dong_mua_chi_tiet
              (hop_dong_mua_id, ten_san_pham, ten_tren_hoa_don, vat_tu_id, don_vi, so_luong, don_gia, thue_suat, thanh_tien)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, ...fields],
          );
          keepIds.add(insertId(result));
        }
      }

      for (const old of oldRows || []) {
        const oldId = Number(old.id);
        if (keepIds.has(oldId)) continue;

        let targetId = null;
        if (old.vat_tu_id && keepIds.size > 0) {
          const placeholders = [...keepIds].map(() => '?').join(',');
          const match = await queryOne(
            `SELECT id FROM hop_dong_mua_chi_tiet
             WHERE hop_dong_mua_id = ? AND vat_tu_id = ? AND id IN (${placeholders})
             ORDER BY id ASC LIMIT 1`,
            [id, old.vat_tu_id, ...keepIds],
          );
          if (match?.id) targetId = Number(match.id);
        }
        if (!targetId && keepIds.size === 1) {
          targetId = [...keepIds][0];
        }

        if (targetId) {
          await query(
            `UPDATE hoa_don_nhap_chi_tiet SET hop_dong_mua_chi_tiet_id = ? WHERE hop_dong_mua_chi_tiet_id = ?`,
            [targetId, oldId],
          );
          await query(
            `UPDATE phieu_nhap_hang_chi_tiet SET hop_dong_mua_chi_tiet_id = ? WHERE hop_dong_mua_chi_tiet_id = ?`,
            [targetId, oldId],
          );
        } else {
          await query(
            `UPDATE hoa_don_nhap_chi_tiet SET hop_dong_mua_chi_tiet_id = NULL WHERE hop_dong_mua_chi_tiet_id = ?`,
            [oldId],
          );
          await query(
            `UPDATE phieu_nhap_hang_chi_tiet SET hop_dong_mua_chi_tiet_id = NULL WHERE hop_dong_mua_chi_tiet_id = ?`,
            [oldId],
          );
        }
        await query(`DELETE FROM hop_dong_mua_chi_tiet WHERE id = ? AND hop_dong_mua_id = ?`, [
          oldId,
          id,
        ]);
      }
    }
    let capNhat = null;
    if (capNhatChungTu) {
      const xoaHoaDon = Boolean(req.hdmXoaHoaDon);
      const giuHoaDon = Boolean(req.hdmGiuHoaDon);
      capNhat = await syncLinkedChungTuFromHopDongMua(id, oldLinesForSync, {
        skipInvoice: xoaHoaDon || giuHoaDon,
      });
      if (xoaHoaDon) {
        capNhat.hoa_don_da_xoa = await deleteLinkedHoaDonNhap(req.hdmHoaDonCanXoa || []);
        capNhat.hoa_don_nhap = 0;
        capNhat.so_hoa_don = [];
      } else if (giuHoaDon) {
        capNhat.hoa_don_da_giu = true;
      }
    }
    return res.json({ success: true, cap_nhat_chung_tu: capNhat });
  } catch (err) {
    if (err?.status) {
      return res.status(err.status).json({ error: err.message, code: err.code || undefined });
    }
    return dbErrorResponse(res, err, 'Không thể cập nhật hợp đồng mua');
  }
});

router.delete('/hop-dong-mua/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const hdm = await queryOne(`SELECT id, so_hop_dong FROM hop_dong_mua WHERE id = ?`, [id]);
    if (!hdm) {
      return res.status(404).json({ error: 'Không tìm thấy hợp đồng mua' });
    }

    // Chặn xóa nếu còn liên kết hóa đơn nhập (header hoặc dòng chi tiết)
    const linkedHdn = await queryOne(
      `SELECT hdn.id, hdn.so_hoa_don, hdn.ngay_nhap
       FROM hoa_don_nhap hdn
       WHERE hdn.hop_dong_mua_id = ?
       LIMIT 1`,
      [id],
    );
    const linkedHdnLine = linkedHdn
      ? null
      : await queryOne(
          `SELECT hdn.id, hdn.so_hoa_don, hdn.ngay_nhap
           FROM hoa_don_nhap_chi_tiet hdnct
           INNER JOIN hoa_don_nhap hdn ON hdn.id = hdnct.hoa_don_nhap_id
           INNER JOIN hop_dong_mua_chi_tiet ct ON ct.id = hdnct.hop_dong_mua_chi_tiet_id
           WHERE ct.hop_dong_mua_id = ?
           LIMIT 1`,
          [id],
        );
    const block = linkedHdn || linkedHdnLine;
    if (block) {
      const soHd = block.so_hoa_don || `#${block.id}`;
      return res.status(409).json({
        error: `Không thể xóa HĐ mua ${hdm.so_hop_dong || id}: đang liên kết hóa đơn nhập «${soHd}». Hãy gỡ liên kết hoặc xóa hóa đơn nhập trước.`,
        data: { hoa_don_nhap_id: block.id, so_hoa_don: block.so_hoa_don },
      });
    }

    const linkedPnh = await query(
      `SELECT DISTINCT pnh.id, pnh.so_phieu
       FROM phieu_nhap_hang pnh
       LEFT JOIN phieu_nhap_hang_chi_tiet pnhct ON pnhct.phieu_nhap_hang_id = pnh.id
       LEFT JOIN hop_dong_mua_chi_tiet ct ON ct.id = pnhct.hop_dong_mua_chi_tiet_id
       WHERE pnh.hop_dong_mua_id = ?
          OR ct.hop_dong_mua_id = ?
       ORDER BY pnh.id`,
      [id, id],
    );
    if (linkedPnh?.length) {
      const soPhieu = linkedPnh
        .map((r) => r.so_phieu || `#${r.id}`)
        .join(', ');
      return res.status(409).json({
        error: `Không thể xóa HĐ mua ${hdm.so_hop_dong || id}: còn ${linkedPnh.length} phiếu nhập hàng (${soPhieu}). Hãy xóa phiếu nhập hàng trước.`,
        data: {
          so_phieu_nhap: linkedPnh.length,
          phieu_nhap_hang_ids: linkedPnh.map((r) => r.id),
        },
      });
    }

    await query('DELETE FROM hop_dong_mua_chi_tiet WHERE hop_dong_mua_id = ?', [id]);
    await query('DELETE FROM hop_dong_mua WHERE id = ?', [id]);
    return res.json({ success: true });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể xóa hợp đồng mua');
  }
});

export default router;
