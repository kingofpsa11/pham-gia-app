import { Router } from 'express';
import { query, queryOne } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import { parsePaging, sqlLimitOffset } from '../utils/pagination.js';
import {
  parseNamFromDate,
  findHopDongTrungSo,
  messageHopDongTrung,
} from '../utils/soTrungNam.js';
import { calcTongThanhToanHopDong } from '../utils/baoGiaCalc.js';
import { nextSoHopDongBan } from '../utils/soChungTu.js';
import { optionalAuth } from '../middleware/auth.js';
import { ensureHopDongDriveFolders } from '../utils/hopDongDrive.js';
import { syncHopDongTrangThaiGiaoHang } from '../utils/hopDongTrangThai.js';
import { copyDriveFolderContents, getValidAccessToken } from '../utils/googleDrive.js';
import { toSqlLikePattern } from '../utils/searchLike.js';
import { tinhLaiXuatKhoTheoHopDong } from '../utils/tonKho.js';

const router = Router();
router.use(optionalAuth);

function insertId(result) {
  return Number(result?.insertId ?? result?.[0]?.insertId);
}

const HD_JOIN_SELECT = `
  SELECT hd.*, kh.ten_cong_ty, bg.so_bao_gia AS bao_gia_so_bao_gia
  FROM hop_dong hd
  LEFT JOIN khach_hang kh ON hd.khach_hang_id = kh.id
  LEFT JOIN bao_gia bg ON bg.id = hd.bao_gia_id
`;

function shapeHopDong(row, chiTiet) {
  const shaped = {
    ...row,
    khach_hang: row.ten_cong_ty
      ? { id: row.khach_hang_id, ten_cong_ty: row.ten_cong_ty }
      : undefined,
    bao_gia: row.bao_gia_id
      ? {
          id: Number(row.bao_gia_id),
          so_bao_gia: row.bao_gia_so_bao_gia || '',
        }
      : undefined,
  };
  delete shaped.bao_gia_so_bao_gia;
  if (chiTiet !== undefined) shaped.chi_tiet = chiTiet;
  return shaped;
}

async function loadHopDongJoined(id) {
  return queryOne(`${HD_JOIN_SELECT} WHERE hd.id = ?`, [id]);
}

async function attachDriveFolders(req, hopDongId, { forceNew = false } = {}) {
  try {
    const row = await loadHopDongJoined(hopDongId);
    if (!row) return { data: null };
    const drive = await ensureHopDongDriveFolders({
      userId: req.user?.id,
      hopDong: row,
      tenKhachHang: row.ten_cong_ty || '',
      shareWithEmail: req.user?.email || '',
      forceNew,
    });
    if (drive?.id_folder) {
      await query(
        'UPDATE hop_dong SET ten_folder_du_an = ?, id_folder_du_an = ? WHERE id = ?',
        [drive.ten_folder || '', drive.id_folder, hopDongId],
      );
      const saved = await loadHopDongJoined(hopDongId);
      if (saved) {
        row.ten_folder_du_an = saved.ten_folder_du_an;
        row.id_folder_du_an = saved.id_folder_du_an;
      } else {
        row.ten_folder_du_an = drive.ten_folder || '';
        row.id_folder_du_an = drive.id_folder;
      }
      console.log('Saved hop_dong Drive folder', {
        hopDongId,
        id_folder_du_an: row.id_folder_du_an,
        ten_folder_du_an: row.ten_folder_du_an,
      });
    }
    return { data: shapeHopDong(row), drive, warning: drive?.warning || null };
  } catch (err) {
    console.error('attachDriveFolders:', err.message || err);
    const row = await loadHopDongJoined(hopDongId);
    return {
      data: row ? shapeHopDong(row) : null,
      warning: err.message || 'Không tạo được thư mục Google Drive',
    };
  }
}

const CHI_TIET_SELECT = `
  SELECT hdct.*, ncc.ten_nha_cung_cap, vt.ma_vat_tu
  FROM hop_dong_chi_tiet hdct
  LEFT JOIN nha_cung_cap ncc ON ncc.id = hdct.nha_cung_cap_id
  LEFT JOIN vat_tu vt ON vt.id = hdct.vat_tu_id
`;

function nhaCungCapId(ct) {
  const n = Number(ct?.nha_cung_cap_id);
  return n > 0 ? n : null;
}

const GIAO_HANG_EPS = 0.0001;

