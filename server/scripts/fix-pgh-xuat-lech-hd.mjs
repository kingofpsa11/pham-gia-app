/**
 * Tính lại xuất kho cho các PGH lệch với dòng HĐ bán hiện tại.
 * Usage: node server/scripts/fix-pgh-xuat-lech-hd.mjs 52,4,28,41
 */
import 'dotenv/config';
import { tinhLaiXuatKhoPgh } from '../utils/tonKho.js';

const ids = String(process.argv[2] || '')
  .split(',')
  .map((s) => Number(s.trim()))
  .filter((n) => n > 0);
if (!ids.length) {
  console.error('Thiếu danh sách PGH id');
  process.exit(1);
}
const n = await tinhLaiXuatKhoPgh(ids);
console.log('Đã tính lại PGH', ids.join(','), '— bút toán:', n);
process.exit(0);
