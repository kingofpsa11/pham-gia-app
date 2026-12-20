import { query } from '../db.js';

export function normalizeEmailList(values) {
  const seen = new Set();
  const result = [];
  for (const raw of values || []) {
    const email = String(raw || '').trim();
    if (!email) continue;
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(email);
  }
  return result;
}

export function emailsFromBody(body) {
  if (Array.isArray(body?.emails)) return normalizeEmailList(body.emails);
  if (body && Object.prototype.hasOwnProperty.call(body, 'email')) {
    return normalizeEmailList([body.email]);
  }
  return null;
}

async function loadEmailMap(ids) {
  const map = new Map();
  if (!ids.length) return map;
  const placeholders = ids.map(() => '?').join(',');
  try {
    const rows = await query(
      `SELECT khach_hang_id, email
       FROM khach_hang_email
       WHERE khach_hang_id IN (${placeholders})
       ORDER BY thu_tu ASC, id ASC`,
      ids,
    );
    for (const row of rows) {
      const id = Number(row.khach_hang_id);
      const email = String(row.email || '').trim();
      if (!email) continue;
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(email);
    }
  } catch (err) {
    console.error('Không tải được danh sách email khách hàng:', err.message);
  }
  return map;
}

function withEmails(row, stored) {
  const fallback = String(row.email || '').trim();
  const emails = stored.length ? stored : fallback ? [fallback] : [];
  return {
    ...row,
    emails,
    email: emails[0] || fallback || '',
  };
}

export async function attachKhachHangEmails(rows) {
  const list = Array.isArray(rows) ? rows : rows ? [rows] : [];
  const map = await loadEmailMap(list.map((row) => row.id).filter((id) => id != null));
  const attached = list.map((row) => withEmails(row, map.get(Number(row.id)) || []));
  return Array.isArray(rows) ? attached : attached[0] || null;
}

export async function replaceKhachHangEmails(khachHangId, emails) {
  const normalized = normalizeEmailList(emails);
  await query('DELETE FROM khach_hang_email WHERE khach_hang_id = ?', [khachHangId]);
  for (let i = 0; i < normalized.length; i += 1) {
    await query(
      'INSERT INTO khach_hang_email (khach_hang_id, email, thu_tu) VALUES (?, ?, ?)',
      [khachHangId, normalized[i], i],
    );
  }
  return normalized;
}

export async function saveKhachHangEmailsFromBody(khachHangId, body) {
  if (Array.isArray(body?.emails)) {
    return replaceKhachHangEmails(khachHangId, body.emails);
  }

  if (body && Object.prototype.hasOwnProperty.call(body, 'email')) {
    const current = await loadEmailMap([khachHangId]);
    const existing = current.get(Number(khachHangId)) || [];
    const nextPrimary = String(body.email || '').trim();
    const extras = existing.slice(1).filter(
      (email) => email.toLowerCase() !== nextPrimary.toLowerCase(),
    );
    const next = nextPrimary ? [nextPrimary, ...extras] : extras;
    return replaceKhachHangEmails(khachHangId, next);
  }

  return null;
}

export async function deleteKhachHangEmails(khachHangId) {
  try {
    await query('DELETE FROM khach_hang_email WHERE khach_hang_id = ?', [khachHangId]);
  } catch (err) {
    console.error('Không xóa được email khách hàng:', err.message);
  }
}
