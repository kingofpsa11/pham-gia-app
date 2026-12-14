import { Router } from 'express';
import { optionalAuth } from '../middleware/auth.js';
import { generateHopDongDocx } from '../utils/hopDongWord.js';
import { uploadWordToHopDongDauRa } from '../utils/hopDongDrive.js';

const router = Router();

router.post('/xuat-hop-dong-word', optionalAuth, async (req, res) => {
  try {
    const hopDongId = req.body?.hop_dong_id;
    if (!hopDongId) {
      return res.status(400).json({ error: 'Thiếu hop_dong_id' });
    }

    const { buffer, fileName } = await generateHopDongDocx(hopDongId);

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
      if (driveWarning) console.warn('Drive Word hop-dong:', driveWarning);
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
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${fileName.replace(/[^\x20-\x7E]/g, '_')}"; filename*=UTF-8''${encodedName}`,
    );
    if (driveWarning) res.setHeader('X-Drive-Warning', encodeURIComponent(driveWarning));
    return res.send(buffer);
  } catch (err) {
    console.error('POST /api/xuat-hop-dong-word error:', err.message);
    return res.status(500).json({
      error: 'Xuất Word thất bại',
      message: err.message,
    });
  }
});

export default router;
