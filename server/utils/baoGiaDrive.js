import { parseNamFromDate } from './soTrungNam.js';
import { query, queryOne } from '../db.js';
import {
  getValidAccessToken,
  getDriveTokenRow,
  getDriveFile,
  inspectAccessToken,
  listChildFolders,
  listDirectItems,
  findFoldersByNames,
  resolveToFolder,
  ensureChildFolder,
  createDriveFolder,
  renameDriveFile,
  shareDriveFile,
  moveToParent,
  isDriveFolder,
  driveNamesEqual,
  foldDriveName,
  uploadXlsxToDriveFolder,
  isInvalidDriveAuth,
  driveAuthExpiredMessage,
} from './googleDrive.js';
import {
  sanitizeDriveName,
  shortKhachHang,
  shortDuAn,
  findPhamGiaRoot,
  findNamedChildFolder,
  listFolderAndShortcutViews,
  loadCache,
  ensureSubfolders,
} from './hopDongDrive.js';
import { formatSttFolder } from './baoGiaStt.js';

const BAO_GIA_DIR = '00 Báo giá';
const PIN_BAO_GIA_KEY = 'drive_bao_gia_root_id';

export function buildTenFolderBaoGia(stt, tenKhachHang, tenDuAn) {
  const sttStr = formatSttFolder(stt);
  const kh = shortKhachHang(tenKhachHang);
  const duAn = shortDuAn(tenDuAn);
  if (kh && duAn) return `${sttStr} ${kh} - ${duAn}`;
  if (kh) return `${sttStr} ${kh}`;
  if (duAn) return `${sttStr} ${duAn}`;
  return sttStr;
}

/** Bỏ tiền tố STT cũ (01, 1, 0104…) để ghép lại với STT từ CSDL. */
function stripLeadingSttFromFolderName(name) {
  return String(name || '').trim().replace(/^\d{1,4}\s+/, '').trim();
}

/**
 * Tên folder phải bắt đầu bằng STT báo giá trong DB (2 chữ số, vd 07).
 * Gợi ý từ form có thể thiếu STT; luôn chuẩn hóa theo stt từ bao_gia.stt.
 */
export function resolveTenFolderBaoGia(stt, tenKhachHang, tenDuAn, customName) {
  const sttStr = formatSttFolder(stt);
  const sanitized = sanitizeDriveName(customName);
  if (!sanitized) {
    return buildTenFolderBaoGia(stt, tenKhachHang, tenDuAn);
  }
  if (new RegExp(`^${sttStr}(?:\\s|$)`).test(sanitized)) {
    return sanitized;
  }
  const tail = stripLeadingSttFromFolderName(sanitized);
  if (tail) return `${sttStr} ${tail}`;
  return buildTenFolderBaoGia(stt, tenKhachHang, tenDuAn);
}

function folderStt(name) {
  const m = String(name || '').trim().match(/^(\d{1,4})(?:\s|$)/);
  return m ? parseInt(m[1], 10) : null;
}

function findFolderByStt(folders, stt) {
  const prefix = String(stt).padStart(2, '0');
  return (folders || []).find((f) => new RegExp(`^${prefix}(?:\\s|$)`).test(String(f.name || '').trim()));
}

function looksLikeBaoGiaRootName(name) {
  const n = foldDriveName(name);
  return n === foldDriveName(BAO_GIA_DIR)
    || n === foldDriveName('Báo giá')
    || /^00\s*bao\s*gia$/.test(n)
    || /^bao\s*gia$/.test(n);
}

function insufficientDriveScopeError() {
  const err = new Error(
    'Google Drive chưa đủ quyền xem thư mục "00 Phạm Gia". Vào Cài đặt → Google Drive, ngắt kết nối rồi kết nối lại. Khi Google hỏi quyền, giữ nguyên ô xem/chỉnh sửa toàn bộ file Drive (đừng bỏ chọn).',
  );
  err.status = 400;
  return err;
}

function permissionHint(err) {
  const status = err?.status;
  const msg = String(err?.message || '');
  if (isInvalidDriveAuth(err)) return driveAuthExpiredMessage();
  if (status === 403 || /insufficient|access not granted|scope/i.test(msg)) {
    return insufficientDriveScopeError().message;
  }
  if (status === 504 || /hết thời gian chờ/i.test(msg)) {
    return 'Google Drive phản hồi chậm. Thử lại sau vài giây.';
  }
  return msg || 'Không tạo được thư mục Google Drive';
}

