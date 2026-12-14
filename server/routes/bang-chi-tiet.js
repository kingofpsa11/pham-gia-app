import { Router } from 'express';
import { query } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import { toSqlLikePattern } from '../utils/searchLike.js';

const router = Router();

/**
 * GET /api/bang-chi-tiet/hop-dong-ban
 * Toàn bộ dòng chi tiết HĐ bán (+ header HĐ, KH, mã VT).
 */
router.get('/bang-chi-tiet/hop-dong-ban', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const dateFrom = String(req.query.date_from || '').trim();
    const dateTo = String(req.query.date_to || '').trim();
    const conditions = [];
    const params = [];

    const like = toSqlLikePattern(search);
    if (like) {
      conditions.push(
        `(hd.so_hop_dong LIKE ? OR hd.ten_du_an LIKE ? OR kh.ten_cong_ty LIKE ?
          OR ct.ten_san_pham LIKE ? OR ct.ten_theo_vat_tu LIKE ? OR vt.ma_vat_tu LIKE ?)`,
      );
      params.push(like, like, like, like, like, like);
    }
    if (dateFrom) {
      conditions.push('hd.ngay_hop_dong >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push('hd.ngay_hop_dong <= ?');
      params.push(dateTo);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = await query(
      `SELECT
         hd.id AS hop_dong_id,
         hd.so_hop_dong,
         hd.ngay_hop_dong,
         hd.trang_thai,
         hd.ten_du_an,
         kh.ten_cong_ty,
         ct.id AS chi_tiet_id,
         vt.ma_vat_tu,
         ct.vat_tu_id,
         ct.ten_theo_vat_tu,
         ct.ten_san_pham,
         ct.don_vi,
         ct.so_luong,
         ct.don_gia_von,
         ct.gia_ban_thuc_te,
         ct.chenh_lech_phan_tram,
         ct.gia_hop_dong,
         ct.thue_suat,
         (COALESCE(ct.so_luong, 0) * COALESCE(ct.gia_hop_dong, 0)) AS thanh_tien,
         ncc.ten_nha_cung_cap
       FROM hop_dong_chi_tiet ct
       INNER JOIN hop_dong hd ON hd.id = ct.hop_dong_id
       LEFT JOIN khach_hang kh ON kh.id = hd.khach_hang_id
       LEFT JOIN vat_tu vt ON vt.id = ct.vat_tu_id
       LEFT JOIN nha_cung_cap ncc ON ncc.id = ct.nha_cung_cap_id
       ${where}
       ORDER BY hd.ngay_hop_dong DESC, hd.id DESC, ct.id ASC`,
      params,
    );

    return res.json({ data: rows || [], total: (rows || []).length });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải bảng chi tiết HĐ bán');
  }
});

/**
 * GET /api/bang-chi-tiet/hop-dong-mua
 */
router.get('/bang-chi-tiet/hop-dong-mua', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const dateFrom = String(req.query.date_from || '').trim();
    const dateTo = String(req.query.date_to || '').trim();
    const conditions = [];
    const params = [];

    const like = toSqlLikePattern(search);
    if (like) {
      conditions.push(
        `(hdm.so_hop_dong LIKE ? OR ncc.ten_nha_cung_cap LIKE ?
          OR ct.ten_san_pham LIKE ? OR ct.ten_tren_hoa_don LIKE ? OR vt.ma_vat_tu LIKE ?)`,
      );
      params.push(like, like, like, like, like);
    }
    if (dateFrom) {
      conditions.push('hdm.ngay_ky >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push('hdm.ngay_ky <= ?');
      params.push(dateTo);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = await query(
      `SELECT
         hdm.id AS hop_dong_mua_id,
         hdm.so_hop_dong,
         hdm.ngay_ky,
         ncc.ten_nha_cung_cap,
         ct.id AS chi_tiet_id,
         vt.ma_vat_tu,
         ct.vat_tu_id,
         ct.ten_san_pham,
         ct.ten_tren_hoa_don,
         ct.don_vi,
         ct.so_luong,
         ct.don_gia,
         ct.thue_suat,
         ct.thanh_tien
       FROM hop_dong_mua_chi_tiet ct
       INNER JOIN hop_dong_mua hdm ON hdm.id = ct.hop_dong_mua_id
       LEFT JOIN nha_cung_cap ncc ON ncc.id = hdm.nha_cung_cap_id
       LEFT JOIN vat_tu vt ON vt.id = ct.vat_tu_id
       ${where}
       ORDER BY hdm.ngay_ky DESC, hdm.id DESC, ct.id ASC`,
      params,
    );

    return res.json({ data: rows || [], total: (rows || []).length });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải bảng chi tiết HĐ mua');
  }
});

/**
 * GET /api/bang-chi-tiet/hoa-don-nhap
 */
router.get('/bang-chi-tiet/hoa-don-nhap', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const dateFrom = String(req.query.date_from || '').trim();
    const dateTo = String(req.query.date_to || '').trim();
    const conditions = [];
    const params = [];

    const like = toSqlLikePattern(search);
    if (like) {
      conditions.push(
        `(hdn.so_hoa_don LIKE ? OR ncc.ten_nha_cung_cap LIKE ? OR hdm.so_hop_dong LIKE ?
          OR ct.ten_tren_hoa_don LIKE ? OR vt.ma_vat_tu LIKE ? OR vt.ten_vat_tu LIKE ?)`,
      );
      params.push(like, like, like, like, like, like);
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

    const rows = await query(
      `SELECT
         hdn.id AS hoa_don_nhap_id,
         hdn.so_hoa_don,
         hdn.ngay_nhap,
         ncc.ten_nha_cung_cap,
         hdm.so_hop_dong AS so_hop_dong_mua,
         ct.id AS chi_tiet_id,
         vt.ma_vat_tu,
         ct.vat_tu_id,
         vt.ten_vat_tu,
         ct.ten_tren_hoa_don,
         ct.don_vi,
         ct.so_luong,
         ct.don_gia,
         ct.thue_suat,
         ct.thanh_tien,
         ct.hop_dong_mua_chi_tiet_id
       FROM hoa_don_nhap_chi_tiet ct
       INNER JOIN hoa_don_nhap hdn ON hdn.id = ct.hoa_don_nhap_id
       LEFT JOIN nha_cung_cap ncc ON ncc.id = hdn.nha_cung_cap_id
       LEFT JOIN hop_dong_mua hdm ON hdm.id = hdn.hop_dong_mua_id
       LEFT JOIN vat_tu vt ON vt.id = ct.vat_tu_id
       ${where}
       ORDER BY hdn.ngay_nhap DESC, hdn.id DESC, ct.id ASC`,
      params,
    );

    return res.json({ data: rows || [], total: (rows || []).length });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải bảng chi tiết hóa đơn nhập');
  }
});

export default router;
