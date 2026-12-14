import { Router } from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { generateHopDongChiTietExcel } from '../utils/hopDongChiTietExcel.js';
import { uploadExcelToHopDongDauRa } from '../utils/hopDongDrive.js';

const router = Router();

router.post('/xuat-hop-dong-excel', optionalAuth, async (req, res) => {
  try {
    const hopDongId = Number(req.body?.hop_dong_id);
    if (!hopDongId) {
      return res.status(400).json({ error: 'Thiếu hop_dong_id' });
    }

    const { buffer, fileName } = await generateHopDongChiTietExcel(hopDongId);

    let driveLink = null;
    let driveWarning = null;
    try {
      const uploaded = await uploadExcelToHopDongDauRa({
        userId: req.user?.id,
        hopDongId,
        fileName,
        buffer,
        shareWithEmail: req.user?.email,
      });
      driveLink = uploaded?.webViewLink || null;
      driveWarning = uploaded?.warning || null;
      if (driveWarning) console.warn('Drive Excel hop-dong:', driveWarning);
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

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const asciiName = fileName.replace(/[^\x20-\x7E]/g, '_');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
    if (driveWarning) res.setHeader('X-Drive-Warning', encodeURIComponent(driveWarning));
    return res.send(buffer);
  } catch (err) {
    console.error('POST /api/xuat-hop-dong-excel error:', err.message);
    return res.status(500).json({
      error: 'Xuất Excel thất bại',
      message: err.message,
    });
  }
});

export default router;
