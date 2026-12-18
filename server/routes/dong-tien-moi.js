import { Router } from 'express';
import { query, queryOne } from '../db.js';
import { dbErrorResponse } from '../utils/errors.js';
import { parsePaging, sqlLimitOffset } from '../utils/pagination.js';
import { parseNgayGiaoDich } from '../utils/dongTienDate.js';
import { syncHopDongTrangThaiGiaoHang } from '../utils/hopDongTrangThai.js';
import { toSqlLikePattern } from '../utils/searchLike.js';
import { isTpBankAccount, validateTpBankRequiredFields } from '../utils/dongTienBankRules.js';
import { hasPatchField, nullableText, nullableValue, patchedValue } from '../utils/patchMerge.js';

const router = Router();

function insertId(result) {
  return Number(result?.insertId ?? result?.[0]?.insertId);
}

async function loadTaiKhoanTien(id) {
  if (!id) return null;
  return queryOne(
    'SELECT id, ten_tai_khoan, loai_tai_khoan, ngan_hang FROM tai_khoan_tien WHERE id = ?',
    [id],
  );
}

async function assertTpBankFields(body) {
  const tk = await loadTaiKhoanTien(body?.tai_khoan_tien_id);
  return validateTpBankRequiredFields({
    taiKhoan: tk,
    maGiaoDichNganHang: body?.ma_giao_dich_ngan_hang,
    soDuSau: body?.so_du_sau_giao_dich,
  });
}

async function syncHopDongIds(ids) {
  const unique = [...new Set(ids.map((id) => Number(id)).filter(Boolean))];
  for (const id of unique) {
    await syncHopDongTrangThaiGiaoHang(id);
  }
}

const LIST_SELECT = `
  SELECT dt.*,
    tkt.ten_tai_khoan, tkt.loai_tai_khoan, tkt.ngan_hang,
    tkn.ten_tai_khoan AS ten_tai_khoan_nhan,
    hm.ten_hang_muc, hm.pham_vi AS pham_vi_hang_muc, hm.loai_giao_dich AS loai_hang_muc,
    hm.parent_id AS hang_muc_parent_id,
    kh.ten_cong_ty,
    dt.don_vi_san_xuat,
    ncc.ten_nha_cung_cap,
    hd.so_hop_dong,
    hdm.so_hop_dong AS so_hop_dong_mua,
    dt2.ten_doi_tuong
  FROM dong_tien_moi dt
  LEFT JOIN tai_khoan_tien tkt ON tkt.id = dt.tai_khoan_tien_id
  LEFT JOIN tai_khoan_tien tkn ON tkn.id = dt.tai_khoan_nhan_id
  LEFT JOIN hang_muc_thu_chi hm ON hm.id = dt.hang_muc_thu_chi_id
  LEFT JOIN khach_hang kh ON kh.id = dt.khach_hang_id
  LEFT JOIN nha_cung_cap ncc ON ncc.id = dt.nha_cung_cap_id
  LEFT JOIN hop_dong hd ON hd.id = dt.hop_dong_id
  LEFT JOIN hop_dong_mua hdm ON hdm.id = dt.hop_dong_mua_id
  LEFT JOIN doi_tuong dt2 ON dt2.id = dt.doi_tuong_id
`;

function donViSanXuatVal(body) {
  const s = String(body?.don_vi_san_xuat || '').trim();
  return s || null;
}

function nhaCungCapIdVal(body) {
  const n = Number(body?.nha_cung_cap_id);
  return n > 0 ? n : null;
}

function mergedDongTienValue(patch, existing, field, normalize = (value) => value) {
  return patchedValue(patch, existing, field, normalize);
}

function mergedDongTienDate(patch, existing) {
  return hasPatchField(patch, 'ngay_giao_dich')
    ? parseNgayGiaoDich(patch.ngay_giao_dich)
    : existing?.ngay_giao_dich;
}

async function assertMergedTpBankFields(patch, existing) {
  return assertTpBankFields({
    tai_khoan_tien_id: mergedDongTienValue(patch, existing, 'tai_khoan_tien_id'),
    ma_giao_dich_ngan_hang: mergedDongTienValue(patch, existing, 'ma_giao_dich_ngan_hang'),
    so_du_sau_giao_dich: mergedDongTienValue(patch, existing, 'so_du_sau_giao_dich'),
  });
}

