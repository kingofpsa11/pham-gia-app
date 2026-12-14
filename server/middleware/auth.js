import jwt from 'jsonwebtoken';
import { getJwtSecret } from '../utils/jwtSecret.js';
import { readAuthToken } from '../utils/authCookie.js';

export function verifyToken(token) {
  if (!token) return null;
  try {
    return jwt.verify(token, getJwtSecret());
  } catch {
    return null;
  }
}

function userFromPayload(payload) {
  return {
    id: payload.id,
    email: payload.email,
    role: payload.role,
  };
}

/** Gắn req.user nếu có Bearer/cookie hợp lệ; không chặn request. */
export function optionalAuth(req, _res, next) {
  const payload = verifyToken(readAuthToken(req));
  if (payload?.id) {
    req.user = userFromPayload(payload);
  }
  next();
}

/** Yêu cầu đăng nhập (JWT từ cookie httpOnly hoặc Authorization Bearer). */
export function requireAuth(req, res, next) {
  const payload = verifyToken(readAuthToken(req));
  if (!payload?.id) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Vui lòng đăng nhập lại' });
  }
  req.user = userFromPayload(payload);
  next();
}

/**
 * Bắt buộc JWT cho mọi /api/* trừ các endpoint công khai.
 * Đặt sau /api/health, trước các router nghiệp vụ.
 */
export function requireApiAuth(req, res, next) {
  if (req.method === 'OPTIONS') return next();

  const path = String(req.originalUrl || req.url || '').split('?')[0];
  const publicExact = new Set([
    '/api/health',
    '/api/auth/login',
    '/api/auth/logout',
    '/api/google-drive/callback',
    '/api/google/callback',
  ]);
  if (publicExact.has(path)) return next();

  return requireAuth(req, res, next);
}

/** Yêu cầu quyền admin. */
export function requireAdmin(req, res, next) {
  const payload = verifyToken(readAuthToken(req));
  if (!payload?.id) {
    return res.status(401).json({ error: 'Unauthorized', message: 'Vui lòng đăng nhập lại' });
  }
  if (payload.role !== 'admin') {
    return res.status(403).json({ error: 'Forbidden', message: 'Chỉ quản trị viên mới được phép' });
  }
  req.user = userFromPayload(payload);
  next();
}
