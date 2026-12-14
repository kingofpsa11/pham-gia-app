import { query, queryOne } from '../db.js';

function insertId(result) {
  return Number(result?.insertId ?? result?.[0]?.insertId);
}

export async function nextMaVatTu() {
  const row = await queryOne(
    `SELECT ma_vat_tu FROM vat_tu
     WHERE ma_vat_tu REGEXP '^VT[0-9]+$'
     ORDER BY CAST(SUBSTRING(ma_vat_tu, 3) AS UNSIGNED) DESC
     LIMIT 1`,
  );
  let next = 1;
  if (row?.ma_vat_tu) {
    const n = parseInt(String(row.ma_vat_tu).slice(2), 10);
    if (Number.isFinite(n)) next = n + 1;
  }
  return `VT${String(next).padStart(4, '0')}`;
}

/**
 * Gắn vat_tu_id: dùng id sẵn có, hoặc tìm theo tên vật tư, hoặc tạo mới.
 * ct: { vat_tu_id?, ten_san_pham?, ten_tren_hoa_don?, don_vi? }
 */
export async function resolveVatTuIdForChiTiet(ct) {
  const existingId = Number(ct.vat_tu_id);
  if (existingId > 0) {
    const ok = await queryOne('SELECT id FROM vat_tu WHERE id = ?', [existingId]);
    if (ok?.id) return existingId;
  }

  const maLookup = String(ct.ma_vat_tu || '').trim();
  if (maLookup) {
    const byMa = await queryOne(
      `SELECT id FROM vat_tu WHERE LOWER(TRIM(ma_vat_tu)) = LOWER(?) LIMIT 1`,
      [maLookup],
    );
    if (byMa?.id) return Number(byMa.id);
  }

  const ten = String(
    ct.ten_vat_tu ||
      ct.ten_theo_vat_tu ||
      ct.ten_san_pham ||
      ct.ten_theo_hop_dong_mua ||
      ct.ten_tren_hoa_don ||
      '',
  ).trim();
  if (!ten) return null;

  const byMaAsTen = await queryOne(
    `SELECT id FROM vat_tu WHERE LOWER(TRIM(ma_vat_tu)) = LOWER(?) LIMIT 1`,
    [ten],
  );
  if (byMaAsTen?.id) return Number(byMaAsTen.id);

  const byName = await queryOne(
    `SELECT id FROM vat_tu
     WHERE LOWER(TRIM(ten_vat_tu)) = LOWER(?)
        OR LOWER(TRIM(COALESCE(ten_theo_hop_dong_mua, ''))) = LOWER(?)
     LIMIT 1`,
    [ten, ten],
  );
  if (byName?.id) return Number(byName.id);

  const donVi = String(ct.don_vi || '').trim();
  let ma = await nextMaVatTu();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const result = await query(
        `INSERT INTO vat_tu
          (ma_vat_tu, ten_vat_tu, ten_theo_hop_dong_mua, ten_theo_hoa_don_mua, ten_theo_hoa_don_ban, don_vi_tinh, ton_kho)
         VALUES (?, ?, ?, NULL, NULL, ?, 0)`,
        [ma, ten, ten, donVi],
      );
      return insertId(result);
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY') {
        ma = `VT${Date.now().toString().slice(-8)}${attempt}`;
        continue;
      }
      throw err;
    }
  }
  return null;
}
