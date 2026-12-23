import { Router } from 'express';
import { query, queryOne } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import { calcTongThanhToanHopDong } from '../utils/baoGiaCalc.js';
import { syncHopDongTrangThaiGiaoHang } from '../utils/hopDongTrangThai.js';
import {
  padSoPhuLuc,
  withTx,
  q,
  qOne,
  loadDaGiaoMap,
  normalizeChiTietInput,
  calcGiaTriPhuLuc,
  loaiTuDelta,
  reverseAppendixLine,
  applyAppendixLineDelta,
} from '../utils/phuLucHopDong.js';

const router = Router();

function insertId(result) {
  return Number(result?.insertId ?? result?.[0]?.insertId);
}

function phiVanChuyenFromBody(body, fallback = 0) {
  if (!body || body.phi_van_chuyen === undefined || body.phi_van_chuyen === null || body.phi_van_chuyen === '') {
    return Number(fallback) || 0;
  }
  const fee = Number(body.phi_van_chuyen);
  if (!Number.isFinite(fee) || fee < 0) {
    const err = new Error('Phí vận chuyển không hợp lệ');
    err.status = 400;
    throw err;
  }
  return Math.round(fee);
}

function shapePhuLuc(row, chiTiet) {
  const shaped = { ...row };
  if (chiTiet !== undefined) shaped.chi_tiet = chiTiet;
  return shaped;
}

const PHU_LUC_CHI_TIET_SELECT = `
  SELECT plct.*,
         COALESCE(plct.vat_tu_id, hdct.vat_tu_id) AS vat_tu_id,
         COALESCE(NULLIF(TRIM(plct.ten_theo_vat_tu), ''), hdct.ten_theo_vat_tu, vt.ten_vat_tu) AS ten_theo_vat_tu,
         vt.ma_vat_tu AS ma_vat_tu
  FROM phu_luc_hop_dong_chi_tiet plct
  LEFT JOIN hop_dong_chi_tiet hdct ON hdct.id = plct.hop_dong_chi_tiet_id
  LEFT JOIN vat_tu vt ON vt.id = COALESCE(plct.vat_tu_id, hdct.vat_tu_id)
`;

function loadPhuLucChiTiet(phuLucId) {
  return query(
    `${PHU_LUC_CHI_TIET_SELECT}
     WHERE plct.phu_luc_id = ?
     ORDER BY plct.id`,
    [phuLucId],
  );
}

async function loadPhuLucChiTietByHopDong(hopDongId) {
  const rows = await query(
    `${PHU_LUC_CHI_TIET_SELECT}
     JOIN phu_luc_hop_dong pl ON pl.id = plct.phu_luc_id
     WHERE pl.hop_dong_id = ?
     ORDER BY plct.phu_luc_id, plct.id`,
    [hopDongId],
  );
  const byPl = new Map();
  for (const row of rows) {
    const key = Number(row.phu_luc_id);
    if (!byPl.has(key)) byPl.set(key, []);
    byPl.get(key).push(row);
  }
  return byPl;
}

router.get('/hop-dong/:hopDongId/phu-luc', async (req, res) => {
  try {
    const hopDongId = Number(req.params.hopDongId);
    const hd = await queryOne('SELECT id FROM hop_dong WHERE id = ?', [hopDongId]);
    if (!hd) return res.status(404).json({ error: 'Không tìm thấy hợp đồng' });
    const rows = await query(
      `SELECT * FROM phu_luc_hop_dong WHERE hop_dong_id = ? ORDER BY id ASC`,
      [hopDongId],
    );
    const chiTietByPl = await loadPhuLucChiTietByHopDong(hopDongId);
    return res.json({
      data: rows.map((row) => shapePhuLuc(row, chiTietByPl.get(Number(row.id)) || [])),
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải phụ lục hợp đồng');
  }
});

router.get('/phu-luc-hop-dong/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = await queryOne(
      `SELECT pl.*, hd.so_hop_dong, hd.ten_du_an, hd.ngay_hop_dong, kh.ten_cong_ty
       FROM phu_luc_hop_dong pl
       JOIN hop_dong hd ON hd.id = pl.hop_dong_id
       LEFT JOIN khach_hang kh ON kh.id = hd.khach_hang_id
       WHERE pl.id = ?`,
      [id],
    );
    if (!row) return res.status(404).json({ error: 'Không tìm thấy phụ lục' });
    const chiTiet = await loadPhuLucChiTiet(id);
    return res.json({ data: shapePhuLuc(row, chiTiet) });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải phụ lục hợp đồng');
  }
});

