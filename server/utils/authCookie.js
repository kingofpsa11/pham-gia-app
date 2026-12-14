export const AUTH_COOKIE = 'pg_auth';

const MAX_AGE_SEC = 7 * 24 * 60 * 60;

function wantSecure(req) {
  if (process.env.COOKIE_SECURE === '1') return true;
  if (process.env.COOKIE_SECURE === '0') return false;
  return Boolean(req?.secure || req?.headers?.['x-forwarded-proto'] === 'https');
}

function buildCookie(value, req, maxAge) {
  const parts = [
    `${AUTH_COOKIE}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (wantSecure(req)) parts.push('Secure');
  return parts.join('; ');
}

export function parseCookies(req) {
  const header = String(req.headers?.cookie || '');
  /** @type {Record<string, string>} */
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      out[key] = part.slice(idx + 1).trim();
    }
  }
  return out;
}

export function readAuthToken(req) {
  const header = String(req.headers?.authorization || '');
  if (header.startsWith('Bearer ')) {
    const bearer = header.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req);
  return String(cookies[AUTH_COOKIE] || '').trim() || null;
}

export function setAuthCookie(res, token, req) {
  res.append('Set-Cookie', buildCookie(token, req, MAX_AGE_SEC));
}

export function clearAuthCookie(res, req) {
  res.append('Set-Cookie', buildCookie('', req, 0));
}