/**
 * Gắn số tiền khách đã trả và tình trạng giao hàng cho danh sách HĐ bán.
 * Tiền: tổng thu trên dong_tien_moi gắn hop_dong_id (thu, hoặc CK nội bộ chiều thu).
 * Giao: so số lượng đã giao trên phiếu giao với số lượng từng dòng HĐ.
 */
async function attachHopDongListThanhToanVaGiaoHang(rows, ids, placeholders) {
  const paidRows = await query(
    `SELECT hop_dong_id, COALESCE(SUM(so_tien), 0) AS da_thanh_toan
     FROM dong_tien_moi
     WHERE hop_dong_id IN (${placeholders})
       AND (
         loai_giao_dich = 'thu'
         OR (loai_giao_dich = 'chuyen_khoan_noi_bo' AND chieu_tien = 'thu')
       )
     GROUP BY hop_dong_id`,
    ids,
  );
  const paidByHd = new Map();
  for (const r of paidRows || []) {
    paidByHd.set(Number(r.hop_dong_id), Number(r.da_thanh_toan) || 0);
  }

  const giaoRows = await query(
    `SELECT hdct.hop_dong_id, hdct.id, hdct.so_luong,
            COALESCE(SUM(pghct.so_luong_giao), 0) AS da_giao
     FROM hop_dong_chi_tiet hdct
     LEFT JOIN phieu_giao_hang_chi_tiet pghct ON pghct.hop_dong_chi_tiet_id = hdct.id
     WHERE hdct.hop_dong_id IN (${placeholders})
     GROUP BY hdct.hop_dong_id, hdct.id, hdct.so_luong`,
    ids,
  );
  const linesByHd = new Map();
  for (const line of giaoRows || []) {
    const hdId = Number(line.hop_dong_id);
    const list = linesByHd.get(hdId) || [];
    list.push(line);
    linesByHd.set(hdId, list);
  }

  for (const row of rows) {
    const hdId = Number(row.id);
    row.da_thanh_toan = paidByHd.get(hdId) || 0;
    row.tinh_trang_giao_hang = tinhTrangGiaoHangTuDong(linesByHd.get(hdId) || []);
  }
}

function tinhTrangGiaoHangTuDong(lines) {
  if (!lines.length) return '';
  let tongGiao = 0;
  let conThieu = false;
  let coDongCanGiao = false;
  for (const line of lines) {
    const soLuong = Number(line.so_luong) || 0;
    const daGiao = Number(line.da_giao) || 0;
    tongGiao += daGiao;
    if (soLuong > GIAO_HANG_EPS) {
      coDongCanGiao = true;
      if (daGiao + GIAO_HANG_EPS < soLuong) conThieu = true;
    }
  }
  if (tongGiao <= GIAO_HANG_EPS) return '';
  if (!coDongCanGiao || !conThieu) return 'Giao hết';
  return 'Giao 1 phần';
}

/**
 * Dòng HĐ chỉ có 1 thành phần BOM:
 * khi đổi mã vật tư trên dòng, đổi thành phần nếu nó đang là mã cũ.
 * Khi lưu lại mà dòng đã mang mã mới nhưng thành phần còn mã khác, kéo thành phần về mã dòng.
 * Phiếu giao đọc mã từ dòng HĐ; xuất kho đọc BOM. Không đổi thì phiếu hiện mã mới
 * nhưng kho vẫn trừ mã cũ. BOM nhiều thành phần giữ nguyên. Khi đổi mã, thành phần
 * không phải mã cũ cũng giữ nguyên.
 */
async function syncBomMotThanhPhanKhiDoiMa(hdctId, oldVatTuId, newVatTuId) {
  const oldId = Number(oldVatTuId) || 0;
  const newId = Number(newVatTuId) || 0;
  if (!hdctId || !newId) return;
  const rows = await query(
    'SELECT id, vat_tu_id FROM hop_dong_chi_tiet_thanh_phan WHERE hop_dong_chi_tiet_id = ?',
    [hdctId],
  );
  if (rows.length !== 1) return;
  const bomId = Number(rows[0].vat_tu_id) || 0;
  if (bomId === newId) return;
  // Đổi mã trong lần lưu này: chỉ kéo BOM nếu thành phần đang là mã cũ.
  // Lần lưu sau, dòng đã mang mã mới mà BOM còn mã khác: phiếu đang hiện mã dòng,
  // kho vẫn trừ mã BOM. Kéo thành phần duy nhất về mã dòng rồi tính lại xuất.
  if (oldId && oldId !== newId && bomId !== oldId) return;
  await query('UPDATE hop_dong_chi_tiet_thanh_phan SET vat_tu_id = ? WHERE id = ?', [
    newId,
    rows[0].id,
  ]);
}

