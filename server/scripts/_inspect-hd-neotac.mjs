import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const candidates = [
  process.env.DOTENV_PATH,
  '/var/www/pham-gia-app/.env',
  path.resolve(__dirname, '../../.env'),
  path.resolve(process.cwd(), '.env'),
].filter(Boolean);
const envPath = candidates.find((p) => fs.existsSync(p));
dotenv.config({ path: envPath });

const HD_ID = Number(process.argv[2] || 23);

const c = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  dateStrings: true,
});

async function q(sql, params = []) {
  const [rows] = await c.query(sql, params);
  return rows;
}

const hd = (
  await q(
    `SELECT hd.*, kh.ten_cong_ty
     FROM hop_dong hd
     LEFT JOIN khach_hang kh ON kh.id = hd.khach_hang_id
     WHERE hd.id = ?`,
    [HD_ID],
  )
)[0];

if (!hd) {
  console.log(JSON.stringify({ error: 'not found', id: HD_ID }));
  await c.end();
  process.exit(1);
}

const pghCols = (await q(`SHOW COLUMNS FROM phieu_giao_hang`)).map((r) => r.Field);
const plCols = (await q(`SHOW COLUMNS FROM phu_luc_hop_dong`)).map((r) => r.Field);

const chiTiet = await q(
  `SELECT id, ten_san_pham, so_luong, don_gia_von, gia_ban_thuc_te, gia_hop_dong, vat_tu_id, nha_cung_cap_id
   FROM hop_dong_chi_tiet WHERE hop_dong_id = ?`,
  [HD_ID],
);

const thanhPhan = (
  await q(
    `SELECT COUNT(*) AS n
     FROM hop_dong_chi_tiet_thanh_phan tp
     JOIN hop_dong_chi_tiet hdct ON hdct.id = tp.hop_dong_chi_tiet_id
     WHERE hdct.hop_dong_id = ?`,
    [HD_ID],
  )
)[0].n;

const pghSelect = ['id', 'so_phieu', 'ngay_giao', 'khach_hang_id', 'hop_dong_id']
  .filter((col) => pghCols.includes(col))
  .join(', ');
const phieuGiaoHang = await q(
  `SELECT ${pghSelect} FROM phieu_giao_hang WHERE hop_dong_id = ?`,
  [HD_ID],
);

const pghViaCt = await q(
  `SELECT DISTINCT pgh.id, pgh.so_phieu, pgh.hop_dong_id
   FROM phieu_giao_hang pgh
   JOIN phieu_giao_hang_chi_tiet pghct ON pghct.phieu_giao_hang_id = pgh.id
   JOIN hop_dong_chi_tiet hdct ON hdct.id = pghct.hop_dong_chi_tiet_id
   WHERE hdct.hop_dong_id = ?`,
  [HD_ID],
);

const plSelect = ['id', 'so_phu_luc', 'ngay_phu_luc', 'hop_dong_id']
  .concat(plCols.includes('trang_thai') ? ['trang_thai'] : [])
  .filter((col, i, arr) => arr.indexOf(col) === i && plCols.includes(col))
  .join(', ');
const phuLuc = await q(`SELECT ${plSelect} FROM phu_luc_hop_dong WHERE hop_dong_id = ?`, [HD_ID]);

let phuLucChiTiet = 0;
try {
  phuLucChiTiet = (
    await q(
      `SELECT COUNT(*) AS n
       FROM phu_luc_hop_dong_chi_tiet plct
       JOIN phu_luc_hop_dong pl ON pl.id = plct.phu_luc_id
       WHERE pl.hop_dong_id = ?`,
      [HD_ID],
    )
  )[0].n;
} catch {
  phuLucChiTiet = null;
}

const dongTienMoi = await q(
  `SELECT id, ma_giao_dich, ngay_giao_dich, loai_giao_dich, chieu_tien, so_tien,
          LEFT(IFNULL(mo_ta_giao_dich,''), 120) AS mo_ta
   FROM dong_tien_moi WHERE hop_dong_id = ? ORDER BY id DESC LIMIT 200`,
  [HD_ID],
);