router.post('/hop-dong/:hopDongId/phu-luc', async (req, res) => {
  try {
    const hopDongId = Number(req.params.hopDongId);
    const body = req.body || {};
    const created = await withTx(async (conn) => {
      const hd = await qOne(conn, 'SELECT * FROM hop_dong WHERE id = ?', [hopDongId]);
      if (!hd) {
        const err = new Error('Không tìm thấy hợp đồng');
        err.status = 404;
        throw err;
      }

      const hdChiTiet = await q(
        conn,
        'SELECT * FROM hop_dong_chi_tiet WHERE hop_dong_id = ? ORDER BY id',
        [hopDongId],
      );
      const lines = normalizeChiTietInput(body.chi_tiet, hdChiTiet);
      const daGiaoMap = await loadDaGiaoMap(conn, hopDongId);

      for (const line of lines) {
        if (!line.hop_dong_chi_tiet_id) continue;
        const daGiao = daGiaoMap[String(line.hop_dong_chi_tiet_id)] || 0;
        if (line.so_luong_moi + 1e-9 < daGiao) {
          const err = new Error(
            `"${line.ten_san_pham}": số lượng mới (${line.so_luong_moi}) nhỏ hơn đã giao (${daGiao})`,
          );
          err.status = 400;
          throw err;
        }
      }

      const last = await qOne(
        conn,
        'SELECT so_phu_luc FROM phu_luc_hop_dong WHERE hop_dong_id = ? ORDER BY id DESC LIMIT 1',
        [hopDongId],
      );
      const nextNo = last ? (parseInt(String(last.so_phu_luc), 10) || 0) + 1 : 1;
      const soPhuLuc = String(body.so_phu_luc || '').trim() || padSoPhuLuc(nextNo);

      const giaTriHdTruoc = calcTongThanhToanHopDong(
        hdChiTiet,
        hd.che_do_van_chuyen,
        hd.phi_van_chuyen,
      );
      const giaTriPhuLuc = calcGiaTriPhuLuc(lines);
      const giaTriHdSau = giaTriHdTruoc + giaTriPhuLuc;
      const phiVanChuyen = phiVanChuyenFromBody(body, 0);

      const insertResult = await q(
        conn,
        `INSERT INTO phu_luc_hop_dong
          (hop_dong_id, so_phu_luc, ngay_ky, tieu_de, ly_do, ghi_chu,
           gia_tri_hd_truoc, gia_tri_phu_luc, gia_tri_hd_sau, phi_van_chuyen, nguoi_tao)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          hopDongId,
          soPhuLuc,
          body.ngay_ky || null,
          body.tieu_de || '',
          body.ly_do || '',
          body.ghi_chu || '',
          giaTriHdTruoc,
          giaTriPhuLuc,
          giaTriHdSau,
          phiVanChuyen,
          body.nguoi_tao || '',
        ],
      );
      const phuLucId = insertId(insertResult);

      for (const line of lines) {
        let hdctId = line.hop_dong_chi_tiet_id;
        if (hdctId) {
          await q(conn, 'UPDATE hop_dong_chi_tiet SET so_luong = ? WHERE id = ?', [
            line.so_luong_moi,
            hdctId,
          ]);
        } else {
          const ins = await q(
            conn,
            `INSERT INTO hop_dong_chi_tiet
              (hop_dong_id, ten_san_pham, vat_tu_id, ten_theo_vat_tu, don_vi, so_luong, don_gia_von, gia_ban_thuc_te, thue_suat, chenh_lech_phan_tram, gia_hop_dong)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              hopDongId,
              line.ten_san_pham,
              Number(line.vat_tu_id) > 0 ? Number(line.vat_tu_id) : null,
              String(line.ten_theo_vat_tu || line.ten_san_pham || '').trim() || null,
              line.don_vi,
              line.so_luong_moi,
              line.don_gia_von,
              line.gia_ban_thuc_te,
              line.thue_suat,
              line.chenh_lech_phan_tram,
              line.gia_hop_dong,
            ],
          );
          hdctId = insertId(ins);
        }

        await q(
          conn,
          `INSERT INTO phu_luc_hop_dong_chi_tiet
            (phu_luc_id, hop_dong_chi_tiet_id, loai, ten_san_pham, vat_tu_id, ten_theo_vat_tu, don_vi,
             so_luong_cu, so_luong_thay_doi, so_luong_moi,
             don_gia_von, gia_ban_thuc_te, thue_suat, chenh_lech_phan_tram, gia_hop_dong)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            phuLucId,
            hdctId,
            line.loai,
            line.ten_san_pham,
            Number(line.vat_tu_id) > 0 ? Number(line.vat_tu_id) : null,
            String(line.ten_theo_vat_tu || line.ten_san_pham || '').trim() || null,
            line.don_vi,
            line.so_luong_cu,
            line.so_luong_thay_doi,
            line.so_luong_moi,
            line.don_gia_von,
            line.gia_ban_thuc_te,
            line.thue_suat,
            line.chenh_lech_phan_tram,
            line.gia_hop_dong,
          ],
        );
      }

      return phuLucId;
    });

    await syncHopDongTrangThaiGiaoHang(hopDongId);
    const row = await queryOne('SELECT * FROM phu_luc_hop_dong WHERE id = ?', [created]);
    const chiTiet = await loadPhuLucChiTiet(created);
    return res.json({ data: shapePhuLuc(row, chiTiet) });
  } catch (err) {
    if (err.status === 404) return res.status(404).json({ error: err.message });
    if (err.status === 400) return res.status(400).json({ error: err.message });
    if (err?.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({ error: 'Số phụ lục đã tồn tại trên hợp đồng này' });
    }
    return dbErrorResponse(res, err, 'Không thể tạo phụ lục hợp đồng');
  }
});

function lineFieldsFromRaw(raw, cur) {
  const ten = String(raw.ten_san_pham ?? cur?.ten_san_pham ?? '').trim();
  if (!ten) {
    const err = new Error('Tên sản phẩm không được để trống');
    err.status = 400;
    throw err;
  }
  return {
    ten_san_pham: ten,
    vat_tu_id: Number(raw.vat_tu_id ?? cur?.vat_tu_id) > 0 ? Number(raw.vat_tu_id ?? cur?.vat_tu_id) : null,
    ten_theo_vat_tu: String(raw.ten_theo_vat_tu ?? cur?.ten_theo_vat_tu ?? ten).trim() || ten,
    don_vi: String(raw.don_vi ?? cur?.don_vi ?? ''),
    don_gia_von: Number(raw.don_gia_von ?? cur?.don_gia_von) || 0,
    gia_ban_thuc_te: Number(raw.gia_ban_thuc_te ?? raw.gia_hop_dong ?? cur?.gia_ban_thuc_te) || 0,
    thue_suat: Number(raw.thue_suat ?? cur?.thue_suat) || 0,
    chenh_lech_phan_tram: Number(raw.chenh_lech_phan_tram ?? cur?.chenh_lech_phan_tram) || 0,
    gia_hop_dong: Number(raw.gia_hop_dong ?? cur?.gia_hop_dong) || 0,
  };
}

async function syncContractLineMeta(conn, hdctId, next) {
  if (!hdctId) return;
  await q(
    conn,
    `UPDATE hop_dong_chi_tiet
       SET ten_san_pham=?, vat_tu_id=?, ten_theo_vat_tu=?, don_vi=?, don_gia_von=?, gia_ban_thuc_te=?,
           thue_suat=?, chenh_lech_phan_tram=?, gia_hop_dong=?
     WHERE id=?`,
    [
      next.ten_san_pham,
      next.vat_tu_id,
      next.ten_theo_vat_tu,
      next.don_vi,
      next.don_gia_von,
      next.gia_ban_thuc_te,
      next.thue_suat,
      next.chenh_lech_phan_tram,
      next.gia_hop_dong,
      hdctId,
    ],
  );
}

router.put('/phu-luc-hop-dong/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const body = req.body || {};
    let hopDongId = null;
    await withTx(async (conn) => {
      const pl = await qOne(conn, 'SELECT * FROM phu_luc_hop_dong WHERE id = ?', [id]);
      if (!pl) {
        const err = new Error('Không tìm thấy phụ lục');
        err.status = 404;
        throw err;
      }
      hopDongId = pl.hop_dong_id;
      const existing = await q(
        conn,
        'SELECT * FROM phu_luc_hop_dong_chi_tiet WHERE phu_luc_id = ? ORDER BY id',
        [id],
      );
      const byId = new Map(existing.map((r) => [Number(r.id), r]));
      const incoming = Array.isArray(body.chi_tiet) ? body.chi_tiet : [];
      const keepIds = new Set(
        incoming.map((r) => Number(r.id)).filter((n) => Number.isFinite(n) && n > 0),
      );
      const daGiaoMap = await loadDaGiaoMap(conn, pl.hop_dong_id);

      for (const cur of existing) {
        if (keepIds.has(Number(cur.id))) continue;
        await reverseAppendixLine(conn, {
          hopDongId: pl.hop_dong_id,
          phuLucId: id,
          line: cur,
          daGiaoMap,
        });
        await q(conn, 'DELETE FROM phu_luc_hop_dong_chi_tiet WHERE id = ? AND phu_luc_id = ?', [
          cur.id,
          id,
        ]);
      }

      for (const raw of incoming) {
        const rawId = Number(raw.id) || 0;
        if (rawId > 0) {
          const cur = byId.get(rawId);
          if (!cur) {
            const err = new Error('Có dòng chi tiết không thuộc phụ lục này');
            err.status = 400;
            throw err;
          }
          const next = lineFieldsFromRaw(raw, cur);
          const oldDelta = Number(cur.so_luong_thay_doi) || 0;
          const newDelta =
            raw.so_luong_thay_doi !== undefined && raw.so_luong_thay_doi !== null
              ? Number(raw.so_luong_thay_doi)
              : oldDelta;
          if (!Number.isFinite(newDelta) || newDelta === 0) {
            const err = new Error(`"${next.ten_san_pham}": số lượng thay đổi phải khác 0`);
            err.status = 400;
            throw err;
          }
          if (cur.loai === 'moi' && newDelta < 0) {
            const err = new Error(`"${next.ten_san_pham}": hàng mới không được số lượng âm`);
            err.status = 400;
            throw err;
          }
          const soLuongMoi = await applyAppendixLineDelta(conn, {
            hopDongId: pl.hop_dong_id,
            line: { ...cur, ten_san_pham: next.ten_san_pham },
            oldDelta,
            newDelta,
            daGiaoMap,
          });
          const loai = loaiTuDelta(newDelta, cur.loai === 'moi');
          await q(
            conn,
            `UPDATE phu_luc_hop_dong_chi_tiet
               SET ten_san_pham=?, vat_tu_id=?, ten_theo_vat_tu=?, don_vi=?,
                   so_luong_thay_doi=?, so_luong_moi=?, loai=?,
                   don_gia_von=?, gia_ban_thuc_te=?, thue_suat=?, chenh_lech_phan_tram=?, gia_hop_dong=?
             WHERE id=?`,
            [
              next.ten_san_pham,
              next.vat_tu_id,
              next.ten_theo_vat_tu,
              next.don_vi,
              newDelta,
              soLuongMoi,
              loai,
              next.don_gia_von,
              next.gia_ban_thuc_te,
              next.thue_suat,
              next.chenh_lech_phan_tram,
              next.gia_hop_dong,
              cur.id,
            ],
          );
          await syncContractLineMeta(conn, cur.hop_dong_chi_tiet_id, next);
          continue;
        }

        const next = lineFieldsFromRaw(raw, null);
        const delta = Number(raw.so_luong_thay_doi);
        if (!Number.isFinite(delta) || delta === 0) {
          const err = new Error(`"${next.ten_san_pham}": nhập số lượng thay đổi khác 0`);
          err.status = 400;
          throw err;
        }
        let hdctId = Number(raw.hop_dong_chi_tiet_id) || 0;
        let soLuongCu = 0;
        let isNew = true;
        if (hdctId > 0) {
          const hdct = await qOne(
            conn,
            'SELECT * FROM hop_dong_chi_tiet WHERE id = ? AND hop_dong_id = ?',
            [hdctId, pl.hop_dong_id],
          );
          if (!hdct) {
            const err = new Error('Dòng hợp đồng không thuộc hợp đồng này');
            err.status = 400;
            throw err;
          }
          soLuongCu = Number(hdct.so_luong) || 0;
          isNew = false;
          const daGiao = Number(daGiaoMap[String(hdctId)] || 0);
          const soLuongMoi = soLuongCu + delta;
          if (soLuongMoi < 0) {
            const err = new Error(`"${next.ten_san_pham}": số lượng mới không được âm`);
            err.status = 400;
            throw err;
          }
          if (soLuongMoi + 1e-9 < daGiao) {
            const err = new Error(
              `Không thể giảm "${next.ten_san_pham}": số lượng mới (${soLuongMoi}) nhỏ hơn đã giao (${daGiao}) trên phiếu giao hàng`,
            );
            err.status = 400;
            throw err;
          }
          await q(conn, 'UPDATE hop_dong_chi_tiet SET so_luong = ? WHERE id = ?', [soLuongMoi, hdctId]);
          await syncContractLineMeta(conn, hdctId, next);
        } else {
          if (delta <= 0) {
            const err = new Error(`"${next.ten_san_pham}": hàng mới phải có số lượng lớn hơn 0`);
            err.status = 400;
            throw err;
          }
          const ins = await q(
            conn,
            `INSERT INTO hop_dong_chi_tiet
              (hop_dong_id, ten_san_pham, vat_tu_id, ten_theo_vat_tu, don_vi, so_luong, don_gia_von, gia_ban_thuc_te, thue_suat, chenh_lech_phan_tram, gia_hop_dong)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              pl.hop_dong_id,
              next.ten_san_pham,
              next.vat_tu_id,
              next.ten_theo_vat_tu,
              next.don_vi,
              delta,
              next.don_gia_von,
              next.gia_ban_thuc_te,
              next.thue_suat,
              next.chenh_lech_phan_tram,
              next.gia_hop_dong,
            ],
          );
          hdctId = insertId(ins);
        }

        await q(
          conn,
          `INSERT INTO phu_luc_hop_dong_chi_tiet
            (phu_luc_id, hop_dong_chi_tiet_id, loai, ten_san_pham, vat_tu_id, ten_theo_vat_tu, don_vi,
             so_luong_cu, so_luong_thay_doi, so_luong_moi,
             don_gia_von, gia_ban_thuc_te, thue_suat, chenh_lech_phan_tram, gia_hop_dong)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            hdctId,
            loaiTuDelta(delta, isNew),
            next.ten_san_pham,
            next.vat_tu_id,
            next.ten_theo_vat_tu,
            next.don_vi,
            soLuongCu,
            delta,
            soLuongCu + delta,
            next.don_gia_von,
            next.gia_ban_thuc_te,
            next.thue_suat,
            next.chenh_lech_phan_tram,
            next.gia_hop_dong,
          ],
        );
      }

      const saved = await q(
        conn,
        'SELECT * FROM phu_luc_hop_dong_chi_tiet WHERE phu_luc_id = ? ORDER BY id',
        [id],
      );
      const newGiaTri = calcGiaTriPhuLuc(saved);
      const deltaGiaTri = newGiaTri - (Number(pl.gia_tri_phu_luc) || 0);
      const giaTriHdSau = (Number(pl.gia_tri_hd_truoc) || 0) + newGiaTri;
      await q(
        conn,
        `UPDATE phu_luc_hop_dong
           SET ngay_ky=?, ly_do=?, ghi_chu=?, gia_tri_phu_luc=?, gia_tri_hd_sau=?, phi_van_chuyen=?
         WHERE id=?`,
        [
          body.ngay_ky !== undefined ? (body.ngay_ky || null) : pl.ngay_ky,
          body.ly_do !== undefined ? String(body.ly_do || '') : pl.ly_do,
          body.ghi_chu !== undefined ? String(body.ghi_chu || '') : pl.ghi_chu,
          newGiaTri,
          giaTriHdSau,
          phiVanChuyenFromBody(body, pl.phi_van_chuyen),
          id,
        ],
      );
      if (Math.abs(deltaGiaTri) > 0.5) {
        await q(
          conn,
          `UPDATE phu_luc_hop_dong
             SET gia_tri_hd_truoc = gia_tri_hd_truoc + ?,
                 gia_tri_hd_sau = gia_tri_hd_sau + ?
           WHERE hop_dong_id = ? AND id > ?`,
          [deltaGiaTri, deltaGiaTri, pl.hop_dong_id, id],
        );
      }
    });

    if (hopDongId) {
      await syncHopDongTrangThaiGiaoHang(hopDongId);
    }
    const row = await queryOne(
      `SELECT pl.*, hd.so_hop_dong, hd.ten_du_an, hd.ngay_hop_dong, kh.ten_cong_ty
       FROM phu_luc_hop_dong pl
       JOIN hop_dong hd ON hd.id = pl.hop_dong_id
       LEFT JOIN khach_hang kh ON kh.id = hd.khach_hang_id
       WHERE pl.id = ?`,
      [id],
    );
    const chiTiet = await loadPhuLucChiTiet(id);
    return res.json({ data: shapePhuLuc(row, chiTiet) });
  } catch (err) {
    if (err.status === 404) return res.status(404).json({ error: err.message });
    if (err.status === 400) return res.status(400).json({ error: err.message });
    return dbErrorResponse(res, err, 'Không thể cập nhật phụ lục hợp đồng');
  }
});

router.delete('/phu-luc-hop-dong/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    let hopDongId = null;
    await withTx(async (conn) => {
      const pl = await qOne(conn, 'SELECT * FROM phu_luc_hop_dong WHERE id = ?', [id]);
      if (!pl) {
        const err = new Error('Không tìm thấy phụ lục');
        err.status = 404;
        throw err;
      }
      const lines = await q(
        conn,
        'SELECT * FROM phu_luc_hop_dong_chi_tiet WHERE phu_luc_id = ? ORDER BY id DESC',
        [id],
      );
      const daGiaoMap = await loadDaGiaoMap(conn, pl.hop_dong_id);

      for (const line of lines) {
        await reverseAppendixLine(conn, {
          hopDongId: pl.hop_dong_id,
          phuLucId: id,
          line,
          daGiaoMap,
        });
      }

      await q(conn, 'DELETE FROM phu_luc_hop_dong_chi_tiet WHERE phu_luc_id = ?', [id]);
      await q(conn, 'DELETE FROM phu_luc_hop_dong WHERE id = ?', [id]);
      hopDongId = pl.hop_dong_id;
    });
    await syncHopDongTrangThaiGiaoHang(hopDongId);
    return res.json({ success: true });
  } catch (err) {
    if (err.status === 404) return res.status(404).json({ error: err.message });
    if (err.status === 400) return res.status(400).json({ error: err.message });
    return dbErrorResponse(res, err, 'Không thể xóa phụ lục hợp đồng');
  }
});

export default router;