async function loadPinnedBaoGiaId() {
  try {
    const row = await queryOne('SELECT value FROM cau_hinh WHERE `key` = ?', [PIN_BAO_GIA_KEY]);
    return String(row?.value || '').trim();
  } catch {
    return '';
  }
}

async function pinBaoGiaId(id) {
  if (!id) return;
  try {
    const existing = await queryOne('SELECT `key` FROM cau_hinh WHERE `key` = ?', [PIN_BAO_GIA_KEY]);
    if (existing) {
      await query('UPDATE cau_hinh SET value = ?, updated_at = NOW() WHERE `key` = ?', [id, PIN_BAO_GIA_KEY]);
    } else {
      await query('INSERT INTO cau_hinh (`key`, value, updated_at) VALUES (?, ?, NOW())', [PIN_BAO_GIA_KEY, id]);
    }
  } catch (err) {
    console.warn('pinBaoGiaId skipped:', err.message);
  }
}

async function scoreBaoGiaRoot(accessToken, folder) {
  if (!isDriveFolder(folder)) return { score: 0, years: [] };
  const kids = await listDirectItems(accessToken, folder.id, 40);
  const years = (kids || [])
    .map((f) => String(f.name || '').trim())
    .filter((n) => /^\d{4}$/.test(n));
  return { score: years.length * 5, years };
}

