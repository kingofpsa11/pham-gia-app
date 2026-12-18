import { Router } from 'express';
import { queryOne } from '../db.js';
import { optionalAuth } from '../middleware/auth.js';
import { generateBaoGiaExcel, buildBaoGiaDriveExcelName } from '../utils/baoGiaExcel.js';
import { uploadExcelToBaoGiaDauRa } from '../utils/baoGiaDrive.js';
import { uploadExcelToHopDongDauRa } from '../utils/hopDongDrive.js';

const router = Router();

router.post('/xuat-bao-gia-excel', optionalAuth, async (req, res) => {
  try {
    const { bao_gia_id, mau_key } = req.body ?? {};
    if (!bao_gia_id || !mau_key) {
      return res.status(400).json({ error: 'Thiếu bao_gia_id hoặc mau_key' });
    }

    const { buffer, fileName } = await generateBaoGiaExcel(bao_gia_id, mau_key);

    const bg = await queryOne(
      'SELECT hop_dong_id, so_bao_gia, ten_du_an FROM bao_gia WHERE id = ?',
      [bao_gia_id],
    );
    const hopDongId = Number(bg?.hop_dong_id) > 0 ? Number(bg.hop_dong_id) : null;
    const driveFileName = buildBaoGiaDriveExcelName(bg?.so_bao_gia, bg?.ten_du_an);

    let driveLink = null;
    let driveWarning = null;
    let savedTo = null;
    try {
      if (hopDongId) {
        const uploaded = await uploadExcelToHopDongDauRa({
          userId: req.user?.id,
          hopDongId,
          fileName: driveFileName,
          buffer,
          shareWithEmail: req.user?.email,
        });
        driveLink = uploaded?.webViewLink || null;
        driveWarning = uploaded?.warning || null;
        if (driveLink) savedTo = 'hop_dong';
        if (driveWarning) console.warn('Drive Excel bao-gia→hop-dong:', driveWarning);
      }

      // Chưa chuyển HĐ, hoặc upload HĐ thất bại → lưu folder báo giá
      if (!driveLink) {
        const uploaded = await uploadExcelToBaoGiaDauRa({
          userId: req.user?.id,
          baoGiaId: bao_gia_id,
          fileName: driveFileName,
          buffer,
          shareWithEmail: req.user?.email,
        });
        driveLink = uploaded?.webViewLink || null;
        driveWarning = uploaded?.warning || driveWarning || null;
        if (driveLink) savedTo = 'bao_gia';
        if (uploaded?.warning) console.warn('Drive Excel bao-gia:', uploaded.warning);
      }
    } catch (driveErr) {
      console.error('Drive upload error:', driveErr.message);
      driveWarning = driveErr.message;
    }

    if (driveLink) {
      return res.json({
        ok: true,
        savedToDrive: true,
        savedTo,
        driveLink,
        fileName: driveFileName,
      });
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    if (driveWarning) res.setHeader('X-Drive-Warning', encodeURIComponent(driveWarning));
    return res.send(buffer);
  } catch (err) {
    console.error('POST /api/xuat-bao-gia-excel error:', err.message);
    return res.status(500).json({
      error: 'Xuất Excel thất bại',
      message: err.message,
    });
  }
});

export default router;
