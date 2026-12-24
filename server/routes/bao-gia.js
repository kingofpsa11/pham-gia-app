import { Router } from 'express';
import { query, queryOne } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import { parsePaging, sqlLimitOffset } from '../utils/pagination.js';
import { calcTongThanhToanBaoGia, calcTongThanhToanHopDong } from '../utils/baoGiaCalc.js';
import {
  parseNamFromDate,
  findBaoGiaTrungSo,
  messageBaoGiaTrung,
} from '../utils/soTrungNam.js';
import { nextSoHopDongBan } from '../utils/soChungTu.js';
import { optionalAuth } from '../middleware/auth.js';
import { ensureBaoGiaDriveFolders, resolveTenFolderBaoGia } from '../utils/baoGiaDrive.js';
import { ensureHopDongDriveFolders } from '../utils/hopDongDrive.js';
import { copyDriveFolderContents, getValidAccessToken } from '../utils/googleDrive.js';
import { toSqlLikePattern } from '../utils/searchLike.js';
import {
  isMauPhamGia,
  formatSoBaoGiaPhamGia,
  nextBaoGiaStt,
} from '../utils/baoGiaStt.js';

const router = Router();
router.use(optionalAuth);

function insertId(result) {
  return Number(result?.insertId ?? result?.[0]?.insertId);
}

const BG_JOIN_SELECT = `
  SELECT bg.*, kh.ten_cong_ty
  FROM bao_gia bg
  LEFT JOIN khach_hang kh ON bg.khach_hang_id = kh.id
`;

async function loadBaoGiaJoined(id) {
  return queryOne(`${BG_JOIN_SELECT} WHERE bg.id = ?`, [id]);
}

async function attachDriveFolders(req, baoGiaId, { forceNew = false } = {}) {
  try {
    const row = await loadBaoGiaJoined(baoGiaId);
    if (!row) return { data: null };
    const drive = await ensureBaoGiaDriveFolders({
      userId: req.user?.id,
      baoGia: row,
      tenKhachHang: row.ten_cong_ty || '',
      shareWithEmail: req.user?.email || '',
      forceNew,
    });
    if (drive?.id_folder) {
      await query(
        'UPDATE bao_gia SET ten_folder_du_an = ?, id_folder_du_an = ? WHERE id = ?',
        [drive.ten_folder || '', drive.id_folder, baoGiaId],
      );
      const saved = await loadBaoGiaJoined(baoGiaId);
      if (saved) {
        row.ten_folder_du_an = saved.ten_folder_du_an;
        row.id_folder_du_an = saved.id_folder_du_an;
      } else {
        row.ten_folder_du_an = drive.ten_folder || '';
        row.id_folder_du_an = drive.id_folder;
      }
      console.log('Saved bao_gia Drive folder', {
        baoGiaId,
        id_folder_du_an: row.id_folder_du_an,
        ten_folder_du_an: row.ten_folder_du_an,
      });
    }
    return { data: row, drive, warning: drive?.warning || null };
  } catch (err) {
    console.error('attachBaoGiaDriveFolders:', err.message || err);
    const row = await loadBaoGiaJoined(baoGiaId);
    return {
      data: row || null,
      warning: err.message || 'Không tạo được thư mục Google Drive',
    };
  }
}

