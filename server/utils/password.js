import bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = 10;

/** Hash mật khẩu bằng bcrypt. */
export async function hashPassword(plain) {
  return bcrypt.hash(String(plain), BCRYPT_ROUNDS);
}

/**
 * Kiểm tra mật khẩu.
 * - Ưu tiên bcrypt ($2…)
 * - Legacy plaintext: chỉ chấp nhận 1 lần rồi báo needsUpgrade để ghi đè hash.
 */
export async function verifyPassword(plain, stored) {
  if (typeof stored !== 'string' || !stored) {
    return { ok: false, needsUpgrade: false };
  }
  if (stored.startsWith('$2')) {
    const ok = await bcrypt.compare(String(plain), stored);
    return { ok, needsUpgrade: false };
  }
  // Legacy plaintext — không so sánh timing-safe đủ tốt, nhưng tốt hơn để mở mãi
  if (stored === String(plain)) {
    return { ok: true, needsUpgrade: true };
  }
  return { ok: false, needsUpgrade: false };
}
