import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { query, queryOne } from '../db.js';
import { findUserTable, getUserColumns, pickColumn } from '../utils/userTable.js';
import { getJwtSecret } from '../utils/jwtSecret.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import {
  allowLoginAttempt,
  recordLoginFailure,
  clearLoginFailures,
  loginRetryAfterSec,
} from '../utils/loginRateLimit.js';
import { setAuthCookie, clearAuthCookie } from '../utils/authCookie.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

function clientIp(req) {
  const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xf || req.ip || req.socket?.remoteAddress || '';
}

async function getUserMeta() {
  const tableName = await findUserTable();
  if (!tableName) return null;
  const columns = await getUserColumns(tableName);
  return {
    tableName,
    columns,
    emailCol: pickColumn(columns, ['email', 'username', 'ten_dang_nhap']),
    passwordCol: pickColumn(columns, [
      'password_hash',
      'mat_khau_hash',
      'password',
      'mat_khau',
    ]),
    idCol: pickColumn(columns, ['id', 'user_id']),
    roleCol: pickColumn(columns, ['role', 'vai_tro']),
    nameCol: pickColumn(columns, ['ten', 'ho_ten', 'full_name', 'name']),
    activeCol: pickColumn(columns, ['is_active', 'active', 'kich_hoat']),
  };
}

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body ?? {};
    const ip = clientIp(req);

    if (!email || !password) {
      return res.status(400).json({ error: 'Email và mật khẩu là bắt buộc' });
    }

    if (!allowLoginAttempt(ip, email)) {
      const retry = loginRetryAfterSec(ip, email);
      res.setHeader('Retry-After', String(retry || 900));
      return res.status(429).json({
        error: 'Quá nhiều lần đăng nhập thất bại. Vui lòng thử lại sau.',
      });
    }

    const meta = await getUserMeta();
    if (!meta?.tableName) {
      return res.status(503).json({
        error: 'Không tìm thấy bảng người dùng (Admin / users / nguoi_dung / tai_khoan_he_thong)',
      });
    }

    const { tableName, emailCol, passwordCol, idCol, roleCol, nameCol, activeCol } = meta;
    if (!emailCol || !passwordCol || !idCol) {
      return res.status(503).json({
        error: `Bảng ${tableName} thiếu cột email hoặc mật khẩu cần thiết`,
      });
    }

    const whereActive = activeCol ? ` AND \`${activeCol}\` = 1` : '';
    const users = await query(
      `SELECT * FROM \`${tableName}\` WHERE \`${emailCol}\` = ?${whereActive} LIMIT 1`,
      [email],
    );
    const user = users[0];

    if (!user) {
      recordLoginFailure(ip, email);
      return res.status(401).json({ error: 'Email hoặc mật khẩu không đúng' });
    }

    const storedPassword = user[passwordCol];
    const { ok: passwordOk, needsUpgrade } = await verifyPassword(password, storedPassword);

    if (!passwordOk) {
      recordLoginFailure(ip, email);
      return res.status(401).json({ error: 'Email hoặc mật khẩu không đúng' });
    }

    if (needsUpgrade) {
      try {
        const hashed = await hashPassword(password);
        await query(
          `UPDATE \`${tableName}\` SET \`${passwordCol}\` = ? WHERE \`${idCol}\` = ?`,
          [hashed, user[idCol]],
        );
      } catch (upgradeErr) {
        console.error('Password upgrade after login failed:', upgradeErr.message);
      }
    }

    clearLoginFailures(ip, email);

    const role = roleCol ? user[roleCol] : tableName === 'Admin' ? 'admin' : 'staff';
    const ten = nameCol ? user[nameCol] : '';
    const userId = user[idCol];

    const token = jwt.sign(
      { id: userId, email, role },
      getJwtSecret(),
      { expiresIn: '7d' },
    );

    setAuthCookie(res, token, req);

    return res.json({
      user: {
        id: userId,
        email,
        role,
        ten,
      },
    });
  } catch (err) {
    console.error('POST /api/auth/login error:', err.message);
    return res.status(500).json({ error: 'Đăng nhập thất bại' });
  }
});

/** Xóa cookie phiên — luôn cho phép (kể cả JWT hết hạn). */
router.post('/logout', (req, res) => {
  clearAuthCookie(res, req);
  return res.json({ success: true });
});

/** Phiên hiện tại từ cookie/Bearer. */
router.get('/me', requireAuth, async (req, res) => {
  try {
    const meta = await getUserMeta();
    let ten = '';
    if (meta?.tableName && meta.idCol) {
      const whereActive = meta.activeCol ? ` AND \`${meta.activeCol}\` = 1` : '';
      const row = await queryOne(
        `SELECT * FROM \`${meta.tableName}\` WHERE \`${meta.idCol}\` = ?${whereActive} LIMIT 1`,
        [req.user.id],
      );
      if (!row) {
        clearAuthCookie(res, req);
        return res.status(401).json({ error: 'Unauthorized', message: 'Tài khoản không còn hiệu lực' });
      }
      if (meta.nameCol) ten = row[meta.nameCol] || '';
      const role = meta.roleCol ? row[meta.roleCol] : req.user.role;
      const email = meta.emailCol ? row[meta.emailCol] : req.user.email;
      return res.json({
        user: {
          id: req.user.id,
          email,
          role,
          ten,
        },
      });
    }
    return res.json({
      user: {
        id: req.user.id,
        email: req.user.email,
        role: req.user.role,
        ten,
      },
    });
  } catch (err) {
    console.error('GET /api/auth/me error:', err.message);
    return res.status(500).json({ error: 'Không thể lấy thông tin phiên đăng nhập' });
  }
});

export default router;