router.get('/dong-tien-moi/hang-muc-hay-dung', async (req, res) => {
  try {
    const rows = await query(
      `SELECT hang_muc_thu_chi_id AS id, COUNT(*) AS so_lan
       FROM dong_tien_moi
       WHERE hang_muc_thu_chi_id IS NOT NULL
       GROUP BY hang_muc_thu_chi_id
       ORDER BY so_lan DESC`,
    );
    return res.json({ data: rows });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải hạng mục hay dùng');
  }
});

router.get('/dong-tien-moi', async (req, res) => {
  try {
    const { page, limit, offset } = parsePaging(req.query);
    const dateFrom = String(req.query.date_from || '');
    const dateTo = String(req.query.date_to || '');
    const loaiGD = String(req.query.loai_giao_dich || '');
    const taiKhoanId = String(req.query.tai_khoan_tien_id || '');
    const phamVi = String(req.query.pham_vi || '');
    const hangMucId = String(req.query.hang_muc_thu_chi_id || '');
    const khachHangId = String(req.query.khach_hang_id || '');
    const donViSanXuat = String(req.query.don_vi_san_xuat || '').trim();
    const nhaCungCapId = String(req.query.nha_cung_cap_id || '');
    const tenTaiKhoanDoiUng = String(req.query.ten_tai_khoan_doi_ung || '').trim();
    const hopDongId = String(req.query.hop_dong_id || '');
    const hopDongMuaId = String(req.query.hop_dong_mua_id || '');
    const search = String(req.query.search || '');
    const trangThai = String(req.query.trang_thai || '');
    const ngayGDExact = String(req.query.ngay_giao_dich || '');
    const sortByRaw = String(req.query.sort_by || 'ngay_giao_dich').trim();
    const sortDirRaw = String(req.query.sort_dir || 'desc').trim().toLowerCase();
    const sortMap = {
      ngay_giao_dich: 'dt.ngay_giao_dich',
      loai_giao_dich: 'dt.loai_giao_dich',
      mo_ta_giao_dich: 'dt.mo_ta_giao_dich',
      ten_cong_ty: 'kh.ten_cong_ty',
      don_vi_san_xuat: 'dt.don_vi_san_xuat',
      ten_nha_cung_cap: 'ncc.ten_nha_cung_cap',
      so_hop_dong: 'COALESCE(hd.so_hop_dong, hdm.so_hop_dong)',
      ten_tai_khoan: 'tkt.ten_tai_khoan',
      ten_hang_muc: 'hm.ten_hang_muc',
      ten_tai_khoan_doi_ung: 'dt.ten_tai_khoan_doi_ung',
      so_tien: 'dt.so_tien',
      thu: `CASE WHEN dt.loai_giao_dich = 'thu' THEN dt.so_tien ELSE NULL END`,
      chi: `CASE WHEN dt.loai_giao_dich = 'chi' THEN dt.so_tien ELSE NULL END`,
      so_du_sau_giao_dich: 'dt.so_du_sau_giao_dich',
      ghi_chu: 'dt.ghi_chu',
    };
    const sortBy = Object.prototype.hasOwnProperty.call(sortMap, sortByRaw) ? sortByRaw : 'ngay_giao_dich';
    const sortExpr = sortMap[sortBy];
    const sortDir = sortDirRaw === 'asc' ? 'ASC' : 'DESC';
    const orderSecondary = sortBy === 'ngay_giao_dich'
      ? 'dt.id DESC'
      : 'dt.ngay_giao_dich DESC, dt.id DESC';

    const conditions = [];
    const params = [];
    if (ngayGDExact) {
      conditions.push('DATE(dt.ngay_giao_dich) = ?');
      params.push(ngayGDExact.slice(0, 10));
    }
    if (dateFrom) {
      conditions.push('DATE(dt.ngay_giao_dich) >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      conditions.push('DATE(dt.ngay_giao_dich) <= ?');
      params.push(dateTo);
    }
    if (loaiGD) {
      conditions.push('dt.loai_giao_dich = ?');
      params.push(loaiGD);
    }
    if (taiKhoanId) {
      conditions.push('(dt.tai_khoan_tien_id = ? OR dt.tai_khoan_nhan_id = ?)');
      params.push(taiKhoanId, taiKhoanId);
    }
    if (hangMucId) {
      conditions.push('dt.hang_muc_thu_chi_id = ?');
      params.push(hangMucId);
    }
    if (khachHangId) {
      conditions.push('dt.khach_hang_id = ?');
      params.push(khachHangId);
    }
    if (donViSanXuat) {
      const dvsxLike = toSqlLikePattern(donViSanXuat);
      if (dvsxLike) {
        conditions.push('dt.don_vi_san_xuat LIKE ?');
        params.push(dvsxLike);
      }
    }
    if (nhaCungCapId) {
      conditions.push('dt.nha_cung_cap_id = ?');
      params.push(nhaCungCapId);
    }
    if (tenTaiKhoanDoiUng) {
      const chuTkLike = toSqlLikePattern(tenTaiKhoanDoiUng);
      if (chuTkLike) {
        conditions.push('dt.ten_tai_khoan_doi_ung LIKE ?');
        params.push(chuTkLike);
      }
    }
    if (hopDongId) {
      conditions.push('dt.hop_dong_id = ?');
      params.push(hopDongId);
    }
    if (hopDongMuaId) {
      conditions.push('dt.hop_dong_mua_id = ?');
      params.push(hopDongMuaId);
    }
    if (trangThai) {
      conditions.push('dt.trang_thai = ?');
      params.push(trangThai);
    }
    if (phamVi) {
      conditions.push('(hm.pham_vi = ? OR tkt.pham_vi = ?)');
      params.push(phamVi, phamVi);
    }
    const like = toSqlLikePattern(search);
    if (like) {
      conditions.push(
        `(dt.mo_ta_giao_dich LIKE ? OR dt.ghi_chu LIKE ? OR dt.ma_giao_dich LIKE ?
          OR dt.ma_giao_dich_ngan_hang LIKE ? OR kh.ten_cong_ty LIKE ?
          OR dt.don_vi_san_xuat LIKE ? OR ncc.ten_nha_cung_cap LIKE ?
          OR dt.ten_tai_khoan_doi_ung LIKE ? OR dt.so_tai_khoan_doi_ung LIKE ?
          OR hm.ten_hang_muc LIKE ? OR hm.ma_hang_muc LIKE ?)`,
      );
      params.push(like, like, like, like, like, like, like, like, like, like, like);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const wantSummary = String(req.query.summary || '') === '1';
    const LIST_FROM = `
      FROM dong_tien_moi dt
      LEFT JOIN hang_muc_thu_chi hm ON hm.id = dt.hang_muc_thu_chi_id
      LEFT JOIN tai_khoan_tien tkt ON tkt.id = dt.tai_khoan_tien_id
      LEFT JOIN khach_hang kh ON kh.id = dt.khach_hang_id
      LEFT JOIN nha_cung_cap ncc ON ncc.id = dt.nha_cung_cap_id
    `;

    const countRow = await queryOne(
      `SELECT COUNT(*) AS total ${LIST_FROM} ${where}`,
      params
    );

    let summary = null;
    if (wantSummary) {
      summary = await queryOne(
        `SELECT
           COALESCE(SUM(CASE WHEN dt.loai_giao_dich = 'thu' THEN dt.so_tien ELSE 0 END), 0) AS tong_thu,
           COALESCE(SUM(CASE WHEN dt.loai_giao_dich = 'chi' THEN dt.so_tien ELSE 0 END), 0) AS tong_chi
         ${LIST_FROM}
         ${where}`,
        params
      );
    }

    const rows = await query(
      `${LIST_SELECT} ${where}
       ORDER BY ${sortExpr} ${sortDir}, ${orderSecondary} ${sqlLimitOffset(limit, offset)}`,
      params
    );

    const payload = {
      data: rows,
      total: countRow?.total || 0,
      page,
      limit,
      sort_by: sortBy,
      sort_dir: sortDir.toLowerCase(),
    };
    if (wantSummary) {
      payload.tong_thu = Number(summary?.tong_thu) || 0;
      payload.tong_chi = Number(summary?.tong_chi) || 0;
    }
    return res.json(payload);
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tải dòng tiền');
  }
});

router.post('/dong-tien-moi', async (req, res) => {
  try {
    const body = req.body || {};
    const tpErr = await assertTpBankFields(body);
    if (tpErr) return res.status(400).json({ error: tpErr });
    const ngayGD = parseNgayGiaoDich(body.ngay_giao_dich);
    const now = new Date();
    const maGD =
      body.ma_giao_dich ||
      `GD${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}${String(now.getTime()).slice(-6)}`;

    let soDuSau = body.so_du_sau_giao_dich ?? null;
    if (soDuSau === '') soDuSau = null;
    const tkForSoDu = await loadTaiKhoanTien(body.tai_khoan_tien_id);
    // TK TP: không tự suy số dư — phải lấy từ sao kê
    if (soDuSau === null && body.tai_khoan_tien_id && !isTpBankAccount(tkForSoDu)) {
      const lastRow = await queryOne(
        'SELECT so_du_sau_giao_dich FROM dong_tien_moi WHERE tai_khoan_tien_id = ? ORDER BY ngay_giao_dich DESC, id DESC LIMIT 1',
        [body.tai_khoan_tien_id]
      );
      const prev =
        lastRow?.so_du_sau_giao_dich != null ? Number(lastRow.so_du_sau_giao_dich) : null;
      if (prev !== null) {
        const soTien = Number(body.so_tien) || 0;
        if (body.loai_giao_dich === 'thu') soDuSau = prev + soTien;
        else if (body.loai_giao_dich === 'chi') soDuSau = prev - soTien;
        else soDuSau = prev;
      }
    }

    const result = await query(
      `INSERT INTO dong_tien_moi (ma_giao_dich, ngay_giao_dich, loai_giao_dich, chieu_tien, tai_khoan_tien_id, tai_khoan_nhan_id, so_tien, doi_tuong_id, khach_hang_id, nha_cung_cap_id, don_vi_san_xuat, hop_dong_id, hop_dong_mua_id, hang_muc_thu_chi_id, mo_ta_giao_dich, so_tai_khoan_doi_ung, ten_tai_khoan_doi_ung, so_du_sau_giao_dich, nguon_du_lieu, ma_tham_chieu, ma_giao_dich_ngan_hang, ghi_chu, trang_thai)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        maGD,
        ngayGD,
        body.loai_giao_dich,
        body.chieu_tien || null,
        body.tai_khoan_tien_id,
        body.tai_khoan_nhan_id || null,
        Number(body.so_tien) || 0,
        body.doi_tuong_id || null,
        body.khach_hang_id || null,
        nhaCungCapIdVal(body),
        donViSanXuatVal(body),
        body.hop_dong_id || null,
        body.hop_dong_mua_id || null,
        body.hang_muc_thu_chi_id || null,
        body.mo_ta_giao_dich || null,
        body.so_tai_khoan_doi_ung || null,
        body.ten_tai_khoan_doi_ung || null,
        soDuSau,
        body.nguon_du_lieu || 'nhap_tay',
        body.ma_tham_chieu || null,
        body.ma_giao_dich_ngan_hang || null,
        body.ghi_chu || null,
        body.trang_thai || 'hoan_thanh',
      ]
    );
    const id = insertId(result);
    await syncHopDongIds([body.hop_dong_id]);
    const newRow = await queryOne('SELECT * FROM dong_tien_moi WHERE id = ?', [id]);
    return res.json({ data: newRow });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể tạo dòng tiền');
  }
});

router.post('/dong-tien-moi/bulk-update', async (req, res) => {
  try {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Thiếu danh sách items' });
    }

    let updated = 0;
    let created = 0;
    let failed = 0;
    const errors = [];
    const hopDongIds = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i] || {};
      const excelRow = item._excelRow || i + 2;
      try {
        if (item.id) {
          const existing = await queryOne('SELECT * FROM dong_tien_moi WHERE id = ?', [item.id]);
          if (!existing) throw new Error(`Không tìm thấy ID ${item.id}`);
          const tpErr = await assertMergedTpBankFields(item, existing);
          if (tpErr) throw new Error(tpErr);
          const ngayGD = mergedDongTienDate(item, existing);
          const loaiGiaoDich = mergedDongTienValue(item, existing, 'loai_giao_dich');
          const taiKhoanTienId = mergedDongTienValue(item, existing, 'tai_khoan_tien_id');
          const soTien = Number(mergedDongTienValue(item, existing, 'so_tien')) || 0;
          if (!loaiGiaoDich || !taiKhoanTienId || soTien <= 0) {
            throw new Error('Thiếu loại GD, tài khoản hoặc số tiền');
          }
          const hopDongId = mergedDongTienValue(item, existing, 'hop_dong_id', nullableText);
          hopDongIds.push(existing.hop_dong_id, hopDongId);

          await query(
            `UPDATE dong_tien_moi SET
              ngay_giao_dich=?, loai_giao_dich=?, chieu_tien=?, tai_khoan_tien_id=?, tai_khoan_nhan_id=?,
              so_tien=?, hang_muc_thu_chi_id=?, mo_ta_giao_dich=?, khach_hang_id=?, nha_cung_cap_id=?, don_vi_san_xuat=?,
              hop_dong_id=?, hop_dong_mua_id=?, so_tai_khoan_doi_ung=?, ten_tai_khoan_doi_ung=?,
              so_du_sau_giao_dich=?, ma_giao_dich_ngan_hang=?, ghi_chu=?, trang_thai=?
             WHERE id=?`,
            [
              ngayGD,
              loaiGiaoDich,
              mergedDongTienValue(item, existing, 'chieu_tien', nullableText),
              taiKhoanTienId,
              mergedDongTienValue(item, existing, 'tai_khoan_nhan_id', nullableText),
              soTien,
              mergedDongTienValue(item, existing, 'hang_muc_thu_chi_id', nullableText),
              mergedDongTienValue(item, existing, 'mo_ta_giao_dich', nullableText),
              mergedDongTienValue(item, existing, 'khach_hang_id', nullableText),
              hasPatchField(item, 'nha_cung_cap_id') ? nhaCungCapIdVal(item) : existing.nha_cung_cap_id,
              hasPatchField(item, 'don_vi_san_xuat') ? donViSanXuatVal(item) : existing.don_vi_san_xuat,
              hopDongId,
              mergedDongTienValue(item, existing, 'hop_dong_mua_id', nullableText),
              mergedDongTienValue(item, existing, 'so_tai_khoan_doi_ung', nullableText),
              mergedDongTienValue(item, existing, 'ten_tai_khoan_doi_ung', nullableText),
              mergedDongTienValue(item, existing, 'so_du_sau_giao_dich', nullableValue),
              mergedDongTienValue(item, existing, 'ma_giao_dich_ngan_hang', nullableText),
              mergedDongTienValue(item, existing, 'ghi_chu', nullableText),
              mergedDongTienValue(item, existing, 'trang_thai') || 'hoan_thanh',
              item.id,
            ]
          );
          updated++;
        } else {
          const ngayGD = parseNgayGiaoDich(item.ngay_giao_dich);
          const soTien = Number(item.so_tien) || 0;
          if (!item.loai_giao_dich || !item.tai_khoan_tien_id || soTien <= 0) {
            throw new Error('Thiếu loại GD, tài khoản hoặc số tiền');
          }
          const tpErr = await assertTpBankFields(item);
          if (tpErr) throw new Error(tpErr);
          const now = new Date();
          const maGD = `GD${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}${String(now.getTime()).slice(-6)}${i}`;
          await query(
            `INSERT INTO dong_tien_moi (ma_giao_dich, ngay_giao_dich, loai_giao_dich, chieu_tien, tai_khoan_tien_id, tai_khoan_nhan_id, so_tien, hang_muc_thu_chi_id, mo_ta_giao_dich, khach_hang_id, nha_cung_cap_id, don_vi_san_xuat, hop_dong_id, hop_dong_mua_id, so_tai_khoan_doi_ung, ten_tai_khoan_doi_ung, so_du_sau_giao_dich, nguon_du_lieu, ma_giao_dich_ngan_hang, ghi_chu, trang_thai)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              maGD,
              ngayGD,
              item.loai_giao_dich,
              item.chieu_tien || null,
              item.tai_khoan_tien_id,
              item.tai_khoan_nhan_id || null,
              soTien,
              item.hang_muc_thu_chi_id || null,
              item.mo_ta_giao_dich || null,
              item.khach_hang_id || null,
              nhaCungCapIdVal(item),
              donViSanXuatVal(item),
              item.hop_dong_id || null,
              item.hop_dong_mua_id || null,
              item.so_tai_khoan_doi_ung || null,
              item.ten_tai_khoan_doi_ung || null,
              item.so_du_sau_giao_dich ?? null,
              'import_excel',
              item.ma_giao_dich_ngan_hang || null,
              item.ghi_chu || null,
              item.trang_thai || 'hoan_thanh',
            ]
          );
          created++;
          hopDongIds.push(item.hop_dong_id);
        }
      } catch (err) {
        failed++;
        errors.push({ excelRow, message: err.message || 'Lỗi không xác định' });
      }
    }

    await syncHopDongIds(hopDongIds);
    return res.json({ updated, created, failed, errors });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể cập nhật hàng loạt');
  }
});

