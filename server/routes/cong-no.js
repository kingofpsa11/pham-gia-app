import { Router } from 'express';
import { query, queryOne } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';

const router = Router();

function displayCustomerName(tenCongTy, khachHangId) {
  const name = String(tenCongTy || '').trim();
  if (name) return name;
  const id = Number(khachHangId);
  return Number.isFinite(id) && id > 0 ? `Khách hàng #${id}` : 'Khách hàng không xác định';
}

/**
 * Công nợ phải thu theo khách hàng + chi tiết theo từng hợp đồng bán.
 * GET /api/cong-no
 */
router.get('/cong-no', async (_req, res) => {
  try {
    const now = new Date();
    const startOfMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;

    const [ghiNoRows, thanhToanRows, hopDongValueRows, daThuThang] = await Promise.all([
      // Ghi nợ theo hợp đồng (từ phiếu giao hàng) = hàng đã bàn giao
      query(
        `SELECT COALESCE(pgh.hop_dong_id, 0) AS hop_dong_id,
                COALESCE(NULLIF(TRIM(hd.so_hop_dong), ''), NULL) AS so_hop_dong,
                hd.ten_du_an,
                COALESCE(pgh.khach_hang_id, hd.khach_hang_id) AS khach_hang_id,
                COALESCE(kh.ten_cong_ty, '') AS ten_cong_ty,
                SUM(COALESCE(pgh.gia_tri_ghi_no, 0)) AS tong_gia_tri_ghi_no
         FROM phieu_giao_hang pgh
         LEFT JOIN hop_dong hd ON hd.id = pgh.hop_dong_id
         LEFT JOIN khach_hang kh ON kh.id = COALESCE(pgh.khach_hang_id, hd.khach_hang_id)
         WHERE COALESCE(pgh.khach_hang_id, hd.khach_hang_id) IS NOT NULL
           AND COALESCE(pgh.khach_hang_id, hd.khach_hang_id) > 0
         GROUP BY COALESCE(pgh.hop_dong_id, 0),
                  hd.so_hop_dong,
                  hd.ten_du_an,
                  COALESCE(pgh.khach_hang_id, hd.khach_hang_id),
                  kh.ten_cong_ty`
      ),
      // Thanh toán theo hợp đồng
      query(
        `SELECT COALESCE(dt.hop_dong_id, 0) AS hop_dong_id,
                dt.khach_hang_id,
                COALESCE(NULLIF(TRIM(hd.so_hop_dong), ''), NULL) AS so_hop_dong,
                hd.ten_du_an,
                COALESCE(kh.ten_cong_ty, '') AS ten_cong_ty,
                SUM(COALESCE(dt.so_tien, 0)) AS tong_da_thanh_toan
         FROM dong_tien_moi dt
         LEFT JOIN hop_dong hd ON hd.id = dt.hop_dong_id
         LEFT JOIN khach_hang kh ON kh.id = dt.khach_hang_id
         WHERE dt.khach_hang_id IS NOT NULL
           AND dt.khach_hang_id > 0
           AND (
             dt.loai_giao_dich = 'thu'
             OR (dt.loai_giao_dich = 'chuyen_khoan_noi_bo' AND dt.chieu_tien = 'thu')
           )
         GROUP BY COALESCE(dt.hop_dong_id, 0),
                  dt.khach_hang_id,
                  hd.so_hop_dong,
                  hd.ten_du_an,
                  kh.ten_cong_ty`
      ),
      // Tổng giá trị hợp đồng (giá HĐ + VAT) theo từng HĐ bán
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

    /** @type {Map<string, {
     *   hop_dong_id: number | null,
     *   so_hop_dong: string,
     *   ten_du_an: string,
     *   khach_hang_id: number,
     *   ten_cong_ty: string,
     *   tong_gia_tri_ghi_no: number,
     *   tong_gia_tri_hop_dong: number,
     *   tong_da_thanh_toan: number,
     * }>} */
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
          tong_gia_tri_ghi_no: 0,
          tong_gia_tri_hop_dong: 0,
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

    for (const r of ghiNoRows || []) {
      const row = ensureContract(r);
      if (row) row.tong_gia_tri_ghi_no += Number(r.tong_gia_tri_ghi_no) || 0;
    }

    for (const r of thanhToanRows || []) {
      const row = ensureContract(r);
      if (row) row.tong_da_thanh_toan += Number(r.tong_da_thanh_toan) || 0;
    }

    // Chỉ gắn giá trị HĐ vào các HĐ đã có phát sinh công nợ / thanh toán,
    // đồng thời bổ sung HĐ còn thiếu cho khách đã có trong danh sách.
    const customersWithActivity = new Set(
      [...contractMap.values()].map((c) => c.khach_hang_id)
    );
    for (const r of hopDongValueRows || []) {
      const khId = Number(r.khach_hang_id);
      if (!customersWithActivity.has(khId)) continue;
      const row = ensureContract(r);
      if (row) row.tong_gia_tri_hop_dong = Number(r.tong_gia_tri_hop_dong) || 0;
    }

    // Bổ sung tên KH còn thiếu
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

    // Gom theo khách hàng
    /** @type {Map<number, any>} */
    const customerMap = new Map();

    for (const c of contractMap.values()) {
      let kh = customerMap.get(c.khach_hang_id);
      if (!kh) {
        kh = {
          khach_hang_id: c.khach_hang_id,
          ten_cong_ty: displayCustomerName(c.ten_cong_ty, c.khach_hang_id),
          tong_gia_tri_ghi_no: 0,
          tong_gia_tri_hop_dong: 0,
          tong_da_thanh_toan: 0,
          con_phai_thu: 0,
          hop_dong: [],
        };
        customerMap.set(c.khach_hang_id, kh);
      } else if (c.ten_cong_ty && kh.ten_cong_ty.startsWith('Khách hàng #')) {
        kh.ten_cong_ty = displayCustomerName(c.ten_cong_ty, c.khach_hang_id);
      }

      const conPhaiThuHd = c.tong_gia_tri_ghi_no - c.tong_da_thanh_toan;
      kh.hop_dong.push({
        hop_dong_id: c.hop_dong_id,
        so_hop_dong: c.so_hop_dong,
        ten_du_an: c.ten_du_an,
        tong_gia_tri_ghi_no: c.tong_gia_tri_ghi_no,
        tong_gia_tri_hop_dong: c.tong_gia_tri_hop_dong,
        tong_da_thanh_toan: c.tong_da_thanh_toan,
        con_phai_thu: conPhaiThuHd,
      });
      kh.tong_gia_tri_ghi_no += c.tong_gia_tri_ghi_no;
      kh.tong_gia_tri_hop_dong += c.tong_gia_tri_hop_dong;
      kh.tong_da_thanh_toan += c.tong_da_thanh_toan;
    }

    const customers = [...customerMap.values()]
      .map((kh) => {
        kh.hop_dong.sort((a, b) => b.con_phai_thu - a.con_phai_thu);
        kh.con_phai_thu = kh.tong_gia_tri_ghi_no - kh.tong_da_thanh_toan;
        kh.ten_cong_ty = displayCustomerName(kh.ten_cong_ty, kh.khach_hang_id);
        return kh;
      })
      .filter((kh) => Number.isFinite(kh.khach_hang_id) && kh.khach_hang_id > 0);

    customers.sort((a, b) => b.con_phai_thu - a.con_phai_thu);

    const tongCongNoPhaiThu = customers.reduce((s, c) => s + Math.max(0, c.con_phai_thu), 0);
    const soKhachHangDangNo = customers.filter((c) => c.con_phai_thu > 0).length;

    return res.json({
      data: customers,
      tong_cong_no_phai_thu: tongCongNoPhaiThu,
      so_khach_hang_dang_no: soKhachHangDangNo,
      tong_da_thu_thang_nay: Number(daThuThang?.tong) || 0,
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải công nợ');
  }
});

export default router;