router.get('/bao-gia', async (req, res) => {
  try {
    const search = String(req.query.search || '');
    const khachHangId = String(req.query.khach_hang_id || '');
    const mauBaoGia = String(req.query.mau_bao_gia || '');
    const dateFrom = String(req.query.date_from || '');
    const dateTo = String(req.query.date_to || '');
    const sortByRaw = String(req.query.sort_by || 'ngay_bao_gia').trim();
    const sortDirRaw = String(req.query.sort_dir || 'desc').trim().toLowerCase();
    const { page, limit, offset } = parsePaging(req.query);
    const sortMap = {
      stt: 'bg.stt',
      so_bao_gia: 'bg.so_bao_gia',
      ngay_bao_gia: 'UNIX_TIMESTAMP(bg.ngay_bao_gia)',
      ten_cong_ty: 'kh.ten_cong_ty',
      ten_du_an: 'bg.ten_du_an',
      phien_ban: 'bg.phien_ban',
      mau_bao_gia: 'bg.mau_bao_gia',
      trang_thai: 'CASE WHEN bg.hop_dong_id IS NULL THEN 0 ELSE 1 END',
    };
    const sortBy = sortByRaw === 'tong_thanh_toan' || sortByRaw in sortMap ? sortByRaw : 'ngay_bao_gia';
    const sortDir = sortDirRaw === 'asc' ? 'ASC' : 'DESC';
    const orderSecondary =
      sortBy === 'ngay_bao_gia'
        ? 'bg.id DESC'
        : 'UNIX_TIMESTAMP(bg.ngay_bao_gia) DESC, bg.id DESC';

    const conditions = [];
    const params = [];

    const like = toSqlLikePattern(search);
    if (like) {
      conditions.push('(bg.so_bao_gia LIKE ? OR bg.ten_du_an LIKE ? OR kh.ten_cong_ty LIKE ? OR CAST(bg.stt AS CHAR) LIKE ?)');
      params.push(like, like, like, like);
    }
    if (khachHangId) {
      conditions.push('bg.khach_hang_id = ?');
      params.push(khachHangId);
    }
    if (mauBaoGia) {
      conditions.push('bg.mau_bao_gia = ?');
      params.push(mauBaoGia);
    }
    if (dateFrom) {
      conditions.push('bg.ngay_bao_gia >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push('bg.ngay_bao_gia <= ?');
      params.push(dateTo);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRow = await queryOne(
      `SELECT COUNT(*) AS total FROM bao_gia bg
       LEFT JOIN khach_hang kh ON bg.khach_hang_id = kh.id ${where}`,
      params
    );
    const attachTong = async (targetRows) => {
      if (!targetRows.length) return;
      const ids = targetRows.map((r) => r.id);
      const placeholders = ids.map(() => '?').join(',');
      const allChiTiet = await query(
        `SELECT * FROM bao_gia_chi_tiet WHERE bao_gia_id IN (${placeholders})`,
        ids
      );
      const chiTietByBg = new Map();
      for (const ct of allChiTiet) {
        const list = chiTietByBg.get(ct.bao_gia_id) || [];
        list.push(ct);
        chiTietByBg.set(ct.bao_gia_id, list);
      }
      for (const row of targetRows) {
        row.tong_thanh_toan = calcTongThanhToanBaoGia(
          chiTietByBg.get(row.id) || [],
          row.che_do_van_chuyen,
          row.phi_van_chuyen
        );
      }
    };

    let rows;
    if (sortBy === 'tong_thanh_toan') {
      const allRows = await query(
        `SELECT bg.*, kh.ten_cong_ty FROM bao_gia bg
         LEFT JOIN khach_hang kh ON bg.khach_hang_id = kh.id
         ${where}`,
        params
      );
      await attachTong(allRows);
      const dir = sortDir === 'ASC' ? 1 : -1;
      allRows.sort((a, b) => {
        const diff = (Number(a.tong_thanh_toan) || 0) - (Number(b.tong_thanh_toan) || 0);
        if (diff) return diff * dir;
        const dateDiff =
          new Date(b.ngay_bao_gia).getTime() - new Date(a.ngay_bao_gia).getTime();
        if (dateDiff) return dateDiff;
        return Number(b.id) - Number(a.id);
      });
      rows = allRows.slice(offset, offset + limit);
    } else {
      rows = await query(
        `SELECT bg.*, kh.ten_cong_ty FROM bao_gia bg
         LEFT JOIN khach_hang kh ON bg.khach_hang_id = kh.id
         ${where} ORDER BY ${sortMap[sortBy]} ${sortDir}, ${orderSecondary} ${sqlLimitOffset(limit, offset)}`,
        params
      );
      await attachTong(rows);
    }

    return res.json({ data: rows, total: countRow?.total || 0, page, limit });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải báo giá');
  }
});

router.get('/bao-gia/so-tiep-theo', async (_req, res) => {
  try {
    const stt = await nextBaoGiaStt();
    return res.json({ data: { stt, so: formatSoBaoGiaPhamGia(stt) } });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể lấy số thứ tự báo giá tiếp theo');
  }
});

router.get('/bao-gia/kiem-tra-so', async (req, res) => {
  try {
    const so = String(req.query.so_bao_gia || req.query.so || '').trim();
    const nam = parseInt(String(req.query.nam || ''), 10) || parseNamFromDate(req.query.ngay_bao_gia);
    const excludeId = req.query.exclude_id ? Number(req.query.exclude_id) : null;
    if (!so) return res.json({ exists: false });
    const row = await findBaoGiaTrungSo(queryOne, so, nam, excludeId);
    return res.json({ exists: !!row, data: row || null });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể kiểm tra số báo giá');
  }
});

router.get('/bao-gia/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const bg = await queryOne(
      `SELECT bg.*, kh.ten_cong_ty FROM bao_gia bg
       LEFT JOIN khach_hang kh ON bg.khach_hang_id = kh.id WHERE bg.id = ?`,
      [id]
    );
    if (!bg) return res.status(404).json({ error: 'Not found' });
    const chiTiet = await query(
      `SELECT bgct.*, vt.ma_vat_tu
       FROM bao_gia_chi_tiet bgct
       LEFT JOIN vat_tu vt ON vt.id = bgct.vat_tu_id
       WHERE bgct.bao_gia_id = ?
       ORDER BY bgct.id ASC`,
      [id],
    );
    return res.json({ data: { ...bg, chi_tiet: chiTiet } });
  } catch (err) {
    console.error('GET /api/bao-gia/:id error:', err.message);
    return res.status(500).json({ error: 'Không thể tải báo giá', message: err.message });
  }
});