router.put('/dong-tien-moi/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const body = req.body || {};
    const existing = await queryOne('SELECT * FROM dong_tien_moi WHERE id = ?', [id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const tpErr = await assertMergedTpBankFields(body, existing);
    if (tpErr) return res.status(400).json({ error: tpErr });
    const ngayGD = mergedDongTienDate(body, existing);
    const loaiGiaoDich = mergedDongTienValue(body, existing, 'loai_giao_dich');
    const taiKhoanTienId = mergedDongTienValue(body, existing, 'tai_khoan_tien_id');
    const soTien = Number(mergedDongTienValue(body, existing, 'so_tien')) || 0;
    const hopDongId = mergedDongTienValue(body, existing, 'hop_dong_id', nullableText);
    await query(
      `UPDATE dong_tien_moi SET ngay_giao_dich=?, loai_giao_dich=?, chieu_tien=?, tai_khoan_tien_id=?, tai_khoan_nhan_id=?, so_tien=?, doi_tuong_id=?, khach_hang_id=?, nha_cung_cap_id=?, don_vi_san_xuat=?, hop_dong_id=?, hop_dong_mua_id=?, hang_muc_thu_chi_id=?, mo_ta_giao_dich=?, so_tai_khoan_doi_ung=?, ten_tai_khoan_doi_ung=?, so_du_sau_giao_dich=?, ma_giao_dich_ngan_hang=?, ghi_chu=?, trang_thai=? WHERE id=?`,
      [
        ngayGD,
        loaiGiaoDich,
        mergedDongTienValue(body, existing, 'chieu_tien', nullableText),
        taiKhoanTienId,
        mergedDongTienValue(body, existing, 'tai_khoan_nhan_id', nullableText),
        soTien,
        mergedDongTienValue(body, existing, 'doi_tuong_id', nullableText),
        mergedDongTienValue(body, existing, 'khach_hang_id', nullableText),
        hasPatchField(body, 'nha_cung_cap_id') ? nhaCungCapIdVal(body) : existing.nha_cung_cap_id,
        hasPatchField(body, 'don_vi_san_xuat') ? donViSanXuatVal(body) : existing.don_vi_san_xuat,
        hopDongId,
        mergedDongTienValue(body, existing, 'hop_dong_mua_id', nullableText),
        mergedDongTienValue(body, existing, 'hang_muc_thu_chi_id', nullableText),
        mergedDongTienValue(body, existing, 'mo_ta_giao_dich', nullableText),
        mergedDongTienValue(body, existing, 'so_tai_khoan_doi_ung', nullableText),
        mergedDongTienValue(body, existing, 'ten_tai_khoan_doi_ung', nullableText),
        mergedDongTienValue(body, existing, 'so_du_sau_giao_dich', nullableValue),
        mergedDongTienValue(body, existing, 'ma_giao_dich_ngan_hang', nullableValue),
        mergedDongTienValue(body, existing, 'ghi_chu', nullableText),
        mergedDongTienValue(body, existing, 'trang_thai') || 'hoan_thanh',
        id,
      ]
    );
    await syncHopDongIds([existing.hop_dong_id, hopDongId]);
    const updated = await queryOne('SELECT * FROM dong_tien_moi WHERE id = ?', [id]);
    return res.json({ data: updated });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể cập nhật dòng tiền');
  }
});

router.delete('/dong-tien-moi/:id', async (req, res) => {
  try {
    const prev = await queryOne('SELECT hop_dong_id FROM dong_tien_moi WHERE id = ?', [req.params.id]);
    await query('DELETE FROM dong_tien_moi WHERE id = ?', [req.params.id]);
    await syncHopDongIds([prev?.hop_dong_id]);
    return res.json({ success: true });
  } catch (err) {
    return dbErrorResponse(res, err, 'Không thể xóa dòng tiền');
  }
});

export default router;