async function replaceThanhPhan(hdctId, items) {
  await query('DELETE FROM hop_dong_chi_tiet_thanh_phan WHERE hop_dong_chi_tiet_id = ?', [hdctId]);
  for (const tp of items || []) {
    const vatTuId = Number(tp.vat_tu_id);
    const dinhMuc = Number(tp.so_luong_dinh_muc);
    if (!vatTuId || !(dinhMuc > 0)) continue;
    await query(
      `INSERT INTO hop_dong_chi_tiet_thanh_phan
        (hop_dong_chi_tiet_id, vat_tu_id, so_luong_dinh_muc, ghi_chu)
       VALUES (?, ?, ?, ?)`,
      [hdctId, vatTuId, dinhMuc, tp.ghi_chu || ''],
    );
  }
}

async function loadThanhPhanForChiTiet(chiTietRows) {
  if (!chiTietRows?.length) return chiTietRows || [];
  const ids = chiTietRows.map((r) => Number(r.id)).filter(Boolean);
  if (!ids.length) return chiTietRows.map((ct) => ({ ...ct, thanh_phan: [] }));
  const ph = ids.map(() => '?').join(',');
  const tps = await query(
    `SELECT tp.*, vt.ma_vat_tu, vt.ten_vat_tu, vt.don_vi_tinh, vt.ton_kho
     FROM hop_dong_chi_tiet_thanh_phan tp
     LEFT JOIN vat_tu vt ON vt.id = tp.vat_tu_id
     WHERE tp.hop_dong_chi_tiet_id IN (${ph})
     ORDER BY tp.id`,
    ids,
  );
  const byHdct = new Map();
  for (const tp of tps) {
    const key = Number(tp.hop_dong_chi_tiet_id);
    if (!byHdct.has(key)) byHdct.set(key, []);
    byHdct.get(key).push({
      id: tp.id,
      hop_dong_chi_tiet_id: tp.hop_dong_chi_tiet_id,
      vat_tu_id: tp.vat_tu_id,
      so_luong_dinh_muc: Number(tp.so_luong_dinh_muc) || 0,
      ghi_chu: tp.ghi_chu || '',
      vat_tu: tp.vat_tu_id
        ? {
            id: tp.vat_tu_id,
            ma_vat_tu: tp.ma_vat_tu,
            ten_vat_tu: tp.ten_vat_tu,
            don_vi_tinh: tp.don_vi_tinh,
            ton_kho: tp.ton_kho,
          }
        : undefined,
    });
  }
  return chiTietRows.map((ct) => ({
    ...ct,
    thanh_phan: byHdct.get(Number(ct.id)) || [],
  }));
}

function mergeHopDongUpdate(existing, body) {
  return {
    khach_hang_id: body.khach_hang_id ?? existing.khach_hang_id,
    ten_du_an: body.ten_du_an !== undefined ? (body.ten_du_an || '') : (existing.ten_du_an || ''),
    so_hop_dong: body.so_hop_dong ?? existing.so_hop_dong,
    ngay_hop_dong: body.ngay_hop_dong ?? existing.ngay_hop_dong,
    file_hop_dong_id: body.file_hop_dong_id !== undefined ? (body.file_hop_dong_id || '') : (existing.file_hop_dong_id || ''),
    ten_folder_du_an: body.ten_folder_du_an !== undefined ? (body.ten_folder_du_an || '') : (existing.ten_folder_du_an || ''),
    id_folder_du_an: body.id_folder_du_an !== undefined ? (body.id_folder_du_an || '') : (existing.id_folder_du_an || ''),
    mo_ta_noi_dung: body.mo_ta_noi_dung !== undefined ? (body.mo_ta_noi_dung || '') : (existing.mo_ta_noi_dung || ''),
    dia_diem_giao_hang:
      body.dia_diem_giao_hang !== undefined
        ? (body.dia_diem_giao_hang || '')
        : (existing.dia_diem_giao_hang || ''),
    tien_do_san_xuat:
      body.tien_do_san_xuat !== undefined
        ? (body.tien_do_san_xuat || '')
        : (existing.tien_do_san_xuat || ''),
    trang_thai: body.trang_thai ?? existing.trang_thai ?? 'Hieu luc',
    phi_van_chuyen: body.phi_van_chuyen ?? existing.phi_van_chuyen ?? 0,
    che_do_van_chuyen: body.che_do_van_chuyen ?? existing.che_do_van_chuyen ?? 0,
    ty_le_tam_ung: body.ty_le_tam_ung ?? existing.ty_le_tam_ung ?? 30,
    gia_tri_tam_ung: body.gia_tri_tam_ung ?? existing.gia_tri_tam_ung ?? 0,
  };
}

