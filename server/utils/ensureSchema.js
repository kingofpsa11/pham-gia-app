import { query, queryOne } from '../db.js';

function normalizeName(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function namesMatch(a, b) {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function parseMoTaCounterpart(moTa) {
  if (!moTa) return '';
  const parts = String(moTa).split('--');
  if (parts.length < 2) return '';
  return parts[parts.length - 1].trim();
}

function dateKey(ngay) {
  return String(ngay || '').slice(0, 10);
}

function isSelfNhan(row) {
  return row.tai_khoan_nhan_id != null
    && String(row.tai_khoan_nhan_id) === String(row.tai_khoan_tien_id);
}

function findCkPair(row, allCkRows) {
  const dk = dateKey(row.ngay_giao_dich);
  const amt = Number(row.so_tien);
  return allCkRows.find(
    (r) =>
      r.id !== row.id
      && Number(r.so_tien) === amt
      && dateKey(r.ngay_giao_dich) === dk
      && String(r.tai_khoan_tien_id) !== String(row.tai_khoan_tien_id),
  );
}

function inferCkChieuFromPair(row, paired) {
  if (String(paired.tai_khoan_nhan_id) === String(row.tai_khoan_tien_id) && !isSelfNhan(paired)) {
    return 'thu';
  }
  if (String(row.tai_khoan_nhan_id) === String(paired.tai_khoan_tien_id) && !isSelfNhan(row)) {
    return 'chi';
  }
  return null;
}

function inferCkNhanId(row, paired, chieu, tkById) {
  if (chieu === 'chi') return paired.tai_khoan_tien_id;
  if (chieu === 'thu') return paired.tai_khoan_tien_id;
  return row.tai_khoan_nhan_id;
}

function inferCkChieu(row, tkById, allCkRows) {
  const paired = findCkPair(row, allCkRows);
  if (paired) {
    const fromPair = inferCkChieuFromPair(row, paired);
    if (fromPair) return { chieu: fromPair, nhanId: inferCkNhanId(row, paired, fromPair, tkById) };

    const currentTk = tkById.get(row.tai_khoan_tien_id);
    const pairedTk = tkById.get(paired.tai_khoan_tien_id);
    const moTa = String(row.mo_ta_giao_dich || '').toLowerCase();
    if (moTa.includes('vao cong ty') || moTa.includes('nop tien')) {
      if (currentTk?.pham_vi === 'cong_ty' && pairedTk?.pham_vi !== 'cong_ty') {
        return { chieu: 'thu', nhanId: paired.tai_khoan_tien_id };
      }
      if (currentTk?.pham_vi !== 'cong_ty' && pairedTk?.pham_vi === 'cong_ty') {
        return { chieu: 'chi', nhanId: paired.tai_khoan_tien_id };
      }
    }
  }

  if (row.tai_khoan_nhan_id && row.nguon_du_lieu !== 'import_excel' && !isSelfNhan(row)) {
    return { chieu: 'chi', nhanId: row.tai_khoan_nhan_id };
  }

  return { chieu: 'chi', nhanId: isSelfNhan(row) ? null : row.tai_khoan_nhan_id };
}

async function backfillCkChieuTien(onlyNull = true) {
  const rows = await query(
    `SELECT id, tai_khoan_tien_id, tai_khoan_nhan_id, so_tien, ngay_giao_dich, mo_ta_giao_dich, nguon_du_lieu
     FROM dong_tien_moi
     WHERE loai_giao_dich = 'chuyen_khoan_noi_bo'${onlyNull ? ' AND chieu_tien IS NULL' : ''}`
  );
  if (!rows.length) return;

  const tks = await query(`SELECT id, ten_tai_khoan, pham_vi FROM tai_khoan_tien`);
  const tkById = new Map(tks.map((t) => [t.id, t]));
  let updated = 0;

  for (const row of rows) {
    const { chieu, nhanId } = inferCkChieu(row, tkById, rows);
    await query(
      `UPDATE dong_tien_moi SET chieu_tien = ?, tai_khoan_nhan_id = ? WHERE id = ?`,
      [chieu, nhanId || null, row.id],
    );
    updated++;
  }

  if (updated > 0) {
    console.log(`Schema: backfilled chieu_tien for ${updated} CK rows`);
  }
}

async function repairPhieuGiaoHangHdctLinks() {
  const phieus = await query(
    `SELECT DISTINCT pgh.id, pgh.hop_dong_id
     FROM phieu_giao_hang pgh
     JOIN phieu_giao_hang_chi_tiet pghct ON pghct.phieu_giao_hang_id = pgh.id
     LEFT JOIN hop_dong_chi_tiet hdct ON hdct.id = pghct.hop_dong_chi_tiet_id
     WHERE pgh.hop_dong_id IS NOT NULL
       AND pghct.hop_dong_chi_tiet_id IS NOT NULL
       AND hdct.id IS NULL`
  );
  if (!phieus.length) return;

  let fixedLines = 0;
  for (const pgh of phieus) {
    const lines = await query(
      `SELECT id, hop_dong_chi_tiet_id FROM phieu_giao_hang_chi_tiet
       WHERE phieu_giao_hang_id = ? ORDER BY id`,
      [pgh.id],
    );
    const hdLines = await query(
      `SELECT id, gia_hop_dong FROM hop_dong_chi_tiet
       WHERE hop_dong_id = ? ORDER BY id`,
      [pgh.hop_dong_id],
    );
    let total = 0;
    for (let i = 0; i < lines.length && i < hdLines.length; i++) {
      const newId = hdLines[i].id;
      if (String(lines[i].hop_dong_chi_tiet_id) !== String(newId)) {
        await query(
          `UPDATE phieu_giao_hang_chi_tiet SET hop_dong_chi_tiet_id = ? WHERE id = ?`,
          [newId, lines[i].id],
        );
        fixedLines++;
      }
      const line = await queryOne(
        `SELECT so_luong_giao FROM phieu_giao_hang_chi_tiet WHERE id = ?`,
        [lines[i].id],
      );
      total += (Number(line?.so_luong_giao) || 0) * (Number(hdLines[i].gia_hop_dong) || 0);
    }
    await query(`UPDATE phieu_giao_hang SET gia_tri_ghi_no = ? WHERE id = ?`, [total, pgh.id]);
  }

  if (fixedLines > 0) {
    console.log(`Schema: repaired ${fixedLines} phieu_giao_hang_chi_tiet hop_dong links`);
  }
}

/** Thêm cột/schema mới cho DB hiện có (idempotent). */
export async function ensureSchema() {
  const cols = await query(
    `SHOW COLUMNS FROM dong_tien_moi LIKE 'ma_giao_dich_ngan_hang'`
  );
  if (cols.length === 0) {
    await query(
      `ALTER TABLE dong_tien_moi
       ADD COLUMN ma_giao_dich_ngan_hang VARCHAR(100) NULL
       COMMENT 'Mã giao dịch từ sao kê ngân hàng'
       AFTER ma_tham_chieu`
    );
    const indexes = await query(
      `SHOW INDEX FROM dong_tien_moi WHERE Key_name = 'idx_dt_ma_ngan_hang'`
    );
    if (indexes.length === 0) {
      await query(
        `CREATE INDEX idx_dt_ma_ngan_hang
         ON dong_tien_moi (tai_khoan_tien_id, ma_giao_dich_ngan_hang)`
      );
    }
    console.log('Schema: added dong_tien_moi.ma_giao_dich_ngan_hang');
  }

  const ckCt = await query(
    `SELECT id, pham_vi FROM hang_muc_thu_chi WHERE ma_hang_muc = 'CK.CTCN' LIMIT 1`
  );
  if (ckCt[0] && !String(ckCt[0].pham_vi || '').trim()) {
    await query(`UPDATE hang_muc_thu_chi SET pham_vi = 'khac' WHERE id = ?`, [ckCt[0].id]);
    console.log('Schema: fixed hang_muc_thu_chi.CK.CTCN pham_vi -> khac');
  }

  await query(
    `CREATE TABLE IF NOT EXISTS app_schema_patches (
      patch_key VARCHAR(100) PRIMARY KEY,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`
  );

  const chieuCol = await query(`SHOW COLUMNS FROM dong_tien_moi LIKE 'chieu_tien'`);
  if (chieuCol.length === 0) {
    await query(
      `ALTER TABLE dong_tien_moi
       ADD COLUMN chieu_tien ENUM('thu','chi') NULL
       COMMENT 'Chiều tiền đối với tai_khoan_tien khi loại GD là CK nội bộ'
       AFTER loai_giao_dich`
    );
    console.log('Schema: added dong_tien_moi.chieu_tien');
  }

  const ckChieuPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'dong_tien_ck_chieu_v1'`
  );
  if (!ckChieuPatch) {
    await backfillCkChieuTien(true);
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('dong_tien_ck_chieu_v1')`);
  }

  const ckChieuPatchV2 = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'dong_tien_ck_chieu_v2'`
  );
  if (!ckChieuPatchV2) {
    await backfillCkChieuTien(false);
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('dong_tien_ck_chieu_v2')`);
  }

  const pghHdctPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'pgh_hdct_link_v1'`
  );
  if (!pghHdctPatch) {
    await repairPhieuGiaoHangHdctLinks();
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('pgh_hdct_link_v1')`);
  }

  const cauHinhPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'cau_hinh_v1'`,
  );
  if (!cauHinhPatch) {
    await query(
      `CREATE TABLE IF NOT EXISTS cau_hinh (
        \`key\` VARCHAR(191) PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('cau_hinh_v1')`);
    console.log('Schema: created cau_hinh table');
  }

  const adminRolePatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'admin_role_col_v1'`,
  );
  if (!adminRolePatch) {
    const adminTable = await queryOne(
      `SELECT TABLE_NAME AS name FROM information_schema.tables
       WHERE table_schema = DATABASE() AND TABLE_NAME = 'Admin'`,
    );
    if (adminTable) {
      const roleCol = await queryOne(
        `SELECT COLUMN_NAME AS name FROM information_schema.columns
         WHERE table_schema = DATABASE() AND table_name = 'Admin' AND COLUMN_NAME = 'role'`,
      );
      if (!roleCol) {
        await query(
          `ALTER TABLE Admin ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'admin' AFTER name`,
        );
        console.log('Schema: added Admin.role column');
      }
    }
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('admin_role_col_v1')`);
  }

  const gdrivePatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'google_drive_tokens_v1'`
  );
  if (!gdrivePatch) {
    await query(
      `CREATE TABLE IF NOT EXISTS google_drive_tokens (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT NOT NULL,
        access_token TEXT NOT NULL,
        refresh_token TEXT NOT NULL DEFAULT '',
        token_expiry DATETIME NULL,
        google_email VARCHAR(255) DEFAULT '',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uk_gdrive_user (user_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`
    );
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('google_drive_tokens_v1')`);
    console.log('Schema: created google_drive_tokens table');
  }

  const tzPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'dong_tien_ngay_vn_wallclock_v1'`
  );
  if (!tzPatch) {
    const countRow = await queryOne('SELECT COUNT(*) AS n FROM dong_tien_moi');
    const n = Number(countRow?.n || 0);
    if (n > 0) {
      await query(
        `UPDATE dong_tien_moi SET ngay_giao_dich = DATE_ADD(ngay_giao_dich, INTERVAL 7 HOUR)`
      );
      console.log(`Schema: fixed ${n} dong_tien_moi ngay_giao_dich (+7h, bỏ lưu UTC)`);
    }
    await query(
      `INSERT INTO app_schema_patches (patch_key) VALUES ('dong_tien_ngay_vn_wallclock_v1')`
    );
  }

  const hopDongTamUngPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'hop_dong_tam_ung_v1'`,
  );
  if (!hopDongTamUngPatch) {
    const tyLeCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'hop_dong' AND COLUMN_NAME = 'ty_le_tam_ung'`,
    );
    if (!tyLeCol) {
      await query(
        `ALTER TABLE hop_dong
         ADD COLUMN ty_le_tam_ung DECIMAL(8,2) NOT NULL DEFAULT 30
         COMMENT 'Tỷ lệ tạm ứng (%) trên tổng giá trị HĐ gồm thuế'
         AFTER che_do_van_chuyen`,
      );
      console.log('Schema: added hop_dong.ty_le_tam_ung');
    }
    const giaTriCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'hop_dong' AND COLUMN_NAME = 'gia_tri_tam_ung'`,
    );
    if (!giaTriCol) {
      await query(
        `ALTER TABLE hop_dong
         ADD COLUMN gia_tri_tam_ung DECIMAL(18,2) NOT NULL DEFAULT 0
         COMMENT 'Giá trị tạm ứng (VND)'
         AFTER ty_le_tam_ung`,
      );
      console.log('Schema: added hop_dong.gia_tri_tam_ung');
    }
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('hop_dong_tam_ung_v1')`);
  }

  const hopDongGiaoHangPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'hop_dong_giao_hang_v1'`,
  );
  if (!hopDongGiaoHangPatch) {
    const diaDiemCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'hop_dong' AND COLUMN_NAME = 'dia_diem_giao_hang'`,
    );
    if (!diaDiemCol) {
      await query(
        `ALTER TABLE hop_dong
         ADD COLUMN dia_diem_giao_hang VARCHAR(500) NULL
         COMMENT 'Địa điểm giao hàng (in trên mẫu HĐ)'
         AFTER mo_ta_noi_dung`,
      );
      console.log('Schema: added hop_dong.dia_diem_giao_hang');
    }
    const tienDoCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'hop_dong' AND COLUMN_NAME = 'tien_do_san_xuat'`,
    );
    if (!tienDoCol) {
      await query(
        `ALTER TABLE hop_dong
         ADD COLUMN tien_do_san_xuat TEXT NULL
         COMMENT 'Tiến độ sản xuất / giao hàng (in trên mẫu HĐ)'
         AFTER dia_diem_giao_hang`,
      );
      console.log('Schema: added hop_dong.tien_do_san_xuat');
    }
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('hop_dong_giao_hang_v1')`);
  }

  const phuLucPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'phu_luc_hop_dong_v1'`,
  );
  if (!phuLucPatch) {
    await query(
      `CREATE TABLE IF NOT EXISTS phu_luc_hop_dong (
        id INT AUTO_INCREMENT PRIMARY KEY,
        hop_dong_id INT NOT NULL,
        so_phu_luc VARCHAR(20) NOT NULL,
        ngay_ky DATE NULL,
        tieu_de VARCHAR(255) NOT NULL DEFAULT '',
        ly_do TEXT,
        ghi_chu TEXT,
        gia_tri_hd_truoc DECIMAL(18,2) NOT NULL DEFAULT 0,
        gia_tri_phu_luc DECIMAL(18,2) NOT NULL DEFAULT 0,
        gia_tri_hd_sau DECIMAL(18,2) NOT NULL DEFAULT 0,
        phi_van_chuyen DECIMAL(18,2) NOT NULL DEFAULT 0,
        nguoi_tao VARCHAR(255) DEFAULT '',
        tao_luc DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_plhd_hop_dong (hop_dong_id),
        UNIQUE KEY uk_plhd_so (hop_dong_id, so_phu_luc)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );
    await query(
      `CREATE TABLE IF NOT EXISTS phu_luc_hop_dong_chi_tiet (
        id INT AUTO_INCREMENT PRIMARY KEY,
        phu_luc_id INT NOT NULL,
        hop_dong_chi_tiet_id INT NULL,
        loai VARCHAR(20) NOT NULL DEFAULT 'tang',
        ten_san_pham VARCHAR(500) NOT NULL DEFAULT '',
        don_vi VARCHAR(50) DEFAULT '',
        so_luong_cu DECIMAL(18,4) NOT NULL DEFAULT 0,
        so_luong_thay_doi DECIMAL(18,4) NOT NULL DEFAULT 0,
        so_luong_moi DECIMAL(18,4) NOT NULL DEFAULT 0,
        don_gia_von DECIMAL(18,2) NOT NULL DEFAULT 0,
        gia_ban_thuc_te DECIMAL(18,2) NOT NULL DEFAULT 0,
        thue_suat DECIMAL(8,2) NOT NULL DEFAULT 10,
        chenh_lech_phan_tram DECIMAL(8,2) NOT NULL DEFAULT 0,
        gia_hop_dong DECIMAL(18,2) NOT NULL DEFAULT 0,
        INDEX idx_plhdct_pl (phu_luc_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('phu_luc_hop_dong_v1')`);
    console.log('Schema: created phu_luc_hop_dong tables');
  }

  const hdDrivePatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'hop_dong_drive_folder_v1'`,
  );
  if (!hdDrivePatch) {
    const tenCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'hop_dong' AND COLUMN_NAME = 'ten_folder_du_an'`,
    );
    if (!tenCol) {
      await query(
        `ALTER TABLE hop_dong
         ADD COLUMN ten_folder_du_an VARCHAR(255) NOT NULL DEFAULT ''
         AFTER file_hop_dong_id`,
      );
      console.log('Schema: added hop_dong.ten_folder_du_an');
    }
    const idCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'hop_dong' AND COLUMN_NAME = 'id_folder_du_an'`,
    );
    if (!idCol) {
      await query(
        `ALTER TABLE hop_dong
         ADD COLUMN id_folder_du_an VARCHAR(128) NOT NULL DEFAULT ''
         AFTER ten_folder_du_an`,
      );
      console.log('Schema: added hop_dong.id_folder_du_an');
    }
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('hop_dong_drive_folder_v1')`);
  }

  const bgSttPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'bao_gia_stt_v1'`,
  );
  if (!bgSttPatch) {
    const sttCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'bao_gia' AND COLUMN_NAME = 'stt'`,
    );
    if (!sttCol) {
      await query(
        `ALTER TABLE bao_gia
         ADD COLUMN stt INT NOT NULL DEFAULT 0 AFTER id`,
      );
      console.log('Schema: added bao_gia.stt');
    }
    const { backfillBaoGiaStt } = await import('./baoGiaStt.js');
    const n = await backfillBaoGiaStt();
    console.log('Schema: backfilled bao_gia.stt for', n, 'rows');
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('bao_gia_stt_v1')`);
  }

  const trangThaiCol = await queryOne("SHOW COLUMNS FROM hop_dong LIKE 'trang_thai'");
  const trangThaiType = String(trangThaiCol?.Type || '');
  if (trangThaiType.startsWith('enum(') && !trangThaiType.includes('Hoan thanh')) {
    await query(
      `ALTER TABLE hop_dong
       MODIFY COLUMN trang_thai ENUM('Hieu luc','Hoan thanh','Thanh ly','Huy') NULL DEFAULT 'Hieu luc'`,
    );
    console.log('Schema: added hop_dong.trang_thai Hoan thanh');
  }

  const giuTrangThaiCol = await queryOne(
    `SELECT COLUMN_NAME AS name FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = 'hop_dong' AND COLUMN_NAME = 'giu_trang_thai'`,
  );
  if (!giuTrangThaiCol) {
    await query(
      `ALTER TABLE hop_dong
       ADD COLUMN giu_trang_thai TINYINT NOT NULL DEFAULT 0 AFTER trang_thai`,
    );
    console.log('Schema: added hop_dong.giu_trang_thai');
  }

  const nccChiTietCol = await queryOne(
    `SELECT COLUMN_NAME AS name FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = 'hop_dong_chi_tiet' AND COLUMN_NAME = 'nha_cung_cap_id'`,
  );
  if (!nccChiTietCol) {
    await query(
      `ALTER TABLE hop_dong_chi_tiet
       ADD COLUMN nha_cung_cap_id INT NULL DEFAULT NULL AFTER ten_san_pham`,
    );
    console.log('Schema: added hop_dong_chi_tiet.nha_cung_cap_id');
  }

  const hdBaoGiaPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'hop_dong_bao_gia_id_v1'`,
  );
  if (!hdBaoGiaPatch) {
    const baoGiaCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE() AND table_name = 'hop_dong' AND COLUMN_NAME = 'bao_gia_id'`,
    );
    if (!baoGiaCol) {
      await query(
        `ALTER TABLE hop_dong
         ADD COLUMN bao_gia_id INT NULL DEFAULT NULL
         COMMENT 'Báo giá nguồn khi HĐ được chuyển từ báo giá'
         AFTER khach_hang_id`,
      );
      console.log('Schema: added hop_dong.bao_gia_id');
    }
    const backfill = await query(
      `UPDATE hop_dong hd
       INNER JOIN bao_gia bg ON bg.hop_dong_id = hd.id
       SET hd.bao_gia_id = bg.id
       WHERE hd.bao_gia_id IS NULL`,
    );
    const n = Number(backfill?.affectedRows ?? backfill?.[0]?.affectedRows ?? 0);
    if (n > 0) console.log('Schema: backfilled hop_dong.bao_gia_id for', n, 'rows');
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('hop_dong_bao_gia_id_v1')`);
  }

  const thuSplitPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'hang_muc_thu_cong_ty_ca_nhan_v1'`,
  );
  if (!thuSplitPatch) {
    const thuRoot = await queryOne(
      `SELECT id FROM hang_muc_thu_chi WHERE ma_hang_muc IN ('THU', 'THU.CT') AND parent_id IS NULL LIMIT 1`,
    );
    if (thuRoot?.id) {
      await query(
        `UPDATE hang_muc_thu_chi
         SET ten_hang_muc = 'Thu công ty', ma_hang_muc = 'THU.CT', pham_vi = 'cong_ty', loai_giao_dich = 'thu', cap_do = 1
         WHERE id = ?`,
        [thuRoot.id],
      );

      let thuCaNhan = await queryOne(
        `SELECT id FROM hang_muc_thu_chi WHERE ma_hang_muc = 'THU.CN' AND parent_id IS NULL LIMIT 1`,
      );
      if (!thuCaNhan?.id) {
        const ins = await query(
          `INSERT INTO hang_muc_thu_chi
            (ma_hang_muc, ten_hang_muc, loai_giao_dich, pham_vi, parent_id, cap_do, thu_tu, trang_thai)
           VALUES ('THU.CN', 'Thu cá nhân', 'thu', 'ca_nhan', NULL, 1, 51, 'hoat_dong')`,
        );
        const newId = Number(ins?.insertId ?? ins?.[0]?.insertId);
        thuCaNhan = { id: newId };
      }

      if (thuCaNhan?.id) {
        await query(
          `UPDATE hang_muc_thu_chi
           SET parent_id = ?, pham_vi = 'ca_nhan', loai_giao_dich = 'thu', ma_hang_muc = 'THU.CN.NHAU', cap_do = 2
           WHERE ma_hang_muc IN ('THU.NHAU', 'THU.CN.NHAU')
              OR (ten_hang_muc IN ('Giải trí / Nhậu', 'Giải trí / nhậu') AND parent_id = ?)`,
          [thuCaNhan.id, thuRoot.id],
        );
        await query(
          `UPDATE hang_muc_thu_chi
           SET parent_id = ?, pham_vi = 'ca_nhan', loai_giao_dich = 'thu', ma_hang_muc = 'THU.CN.CTX', cap_do = 2
           WHERE ma_hang_muc IN ('THU.CTX', 'THU.CN.CTX')
              OR (ten_hang_muc = 'Cho thuê xe' AND loai_giao_dich = 'thu' AND parent_id = ?)`,
          [thuCaNhan.id, thuRoot.id],
        );

        const thuKhacCn = await queryOne(
          `SELECT id FROM hang_muc_thu_chi WHERE ma_hang_muc = 'THU.CN.KHAC' LIMIT 1`,
        );
        if (!thuKhacCn?.id) {
          await query(
            `INSERT INTO hang_muc_thu_chi
              (ma_hang_muc, ten_hang_muc, loai_giao_dich, pham_vi, parent_id, cap_do, thu_tu, trang_thai)
             VALUES ('THU.CN.KHAC', 'Thu khác', 'thu', 'ca_nhan', ?, 2, 99, 'hoat_dong')`,
            [thuCaNhan.id],
          );
        }
      }

      await query(
        `UPDATE hang_muc_thu_chi
         SET pham_vi = 'cong_ty', loai_giao_dich = 'thu', cap_do = 2
         WHERE parent_id = ?`,
        [thuRoot.id],
      );
      await query(
        `UPDATE hang_muc_thu_chi
         SET pham_vi = 'cong_ty', ma_hang_muc = IF(ma_hang_muc = 'THU.KHAC', 'THU.CT.KHAC', ma_hang_muc)
         WHERE ma_hang_muc IN ('THU.KHAC', 'THU.CT.KHAC') OR (ten_hang_muc = 'Thu khác' AND parent_id = ?)`,
        [thuRoot.id],
      );

      console.log('Schema: split hang_muc Thu -> Thu công ty / Thu cá nhân');
    }
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('hang_muc_thu_cong_ty_ca_nhan_v1')`);
  }

  const tonKhoPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'ton_kho_phieu_nhap_bom_v1'`,
  );
  if (!tonKhoPatch) {
    await query(
      `CREATE TABLE IF NOT EXISTS vat_tu (
        id INT AUTO_INCREMENT PRIMARY KEY,
        ma_vat_tu VARCHAR(64) NOT NULL,
        ten_vat_tu VARCHAR(255) NOT NULL,
        don_vi_tinh VARCHAR(64) NOT NULL DEFAULT '',
        ton_kho DECIMAL(18,4) NOT NULL DEFAULT 0,
        UNIQUE KEY uq_vat_tu_ma (ma_vat_tu)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );

    await query(
      `CREATE TABLE IF NOT EXISTS hoa_don_nhap (
        id INT AUTO_INCREMENT PRIMARY KEY,
        so_hoa_don VARCHAR(64) NOT NULL,
        ngay_nhap DATE NOT NULL,
        nha_cung_cap_id INT NOT NULL,
        hop_dong_mua_id INT NULL,
        tong_tien DECIMAL(18,2) NOT NULL DEFAULT 0,
        ghi_chu TEXT NULL,
        KEY idx_hdn_ncc (nha_cung_cap_id),
        KEY idx_hdn_hdm (hop_dong_mua_id),
        KEY idx_hdn_ngay (ngay_nhap)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );

    await query(
      `CREATE TABLE IF NOT EXISTS hoa_don_nhap_chi_tiet (
        id INT AUTO_INCREMENT PRIMARY KEY,
        hoa_don_nhap_id INT NOT NULL,
        vat_tu_id INT NOT NULL,
        so_luong DECIMAL(18,4) NOT NULL DEFAULT 0,
        don_gia DECIMAL(18,2) NOT NULL DEFAULT 0,
        thanh_tien DECIMAL(18,2) NOT NULL DEFAULT 0,
        KEY idx_hdnct_hdn (hoa_don_nhap_id),
        KEY idx_hdnct_vt (vat_tu_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );

    await query(
      `CREATE TABLE IF NOT EXISTS phieu_nhap_hang (
        id INT AUTO_INCREMENT PRIMARY KEY,
        so_phieu VARCHAR(64) NOT NULL,
        ngay_nhap DATE NOT NULL,
        nha_cung_cap_id INT NOT NULL,
        hop_dong_mua_id INT NULL,
        hoa_don_nhap_id INT NULL,
        ghi_chu TEXT NULL,
        KEY idx_pnh_ncc (nha_cung_cap_id),
        KEY idx_pnh_hdm (hop_dong_mua_id),
        KEY idx_pnh_hdn (hoa_don_nhap_id),
        KEY idx_pnh_ngay (ngay_nhap)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );

    await query(
      `CREATE TABLE IF NOT EXISTS phieu_nhap_hang_chi_tiet (
        id INT AUTO_INCREMENT PRIMARY KEY,
        phieu_nhap_hang_id INT NOT NULL,
        vat_tu_id INT NOT NULL,
        hop_dong_mua_chi_tiet_id INT NULL,
        so_luong DECIMAL(18,4) NOT NULL DEFAULT 0,
        don_gia DECIMAL(18,2) NULL,
        ghi_chu VARCHAR(500) NULL,
        KEY idx_pnhct_pnh (phieu_nhap_hang_id),
        KEY idx_pnhct_vt (vat_tu_id),
        KEY idx_pnhct_hdmct (hop_dong_mua_chi_tiet_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );

    await query(
      `CREATE TABLE IF NOT EXISTS ton_kho_phat_sinh (
        id INT AUTO_INCREMENT PRIMARY KEY,
        vat_tu_id INT NOT NULL,
        loai ENUM('nhap','xuat') NOT NULL,
        so_luong DECIMAL(18,4) NOT NULL DEFAULT 0,
        ref_type VARCHAR(64) NOT NULL,
        ref_id INT NOT NULL,
        ref_chi_tiet_id INT NULL,
        ghi_chu VARCHAR(500) NULL,
        tao_luc DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_tkps_vt (vat_tu_id),
        KEY idx_tkps_ref (ref_type, ref_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );

    await query(
      `CREATE TABLE IF NOT EXISTS hop_dong_chi_tiet_thanh_phan (
        id INT AUTO_INCREMENT PRIMARY KEY,
        hop_dong_chi_tiet_id INT NOT NULL,
        vat_tu_id INT NOT NULL,
        so_luong_dinh_muc DECIMAL(18,4) NOT NULL DEFAULT 0,
        ghi_chu VARCHAR(500) NULL,
        KEY idx_hdcttp_hdct (hop_dong_chi_tiet_id),
        KEY idx_hdcttp_vt (vat_tu_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
    );

    const hdmctVatTu = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'hop_dong_mua_chi_tiet'
         AND COLUMN_NAME = 'vat_tu_id'`,
    );
    if (!hdmctVatTu) {
      await query(
        `ALTER TABLE hop_dong_mua_chi_tiet
         ADD COLUMN vat_tu_id INT NULL AFTER ten_san_pham`,
      );
      console.log('Schema: added hop_dong_mua_chi_tiet.vat_tu_id');
    }

    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('ton_kho_phieu_nhap_bom_v1')`);
    console.log('Schema: ton_kho / phieu_nhap / BOM tables ready');
  }

  const hdmTenHdPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'hdm_ten_tren_hoa_don_v1'`,
  );
  if (!hdmTenHdPatch) {
    const col = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'hop_dong_mua_chi_tiet'
         AND COLUMN_NAME = 'ten_tren_hoa_don'`,
    );
    if (!col) {
      await query(
        `ALTER TABLE hop_dong_mua_chi_tiet
         ADD COLUMN ten_tren_hoa_don VARCHAR(500) NULL AFTER ten_san_pham`,
      );
      console.log('Schema: added hop_dong_mua_chi_tiet.ten_tren_hoa_don');
    }
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('hdm_ten_tren_hoa_don_v1')`);
  }

  const hdnKeThuaPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'hdn_ke_thua_hdm_v1'`,
  );
  if (!hdnKeThuaPatch) {
    const hdmctCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'hoa_don_nhap_chi_tiet'
         AND COLUMN_NAME = 'hop_dong_mua_chi_tiet_id'`,
    );
    if (!hdmctCol) {
      await query(
        `ALTER TABLE hoa_don_nhap_chi_tiet
         ADD COLUMN hop_dong_mua_chi_tiet_id INT NULL AFTER vat_tu_id`,
      );
      console.log('Schema: added hoa_don_nhap_chi_tiet.hop_dong_mua_chi_tiet_id');
    }
    const tenHdnCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'hoa_don_nhap_chi_tiet'
         AND COLUMN_NAME = 'ten_tren_hoa_don'`,
    );
    if (!tenHdnCol) {
      await query(
        `ALTER TABLE hoa_don_nhap_chi_tiet
         ADD COLUMN ten_tren_hoa_don VARCHAR(500) NULL AFTER hop_dong_mua_chi_tiet_id`,
      );
      console.log('Schema: added hoa_don_nhap_chi_tiet.ten_tren_hoa_don');
    }
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('hdn_ke_thua_hdm_v1')`);
  }

  const hdnDonViThuePatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'hdn_don_vi_thue_v1'`,
  );
  if (!hdnDonViThuePatch) {
    const donViCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'hoa_don_nhap_chi_tiet'
         AND COLUMN_NAME = 'don_vi'`,
    );
    if (!donViCol) {
      await query(
        `ALTER TABLE hoa_don_nhap_chi_tiet
         ADD COLUMN don_vi VARCHAR(64) NULL AFTER ten_tren_hoa_don`,
      );
      console.log('Schema: added hoa_don_nhap_chi_tiet.don_vi');
    }
    const thueCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'hoa_don_nhap_chi_tiet'
         AND COLUMN_NAME = 'thue_suat'`,
    );
    if (!thueCol) {
      await query(
        `ALTER TABLE hoa_don_nhap_chi_tiet
         ADD COLUMN thue_suat DECIMAL(5,2) NOT NULL DEFAULT 10 AFTER don_gia`,
      );
      console.log('Schema: added hoa_don_nhap_chi_tiet.thue_suat');
    }
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('hdn_don_vi_thue_v1')`);
  }

  /** Vật tư: 3 tên — theo HĐ mua / hóa đơn mua / hóa đơn bán */
  const vatTu3TenPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'vat_tu_3_ten_v1'`,
  );
  if (!vatTu3TenPatch) {
    const cols = [
      ['ten_theo_hop_dong_mua', 'ten_vat_tu'],
      ['ten_theo_hoa_don_mua', 'ten_theo_hop_dong_mua'],
      ['ten_theo_hoa_don_ban', 'ten_theo_hoa_don_mua'],
    ];
    for (const [col, after] of cols) {
      const exists = await queryOne(
        `SELECT COLUMN_NAME AS name FROM information_schema.columns
         WHERE table_schema = DATABASE()
           AND table_name = 'vat_tu'
           AND COLUMN_NAME = ?`,
        [col],
      );
      if (!exists) {
        await query(
          `ALTER TABLE vat_tu
           ADD COLUMN ${col} VARCHAR(500) NULL AFTER ${after}`,
        );
        console.log(`Schema: added vat_tu.${col}`);
      }
    }
    // Seed: tên HĐ mua mặc định = tên vật tư cũ
    await query(
      `UPDATE vat_tu
       SET ten_theo_hop_dong_mua = ten_vat_tu
       WHERE ten_theo_hop_dong_mua IS NULL OR TRIM(ten_theo_hop_dong_mua) = ''`,
    );
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('vat_tu_3_ten_v1')`);
  }

  /** Báo giá chi tiết: gắn vat_tu_id để hiển thị mã vật tư */
  const bgctVatTuPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'bao_gia_chi_tiet_vat_tu_id_v1'`,
  );
  if (!bgctVatTuPatch) {
    const bgctVtCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'bao_gia_chi_tiet'
         AND COLUMN_NAME = 'vat_tu_id'`,
    );
    if (!bgctVtCol) {
      await query(
        `ALTER TABLE bao_gia_chi_tiet
         ADD COLUMN vat_tu_id INT NULL DEFAULT NULL AFTER ten_san_pham`,
      );
      console.log('Schema: added bao_gia_chi_tiet.vat_tu_id');
    }
    await query(
      `INSERT INTO app_schema_patches (patch_key) VALUES ('bao_gia_chi_tiet_vat_tu_id_v1')`,
    );
  }

  /** HĐ bán chi tiết: tên trên HĐ + tên vật tư (CSDL) */
  const hdctVatTuPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'hop_dong_chi_tiet_vat_tu_ten_v1'`,
  );
  if (!hdctVatTuPatch) {
    const vtIdCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'hop_dong_chi_tiet'
         AND COLUMN_NAME = 'vat_tu_id'`,
    );
    if (!vtIdCol) {
      await query(
        `ALTER TABLE hop_dong_chi_tiet
         ADD COLUMN vat_tu_id INT NULL DEFAULT NULL AFTER ten_san_pham`,
      );
      console.log('Schema: added hop_dong_chi_tiet.vat_tu_id');
    }
    const tenVtCol = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'hop_dong_chi_tiet'
         AND COLUMN_NAME = 'ten_theo_vat_tu'`,
    );
    if (!tenVtCol) {
      await query(
        `ALTER TABLE hop_dong_chi_tiet
         ADD COLUMN ten_theo_vat_tu VARCHAR(500) NULL DEFAULT NULL AFTER vat_tu_id`,
      );
      console.log('Schema: added hop_dong_chi_tiet.ten_theo_vat_tu');
    }
    await query(
      `INSERT INTO app_schema_patches (patch_key) VALUES ('hop_dong_chi_tiet_vat_tu_ten_v1')`,
    );
  }

  const hdmTenDuAnPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'hdm_ten_du_an_v1'`,
  );
  if (!hdmTenDuAnPatch) {
    const col = await queryOne(
      `SELECT COLUMN_NAME AS name FROM information_schema.columns
       WHERE table_schema = DATABASE()
         AND table_name = 'hop_dong_mua'
         AND COLUMN_NAME = 'ten_du_an'`,
    );
    if (!col) {
      await query(
        `ALTER TABLE hop_dong_mua
         ADD COLUMN ten_du_an VARCHAR(500) NULL DEFAULT NULL AFTER so_hop_dong`,
      );
      console.log('Schema: added hop_dong_mua.ten_du_an');
    }
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('hdm_ten_du_an_v1')`);
  }

  // Dòng tiền: đơn vị sản xuất (text tự do, không FK nha_cung_cap)
  {
    const patchKey = 'dtm_don_vi_san_xuat_v1';
    const patched = await queryOne(
      `SELECT patch_key FROM app_schema_patches WHERE patch_key = ?`,
      [patchKey],
    );
    if (!patched) {
      const cols = await query(`SHOW COLUMNS FROM dong_tien_moi LIKE 'don_vi_san_xuat'`);
      if (cols.length === 0) {
        await query(
          `ALTER TABLE dong_tien_moi
           ADD COLUMN don_vi_san_xuat VARCHAR(255) NULL DEFAULT NULL
           COMMENT 'Đơn vị sản xuất (text tự do, không liên kết NCC)'
           AFTER nha_cung_cap_id`,
        );
        console.log('Schema: added dong_tien_moi.don_vi_san_xuat');
      }
      await query(
        `UPDATE dong_tien_moi dt
         INNER JOIN nha_cung_cap ncc ON ncc.id = dt.nha_cung_cap_id
         SET dt.don_vi_san_xuat = ncc.ten_nha_cung_cap
         WHERE (dt.don_vi_san_xuat IS NULL OR TRIM(dt.don_vi_san_xuat) = '')
           AND dt.nha_cung_cap_id IS NOT NULL`,
      );
      await query(
        `UPDATE dong_tien_moi
         SET nha_cung_cap_id = NULL
         WHERE don_vi_san_xuat IS NOT NULL AND TRIM(don_vi_san_xuat) <> ''`,
      );
      await query(`INSERT INTO app_schema_patches (patch_key) VALUES (?)`, [patchKey]);
      console.log('Schema: migrated dong_tien_moi NCC → don_vi_san_xuat');
    }
  }

  // Dòng tiền: gán lại nha_cung_cap_id từ tên don_vi_san_xuat (khớp exact với NCC)
  {
    const patchKey = 'dtm_dvsx_backfill_ncc_id_v1';
    const patched = await queryOne(
      `SELECT patch_key FROM app_schema_patches WHERE patch_key = ?`,
      [patchKey],
    );
    if (!patched) {
      const result = await query(
        `UPDATE dong_tien_moi dt
         INNER JOIN nha_cung_cap ncc
           ON LOWER(TRIM(ncc.ten_nha_cung_cap)) = LOWER(TRIM(dt.don_vi_san_xuat))
         SET dt.nha_cung_cap_id = ncc.id
         WHERE dt.don_vi_san_xuat IS NOT NULL
           AND TRIM(dt.don_vi_san_xuat) <> ''
           AND dt.nha_cung_cap_id IS NULL`,
      );
      await query(`INSERT INTO app_schema_patches (patch_key) VALUES (?)`, [patchKey]);
      console.log(
        'Schema: backfilled dong_tien_moi.nha_cung_cap_id from don_vi_san_xuat',
        `(${result?.affectedRows ?? 0} rows)`,
      );
    }
  }

  // Dòng tiền: bỏ cột ngày hạch toán (không dùng ngoài lưu/trùng Excel)
  {
    const patchKey = 'dtm_drop_ngay_hach_toan_v1';
    const patched = await queryOne(
      `SELECT patch_key FROM app_schema_patches WHERE patch_key = ?`,
      [patchKey],
    );
    if (!patched) {
      const cols = await query(`SHOW COLUMNS FROM dong_tien_moi LIKE 'ngay_hach_toan'`);
      if (cols.length > 0) {
        await query(`ALTER TABLE dong_tien_moi DROP COLUMN ngay_hach_toan`);
        console.log('Schema: dropped dong_tien_moi.ngay_hach_toan');
      }
      await query(`INSERT INTO app_schema_patches (patch_key) VALUES (?)`, [patchKey]);
    }
  }

  // Khách hàng: nhiều email, giữ nguyên cột email cũ làm email chính
  {
    const patchKey = 'khach_hang_email_v1';
    const patched = await queryOne(
      `SELECT patch_key FROM app_schema_patches WHERE patch_key = ?`,
      [patchKey],
    );
    if (!patched) {
      const khTable = await queryOne(
        `SELECT TABLE_NAME AS name FROM information_schema.tables
         WHERE table_schema = DATABASE() AND TABLE_NAME = 'khach_hang'`,
      );
      if (khTable) {
        await query(
          `CREATE TABLE IF NOT EXISTS khach_hang_email (
            id INT AUTO_INCREMENT PRIMARY KEY,
            khach_hang_id INT NOT NULL,
            email VARCHAR(255) NOT NULL,
            thu_tu INT NOT NULL DEFAULT 0,
            KEY idx_khe_kh (khach_hang_id)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        );
        await query(
          `INSERT INTO khach_hang_email (khach_hang_id, email, thu_tu)
           SELECT kh.id, TRIM(kh.email), 0
           FROM khach_hang kh
           WHERE kh.email IS NOT NULL
             AND TRIM(kh.email) <> ''
             AND NOT EXISTS (
               SELECT 1 FROM khach_hang_email e WHERE e.khach_hang_id = kh.id
             )`,
        );
        console.log('Schema: created khach_hang_email and copied existing customer emails');
      }
      await query(`INSERT INTO app_schema_patches (patch_key) VALUES (?)`, [patchKey]);
    }
  }

  const plctVatTuPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'phu_luc_chi_tiet_vat_tu_v1'`,
  );
  if (!plctVatTuPatch) {
    const tableExists = await queryOne(
      `SELECT TABLE_NAME AS name FROM information_schema.tables
       WHERE table_schema = DATABASE() AND TABLE_NAME = 'phu_luc_hop_dong_chi_tiet'`,
    );
    if (tableExists) {
      const vatTuCol = await queryOne(
        `SELECT COLUMN_NAME AS name FROM information_schema.columns
         WHERE table_schema = DATABASE()
           AND table_name = 'phu_luc_hop_dong_chi_tiet'
           AND COLUMN_NAME = 'vat_tu_id'`,
      );
      if (!vatTuCol) {
        await query(
          `ALTER TABLE phu_luc_hop_dong_chi_tiet
           ADD COLUMN vat_tu_id INT NULL DEFAULT NULL AFTER ten_san_pham`,
        );
        console.log('Schema: added phu_luc_hop_dong_chi_tiet.vat_tu_id');
      }
      const tenVtCol = await queryOne(
        `SELECT COLUMN_NAME AS name FROM information_schema.columns
         WHERE table_schema = DATABASE()
           AND table_name = 'phu_luc_hop_dong_chi_tiet'
           AND COLUMN_NAME = 'ten_theo_vat_tu'`,
      );
      if (!tenVtCol) {
        await query(
          `ALTER TABLE phu_luc_hop_dong_chi_tiet
           ADD COLUMN ten_theo_vat_tu VARCHAR(500) NULL DEFAULT NULL AFTER vat_tu_id`,
        );
        console.log('Schema: added phu_luc_hop_dong_chi_tiet.ten_theo_vat_tu');
      }
    }
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('phu_luc_chi_tiet_vat_tu_v1')`);
  }

  const plPhiVcPatch = await queryOne(
    `SELECT patch_key FROM app_schema_patches WHERE patch_key = 'phu_luc_phi_van_chuyen_v1'`,
  );
  if (!plPhiVcPatch) {
    const tableExists = await queryOne(
      `SELECT TABLE_NAME AS name FROM information_schema.tables
       WHERE table_schema = DATABASE() AND TABLE_NAME = 'phu_luc_hop_dong'`,
    );
    if (tableExists) {
      const phiCol = await queryOne(
        `SELECT COLUMN_NAME AS name FROM information_schema.columns
         WHERE table_schema = DATABASE()
           AND table_name = 'phu_luc_hop_dong'
           AND COLUMN_NAME = 'phi_van_chuyen'`,
      );
      if (!phiCol) {
        await query(
          `ALTER TABLE phu_luc_hop_dong
           ADD COLUMN phi_van_chuyen DECIMAL(18,2) NOT NULL DEFAULT 0
           COMMENT 'Phí vận chuyển riêng của phụ lục, phân bổ vào dòng phụ lục'
           AFTER gia_tri_hd_sau`,
        );
        console.log('Schema: added phu_luc_hop_dong.phi_van_chuyen');
      }
    }
    await query(`INSERT INTO app_schema_patches (patch_key) VALUES ('phu_luc_phi_van_chuyen_v1')`);
  }

  const { syncAllHopDongTrangThaiGiaoHang } = await import('./hopDongTrangThai.js');
  await syncAllHopDongTrangThaiGiaoHang();
}
