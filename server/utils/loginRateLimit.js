/** Rate limit đăng nhập theo IP + email (in-memory, phù hợp 1 process PM2). */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;

/** @type {Map<string, { failures: number, resetAt: number }>} */
const attempts = new Map();

function keyFor(ip, email) {
  return `${ip || 'unknown'}|${String(email || '').trim().toLowerCase()}`;
}

function getEntry(key) {
  const now = Date.now();
  let entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { failures: 0, resetAt: now + WINDOW_MS };
    attempts.set(key, entry);
  }
  return entry;
}

/** true = còn được thử; false = bị khóa tạm. */
export function allowLoginAttempt(ip, email) {
  const entry = getEntry(keyFor(ip, email));
  return entry.failures < MAX_FAILURES;
}

export function recordLoginFailure(ip, email) {
  const entry = getEntry(keyFor(ip, email));
  entry.failures += 1;
}

export function clearLoginFailures(ip, email) {
  attempts.delete(keyFor(ip, email));
}

export function loginRetryAfterSec(ip, email) {
  const entry = attempts.get(keyFor(ip, email));
  if (!entry) return 0;
  return Math.max(0, Math.ceil((entry.resetAt - Date.now()) / 1000));
}