router.get('/hop-dong', async (req, res) => {
  try {
    const search = String(req.query.search || '');
    const khachHangId = String(req.query.khach_hang_id || '');
    const trangThai = String(req.query.trang_thai || '');
    const dateFrom = String(req.query.date_from || '');
    const dateTo = String(req.query.date_to || '');
    const sortByRaw = String(req.query.sort_by || 'ngay_hop_dong').trim();
    const sortDirRaw = String(req.query.sort_dir || 'desc').trim().toLowerCase();
    const { page, limit, offset } = parsePaging(req.query);

    const trangThaiOrder = `CASE hd.trang_thai
      WHEN 'Hieu luc' THEN 0
      WHEN 'Hoan thanh' THEN 1
      WHEN 'Thanh ly' THEN 2
      WHEN 'Huy' THEN 3
      ELSE 4
    END`;
    const tongGiaTriExpr = `(
      SELECT COALESCE(SUM(
        (COALESCE(hdct.so_luong, 0) * COALESCE(hdct.gia_hop_dong, 0))
        * (1 + COALESCE(hdct.thue_suat, 0) / 100)
      ), 0)
      FROM hop_dong_chi_tiet hdct
      WHERE hdct.hop_dong_id = hd.id
    )`;
    const daThanhToanExpr = `(
      SELECT COALESCE(SUM(dt.so_tien), 0)
      FROM dong_tien_moi dt
      WHERE dt.hop_dong_id = hd.id
        AND (
          dt.loai_giao_dich = 'thu'
          OR (dt.loai_giao_dich = 'chuyen_khoan_noi_bo' AND dt.chieu_tien = 'thu')
        )
    )`;
    const tinhTrangGiaoHangExpr = `(
      SELECT CASE
        WHEN COALESCE(SUM(COALESCE(giao.da_giao, 0)), 0) <= 0.0001 THEN 0
        WHEN SUM(
          CASE
            WHEN COALESCE(hdct.so_luong, 0) > 0.0001
             AND COALESCE(giao.da_giao, 0) + 0.0001 < COALESCE(hdct.so_luong, 0)
            THEN 1 ELSE 0
          END
        ) = 0 THEN 2
        ELSE 1
      END
      FROM hop_dong_chi_tiet hdct
      LEFT JOIN (
        SELECT hop_dong_chi_tiet_id, COALESCE(SUM(so_luong_giao), 0) AS da_giao
        FROM phieu_giao_hang_chi_tiet
        GROUP BY hop_dong_chi_tiet_id
      ) giao ON giao.hop_dong_chi_tiet_id = hdct.id
      WHERE hdct.hop_dong_id = hd.id
    )`;
    const sortMap = {
      so_hop_dong: 'hd.so_hop_dong',
      ngay_hop_dong: 'UNIX_TIMESTAMP(hd.ngay_hop_dong)',
      ten_cong_ty: 'kh.ten_cong_ty',
      ten_du_an: 'hd.ten_du_an',
      trang_thai: trangThaiOrder,
      tong_gia_tri: tongGiaTriExpr,
      phi_van_chuyen: 'hd.phi_van_chuyen',
      da_thanh_toan: daThanhToanExpr,
      tinh_trang_giao_hang: tinhTrangGiaoHangExpr,
    };
    const sortBy = sortByRaw in sortMap ? sortByRaw : 'ngay_hop_dong';
    const sortExpr = sortMap[sortBy];
    const sortDir = sortDirRaw === 'asc' ? 'ASC' : 'DESC';
    const orderSecondary =
      sortBy === 'ngay_hop_dong'
        ? `hd.id DESC`
        : `UNIX_TIMESTAMP(hd.ngay_hop_dong) DESC, hd.id DESC`;

    const conditions = [];
    const params = [];

    const like = toSqlLikePattern(search);
    if (like) {
      conditions.push('(hd.so_hop_dong LIKE ? OR hd.ten_du_an LIKE ? OR kh.ten_cong_ty LIKE ?)');
      params.push(like, like, like);
    }
    if (khachHangId) {
      conditions.push('hd.khach_hang_id = ?');
      params.push(khachHangId);
    }
    if (trangThai) {
      conditions.push('hd.trang_thai = ?');
      params.push(trangThai);
    }
    if (dateFrom) {
      conditions.push('hd.ngay_hop_dong >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push('hd.ngay_hop_dong <= ?');
      params.push(dateTo);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRow = await queryOne(
      `SELECT COUNT(*) AS total FROM hop_dong hd
       LEFT JOIN khach_hang kh ON hd.khach_hang_id = kh.id ${where}`,
      params
    );
    const rows = await query(
      `${HD_JOIN_SELECT}
       ${where} ORDER BY ${sortExpr} ${sortDir}, ${orderSecondary} ${sqlLimitOffset(limit, offset)}`,
      params
    );

    if (rows.length > 0) {
      const ids = rows.map((r) => r.id);
      const placeholders = ids.map(() => '?').join(',');
      const allChiTiet = await query(
        `${CHI_TIET_SELECT} WHERE hdct.hop_dong_id IN (${placeholders})`,
        ids
      );
      const chiTietByHd = new Map();
      for (const ct of allChiTiet) {
        const list = chiTietByHd.get(ct.hop_dong_id) || [];
        list.push(ct);
        chiTietByHd.set(ct.hop_dong_id, list);
      }
      for (const row of rows) {
        row.tong_gia_tri = calcTongThanhToanHopDong(
          chiTietByHd.get(row.id) || [],
          row.che_do_van_chuyen,
          row.phi_van_chuyen
        );
      }

      await attachHopDongListThanhToanVaGiaoHang(rows, ids, placeholders);
    }

    return res.json({
      data: rows.map((r) => shapeHopDong(r)),
      total: countRow?.total || 0,
      page,
      limit,
      sort_by: sortBy,
      sort_dir: sortDir.toLowerCase(),
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải hợp đồng');
  }
});

router.get('/hop-dong/so-tiep-theo', async (req, res) => {
  try {
    const nam = parseInt(String(req.query.nam || ''), 10) || new Date().getFullYear();
    const so = await nextSoHopDongBan(query, nam);
    return res.json({ data: { so, nam } });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể lấy số hợp đồng tiếp theo');
  }
});

router.get('/hop-dong/kiem-tra-so', async (req, res) => {
  try {
    const so = String(req.query.so_hop_dong || req.query.so || '').trim();
    const nam = parseInt(String(req.query.nam || ''), 10) || parseNamFromDate(req.query.ngay_hop_dong);
    const excludeId = req.query.exclude_id ? Number(req.query.exclude_id) : null;
    if (!so) return res.json({ exists: false });
    const row = await findHopDongTrungSo(queryOne, so, nam, excludeId);
    return res.json({ exists: !!row, data: row || null });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể kiểm tra số hợp đồng');
  }
});

router.patch('/hop-dong/:id/trang-thai', async (req, res) => {
  try {
    const id = req.params.id;
    const trangThai = req.body?.trang_thai;
    if (!trangThai) {
      return res.status(400).json({ error: 'Thiếu trạng thái hợp đồng' });
    }
    const existing = await queryOne('SELECT id FROM hop_dong WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    await query('UPDATE hop_dong SET trang_thai = ?, giu_trang_thai = 1 WHERE id = ?', [trangThai, id]);
    const updated = await loadHopDongJoined(id);
    const chiTietRaw = await query(`${CHI_TIET_SELECT} WHERE hdct.hop_dong_id = ? ORDER BY hdct.id ASC`, [id]);
    const chiTiet = await loadThanhPhanForChiTiet(chiTietRaw);
    return res.json({ data: shapeHopDong(updated, chiTiet) });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể cập nhật trạng thái hợp đồng');
  }
});

router.get('/hop-dong/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const hd = await loadHopDongJoined(id);
    if (!hd) return res.status(404).json({ error: 'Not found' });
    const chiTietRaw = await query(`${CHI_TIET_SELECT} WHERE hdct.hop_dong_id = ? ORDER BY hdct.id ASC`, [id]);
    const chiTiet = await loadThanhPhanForChiTiet(chiTietRaw);
    return res.json({ data: shapeHopDong(hd, chiTiet) });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải hợp đồng');
  }
});

router.post('/hop-dong', async (req, res) => {
  try {
    const body = req.body;
    const nam = parseNamFromDate(body.ngay_hop_dong);
    const soHopDong = String(body.so_hop_dong || '').trim() || (await nextSoHopDongBan(query, nam));
    const dup = await findHopDongTrungSo(queryOne, soHopDong, nam, null);
    if (dup) {
      return res.status(409).json({ error: messageHopDongTrung(soHopDong, nam) });
    }
    const baoGiaId = Number(body.bao_gia_id) > 0 ? Number(body.bao_gia_id) : null;
    const result = await query(
      `INSERT INTO hop_dong (khach_hang_id, bao_gia_id, ten_du_an, so_hop_dong, ngay_hop_dong, file_hop_dong_id, ten_folder_du_an, mo_ta_noi_dung, dia_diem_giao_hang, tien_do_san_xuat, trang_thai, phi_van_chuyen, che_do_van_chuyen, ty_le_tam_ung, gia_tri_tam_ung)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        body.khach_hang_id,
        baoGiaId,
        body.ten_du_an || '',
        soHopDong,
        body.ngay_hop_dong,
        body.file_hop_dong_id || '',
        body.ten_folder_du_an || '',
        body.mo_ta_noi_dung || '',
        body.dia_diem_giao_hang || '',
        body.tien_do_san_xuat || '',
        body.trang_thai || 'Hieu luc',
        body.phi_van_chuyen || 0,
        body.che_do_van_chuyen || 0,
        body.ty_le_tam_ung ?? 30,
        body.gia_tri_tam_ung || 0,
      ]
    );
    const hopDongId = insertId(result);

    if (body.chi_tiet?.length) {
      for (const ct of body.chi_tiet) {
        const ctResult = await query(
          `INSERT INTO hop_dong_chi_tiet
            (hop_dong_id, ten_san_pham, vat_tu_id, ten_theo_vat_tu, nha_cung_cap_id, don_vi, so_luong, don_gia_von, gia_ban_thuc_te, thue_suat, chenh_lech_phan_tram, gia_hop_dong)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            hopDongId,
            ct.ten_san_pham,
            Number(ct.vat_tu_id) > 0 ? Number(ct.vat_tu_id) : null,
            String(ct.ten_theo_vat_tu || '').trim() || null,
            nhaCungCapId(ct),
            ct.don_vi || '',
            ct.so_luong || 0,
            ct.don_gia_von || 0,
            ct.gia_ban_thuc_te || 0,
            ct.thue_suat || 10,
            ct.chenh_lech_phan_tram || 0,
            ct.gia_hop_dong || 0,
          ]
        );
        await replaceThanhPhan(insertId(ctResult), ct.thanh_phan);
      }
    }

    await syncHopDongTrangThaiGiaoHang(hopDongId);
    const newRow = await queryOne('SELECT * FROM hop_dong WHERE id = ?', [hopDongId]);
    const attached = await attachDriveFolders(req, hopDongId);

    let driveCopy = null;
    if (baoGiaId) {
      await query('UPDATE bao_gia SET hop_dong_id = ? WHERE id = ?', [hopDongId, baoGiaId]);
      try {
        const bg = await queryOne('SELECT id_folder_du_an FROM bao_gia WHERE id = ?', [baoGiaId]);
        const srcId = String(bg?.id_folder_du_an || '').trim();
        const destId = String(
          attached?.data?.id_folder_du_an || attached?.drive?.id_folder || '',
        ).trim();
        if (srcId && destId && req.user?.id) {
          const token = await getValidAccessToken(req.user.id);
          if (token) {
            driveCopy = await copyDriveFolderContents(token, srcId, destId);
            console.log('Copied bao gia Drive → hop dong', {
              baoGiaId,
              hopDongId,
              srcId,
              destId,
              ...driveCopy,
            });
          }
        }
      } catch (err) {
        console.warn('copy bao gia Drive folder:', err.message || err);
      }
    }

    return res.json({
      data: attached.data || newRow,
      drive: attached.drive || null,
      drive_warning: attached.warning || null,
      drive_copy: driveCopy,
    });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY' && String(err.message).includes('so_hop_dong')) {
      const nam = parseNamFromDate(req.body?.ngay_hop_dong);
      return res.status(409).json({
        error: messageHopDongTrung(String(req.body?.so_hop_dong || '').trim(), nam),
      });
    }
    return dbErrorResponse(res, err, 'Không thể tạo hợp đồng');
  }
});

