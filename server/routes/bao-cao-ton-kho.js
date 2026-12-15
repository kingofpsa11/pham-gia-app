import { Router } from 'express';
import { query } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import { toSqlLikePattern } from '../utils/searchLike.js';

const router = Router();

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function startOfMonthISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

/**
 * Báo cáo tồn kho theo kỳ.
 * GET /api/bao-cao-ton-kho?date_from=&date_to=&search=&chi_hien_phat_sinh=1
 *
 * Chỉ tính bút toán còn gắn chứng từ (phiếu nhập / phiếu giao).
 * Kỳ lọc theo ngày chứng từ (ngay_nhap / ngay_giao) — khớp danh sách nguồn.
 * ton_cuoi = ton_kho hiện tại − nhập sau date_to + xuất sau date_to
 * ton_dau  = ton_cuoi − nhập trong kỳ + xuất trong kỳ
 */
router.get('/bao-cao-ton-kho', async (req, res) => {
  try {
    const dateFrom = String(req.query.date_from || '').trim() || startOfMonthISO();
    const dateTo = String(req.query.date_to || '').trim() || todayISO();
    const search = String(req.query.search || '').trim();
    const chiConTon = String(req.query.chi_con_ton || '') === '1';

    const params = [dateFrom, dateTo, dateFrom, dateTo, dateTo, dateTo];
    let searchSql = '';
    const like = toSqlLikePattern(search);
    if (like) {
      searchSql = 'WHERE (vt.ma_vat_tu LIKE ? OR vt.ten_vat_tu LIKE ?)';
      params.push(like, like);
    }

    const rows = await query(
      `SELECT
         vt.id AS vat_tu_id,
         vt.ma_vat_tu,
         vt.ten_vat_tu,
         vt.don_vi_tinh,
         vt.ton_kho AS ton_hien_tai,
         COALESCE(SUM(CASE
           WHEN ps.loai = 'nhap' AND pnh.id IS NOT NULL
                AND DATE(pnh.ngay_nhap) >= ? AND DATE(pnh.ngay_nhap) <= ?
           THEN ps.so_luong ELSE 0 END), 0) AS nhap_ky,
         COALESCE(SUM(CASE
           WHEN ps.loai = 'xuat' AND pgh.id IS NOT NULL
                AND DATE(pgh.ngay_giao) >= ? AND DATE(pgh.ngay_giao) <= ?
           THEN ps.so_luong ELSE 0 END), 0) AS xuat_ky,
         COALESCE(SUM(CASE
           WHEN ps.loai = 'nhap' AND pnh.id IS NOT NULL AND DATE(pnh.ngay_nhap) > ?
           THEN ps.so_luong ELSE 0 END), 0) AS nhap_sau,
         COALESCE(SUM(CASE
           WHEN ps.loai = 'xuat' AND pgh.id IS NOT NULL AND DATE(pgh.ngay_giao) > ?
           THEN ps.so_luong ELSE 0 END), 0) AS xuat_sau
       FROM vat_tu vt
       LEFT JOIN ton_kho_phat_sinh ps ON ps.vat_tu_id = vt.id
       LEFT JOIN phieu_nhap_hang pnh
         ON ps.ref_type = 'phieu_nhap_hang' AND ps.ref_id = pnh.id
       LEFT JOIN phieu_giao_hang pgh
         ON ps.ref_type = 'phieu_giao_hang' AND ps.ref_id = pgh.id
       ${searchSql}
       GROUP BY vt.id, vt.ma_vat_tu, vt.ten_vat_tu, vt.don_vi_tinh, vt.ton_kho
       ORDER BY vt.ma_vat_tu ASC`,
      params,
    );

    let data = (rows || []).map((r) => {
      const tonHienTai = Number(r.ton_hien_tai) || 0;
      const nhapKy = Number(r.nhap_ky) || 0;
      const xuatKy = Number(r.xuat_ky) || 0;
      const nhapSau = Number(r.nhap_sau) || 0;
      const xuatSau = Number(r.xuat_sau) || 0;
      const tonCuoi = tonHienTai - nhapSau + xuatSau;
      const tonDau = tonCuoi - nhapKy + xuatKy;
      return {
        vat_tu_id: Number(r.vat_tu_id),
        ma_vat_tu: r.ma_vat_tu || '',
        ten_vat_tu: r.ten_vat_tu || '',
        don_vi_tinh: r.don_vi_tinh || '',
        ton_dau: tonDau,
        nhap_ky: nhapKy,
        xuat_ky: xuatKy,
        ton_cuoi: tonCuoi,
        ton_hien_tai: tonHienTai,
      };
    });

    // Chỉ hiện vật tư có phát sinh nhập hoặc xuất trong kỳ
    data = data.filter((r) => Math.abs(r.nhap_ky) > 1e-9 || Math.abs(r.xuat_ky) > 1e-9);
    if (chiConTon) {
      data = data.filter((r) => r.ton_cuoi > 1e-9);
    }

    // Nguồn nhập trong kỳ: phiếu nhập + hóa đơn nhập + hợp đồng mua
    const vatTuIdsNhap = data.filter((r) => r.nhap_ky > 1e-9).map((r) => r.vat_tu_id);
    const nguonByVt = new Map();
    if (vatTuIdsNhap.length > 0) {
      const placeholders = vatTuIdsNhap.map(() => '?').join(',');
      const nguonRows = await query(
        `SELECT
           ps.vat_tu_id,
           ps.so_luong,
           DATE(ps.tao_luc) AS ngay_phat_sinh,
           pnh.id AS phieu_nhap_hang_id,
           pnh.so_phieu,
           pnh.ngay_nhap,
           hdm.id AS hop_dong_mua_id,
           hdm.so_hop_dong,
           (
             SELECT GROUP_CONCAT(
               CONCAT(hdn.id, '::', IFNULL(hdn.so_hoa_don, ''))
               ORDER BY hdn.ngay_nhap DESC, hdn.id DESC
               SEPARATOR '|||'
             )
             FROM hoa_don_nhap hdn
             INNER JOIN hoa_don_nhap_chi_tiet hdnct ON hdnct.hoa_don_nhap_id = hdn.id
             WHERE hdn.hop_dong_mua_id = pnh.hop_dong_mua_id
               AND hdnct.vat_tu_id = ps.vat_tu_id
           ) AS hoa_don_vt,
           (
             SELECT GROUP_CONCAT(
               CONCAT(hdn.id, '::', IFNULL(hdn.so_hoa_don, ''))
               ORDER BY hdn.ngay_nhap DESC, hdn.id DESC
               SEPARATOR '|||'
             )
             FROM hoa_don_nhap hdn
             WHERE hdn.hop_dong_mua_id = pnh.hop_dong_mua_id
           ) AS hoa_don_hdm
         FROM ton_kho_phat_sinh ps
         INNER JOIN phieu_nhap_hang pnh
           ON ps.ref_type = 'phieu_nhap_hang' AND ps.ref_id = pnh.id
         LEFT JOIN hop_dong_mua hdm ON pnh.hop_dong_mua_id = hdm.id
         WHERE ps.loai = 'nhap'
           AND DATE(pnh.ngay_nhap) >= ?
           AND DATE(pnh.ngay_nhap) <= ?
           AND ps.vat_tu_id IN (${placeholders})
         ORDER BY ps.vat_tu_id ASC, pnh.ngay_nhap ASC, pnh.id ASC, ps.id ASC`,
        [dateFrom, dateTo, ...vatTuIdsNhap],
      );

      for (const row of nguonRows || []) {
        const vtId = Number(row.vat_tu_id);
        if (!nguonByVt.has(vtId)) nguonByVt.set(vtId, []);
        const blob = String(row.hoa_don_vt || row.hoa_don_hdm || '');
        const seen = new Set();
        const hoaDonLinks = [];
        for (const part of blob.split('|||')) {
          const sep = part.indexOf('::');
          if (sep < 0) continue;
          const id = Number(part.slice(0, sep));
          const so = part.slice(sep + 2).trim();
          if (!(id > 0) || seen.has(id)) continue;
          seen.add(id);
          hoaDonLinks.push({ id, so_hoa_don: so || String(id) });
        }
        const sosRaw = hoaDonLinks.map((l) => l.so_hoa_don).join(', ');
        nguonByVt.get(vtId).push({
          phieu_nhap_hang_id: row.phieu_nhap_hang_id ? Number(row.phieu_nhap_hang_id) : null,
          so_phieu: row.so_phieu || '',
          ngay_nhap: row.ngay_nhap || row.ngay_phat_sinh || null,
          so_luong: Number(row.so_luong) || 0,
          hoa_don_nhap_id: hoaDonLinks[0]?.id ?? null,
          so_hoa_don: sosRaw,
          hoa_don_links: hoaDonLinks,
          hop_dong_mua_id: row.hop_dong_mua_id ? Number(row.hop_dong_mua_id) : null,
          so_hop_dong: row.so_hop_dong || '',
        });
      }
    }

    // Nguồn xuất trong kỳ: phiếu giao hàng (+ HĐ bán)
    const vatTuIdsXuat = data.filter((r) => r.xuat_ky > 1e-9).map((r) => r.vat_tu_id);
    const nguonXuatByVt = new Map();
    if (vatTuIdsXuat.length > 0) {
      const placeholders = vatTuIdsXuat.map(() => '?').join(',');
      const xuatRows = await query(
        `SELECT
           ps.vat_tu_id,
           ps.so_luong,
           DATE(ps.tao_luc) AS ngay_phat_sinh,
           pgh.id AS phieu_giao_hang_id,
           pgh.so_phieu,
           pgh.ngay_giao,
           hd.id AS hop_dong_id,
           hd.so_hop_dong
         FROM ton_kho_phat_sinh ps
         INNER JOIN phieu_giao_hang pgh
           ON ps.ref_type = 'phieu_giao_hang' AND ps.ref_id = pgh.id
         LEFT JOIN hop_dong hd ON pgh.hop_dong_id = hd.id
         WHERE ps.loai = 'xuat'
           AND DATE(pgh.ngay_giao) >= ?
           AND DATE(pgh.ngay_giao) <= ?
           AND ps.vat_tu_id IN (${placeholders})
         ORDER BY ps.vat_tu_id ASC, pgh.ngay_giao ASC, pgh.id ASC, ps.id ASC`,
        [dateFrom, dateTo, ...vatTuIdsXuat],
      );

      for (const row of xuatRows || []) {
        const vtId = Number(row.vat_tu_id);
        if (!nguonXuatByVt.has(vtId)) nguonXuatByVt.set(vtId, []);
        nguonXuatByVt.get(vtId).push({
          phieu_giao_hang_id: row.phieu_giao_hang_id ? Number(row.phieu_giao_hang_id) : null,
          so_phieu: row.so_phieu || '',
          ngay_giao: row.ngay_giao || row.ngay_phat_sinh || null,
          so_luong: Number(row.so_luong) || 0,
          hop_dong_id: row.hop_dong_id ? Number(row.hop_dong_id) : null,
          so_hop_dong: row.so_hop_dong || '',
        });
      }
    }

    data = data.map((r) => ({
      ...r,
      nguon_nhap: nguonByVt.get(r.vat_tu_id) || [],
      nguon_xuat: nguonXuatByVt.get(r.vat_tu_id) || [],
    }));

    const summary = data.reduce(
      (acc, r) => {
        acc.so_mat_hang += 1;
        acc.tong_ton_dau += r.ton_dau;
        acc.tong_nhap += r.nhap_ky;
        acc.tong_xuat += r.xuat_ky;
        acc.tong_ton_cuoi += r.ton_cuoi;
        if (r.ton_cuoi > 1e-9) acc.so_con_ton += 1;
        else acc.so_het_hang += 1;
        return acc;
      },
      {
        so_mat_hang: 0,
        so_con_ton: 0,
        so_het_hang: 0,
        tong_ton_dau: 0,
        tong_nhap: 0,
        tong_xuat: 0,
        tong_ton_cuoi: 0,
      },
    );

    return res.json({
      data,
      summary,
      date_from: dateFrom,
      date_to: dateTo,
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải báo cáo tồn kho');
  }
});

export default router;