router.post('/bao-gia', async (req, res) => {
  try {
    const body = req.body;
    const nam = parseNamFromDate(body.ngay_bao_gia);
    const mau = body.mau_bao_gia || 'Hapulico';
    const stt = await nextBaoGiaStt();
    const soBaoGia = isMauPhamGia(mau)
      ? formatSoBaoGiaPhamGia(stt)
      : String(body.so_bao_gia || '').trim();
    if (!soBaoGia) {
      return res.status(400).json({ error: 'Vui lòng nhập số báo giá' });
    }
    if (!isMauPhamGia(mau)) {
      const dup = await findBaoGiaTrungSo(queryOne, soBaoGia, nam, null);
      if (dup) {
        return res.status(409).json({ error: messageBaoGiaTrung(soBaoGia, nam) });
      }
    }
    const khRow = await queryOne('SELECT ten_cong_ty FROM khach_hang WHERE id = ?', [body.khach_hang_id]);
    const tenFolderDuAn = resolveTenFolderBaoGia(
      stt,
      khRow?.ten_cong_ty || '',
      body.ten_du_an || '',
      body.ten_folder_du_an,
    );
    const result = await query(
      `INSERT INTO bao_gia (stt, so_bao_gia, ngay_bao_gia, khach_hang_id, ten_du_an, phien_ban, mau_bao_gia, che_do_van_chuyen, phi_van_chuyen, ten_folder_du_an, id_folder_du_an, hop_dong_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        stt,
        soBaoGia,
        body.ngay_bao_gia,
        body.khach_hang_id,
        body.ten_du_an || '',
        body.phien_ban || 1,
        mau,
        body.che_do_van_chuyen || 0,
        body.phi_van_chuyen || 0,
        tenFolderDuAn,
        body.id_folder_du_an || '',
        body.hop_dong_id || null,
      ]
    );
    const baoGiaId = insertId(result);

    if (body.chi_tiet?.length) {
      for (const ct of body.chi_tiet) {
        const giaChuaVC =
          ct.gia_ban_chua_van_chuyen ?? ct.gia_ban_co_ban ?? ct.gia_ban_thuc_te ?? 0;
        const chiPhiVC = ct.chi_phi_van_chuyen_phan_bo ?? 0;
        await query(
          `INSERT INTO bao_gia_chi_tiet (bao_gia_id, ten_san_pham, vat_tu_id, don_vi, so_luong, don_gia_von, lai_suat_phan_tram, gia_ban_chua_van_chuyen, chi_phi_van_chuyen_phan_bo, gia_ban_thuc_te, thue_suat)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            baoGiaId,
            ct.ten_san_pham,
            Number(ct.vat_tu_id) > 0 ? Number(ct.vat_tu_id) : null,
            ct.don_vi || '',
            ct.so_luong || 0,
            ct.don_gia_von || 0,
            ct.lai_suat_phan_tram || 0,
            giaChuaVC,
            chiPhiVC,
            giaChuaVC + chiPhiVC,
            ct.thue_suat || 10,
          ]
        );
      }
    }

    const attached = await attachDriveFolders(req, baoGiaId);
    return res.json({
      data: attached.data || { id: baoGiaId },
      drive: attached.drive || null,
      drive_warning: attached.warning || null,
    });
  } catch (err) {
    console.error('POST /api/bao-gia error:', err.message);
    return res.status(500).json({ error: 'Không thể tạo báo giá', message: err.message });
  }
});

