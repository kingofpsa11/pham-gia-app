import * as XLSX from 'xlsx';
import { query, queryOne } from '../db.js';
import { applyVanChuyenToChiTiet } from './baoGiaCalc.js';

function calcLaiPct(giaBan, giaVon) {
  const von = Number(giaVon) || 0;
  if (von <= 0) return 0;
  return Math.round((((Number(giaBan) || 0) - von) / von) * 100 * 100) / 100;
}

export async function generateHopDongChiTietExcel(hopDongId) {
  const hd = await queryOne(
    `SELECT hd.*, kh.ten_cong_ty
     FROM hop_dong hd
     LEFT JOIN khach_hang kh ON hd.khach_hang_id = kh.id
     WHERE hd.id = ?`,
    [hopDongId],
  );
  if (!hd) throw new Error(`Không tìm thấy hợp đồng id=${hopDongId}`);

  const items = await query(
    `SELECT ct.*, ncc.ten_nha_cung_cap
     FROM hop_dong_chi_tiet ct
     LEFT JOIN nha_cung_cap ncc ON ct.nha_cung_cap_id = ncc.id
     WHERE ct.hop_dong_id = ?
     ORDER BY ct.id`,
    [hopDongId],
  );

  const cheDo = Number(hd.che_do_van_chuyen ?? 0);
  const phi = Number(hd.phi_van_chuyen) || 0;
  const withVc = applyVanChuyenToChiTiet(
    (items || []).map((r) => ({
      ...r,
      gia_ban_chua_van_chuyen: Number(r.gia_ban_thuc_te) || 0,
    })),
    cheDo,
    phi,
  );

  const rows = withVc.map((ct, idx) => {
    const sl = Number(ct.so_luong) || 0;
    const giaVon = Number(ct.don_gia_von) || 0;
    const giaChua = Number(ct.gia_ban_chua_van_chuyen) || Number(ct.gia_ban_thuc_te) || 0;
    const vcPhanBo = cheDo === 1 ? Number(ct.chi_phi_van_chuyen_phan_bo) || 0 : 0;
    const giaBanCoVc = Number(ct.gia_ban_thuc_te) || giaChua;
    const giaHD = Number(ct.gia_hop_dong) || 0;
    const thanhTien = sl * giaHD;
    const laiPct = calcLaiPct(giaChua, giaVon);
    const laiThucTe = sl * (giaChua - giaVon);
    return {
      STT: idx + 1,
      'Tên sản phẩm': ct.ten_san_pham || '',
      'Nhà cung cấp': ct.ten_nha_cung_cap || '',
      'Đơn vị': ct.don_vi || '',
      'Số lượng': sl,
      'Đơn giá vốn': giaVon,
      'Lãi (%)': laiPct,
      'Giá bán (chưa VC)': giaChua,
      'VC phân bổ': vcPhanBo,
      'Giá bán (gồm VC)': giaBanCoVc,
      'Chênh lệch (%)': Number(ct.chenh_lech_phan_tram) || 0,
      'Giá hợp đồng': giaHD,
      'Thành tiền': thanhTien,
      'Thuế (%)': Number(ct.thue_suat) || 0,
      'Lãi thực tế': laiThucTe,
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ STT: '' }]);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 40 },
    { wch: 18 },
    { wch: 8 },
    { wch: 10 },
    { wch: 14 },
    { wch: 10 },
    { wch: 16 },
    { wch: 12 },
    { wch: 16 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 10 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Chi tiết HĐ');

  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const safeSo = String(hd.so_hop_dong || `HD-${hopDongId}`)
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '') || `HD-${hopDongId}`;
  return { buffer, fileName: `Chi_tiet_HD_${safeSo}.xlsx` };
}
