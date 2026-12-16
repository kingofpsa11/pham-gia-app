import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

dotenv.config({ path: '/var/www/pham-gia-app/.env' });

const HD_ID = 23;
const DT_IDS = [2200, 2203, 2212];

const c = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  dateStrings: true,
});

try {
  await c.beginTransaction();

  const [beforeHd] = await c.query(
    `SELECT id, so_hop_dong, khach_hang_id FROM hop_dong WHERE id = ?`,
    [HD_ID],
  );
  if (!beforeHd.length) throw new Error(`hop_dong #${HD_ID} not found`);

  const [beforeDt] = await c.query(
    `SELECT id, hop_dong_id, ghi_no, ghi_co, mo_ta_giao_dich
     FROM dong_tien WHERE id IN (?, ?, ?)`,
    DT_IDS,
  );
  console.log('BEFORE hop_dong', JSON.stringify(beforeHd));
  console.log('BEFORE dong_tien', JSON.stringify(beforeDt, null, 2));

  if (beforeDt.length !== 3) {
    throw new Error(`Expected 3 dong_tien rows, got ${beforeDt.length}`);
  }
  for (const row of beforeDt) {
    if (Number(row.hop_dong_id) !== HD_ID) {
      throw new Error(`dong_tien #${row.id} hop_dong_id=${row.hop_dong_id}, expected ${HD_ID}`);
    }
  }

  const [unlink] = await c.query(
    `UPDATE dong_tien SET hop_dong_id = NULL WHERE id IN (?, ?, ?) AND hop_dong_id = ?`,
    [...DT_IDS, HD_ID],
  );
  console.log('UNLINK affected', unlink.affectedRows);
  if (unlink.affectedRows !== 3) {
    throw new Error(`Unlink affected ${unlink.affectedRows}, expected 3`);
  }

  // Mirror API delete: unlink bao_gia, remove chi tiet tree, delete hop_dong
  await c.query(`UPDATE bao_gia SET hop_dong_id = NULL WHERE hop_dong_id = ?`, [HD_ID]);
  await c.query(
    `DELETE tp FROM hop_dong_chi_tiet_thanh_phan tp
     INNER JOIN hop_dong_chi_tiet hdct ON hdct.id = tp.hop_dong_chi_tiet_id
     WHERE hdct.hop_dong_id = ?`,
    [HD_ID],
  );
  await c.query(`DELETE FROM hop_dong_chi_tiet WHERE hop_dong_id = ?`, [HD_ID]);
  const [del] = await c.query(`DELETE FROM hop_dong WHERE id = ?`, [HD_ID]);
  console.log('DELETE hop_dong affected', del.affectedRows);
  if (del.affectedRows !== 1) throw new Error('hop_dong delete failed');

  const [afterHd] = await c.query(`SELECT id FROM hop_dong WHERE id = ?`, [HD_ID]);
  const [afterDt] = await c.query(
    `SELECT id, hop_dong_id FROM dong_tien WHERE id IN (?, ?, ?)`,
    DT_IDS,
  );
  const [stillLinked] = await c.query(
    `SELECT COUNT(*) AS n FROM dong_tien WHERE hop_dong_id = ?`,
    [HD_ID],
  );

  console.log('AFTER hop_dong', JSON.stringify(afterHd));
  console.log('AFTER dong_tien', JSON.stringify(afterDt, null, 2));
  console.log('still_linked_count', stillLinked[0].n);

  if (afterHd.length) throw new Error('hop_dong still exists');
  if (afterDt.some((r) => r.hop_dong_id != null)) throw new Error('dong_tien still linked');

  await c.commit();
  console.log('OK: unlinked 3 dong_tien + deleted hop_dong #23');
} catch (err) {
  await c.rollback();
  console.error('FAILED, rolled back:', err.message);
  process.exitCode = 1;
} finally {
  await c.end();
}
