import { query, queryOne } from '../db.js';

export function isMauPhamGia(mau) {
  return String(mau || '').trim() === 'PhamGia';
}

export function formatSoBaoGiaPhamGia(stt) {
  return String(Number(stt) || 0);
}

export function formatSttFolder(stt) {
  const n = parseInt(String(stt), 10);
  if (!Number.isFinite(n) || n <= 0) return '01';
  return String(n).padStart(2, '0');
}

/** STT cũ ghi trong số báo giá: 49, 02 - PG, 52/BG/2026. Không lấy 0104 / 1534. */
export function parseLegacyBaoGiaStt(soBaoGia) {
  const s = String(soBaoGia || '').trim();
  const bg = s.match(/^(\d+)\/BG\/(\d{4})$/i);
  if (bg) {
    const n = parseInt(bg[1], 10);
    if (n > 0 && n < 100) return n;
  }
  const pg = s.match(/^(\d+)\s*-\s*PG$/i);
  if (pg) {
    const n = parseInt(pg[1], 10);
    if (n > 0 && n < 100) return n;
  }
  if (/^\d{1,2}$/.test(s)) return parseInt(s, 10);
  return null;
}

export async function nextBaoGiaStt() {
  const row = await queryOne('SELECT MAX(stt) AS max_stt FROM bao_gia');
  return (Number(row?.max_stt) || 0) + 1;
}

export async function backfillBaoGiaStt() {
  const rows = await query(
    'SELECT id, so_bao_gia, mau_bao_gia FROM bao_gia ORDER BY ngay_bao_gia ASC, id ASC',
  );
  const used = new Set();
  const assigned = new Map();

  for (const row of rows) {
    const parsed = parseLegacyBaoGiaStt(row.so_bao_gia);
    if (parsed && !used.has(parsed)) {
      used.add(parsed);
      assigned.set(row.id, parsed);
    }
  }

  let nextGap = 1;
  function takeGap() {
    while (used.has(nextGap)) nextGap += 1;
    const n = nextGap;
    used.add(n);
    nextGap += 1;
    return n;
  }

  for (const row of rows) {
    if (assigned.has(row.id)) continue;
    assigned.set(row.id, takeGap());
  }

  for (const row of rows) {
    const stt = assigned.get(row.id);
    let so = row.so_bao_gia;
    if (isMauPhamGia(row.mau_bao_gia) && parseLegacyBaoGiaStt(row.so_bao_gia) === stt) {
      so = formatSoBaoGiaPhamGia(stt);
    }
    await query('UPDATE bao_gia SET stt = ?, so_bao_gia = ? WHERE id = ?', [stt, so, row.id]);
  }

  return assigned.size;
}
