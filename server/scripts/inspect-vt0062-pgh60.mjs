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

const [vts] = await c.query(
  `SELECT id, ma_vat_tu, ten_vat_tu, ten_theo_hop_dong_mua, ton_kho FROM vat_tu
   WHERE ma_vat_tu IN ('VT0059','VT0062')`,
);
console.log('vat_tu');
console.table(vts);

const [hd] = await c.query(`SELECT id, so_hop_dong FROM hop_dong WHERE so_hop_dong LIKE '01/H%MB/2026/PG-PD'`);
console.table(hd);
const hdId = hd[0]?.id;

const [hdct] = await c.query(
  `SELECT hdct.id, hdct.vat_tu_id, vt.ma_vat_tu, hdct.ten_san_pham, hdct.ten_theo_vat_tu, hdct.so_luong
   FROM hop_dong_chi_tiet hdct LEFT JOIN vat_tu vt ON vt.id = hdct.vat_tu_id
   WHERE hdct.hop_dong_id = ?`,
  [hdId],
);
console.log('hop_dong_chi_tiet');
console.table(hdct);

const [bom] = await c.query(
  `SELECT tp.id, tp.hop_dong_chi_tiet_id, tp.vat_tu_id, vt.ma_vat_tu, tp.so_luong_dinh_muc
   FROM hop_dong_chi_tiet_thanh_phan tp
   JOIN hop_dong_chi_tiet hdct ON hdct.id = tp.hop_dong_chi_tiet_id
   LEFT JOIN vat_tu vt ON vt.id = tp.vat_tu_id
   WHERE hdct.hop_dong_id = ?`,
  [hdId],
);
console.log('BOM');
console.table(bom);

const [pghs] = await c.query(
  `SELECT id, so_phieu, hop_dong_id, DATE_FORMAT(ngay_giao,'%Y-%m-%d') ngay_giao FROM phieu_giao_hang
   WHERE hop_dong_id = ? OR so_phieu LIKE '60/GH/2026'`,
  [hdId],
);
console.log('PGH');
console.table(pghs);

for (const p of pghs) {
  const [ct] = await c.query(
    `SELECT id, hop_dong_chi_tiet_id, so_luong_giao FROM phieu_giao_hang_chi_tiet WHERE phieu_giao_hang_id = ?`,
    [p.id],
  );
  console.log('PGH chi tiet', p.so_phieu);
  console.table(ct);
  const [ps] = await c.query(
    `SELECT ps.id, ps.vat_tu_id, vt.ma_vat_tu, ps.so_luong, ps.ref_chi_tiet_id, ps.ghi_chu
     FROM ton_kho_phat_sinh ps LEFT JOIN vat_tu vt ON vt.id = ps.vat_tu_id
     WHERE ps.ref_type = 'phieu_giao_hang' AND ps.ref_id = ?`,
    [p.id],
  );
  console.log('Phat sinh', p.so_phieu);
  console.table(ps);
}

// Toàn hệ thống: BOM có vật tư khác với vật tư gắn ở dòng HĐ (BOM 1 thành phần)
const [mismatch] = await c.query(
  `SELECT hd.so_hop_dong, hdct.id hdct_id, vh.ma_vat_tu ma_dong_hd, vb.ma_vat_tu ma_bom,
          tp.so_luong_dinh_muc, hdct.ten_san_pham
   FROM hop_dong_chi_tiet_thanh_phan tp
   JOIN hop_dong_chi_tiet hdct ON hdct.id = tp.hop_dong_chi_tiet_id
   JOIN hop_dong hd ON hd.id = hdct.hop_dong_id
   LEFT JOIN vat_tu vh ON vh.id = hdct.vat_tu_id
   LEFT JOIN vat_tu vb ON vb.id = tp.vat_tu_id
   WHERE hdct.vat_tu_id IS NOT NULL AND tp.vat_tu_id <> hdct.vat_tu_id
     AND (SELECT COUNT(*) FROM hop_dong_chi_tiet_thanh_phan t2 WHERE t2.hop_dong_chi_tiet_id = tp.hop_dong_chi_tiet_id) = 1
   ORDER BY hd.so_hop_dong`,
);
console.log('BOM 1-thanh-phan lech VT dong HD:', mismatch.length);
console.table(mismatch);

await c.end();