let dongTienCu = [];
try {
  dongTienCu = await q(
    `SELECT id, so_tien, LEFT(IFNULL(mo_ta,''), 120) AS mo_ta
     FROM dong_tien WHERE hop_dong_id = ? LIMIT 200`,
    [HD_ID],
  );
} catch {
  dongTienCu = { error: 'no table/columns' };
}

let dongTienPhanBo = [];
try {
  dongTienPhanBo = await q(
    `SELECT id, so_tien FROM dong_tien_phan_bo WHERE hop_dong_id = ? LIMIT 200`,
    [HD_ID],
  );
} catch {
  dongTienPhanBo = { error: 'no table/columns' };
}

const baoGiaLinked = await q(
  `SELECT id, so_bao_gia, hop_dong_id FROM bao_gia WHERE hop_dong_id = ? OR id = ?`,
  [HD_ID, hd.bao_gia_id || 0],
);

const tables = await q(
  `SELECT TABLE_NAME, COLUMN_NAME
   FROM information_schema.columns
   WHERE table_schema = DATABASE()
     AND COLUMN_NAME IN ('hop_dong_id', 'hop_dong_ban_id')
   ORDER BY TABLE_NAME`,
);

const counts = {};
for (const row of tables) {
  try {
    const n = (
      await q(`SELECT COUNT(*) AS n FROM \`${row.TABLE_NAME}\` WHERE \`${row.COLUMN_NAME}\` = ?`, [
        HD_ID,
      ])
    )[0].n;
    counts[`${row.TABLE_NAME}.${row.COLUMN_NAME}`] = Number(n);
  } catch (e) {
    counts[`${row.TABLE_NAME}.${row.COLUMN_NAME}`] = e.message;
  }
}

// Delete endpoint behavior note: only clears bao_gia link + chi_tiet + hop_dong
// Check what would block DELETE via FK
const fks = await q(
  `SELECT TABLE_NAME, COLUMN_NAME, CONSTRAINT_NAME, REFERENCED_TABLE_NAME
   FROM information_schema.KEY_COLUMN_USAGE
   WHERE REFERENCED_TABLE_SCHEMA = DATABASE()
     AND REFERENCED_TABLE_NAME = 'hop_dong'
     AND REFERENCED_COLUMN_NAME = 'id'`,
);

const report = {
  hop_dong: {
    id: hd.id,
    so_hop_dong: hd.so_hop_dong,
    khach_hang_id: hd.khach_hang_id,
    ten_cong_ty: hd.ten_cong_ty,
    ngay_hop_dong: hd.ngay_hop_dong,
    trang_thai: hd.trang_thai,
    bao_gia_id: hd.bao_gia_id,
    ty_le_tam_ung: hd.ty_le_tam_ung,
    gia_tri_tam_ung: hd.gia_tri_tam_ung,
    phi_van_chuyen: hd.phi_van_chuyen,
    che_do_van_chuyen: hd.che_do_van_chuyen,
    id_folder_du_an: hd.id_folder_du_an || null,
    ten_folder_du_an: hd.ten_folder_du_an || null,
  },
  counts,
  chi_tiet_count: chiTiet.length,
  chi_tiet: chiTiet,
  thanh_phan_count: Number(thanhPhan),
  phieu_giao_hang_count: phieuGiaoHang.length,
  phieu_giao_hang: phieuGiaoHang,
  pgh_via_chi_tiet: pghViaCt,
  phu_luc_count: phuLuc.length,
  phu_luc: phuLuc,
  phu_luc_chi_tiet_count: phuLucChiTiet == null ? null : Number(phuLucChiTiet),
  dong_tien_moi_count: dongTienMoi.length,
  dong_tien_moi: dongTienMoi,
  dong_tien_cu_count: Array.isArray(dongTienCu) ? dongTienCu.length : dongTienCu,
  dong_tien_phan_bo_count: Array.isArray(dongTienPhanBo) ? dongTienPhanBo.length : dongTienPhanBo,
  bao_gia: baoGiaLinked,
  foreign_keys_to_hop_dong: fks,
};

console.log(JSON.stringify(report, null, 2));
await c.end();
