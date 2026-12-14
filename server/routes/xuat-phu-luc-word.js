import { Router } from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { generatePhuLucDocx } from '../utils/phuLucWord.js';
import { uploadWordToHopDongDauRa } from '../utils/hopDongDrive.js';

const router = Router();

router.post('/xuat-phu-luc-word', optionalAuth, async (req, res) => {
  try {
    const phuLucId = req.body?.phu_luc_id;
    if (!phuLucId) {
      return res.status(400).json({ error: 'Thiếu phu_luc_id' });
    }
    const { buffer, fileName, hopDongId } = await generatePhuLucDocx(phuLucId);

    let driveLink = null;
    let driveWarning = null;
    try {
      const uploaded = await uploadWordToHopDongDauRa({
        userId: req.user?.id,
        hopDongId,
        fileName,
        buffer,
        shareWithEmail: req.user?.email,
      });
      driveLink = uploaded?.webViewLink || null;
      driveWarning = uploaded?.warning || null;
      if (driveWarning) console.warn('Drive Word phu-luc:', driveWarning);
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
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    const encodedName = encodeURIComponent(fileName);
    const asciiName = fileName.replace(/[^\x20-\x7E]/g, '_').replace(/"/g, '');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiName}"; filename*=UTF-8''${encodedName}`,
    );
    if (driveWarning) res.setHeader('X-Drive-Warning', encodeURIComponent(driveWarning));
    return res.send(buffer);
  } catch (err) {
    console.error('POST /api/xuat-phu-luc-word error:', err.message);
    return res.status(500).json({
      error: 'Xuất phụ lục Word thất bại',
      message: err.message,
    });
  }
});

export default router;