async function findBaoGiaRoot(accessToken, phamGiaItem) {
  const candidates = [];
  const seen = new Set();

  async function consider(folder, via) {
    if (!isDriveFolder(folder) || !looksLikeBaoGiaRootName(folder.name) || seen.has(folder.id)) return;
    seen.add(folder.id);
    const scored = await scoreBaoGiaRoot(accessToken, folder);
    candidates.push({ folder, via, ...scored });
  }

  const pinned = await loadPinnedBaoGiaId();
  if (pinned) {
    await consider(await resolveToFolder(accessToken, pinned), 'pinned');
  }

  const { kids } = await listFolderAndShortcutViews(accessToken, phamGiaItem);
  for (const child of kids) {
    if (!looksLikeBaoGiaRootName(child.name)) continue;
    await consider(await resolveToFolder(accessToken, child), 'phamgia-direct');
  }

  if (!candidates.some((c) => c.score > 0)) {
    try {
      const found = await findFoldersByNames(accessToken, [BAO_GIA_DIR, 'Báo giá']);
      for (const f of found) {
        await consider(await resolveToFolder(accessToken, f), 'search');
      }
    } catch (err) {
      console.warn('bao gia name search:', err.message || err);
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length) {
    const best = candidates[0];
    await pinBaoGiaId(best.folder.id);
    console.log('Drive Báo giá root:', {
      id: best.folder.id,
      name: best.folder.name,
      score: best.score,
      years: best.years,
      via: best.via,
    });
    return best.folder;
  }

  const phamGia = await resolveToFolder(accessToken, phamGiaItem);
  if (!isDriveFolder(phamGia)) {
    const err = new Error('Không tìm thấy thư mục "00 Phạm Gia" để tạo "00 Báo giá".');
    err.status = 400;
    throw err;
  }
  const created = await ensureChildFolder(accessToken, phamGia.id, BAO_GIA_DIR, { fallbackRoot: false });
  if (!isDriveFolder(created)) {
    const err = new Error('Không tạo được thư mục "00 Báo giá" trong 00 Phạm Gia.');
    err.status = 500;
    throw err;
  }
  await pinBaoGiaId(created.id);
  console.log('Drive created 00 Báo giá:', { id: created.id, parent: phamGia.id });
  return created;
}

async function findYearInBaoGia(accessToken, baoGiaRoot, nam) {
  const yearName = String(nam);
  const existing = await findNamedChildFolder(accessToken, baoGiaRoot.id, yearName);
  if (existing) return existing;
  try {
    const found = await findFoldersByNames(accessToken, [yearName]);
    for (const f of found) {
      const folder = await resolveToFolder(accessToken, f);
      if (!isDriveFolder(folder) || !driveNamesEqual(folder.name, yearName)) continue;
      const meta = await getDriveFile(accessToken, folder.id, 'id,name,parents,mimeType');
      if ((meta?.parents || []).includes(baoGiaRoot.id)) return folder;
    }
  } catch (err) {
    console.warn('find year in 00 Báo giá:', err.message || err);
  }
  return null;
}

async function ensureYearInBaoGia(accessToken, baoGiaRoot, nam) {
  const yearName = String(nam);
  const existing = await findYearInBaoGia(accessToken, baoGiaRoot, nam);
  if (existing) return existing;
  const created = await createDriveFolder(accessToken, yearName, baoGiaRoot.id);
  console.log('Drive created year under 00 Báo giá:', { year: yearName, id: created?.id, parent: baoGiaRoot.id });
  return created;
}

async function logParentChain(accessToken, fileId, label) {
  const chain = [];
  let current = await getDriveFile(accessToken, fileId);
  for (let i = 0; i < 6 && current?.id; i += 1) {
    chain.push(current.name || current.id);
    const parentId = current.parents?.[0];
    if (!parentId) break;
    current = await getDriveFile(accessToken, parentId);
  }
  console.log(label, chain.join(' ← '));
  return chain;
}

async function shareFolderWithEmails(accessToken, folderId, emails) {
  const unique = [...new Set((emails || []).map((e) => String(e || '').trim().toLowerCase()).filter((e) => e.includes('@')))];
  for (const email of unique) {
    await shareDriveFile(accessToken, folderId, email);
  }
}

/**
 * Tạo (hoặc tái sử dụng) cây folder:
 * 00 Phạm Gia / 00 Báo giá / {năm} / {STT KH - dự án}
 */
export async function ensureBaoGiaDriveFolders({ userId, baoGia, tenKhachHang, shareWithEmail, forceNew = false }) {
  if (!userId) {
    return { warning: 'Chưa đăng nhập nên chưa tạo được folder Google Drive' };
  }
  const accessToken = await getValidAccessToken(userId);
  if (!accessToken) {
    return { warning: 'Chưa kết nối Google Drive. Vào Cài đặt để kết nối rồi lưu lại báo giá.' };
  }
  const tokenRow = await getDriveTokenRow(userId);
  const googleEmail = tokenRow?.google_email || '';
  const tokenInfo = await inspectAccessToken(accessToken);
  if (tokenInfo && !tokenInfo.error && !tokenInfo.hasFullDrive) {
    return { warning: insufficientDriveScopeError().message };
  }

  try {
    const existingId = forceNew ? '' : String(baoGia.id_folder_du_an || '').trim();
    const customName = sanitizeDriveName(baoGia.ten_folder_du_an);
    if (existingId) {
      const current = await getDriveFile(accessToken, existingId);
      if (isDriveFolder(current)) {
        if (customName && customName !== current.name) {
          await renameDriveFile(accessToken, current.id, customName);
          current.name = customName;
        }
        const subfolders = await ensureSubfolders(accessToken, current.id);
        await shareFolderWithEmails(accessToken, current.id, [shareWithEmail, googleEmail]);
        return {
          id_folder: current.id,
          ten_folder: current.name,
          webViewLink: current.webViewLink || `https://drive.google.com/open?id=${current.id}`,
          google_email: googleEmail,
          subfolders: Object.keys(subfolders),
          created: false,
        };
      }
    }

    const cache = await loadCache();
    const nam = parseNamFromDate(baoGia.ngay_bao_gia);
    const hintFolderId = String(baoGia.id_folder_du_an || '').trim();
    const phamGia = await findPhamGiaRoot(accessToken, cache, hintFolderId);
    const baoGiaRoot = await findBaoGiaRoot(accessToken, phamGia);
    const yearFolder = await ensureYearInBaoGia(accessToken, baoGiaRoot, nam);
    if (!isDriveFolder(yearFolder)) {
      const err = new Error(`Không tìm thấy thư mục năm ${nam} trong "00 Báo giá".`);
      err.status = 400;
      throw err;
    }

    const siblings = await listChildFolders(accessToken, yearFolder.id);
    let stt = Number(baoGia.stt) || 0;
    if (!stt) {
      let max = 0;
      for (const f of siblings) {
        const n = folderStt(f.name);
        if (n) max = Math.max(max, n);
      }
      stt = max + 1;
    }

    const wantedName = resolveTenFolderBaoGia(
      stt,
      tenKhachHang,
      baoGia.ten_du_an,
      customName,
    );

    let quoteFolder;
    let created = false;
    if (forceNew) {
      quoteFolder = await createDriveFolder(accessToken, wantedName, yearFolder.id);
      created = true;
    } else {
      const exact = (siblings || []).find((f) => f.name === wantedName);
      const existingByStt = customName ? null : findFolderByStt(siblings, stt);
      quoteFolder = exact || existingByStt;
      if (!quoteFolder) {
        quoteFolder = await ensureChildFolder(accessToken, yearFolder.id, wantedName, { fallbackRoot: false });
        created = !!quoteFolder.created;
      }
    }

    if (!isDriveFolder(quoteFolder)) {
      const err = new Error('Google Drive trả về file không phải thư mục báo giá');
      err.status = 500;
      throw err;
    }
    if (quoteFolder.parents?.length && !quoteFolder.parents.includes(yearFolder.id)) {
      const moved = await moveToParent(accessToken, quoteFolder.id, yearFolder.id);
      if (isDriveFolder(moved)) quoteFolder = moved;
    }

    const subfolders = await ensureSubfolders(accessToken, quoteFolder.id);
    await logParentChain(accessToken, quoteFolder.id, 'Drive bao-gia path');
    console.log('Drive bao-gia tree:', {
      baoGiaRootId: baoGiaRoot.id,
      baoGiaRoot: baoGiaRoot.name,
      year: yearFolder.name,
      quote: quoteFolder.name,
      quoteId: quoteFolder.id,
      subfolders: Object.keys(subfolders),
    });
    await shareFolderWithEmails(accessToken, quoteFolder.id, [shareWithEmail, googleEmail]);

    return {
      id_folder: quoteFolder.id,
      ten_folder: quoteFolder.name || wantedName,
      webViewLink: quoteFolder.webViewLink || `https://drive.google.com/open?id=${quoteFolder.id}`,
      google_email: googleEmail,
      subfolders: Object.keys(subfolders),
      created,
    };
  } catch (err) {
    console.error('ensureBaoGiaDriveFolders:', err.message || err);
    return { warning: permissionHint(err) };
  }
}

const DAU_RA_DIR = 'Đầu ra';

/** Upload file Excel báo giá vào thư mục Đầu ra của folder dự án trên Drive. */
export async function uploadExcelToBaoGiaDauRa({ userId, baoGiaId, fileName, buffer, shareWithEmail }) {
  if (!userId) return { warning: 'Chưa đăng nhập nên chưa lưu được file lên Drive' };
  if (!baoGiaId) return { warning: 'Thiếu bao_gia_id' };

  const accessToken = await getValidAccessToken(userId);
  if (!accessToken) {
    return { warning: 'Chưa kết nối Google Drive. Vào Cài đặt để kết nối rồi xuất lại.' };
  }

  const bg = await queryOne(
    `SELECT bg.*, kh.ten_cong_ty
     FROM bao_gia bg
     LEFT JOIN khach_hang kh ON bg.khach_hang_id = kh.id
     WHERE bg.id = ?`,
    [baoGiaId],
  );
  if (!bg) return { warning: 'Không tìm thấy báo giá' };

  let folderId = String(bg.id_folder_du_an || '').trim();
  if (!folderId) {
    const drive = await ensureBaoGiaDriveFolders({
      userId,
      baoGia: bg,
      tenKhachHang: bg.ten_cong_ty || '',
      shareWithEmail,
    });
    if (drive?.id_folder) {
      folderId = drive.id_folder;
      await query(
        'UPDATE bao_gia SET ten_folder_du_an = ?, id_folder_du_an = ? WHERE id = ?',
        [drive.ten_folder || '', drive.id_folder, baoGiaId],
      );
    } else {
      return { warning: drive?.warning || 'Chưa có folder Drive của báo giá' };
    }
  }

  try {
    const run = async (token) => {
      const subfolders = await ensureSubfolders(token, folderId);
      const parentId = subfolders[DAU_RA_DIR];
      if (!parentId) return { warning: 'Không tìm thấy thư mục Đầu ra trên Drive' };
      const result = await uploadXlsxToDriveFolder(token, fileName, buffer, parentId);
      if (!result?.id) return { warning: 'Không upload được file Excel lên Drive' };
      return result;
    };

    let access = accessToken;
    let result;
    try {
      result = await run(access);
    } catch (err) {
      if (!isInvalidDriveAuth(err)) throw err;
      access = await getValidAccessToken(userId, { forceRefresh: true });
      if (!access) return { warning: driveAuthExpiredMessage() };
      result = await run(access);
    }
    if (result?.warning) return result;
    console.log('Uploaded Excel to Đầu ra', {
      baoGiaId,
      fileName,
      fileId: result.id,
      parentId: result.parents?.[0] || '',
      folderId,
    });
    return {
      webViewLink: result.webViewLink || `https://drive.google.com/file/d/${result.id}/view`,
    };
  } catch (err) {
    console.error('uploadExcelToBaoGiaDauRa:', err.message || err);
    return { warning: permissionHint(err) };
  }
}
