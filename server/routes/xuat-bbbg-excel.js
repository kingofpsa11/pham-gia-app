import { Router } from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { queryOne } from '../db.js';
import { generateBbbgExcel } from '../utils/bbbgExcel.js';
import { uploadExcelToHopDongDauRa } from '../utils/hopDongDrive.js';

const router = Router();

router.post('/xuat-bbbg-excel', optionalAuth, async (req, res) => {
  try {
    const phieuId = req.body?.phieu_giao_hang_id;
    if (!phieuId) {
      return res.status(400).json({ error: 'Thiếu phieu_giao_hang_id' });
    }

    const { buffer, fileName } = await generateBbbgExcel(phieuId, {
      nguoi_giao: req.body?.nguoi_giao,
      chuc_vu_giao: req.body?.chuc_vu_giao,
      nguoi_nhan: req.body?.nguoi_nhan,
      chuc_vu_nhan: req.body?.chuc_vu_nhan,
      so_bbbg: req.body?.so_bbbg,
    });

    let driveLink = null;
    let driveWarning = null;
    try {
      const pgh = await queryOne('SELECT hop_dong_id FROM phieu_giao_hang WHERE id = ?', [phieuId]);
      if (pgh?.hop_dong_id) {
        const uploaded = await uploadExcelToHopDongDauRa({
          userId: req.user?.id,
          hopDongId: pgh.hop_dong_id,
          fileName,
          buffer,
          shareWithEmail: req.user?.email,
        });
        driveLink = uploaded?.webViewLink || null;
        driveWarning = uploaded?.warning || null;
        if (driveWarning) console.warn('Drive Excel BBBG:', driveWarning);
      } else {
        driveWarning = 'Phiếu giao hàng chưa liên kết hợp đồng nên chưa lưu được lên Drive';
      }
    } catch (driveErr) {
      console.error('Drive upload error:', driveErr.message);
      driveWarning = driveErr.message;
    }

    if (driveLink) {
      return res.json({
        ok: true,
        savedToDrive: true,
        driveLink,
        fileName,
      });
    }

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    if (driveWarning) res.setHeader('X-Drive-Warning', encodeURIComponent(driveWarning));
    return res.send(buffer);
  } catch (err) {
    console.error('POST /api/xuat-bbbg-excel error:', err.message);
    return res.status(500).json({
      error: 'Xuất biên bản bàn giao thất bại',
      message: err.message,
    });
  }
});

export default router;
