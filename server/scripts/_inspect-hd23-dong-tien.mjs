import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

dotenv.config({ path: '/var/www/pham-gia-app/.env' });

const c = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  dateStrings: true,
});

const cols = await c.query(`SHOW COLUMNS FROM dong_tien`);
console.log('=== COLUMNS dong_tien ===');
console.log(cols[0].map((r) => r.Field).join(', '));

const [rows] = await c.query(`SELECT * FROM dong_tien WHERE hop_dong_id = 23`);
console.log('=== ROWS ===');
console.log(JSON.stringify(rows, null, 2));

const [fk] = await c.query(
  `SELECT CONSTRAINT_NAME, DELETE_RULE, UPDATE_RULE
   FROM information_schema.REFERENTIAL_CONSTRAINTS
   WHERE CONSTRAINT_SCHEMA = DATABASE()
     AND CONSTRAINT_NAME IN ('dong_tien_ibfk_2', 'hop_dong_chi_tiet_ibfk_1')`,
);
console.log('=== FK RULES ===');
console.log(JSON.stringify(fk, null, 2));

// Also check if any dong_tien_moi mentions NEOTAC in mo_ta without hop_dong_id
const [orphan] = await c.query(
  `SELECT id, ma_giao_dich, hop_dong_id, so_tien, LEFT(IFNULL(mo_ta_giao_dich,''), 160) AS mo_ta
   FROM dong_tien_moi
   WHERE mo_ta_giao_dich LIKE '%NEOTAC%' OR mo_ta_giao_dich LIKE '%06/HĐKT%'
   LIMIT 20`,
);
console.log('=== dong_tien_moi text match NEOTAC ===');
console.log(JSON.stringify(orphan, null, 2));

await c.end();