router.put('/bao-gia/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const body = req.body;
    const existing = await queryOne('SELECT * FROM bao_gia WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const nam = parseNamFromDate(body.ngay_bao_gia);
    const mau = body.mau_bao_gia || existing.mau_bao_gia || 'Hapulico';
    const stt = Number(existing.stt) > 0 ? Number(existing.stt) : await nextBaoGiaStt();
    const soBaoGia = isMauPhamGia(mau)
      ? formatSoBaoGiaPhamGia(stt)
      : String(body.so_bao_gia || '').trim();
    if (!soBaoGia) {
      return res.status(400).json({ error: 'Vui lòng nhập số báo giá' });
    }
    if (!isMauPhamGia(mau)) {
      const dup = await findBaoGiaTrungSo(queryOne, soBaoGia, nam, Number(id));
      if (dup) {
        return res.status(409).json({ error: messageBaoGiaTrung(soBaoGia, nam) });
      }
    }
    const tenFolder = body.ten_folder_du_an !== undefined
      ? (body.ten_folder_du_an || '')
      : (existing.ten_folder_du_an || '');
    const idFolder = body.id_folder_du_an !== undefined
      ? (body.id_folder_du_an || '')
      : (existing.id_folder_du_an || '');
    await query(
      `UPDATE bao_gia SET stt=?, so_bao_gia=?, ngay_bao_gia=?, khach_hang_id=?, ten_du_an=?, phien_ban=?, mau_bao_gia=?, che_do_van_chuyen=?, phi_van_chuyen=?, ten_folder_du_an=?, id_folder_du_an=?, hop_dong_id=? WHERE id=?`,
      [
        stt,
        soBaoGia,
        body.ngay_bao_gia,
        body.khach_hang_id,
        body.ten_du_an || '',
        body.phien_ban || 1,
        mau,
        body.che_do_van_chuyen || 0,
        body.phi_van_chuyen || 0,
        tenFolder,
        idFolder,
        body.hop_dong_id !== undefined ? (body.hop_dong_id || null) : existing.hop_dong_id,
        id,
      ]
    );

    if (body.chi_tiet) {
      await query('DELETE FROM bao_gia_chi_tiet WHERE bao_gia_id = ?', [id]);
      for (const ct of body.chi_tiet) {
        const giaChuaVC =
          ct.gia_ban_chua_van_chuyen ?? ct.gia_ban_co_ban ?? ct.gia_ban_thuc_te ?? 0;
        const chiPhiVC = ct.chi_phi_van_chuyen_phan_bo ?? 0;
        await query(
          `INSERT INTO bao_gia_chi_tiet (bao_gia_id, ten_san_pham, vat_tu_id, don_vi, so_luong, don_gia_von, lai_suat_phan_tram, gia_ban_chua_van_chuyen, chi_phi_van_chuyen_phan_bo, gia_ban_thuc_te, thue_suat)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            ct.ten_san_pham,
            Number(ct.vat_tu_id) > 0 ? Number(ct.vat_tu_id) : null,
            ct.don_vi || '',
            ct.so_luong || 0,
            ct.don_gia_von || 0,
            ct.lai_suat_phan_tram || 0,
            giaChuaVC,
            chiPhiVC,
            giaChuaVC + chiPhiVC,
            ct.thue_suat || 10,
          ]
        );
      }
    }

    const attached = await attachDriveFolders(req, id);
    return res.json({
      data: attached.data || await loadBaoGiaJoined(id),
      drive: attached.drive || null,
      drive_warning: attached.warning || null,
    });
  } catch (err) {
    console.error('PUT /api/bao-gia/:id error:', err.message);
    return res.status(500).json({ error: 'Không thể cập nhật báo giá', message: err.message });
  }
});

router.post('/bao-gia/:id/tao-folder', async (req, res) => {
  try {
    const id = req.params.id;
    const existing = await queryOne('SELECT id FROM bao_gia WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const tenFolder = String(req.body?.ten_folder_du_an || '').trim();
    if (tenFolder) {
      await query('UPDATE bao_gia SET ten_folder_du_an = ? WHERE id = ?', [tenFolder, id]);
    }
    const attached = await attachDriveFolders(req, id, { forceNew: true });
    if (!attached.data) return res.status(404).json({ error: 'Not found' });
    if (attached.warning && !attached.drive?.id_folder) {
      return res.status(400).json({ error: attached.warning, drive_warning: attached.warning });
    }
    return res.json({
      data: attached.data,
      drive: attached.drive || null,
      drive_warning: attached.warning || null,
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tạo thư mục Google Drive');
  }
});

router.post('/clone-bao-gia', async (req, res) => {
  try {
    const baoGiaId = req.body.bao_gia_id;
    const bg = await queryOne('SELECT * FROM bao_gia WHERE id = ?', [baoGiaId]);
    if (!bg) return res.status(404).json({ error: 'Bao gia not found' });

    const newPhienBan = (bg.phien_ban || 1) + 1;
    const result = await query(
      `INSERT INTO bao_gia (stt, so_bao_gia, ngay_bao_gia, khach_hang_id, ten_du_an, phien_ban, mau_bao_gia, che_do_van_chuyen, phi_van_chuyen, ten_folder_du_an, id_folder_du_an)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        bg.stt || 0,
        bg.so_bao_gia,
        new Date().toISOString().split('T')[0],
        bg.khach_hang_id,
        bg.ten_du_an,
        newPhienBan,
        bg.mau_bao_gia,
        bg.che_do_van_chuyen,
        bg.phi_van_chuyen,
        bg.ten_folder_du_an,
        bg.id_folder_du_an,
      ]
    );
    const newBaoGiaId = insertId(result);

    const chiTiet = await query('SELECT * FROM bao_gia_chi_tiet WHERE bao_gia_id = ?', [baoGiaId]);
    for (const ct of chiTiet) {
      await query(
        `INSERT INTO bao_gia_chi_tiet (bao_gia_id, ten_san_pham, vat_tu_id, don_vi, so_luong, don_gia_von, lai_suat_phan_tram, gia_ban_chua_van_chuyen, chi_phi_van_chuyen_phan_bo, gia_ban_thuc_te, thue_suat)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          newBaoGiaId,
          ct.ten_san_pham,
          Number(ct.vat_tu_id) > 0 ? Number(ct.vat_tu_id) : null,
          ct.don_vi,
          ct.so_luong,
          ct.don_gia_von,
          ct.lai_suat_phan_tram,
          ct.gia_ban_chua_van_chuyen ?? ct.gia_ban_thuc_te,
          ct.chi_phi_van_chuyen_phan_bo ?? 0,
          ct.gia_ban_thuc_te,
          ct.thue_suat,
        ]
      );
    }

    return res.json({ data: { new_bao_gia_id: newBaoGiaId } });
  } catch (err) {
    console.error('POST /api/clone-bao-gia error:', err.message);
    return res.status(500).json({ error: 'Không thể nhân bản báo giá', message: err.message });
  }
});

router.post('/convert-bao-gia', async (req, res) => {
  try {
    const baoGiaId = req.body.bao_gia_id;
    const bg = await queryOne('SELECT * FROM bao_gia WHERE id = ?', [baoGiaId]);
    if (!bg) return res.status(404).json({ error: 'Bao gia not found' });

    const soHopDong =
      req.body.so_hop_dong ||
      (await nextSoHopDongBan(query, new Date().getFullYear()));

    const result = await query(
      `INSERT INTO hop_dong (khach_hang_id, bao_gia_id, ten_du_an, so_hop_dong, ngay_hop_dong, mo_ta_noi_dung, trang_thai, phi_van_chuyen, che_do_van_chuyen, ty_le_tam_ung, gia_tri_tam_ung)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        bg.khach_hang_id,
        baoGiaId,
        bg.ten_du_an,
        soHopDong,
        new Date().toISOString().split('T')[0],
        `Chuyển từ báo giá ${bg.so_bao_gia}`,
        'Hieu luc',
        bg.phi_van_chuyen,
        bg.che_do_van_chuyen,
        30,
        0,
      ]
    );
    const hopDongId = insertId(result);

    const chiTiet = await query('SELECT * FROM bao_gia_chi_tiet WHERE bao_gia_id = ?', [baoGiaId]);
    for (const ct of chiTiet) {
      const giaChuaVC = ct.gia_ban_chua_van_chuyen ?? ct.gia_ban_thuc_te;
      const giaHD = ct.gia_ban_thuc_te;
      const chenhLech =
        giaChuaVC > 0 ? Math.round(((giaHD - giaChuaVC) / giaChuaVC) * 100 * 100) / 100 : 0;
      await query(
        `INSERT INTO hop_dong_chi_tiet (hop_dong_id, ten_san_pham, vat_tu_id, ten_theo_vat_tu, don_vi, so_luong, don_gia_von, gia_ban_thuc_te, thue_suat, chenh_lech_phan_tram, gia_hop_dong)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          hopDongId,
          ct.ten_san_pham,
          Number(ct.vat_tu_id) > 0 ? Number(ct.vat_tu_id) : null,
          Number(ct.vat_tu_id) > 0 ? String(ct.ten_san_pham || '').trim() || null : null,
          ct.don_vi,
          ct.so_luong,
          ct.don_gia_von,
          giaChuaVC,
          ct.thue_suat,
          chenhLech,
          giaHD,
        ]
      );
    }

    await query('UPDATE bao_gia SET hop_dong_id = ? WHERE id = ?', [hopDongId, baoGiaId]);

    let drive = null;
    let driveCopy = null;
    try {
      const hd = await queryOne(
        `SELECT hd.*, kh.ten_cong_ty FROM hop_dong hd
         LEFT JOIN khach_hang kh ON kh.id = hd.khach_hang_id WHERE hd.id = ?`,
        [hopDongId],
      );
      if (hd && req.user?.id) {
        drive = await ensureHopDongDriveFolders({
          userId: req.user.id,
          hopDong: hd,
          tenKhachHang: hd.ten_cong_ty || '',
          shareWithEmail: req.user.email || '',
        });
        if (drive?.id_folder) {
          await query(
            'UPDATE hop_dong SET ten_folder_du_an = ?, id_folder_du_an = ? WHERE id = ?',
            [drive.ten_folder || '', drive.id_folder, hopDongId],
          );
          const srcId = String(bg.id_folder_du_an || '').trim();
          if (srcId) {
            const token = await getValidAccessToken(req.user.id);
            if (token) {
              driveCopy = await copyDriveFolderContents(token, srcId, drive.id_folder);
              console.log('convert-bao-gia Drive copy', { baoGiaId, hopDongId, ...driveCopy });
            }
          }
        }
      }
    } catch (err) {
      console.warn('convert-bao-gia Drive:', err.message || err);
    }

    return res.json({
      data: { hop_dong_id: hopDongId, so_hop_dong: soHopDong },
      drive,
      drive_copy: driveCopy,
    });
  } catch (err) {
    console.error('POST /api/convert-bao-gia error:', err.message);
    return res.status(500).json({ error: 'Không thể chuyển báo giá sang hợp đồng', message: err.message });
  }
});

router.delete('/bao-gia/:id', async (req, res) => {
  try {
    const id = req.params.id;
    await query('DELETE FROM bao_gia_chi_tiet WHERE bao_gia_id = ?', [id]);
    await query('DELETE FROM bao_gia WHERE id = ?', [id]);
    return res.json({ success: true });
  } catch (err) {
    console.error('DELETE /api/bao-gia/:id error:', err.message);
    return res.status(500).json({ error: 'Không thể xóa báo giá', message: err.message });
  }
});

export default router;