router.put('/hop-dong/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const body = req.body || {};
    const existing = await queryOne('SELECT * FROM hop_dong WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const merged = mergeHopDongUpdate(existing, body);
    const nam = parseNamFromDate(merged.ngay_hop_dong);
    const dup = await findHopDongTrungSo(queryOne, merged.so_hop_dong, nam, Number(id));
    if (dup) {
      return res.status(409).json({ error: messageHopDongTrung(String(merged.so_hop_dong).trim(), nam) });
    }
    await query(
      `UPDATE hop_dong SET khach_hang_id=?, ten_du_an=?, so_hop_dong=?, ngay_hop_dong=?, file_hop_dong_id=?, ten_folder_du_an=?, id_folder_du_an=?, mo_ta_noi_dung=?, dia_diem_giao_hang=?, tien_do_san_xuat=?, trang_thai=?, phi_van_chuyen=?, che_do_van_chuyen=?, ty_le_tam_ung=?, gia_tri_tam_ung=? WHERE id=?`,
      [
        merged.khach_hang_id,
        merged.ten_du_an,
        merged.so_hop_dong,
        merged.ngay_hop_dong,
        merged.file_hop_dong_id,
        merged.ten_folder_du_an,
        merged.id_folder_du_an,
        merged.mo_ta_noi_dung,
        merged.dia_diem_giao_hang,
        merged.tien_do_san_xuat,
        merged.trang_thai,
        merged.phi_van_chuyen,
        merged.che_do_van_chuyen,
        merged.ty_le_tam_ung,
        merged.gia_tri_tam_ung,
        id,
      ]
    );
    if (body.trang_thai != null && String(body.trang_thai) !== String(existing.trang_thai || '')) {
      await query('UPDATE hop_dong SET giu_trang_thai = 1 WHERE id = ?', [id]);
    }

    if (body.chi_tiet !== undefined) {
      const existingRows = await query(
        'SELECT id, vat_tu_id FROM hop_dong_chi_tiet WHERE hop_dong_id = ?',
        [id],
      );
      const existingIds = new Set(existingRows.map((r) => Number(r.id)));
      const oldVatTuById = new Map(
        existingRows.map((r) => [Number(r.id), Number(r.vat_tu_id) || 0]),
      );
      const keepIds = new Set();

      for (const ct of body.chi_tiet) {
        const ctId = ct.id != null ? Number(ct.id) : null;
        const newVatTuId = Number(ct.vat_tu_id) > 0 ? Number(ct.vat_tu_id) : null;
        const vals = [
          ct.ten_san_pham,
          newVatTuId,
          String(ct.ten_theo_vat_tu || '').trim() || null,
          nhaCungCapId(ct),
          ct.don_vi || '',
          ct.so_luong || 0,
          ct.don_gia_von || 0,
          ct.gia_ban_thuc_te || 0,
          ct.thue_suat || 10,
          ct.chenh_lech_phan_tram || 0,
          ct.gia_hop_dong || 0,
        ];
        if (ctId && existingIds.has(ctId)) {
          await query(
            `UPDATE hop_dong_chi_tiet
             SET ten_san_pham=?, vat_tu_id=?, ten_theo_vat_tu=?, nha_cung_cap_id=?, don_vi=?, so_luong=?, don_gia_von=?, gia_ban_thuc_te=?,
                 thue_suat=?, chenh_lech_phan_tram=?, gia_hop_dong=?
             WHERE id=? AND hop_dong_id=?`,
            [...vals, ctId, id],
          );
          keepIds.add(ctId);
          if (ct.thanh_phan !== undefined) {
            await replaceThanhPhan(ctId, ct.thanh_phan);
          }
          await syncBomMotThanhPhanKhiDoiMa(ctId, oldVatTuById.get(ctId), newVatTuId);
        } else {
          const ins = await query(
            `INSERT INTO hop_dong_chi_tiet
             (hop_dong_id, ten_san_pham, vat_tu_id, ten_theo_vat_tu, nha_cung_cap_id, don_vi, so_luong, don_gia_von, gia_ban_thuc_te, thue_suat, chenh_lech_phan_tram, gia_hop_dong)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, ...vals],
          );
          const newCtId = insertId(ins);
          keepIds.add(newCtId);
          if (ct.thanh_phan !== undefined) {
            await replaceThanhPhan(newCtId, ct.thanh_phan);
          }
        }
      }

      const toDelete = [...existingIds].filter((eid) => !keepIds.has(eid));
      if (toDelete.length) {
        const ph = toDelete.map(() => '?').join(',');
        // Clear PGH refs that pointed at deleted lines (avoid silent index rematch)
        await query(
          `UPDATE phieu_giao_hang_chi_tiet SET hop_dong_chi_tiet_id = NULL
           WHERE hop_dong_chi_tiet_id IN (${ph})`,
          toDelete,
        );
        await query(
          `DELETE FROM hop_dong_chi_tiet_thanh_phan WHERE hop_dong_chi_tiet_id IN (${ph})`,
          toDelete,
        );
        await query(`DELETE FROM hop_dong_chi_tiet WHERE id IN (${ph}) AND hop_dong_id = ?`, [
          ...toDelete,
          id,
        ]);
      }
      await tinhLaiXuatKhoTheoHopDong(Number(id));
    }

    await syncHopDongTrangThaiGiaoHang(id);
    const attached = await attachDriveFolders(req, id);
    const chiTietRaw = await query(`${CHI_TIET_SELECT} WHERE hdct.hop_dong_id = ? ORDER BY hdct.id ASC`, [id]);
    const chiTiet = await loadThanhPhanForChiTiet(chiTietRaw);
    const data = attached.data
      ? { ...attached.data, chi_tiet: chiTiet }
      : shapeHopDong(await loadHopDongJoined(id), chiTiet);
    return res.json({
      data,
      drive: attached.drive || null,
      drive_warning: attached.warning || null,
    });
  } catch (err) {
    if (err?.code === 'ER_DUP_ENTRY' && String(err.message).includes('so_hop_dong')) {
      const nam = parseNamFromDate(req.body?.ngay_hop_dong);
      return res.status(409).json({
        error: messageHopDongTrung(String(req.body?.so_hop_dong || '').trim(), nam),
      });
    }
    return dbErrorResponse(res, err, 'Không thể cập nhật hợp đồng');
  }
});

router.post('/hop-dong/:id/tao-folder', async (req, res) => {
  try {
    const id = req.params.id;
    const existing = await queryOne('SELECT id FROM hop_dong WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const tenFolder = String(req.body?.ten_folder_du_an || '').trim();
    if (tenFolder) {
      await query('UPDATE hop_dong SET ten_folder_du_an = ? WHERE id = ?', [tenFolder, id]);
    }
    const attached = await attachDriveFolders(req, id, { forceNew: true });
    if (!attached.data) return res.status(404).json({ error: 'Not found' });
    if (attached.warning && !attached.drive?.id_folder) {
      return res.status(400).json({ error: attached.warning, drive_warning: attached.warning });
    }
    return res.json({
      data: attached.data,
      drive: attached.drive || null,
      drive_warning: attached.warning || null,
    });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tạo thư mục Google Drive');
  }
});

router.delete('/hop-dong/:id', async (req, res) => {
  try {
    const id = req.params.id;
    // Gỡ liên kết báo giá → trạng thái về "Chưa chuyển"
    await query('UPDATE bao_gia SET hop_dong_id = NULL WHERE hop_dong_id = ?', [id]);
    // Gỡ liên kết dòng tiền: bảng mới (dong_tien_moi) và bảng cũ (dong_tien còn FK tới hop_dong)
    // để không chặn xoá hợp đồng; khoản tiền vẫn được giữ lại trong Dòng tiền.
    await query('UPDATE dong_tien_moi SET hop_dong_id = NULL WHERE hop_dong_id = ?', [id]);
    await query('UPDATE dong_tien SET hop_dong_id = NULL WHERE hop_dong_id = ?', [id]);
    await query(
      `DELETE tp FROM hop_dong_chi_tiet_thanh_phan tp
       INNER JOIN hop_dong_chi_tiet hdct ON hdct.id = tp.hop_dong_chi_tiet_id
       WHERE hdct.hop_dong_id = ?`,
      [id],
    );
    await query('DELETE FROM hop_dong_chi_tiet WHERE hop_dong_id = ?', [id]);
    await query('DELETE FROM hop_dong WHERE id = ?', [id]);
    return res.json({ success: true });
  } catch (err) {
    if (err?.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(409).json({
        error: 'Không thể xóa hợp đồng: còn dữ liệu khác đang tham chiếu tới hợp đồng này.',
      });
    }
    return dbErrorResponse(res, err, 'Không thể xóa hợp đồng');
  }
});

export default router;
