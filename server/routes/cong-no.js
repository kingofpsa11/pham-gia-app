import { Router } from 'express';
import { query, queryOne } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import {
  CHI_TIET_SELECT,
  calcTotalsFromPhieuChiTiet,
  enrichPhieuChiTietRows,
  loadHopDongChiTietOrdered,
} from '../utils/phieuGiaoHangChiTiet.js';

const router = Router();

function displayCustomerName(tenCongTy, khachHangId) {
  const name = String(tenCongTy || '').trim();
  if (name) return name;
  const id = Number(khachHangId);
  return Number.isFinite(id) && id > 0 ? `Khách hàng #${id}` : 'Khách hàng không xác định';
}

function ymd(value) {
  if (!value) return '';
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function isBefore(day, dateFrom) {
  if (!dateFrom) return false;
  return day < dateFrom;
}

function isInPeriod(day, dateFrom, dateTo) {
  if (!day) return false;
  if (dateFrom && day < dateFrom) return false;
  if (dateTo && day > dateTo) return false;
  return true;
}

/**
 * Phiếu giao hàng → từng phiếu với giá trị sau VAT (tính lại từ chi tiết).
 */
async function loadDeliveryEvents() {
  const pghRows = await query(
    `SELECT pgh.id,
            pgh.hop_dong_id,
            pgh.gia_tri_ghi_no,
            pgh.ngay_giao,
            COALESCE(pgh.khach_hang_id, hd.khach_hang_id) AS khach_hang_id,
            COALESCE(NULLIF(TRIM(hd.so_hop_dong), ''), NULL) AS so_hop_dong,
            hd.ten_du_an,
            COALESCE(kh.ten_cong_ty, '') AS ten_cong_ty
     FROM phieu_giao_hang pgh
     LEFT JOIN hop_dong hd ON hd.id = pgh.hop_dong_id
     LEFT JOIN khach_hang kh ON kh.id = COALESCE(pgh.khach_hang_id, hd.khach_hang_id)
     WHERE COALESCE(pgh.khach_hang_id, hd.khach_hang_id) IS NOT NULL
       AND COALESCE(pgh.khach_hang_id, hd.khach_hang_id) > 0`
  );
  if (!pghRows.length) return [];

  const pghIds = pghRows.map((r) => r.id);
  const hdIds = [...new Set(pghRows.map((r) => r.hop_dong_id).filter(Boolean))];
  const placeholders = pghIds.map(() => '?').join(',');

  const [chiTietAll, ...hdLists] = await Promise.all([
    query(
      `${CHI_TIET_SELECT} WHERE pghct.phieu_giao_hang_id IN (${placeholders}) ORDER BY pghct.id`,
      pghIds
    ),
    ...hdIds.map((hdId) => loadHopDongChiTietOrdered(hdId)),
  ]);

  const chiTietByPgh = new Map();
  for (const ct of chiTietAll || []) {
    const key = ct.phieu_giao_hang_id;
    if (!chiTietByPgh.has(key)) chiTietByPgh.set(key, []);
    chiTietByPgh.get(key).push(ct);
  }
  const hdChiTietByHd = new Map();
  hdIds.forEach((hdId, i) => {
    hdChiTietByHd.set(hdId, hdLists[i] || []);
  });

  return pghRows.map((pgh) => {
    const chiTietRaw = chiTietByPgh.get(pgh.id) || [];
    const hdRows = hdChiTietByHd.get(pgh.hop_dong_id) || [];
    const enriched = enrichPhieuChiTietRows(chiTietRaw, hdRows);
    const calc = calcTotalsFromPhieuChiTiet(enriched);
    const soTien =
      enriched.length > 0 && calc.tongSauThue > 0
        ? calc.tongSauThue
        : Number(pgh.gia_tri_ghi_no) || 0;
    return {
      hop_dong_id: Number(pgh.hop_dong_id) || 0,
      khach_hang_id: Number(pgh.khach_hang_id),
      so_hop_dong: pgh.so_hop_dong,
      ten_du_an: pgh.ten_du_an,
      ten_cong_ty: pgh.ten_cong_ty,
      ngay: ymd(pgh.ngay_giao),
      so_tien: soTien,
    };
  });
}

async function loadPaymentEvents() {
  const rows = await query(
    `SELECT COALESCE(dt.hop_dong_id, 0) AS hop_dong_id,
            dt.khach_hang_id,
            COALESCE(NULLIF(TRIM(hd.so_hop_dong), ''), NULL) AS so_hop_dong,
            hd.ten_du_an,
            COALESCE(kh.ten_cong_ty, '') AS ten_cong_ty,
            dt.ngay_giao_dich,
            COALESCE(dt.so_tien, 0) AS so_tien
     FROM dong_tien_moi dt
     LEFT JOIN hop_dong hd ON hd.id = dt.hop_dong_id
     LEFT JOIN khach_hang kh ON kh.id = dt.khach_hang_id
     WHERE dt.khach_hang_id IS NOT NULL
       AND dt.khach_hang_id > 0
       AND (
         dt.loai_giao_dich = 'thu'
         OR (dt.loai_giao_dich = 'chuyen_khoan_noi_bo' AND dt.chieu_tien = 'thu')
       )`
  );
  return (rows || []).map((r) => ({
    hop_dong_id: Number(r.hop_dong_id) || 0,
    khach_hang_id: Number(r.khach_hang_id),
    so_hop_dong: r.so_hop_dong,
    ten_du_an: r.ten_du_an,
    ten_cong_ty: r.ten_cong_ty,
    ngay: ymd(r.ngay_giao_dich),
    so_tien: Number(r.so_tien) || 0,
  }));
}

/**
 * Công nợ phải thu theo khách hàng + kỳ (đầu kỳ / phát sinh / cuối kỳ).
 * GET /api/cong-no?date_from=YYYY-MM-DD&date_to=YYYY-MM-DD
 */
router.get('/cong-no', async (req, res) => {
  try {
    const dateFrom = ymd(req.query.date_from) || '';
    const dateTo = ymd(req.query.date_to) || '';

    const now = new Date();
    const startOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

    const [deliveries, payments, hopDongValueRows, daThuThang] = await Promise.all([
      loadDeliveryEvents(),
      loadPaymentEvents(),
      query(
        `SELECT hd.id AS hop_dong_id,
                hd.khach_hang_id,
                COALESCE(NULLIF(TRIM(hd.so_hop_dong), ''), CONCAT('#', hd.id)) AS so_hop_dong,
                COALESCE(hd.ten_du_an, '') AS ten_du_an,
                COALESCE(kh.ten_cong_ty, '') AS ten_cong_ty,
                COALESCE(SUM(
                  (COALESCE(hdct.so_luong, 0) * COALESCE(hdct.gia_hop_dong, 0))
                  * (1 + COALESCE(hdct.thue_suat, 0) / 100)
                ), 0) AS tong_gia_tri_hop_dong
         FROM hop_dong hd
         LEFT JOIN hop_dong_chi_tiet hdct ON hdct.hop_dong_id = hd.id
         LEFT JOIN khach_hang kh ON kh.id = hd.khach_hang_id
         WHERE hd.khach_hang_id IS NOT NULL
           AND hd.khach_hang_id > 0
         GROUP BY hd.id, hd.khach_hang_id, hd.so_hop_dong, hd.ten_du_an, kh.ten_cong_ty`
      ),
      queryOne(
        `SELECT COALESCE(SUM(so_tien), 0) AS tong
         FROM dong_tien_moi
         WHERE khach_hang_id IS NOT NULL
           AND khach_hang_id > 0
           AND (
             loai_giao_dich = 'thu'
             OR (loai_giao_dich = 'chuyen_khoan_noi_bo' AND chieu_tien = 'thu')
           )
           AND DATE(ngay_giao_dich) >= ?`,
        [startOfMonth]
      ),
    ]);

    /** @type {Map<string, any>} */
    const contractMap = new Map();

    function contractKey(khId, hdId) {
      return `${Number(khId)}:${Number(hdId) || 0}`;
    }

    function ensureContract({ hop_dong_id, so_hop_dong, ten_du_an, khach_hang_id, ten_cong_ty }) {
      const hdId = Number(hop_dong_id) || 0;
      const khId = Number(khach_hang_id);
      if (!Number.isFinite(khId) || khId <= 0) return null;
      const key = contractKey(khId, hdId);
      let row = contractMap.get(key);
      if (!row) {
        row = {
          hop_dong_id: hdId || null,
          so_hop_dong: String(so_hop_dong || '').trim() || (hdId ? `#${hdId}` : 'Chưa gắn hợp đồng'),
          ten_du_an: ten_du_an || '',
          khach_hang_id: khId,
          ten_cong_ty: String(ten_cong_ty || '').trim(),
          tong_gia_tri_hop_dong: 0,
          giao_truoc: 0,
          thu_truoc: 0,
          phat_sinh_tang: 0,
          phat_sinh_giam: 0,
          tong_gia_tri_ghi_no: 0,
          tong_da_thanh_toan: 0,
        };
        contractMap.set(key, row);
      } else {
        if (!row.ten_cong_ty && ten_cong_ty) row.ten_cong_ty = String(ten_cong_ty).trim();
        if (so_hop_dong && (!row.so_hop_dong || row.so_hop_dong.startsWith('#'))) {
          row.so_hop_dong = String(so_hop_dong).trim();
        }
        if (ten_du_an && !row.ten_du_an) row.ten_du_an = ten_du_an;
      }
      return row;
    }

    for (const ev of deliveries) {
      const row = ensureContract(ev);
      if (!row) continue;
      row.tong_gia_tri_ghi_no += ev.so_tien;
      if (dateFrom && isBefore(ev.ngay, dateFrom)) {
        row.giao_truoc += ev.so_tien;
      } else if (isInPeriod(ev.ngay, dateFrom, dateTo)) {
        row.phat_sinh_tang += ev.so_tien;
      }
    }

    for (const ev of payments) {
      const row = ensureContract(ev);
      if (!row) continue;
      row.tong_da_thanh_toan += ev.so_tien;
      if (dateFrom && isBefore(ev.ngay, dateFrom)) {
        row.thu_truoc += ev.so_tien;
      } else if (isInPeriod(ev.ngay, dateFrom, dateTo)) {
        row.phat_sinh_giam += ev.so_tien;
      }
    }

    // Không chọn kỳ → coi toàn bộ là phát sinh trong kỳ, đầu kỳ = 0
    if (!dateFrom && !dateTo) {
      for (const row of contractMap.values()) {
        row.phat_sinh_tang = row.tong_gia_tri_ghi_no;
        row.phat_sinh_giam = row.tong_da_thanh_toan;
        row.giao_truoc = 0;
        row.thu_truoc = 0;
      }
    }

    const customersWithActivity = new Set(
      [...contractMap.values()].map((c) => c.khach_hang_id)
    );
    for (const r of hopDongValueRows || []) {
      const khId = Number(r.khach_hang_id);
      if (!customersWithActivity.has(khId)) continue;
      const row = ensureContract(r);
      if (row) row.tong_gia_tri_hop_dong = Number(r.tong_gia_tri_hop_dong) || 0;
    }

    const missingNameIds = [
      ...new Set(
        [...contractMap.values()]
          .filter((c) => !String(c.ten_cong_ty || '').trim() && c.khach_hang_id)
          .map((c) => c.khach_hang_id)
      ),
    ];
    if (missingNameIds.length > 0) {
      const placeholders = missingNameIds.map(() => '?').join(',');
      const nameRows = await query(
        `SELECT id, ten_cong_ty FROM khach_hang WHERE id IN (${placeholders})`,
        missingNameIds
      );
      const nameMap = new Map(
        (nameRows || []).map((r) => [Number(r.id), String(r.ten_cong_ty || '').trim()])
      );
      for (const c of contractMap.values()) {
        if (!String(c.ten_cong_ty || '').trim()) {
          c.ten_cong_ty = nameMap.get(c.khach_hang_id) || '';
        }
      }
    }

    /** @type {Map<number, any>} */
    const customerMap = new Map();

    for (const c of contractMap.values()) {
      const congNoDauKy = c.giao_truoc - c.thu_truoc;
      const congNoCuoiKy = congNoDauKy + c.phat_sinh_tang - c.phat_sinh_giam;

      let kh = customerMap.get(c.khach_hang_id);
      if (!kh) {
        kh = {
          khach_hang_id: c.khach_hang_id,
          ten_cong_ty: displayCustomerName(c.ten_cong_ty, c.khach_hang_id),
          tong_gia_tri_ghi_no: 0,
          tong_gia_tri_hop_dong: 0,
          tong_da_thanh_toan: 0,
          cong_no_dau_ky: 0,
          phat_sinh_tang: 0,
          phat_sinh_giam: 0,
          cong_no_cuoi_ky: 0,
          con_phai_thu: 0,
          hop_dong: [],
        };
        customerMap.set(c.khach_hang_id, kh);
      } else if (c.ten_cong_ty && kh.ten_cong_ty.startsWith('Khách hàng #')) {
        kh.ten_cong_ty = displayCustomerName(c.ten_cong_ty, c.khach_hang_id);
      }

      kh.hop_dong.push({
        hop_dong_id: c.hop_dong_id,
        so_hop_dong: c.so_hop_dong,
        ten_du_an: c.ten_du_an,
        tong_gia_tri_ghi_no: c.tong_gia_tri_ghi_no,
        tong_gia_tri_hop_dong: c.tong_gia_tri_hop_dong,
        tong_da_thanh_toan: c.tong_da_thanh_toan,
        cong_no_dau_ky: congNoDauKy,
        phat_sinh_tang: c.phat_sinh_tang,
        phat_sinh_giam: c.phat_sinh_giam,
        cong_no_cuoi_ky: congNoCuoiKy,
        con_phai_thu: congNoCuoiKy,
      });
      kh.tong_gia_tri_ghi_no += c.tong_gia_tri_ghi_no;
      kh.tong_gia_tri_hop_dong += c.tong_gia_tri_hop_dong;
      kh.tong_da_thanh_toan += c.tong_da_thanh_toan;
      kh.cong_no_dau_ky += congNoDauKy;
      kh.phat_sinh_tang += c.phat_sinh_tang;
      kh.phat_sinh_giam += c.phat_sinh_giam;
      kh.cong_no_cuoi_ky += congNoCuoiKy;
    }

    const customers = [...customerMap.values()]
      .map((kh) => {
        kh.hop_dong.sort((a, b) => b.cong_no_cuoi_ky - a.cong_no_cuoi_ky);
        kh.con_phai_thu = kh.cong_no_cuoi_ky;
        kh.ten_cong_ty = displayCustomerName(kh.ten_cong_ty, kh.khach_hang_id);
        return kh;
      })
      .filter((kh) => Number.isFinite(kh.khach_hang_id) && kh.khach_hang_id > 0);

    customers.sort((a, b) => b.cong_no_cuoi_ky - a.cong_no_cuoi_ky);

    const tongCongNoPhaiThu = customers.reduce((s, c) => s + Math.max(0, c.cong_no_cuoi_ky), 0);
    const soKhachHangDangNo = customers.filter((c) => c.cong_no_cuoi_ky > 0).length;
    const tongPhatSinhTang = customers.reduce((s, c) => s + c.phat_sinh_tang, 0);
    const tongPhatSinhGiam = customers.reduce((s, c) => s + c.phat_sinh_giam, 0);

    return res.json({
      data: customers,
      date_from: dateFrom || null,
      date_to: dateTo || null,
      tong_cong_no_phai_thu: tongCongNoPhaiThu,
      so_khach_hang_dang_no: soKhachHangDangNo,
      tong_da_thu_thang_nay: Number(daThuThang?.tong) || 0,
      tong_phat_sinh_tang: tongPhatSinhTang,
      tong_phat_sinh_giam: tongPhatSinhGiam,
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải công nợ');
  }
});

export default router;
