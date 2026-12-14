let warnedDevFallback = false;

/**
 * JWT secret dùng chung toàn app.
 * Production bắt buộc có JWT_SECRET trong .env.
 */
export function getJwtSecret() {
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (secret) return secret;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET chưa được cấu hình (.env). Không thể chạy production.');
  }

  if (!warnedDevFallback) {
    warnedDevFallback = true;
    console.warn('[auth] JWT_SECRET chưa set — dùng secret dev không an toàn.');
  }
  return 'dev-only-jwt-secret-do-not-use-in-prod';
}

/** Gọi khi boot server để fail sớm nếu thiếu secret. */
export function assertJwtSecretConfigured() {
  if (process.env.NODE_ENV !== 'production') return;
  const secret = String(process.env.JWT_SECRET || '').trim();
  if (!secret) {
    throw new Error('JWT_SECRET bắt buộc khi NODE_ENV=production');
  }
}
