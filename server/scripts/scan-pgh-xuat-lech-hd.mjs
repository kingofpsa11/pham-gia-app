/**
 * Quét (chỉ đọc): bút toán xuất kho của từng PGH so với vật tư hiện tại trên dòng HĐ bán (BOM / hdct.vat_tu_id).
 */
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

dotenv.config({ path: process.env.DOTENV_PATH || '.env' });

const c = await mysql.createConnection({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

const [vtRows] = await c.query('SELECT id, ma_vat_tu, ten_vat_tu, ten_theo_hop_dong_mua FROM vat_tu');
const vtById = new Map(vtRows.map((v) => [Number(v.id), v]));
const norm = (s) => String(s || '').trim().toLowerCase();
function findByTen(ten) {
  const t = norm(ten);
  if (!t) return 0;
  const exact = vtRows.filter((v) => norm(v.ten_vat_tu) === t).sort((a, b) => a.id - b.id)[0];
  if (exact) return Number(exact.id);
  const alt = vtRows.filter((v) => norm(v.ten_theo_hop_dong_mua) === t).sort((a, b) => a.id - b.id)[0];
  return alt ? Number(alt.id) : 0;
}

const [bomRows] = await c.query(
  'SELECT hop_dong_chi_tiet_id, vat_tu_id, so_luong_dinh_muc FROM hop_dong_chi_tiet_thanh_phan',
);
const bomByHdct = new Map();
for (const b of bomRows) {
  const k = Number(b.hop_dong_chi_tiet_id);
  if (!bomByHdct.has(k)) bomByHdct.set(k, []);
  bomByHdct.get(k).push(b);
}
const [hdctRows] = await c.query(
  'SELECT id, vat_tu_id, ten_san_pham, ten_theo_vat_tu FROM hop_dong_chi_tiet',
);
const hdctById = new Map(hdctRows.map((h) => [Number(h.id), h]));

function expectedFor(hdctId, sl) {
  const out = [];
  const bom = (bomByHdct.get(hdctId) || []).filter((b) => vtById.has(Number(b.vat_tu_id)));
  if (bom.length) {
    for (const b of bom) out.push([Number(b.vat_tu_id), Number(b.so_luong_dinh_muc) * sl]);
    return out;
  }
  const h = hdctById.get(hdctId);
  let vt = Number(h?.vat_tu_id) || 0;
  if (vt && !vtById.has(vt)) vt = 0;
  if (!vt) vt = findByTen(h?.ten_theo_vat_tu) || findByTen(h?.ten_san_pham);
  if (vt) out.push([vt, sl]);
  return out;
}

const [pghs] = await c.query(
  `SELECT pgh.id, pgh.so_phieu, DATE_FORMAT(pgh.ngay_giao,'%Y-%m-%d') ngay_giao, hd.so_hop_dong
   FROM phieu_giao_hang pgh LEFT JOIN hop_dong hd ON hd.id = pgh.hop_dong_id
   ORDER BY pgh.ngay_giao, pgh.id`,
);
const [ctRows] = await c.query(
  'SELECT phieu_giao_hang_id, hop_dong_chi_tiet_id, so_luong_giao FROM phieu_giao_hang_chi_tiet',
);
const [psRows] = await c.query(
  `SELECT ref_id, vat_tu_id, so_luong FROM ton_kho_phat_sinh
   WHERE ref_type = 'phieu_giao_hang' AND loai = 'xuat'`,
);

const lech = [];
for (const p of pghs) {
  const exp = new Map();
  for (const ct of ctRows.filter((r) => Number(r.phieu_giao_hang_id) === Number(p.id))) {
    const sl = Number(ct.so_luong_giao) || 0;
    const hdctId = Number(ct.hop_dong_chi_tiet_id);
    if (!hdctId || sl <= 0) continue;
    for (const [vt, q] of expectedFor(hdctId, sl)) exp.set(vt, (exp.get(vt) || 0) + q);
  }
  const act = new Map();
  for (const r of psRows.filter((x) => Number(x.ref_id) === Number(p.id))) {
    act.set(Number(r.vat_tu_id), (act.get(Number(r.vat_tu_id)) || 0) + Number(r.so_luong));
  }
  for (const vt of new Set([...exp.keys(), ...act.keys()])) {
    const e = exp.get(vt) || 0;
    const a = act.get(vt) || 0;
    if (Math.abs(e - a) > 1e-6) {
      lech.push({
        pgh_id: p.id,
        so_phieu: p.so_phieu,
        ngay_giao: p.ngay_giao,
        so_hop_dong: p.so_hop_dong,
        ma_vt: vtById.get(vt)?.ma_vat_tu || `#${vt}`,
        dung: e,
        dang_tru: a,
      });
    }
  }
}

console.log('PGH lech:', new Set(lech.map((l) => l.pgh_id)).size, 'dong lech:', lech.length);
console.table(lech);
console.log('PGH_IDS=' + [...new Set(lech.map((l) => l.pgh_id))].join(','));
await c.end();
