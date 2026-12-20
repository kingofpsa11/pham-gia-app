import { Router } from 'express';
import { query, queryOne } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import { parsePaging, sqlLimitOffset } from '../utils/pagination.js';
import {
  findKhachHangTrungMst,
  messageKhachHangTrungMst,
} from '../utils/khachHangMst.js';
import { toSqlLikePattern } from '../utils/searchLike.js';
import {
  attachKhachHangEmails,
  deleteKhachHangEmails,
  emailsFromBody,
  saveKhachHangEmailsFromBody,
} from '../utils/khachHangEmail.js';

const router = Router();

function primaryEmailFromBody(body) {
  const emails = emailsFromBody(body);
  if (emails) return emails[0] || '';
  return body.email || '';
}

router.get('/khach-hang', async (req, res) => {
  try {
    const search = String(req.query.search || '');
    const { page, limit, offset } = parsePaging(req.query);

    let where = '';
    const params = [];
    const like = toSqlLikePattern(search);
    if (like) {
      where = 'WHERE ten_cong_ty LIKE ? OR ma_so_thue LIKE ? OR dien_thoai LIKE ?';
      params.push(like, like, like);
    }

    const countRow = await queryOne(
      `SELECT COUNT(*) AS total FROM khach_hang ${where}`,
      params
    );
    const rows = await query(
      `SELECT * FROM khach_hang ${where} ORDER BY id DESC ${sqlLimitOffset(limit, offset)}`,
      params
    );

    return res.json({
      data: await attachKhachHangEmails(rows),
      total: countRow?.total || 0,
      page,
      limit,
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải khách hàng');
  }
});

router.get('/khach-hang/kiem-tra-mst', async (req, res) => {
  try {
    const maSoThue = String(req.query.ma_so_thue || req.query.mst || '').trim();
    const excludeId = req.query.exclude_id ? Number(req.query.exclude_id) : null;
    if (!maSoThue) return res.json({ exists: false });
    const row = await findKhachHangTrungMst(queryOne, maSoThue, excludeId);
    return res.json({ exists: !!row, data: row || null });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể kiểm tra mã số thuế');
  }
});

router.get('/khach-hang/:id', async (req, res) => {
  try {
    const row = await queryOne('SELECT * FROM khach_hang WHERE id = ?', [req.params.id]);
    if (!row) return res.status(404).json({ error: 'Not found' });
    return res.json({ data: await attachKhachHangEmails(row) });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải khách hàng');
  }
});

router.post('/khach-hang', async (req, res) => {
  try {
    const body = req.body;
    const maSoThue = String(body.ma_so_thue || '').trim();
    if (maSoThue) {
      const dup = await findKhachHangTrungMst(queryOne, maSoThue, null);
      if (dup) {
        return res.status(409).json({ error: messageKhachHangTrungMst(maSoThue, dup.ten_cong_ty) });
      }
    }
    const email = primaryEmailFromBody(body);
    const result = await query(
      `INSERT INTO khach_hang (ten_cong_ty, ma_so_thue, dia_chi, dien_thoai, email, tai_khoan_ngan_hang, nguoi_dai_dien, chuc_vu)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        body.ten_cong_ty,
        body.ma_so_thue || '',
        body.dia_chi || '',
        body.dien_thoai || '',
        email,
        body.tai_khoan_ngan_hang || '',
        body.nguoi_dai_dien || '',
        body.chuc_vu || '',
      ]
    );
    const insertId = result.insertId ?? result[0]?.insertId;
    await saveKhachHangEmailsFromBody(insertId, {
      ...body,
      emails: Array.isArray(body.emails) ? body.emails : [email],
    });
    const newRow = await queryOne('SELECT * FROM khach_hang WHERE id = ?', [insertId]);
    return res.json({ data: await attachKhachHangEmails(newRow) });
  } catch (err) {
    console.error('POST /api/khach-hang error:', err.message);
    return res.status(500).json({ error: 'Không thể tạo khách hàng', message: err.message });
  }
});

router.put('/khach-hang/:id', async (req, res) => {
  try {
    const body = req.body;
    const id = req.params.id;
    const maSoThue = String(body.ma_so_thue || '').trim();
    if (maSoThue) {
      const dup = await findKhachHangTrungMst(queryOne, maSoThue, Number(id));
      if (dup) {
        return res.status(409).json({ error: messageKhachHangTrungMst(maSoThue, dup.ten_cong_ty) });
      }
    }

    const existing = await queryOne('SELECT * FROM khach_hang WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const emails = emailsFromBody(body);
    const email = emails ? emails[0] || '' : existing.email || '';

    await query(
      `UPDATE khach_hang SET ten_cong_ty=?, ma_so_thue=?, dia_chi=?, dien_thoai=?, email=?, tai_khoan_ngan_hang=?, nguoi_dai_dien=?, chuc_vu=? WHERE id=?`,
      [
        body.ten_cong_ty,
        body.ma_so_thue || '',
        body.dia_chi || '',
        body.dien_thoai || '',
        email,
        body.tai_khoan_ngan_hang || '',
        body.nguoi_dai_dien || '',
        body.chuc_vu || '',
        id,
      ]
    );
    await saveKhachHangEmailsFromBody(id, body);
    const updated = await queryOne('SELECT * FROM khach_hang WHERE id = ?', [id]);
    return res.json({ data: await attachKhachHangEmails(updated) });
  } catch (err) {
    console.error('PUT /api/khach-hang/:id error:', err.message);
    return res.status(500).json({ error: 'Không thể cập nhật khách hàng', message: err.message });
  }
});

router.delete('/khach-hang/:id', async (req, res) => {
  try {
    await deleteKhachHangEmails(req.params.id);
    await query('DELETE FROM khach_hang WHERE id = ?', [req.params.id]);
    return res.json({ success: true });
  } catch (err) {
    console.error('DELETE /api/khach-hang/:id error:', err.message);
    return res.status(500).json({ error: 'Không thể xóa khách hàng', message: err.message });
  }
});

export default router;
