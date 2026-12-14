import { parseNamFromDate } from './soTrungNam.js';
import { query, queryOne } from '../db.js';
import {
  getValidAccessToken,
  uploadDocxToDriveFolder,
  uploadXlsxToDriveFolder,
  getDriveTokenRow,
  getDriveFile,
  inspectAccessToken,
  listChildFolders,
  listDirectItems,
  listChildrenV2,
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
  isInvalidDriveAuth,
  driveAuthExpiredMessage,
} from './googleDrive.js';

const SUBFOLDERS = ['BV', 'Đầu ra', 'Đầu vào'];
const HOP_DONG_DIR = 'Hợp đồng';
const PHAM_GIA_NAMES = ['00 Phạm Gia', 'Phạm Gia'];
const CACHE_KEY = 'drive_folder_cache';
const PIN_KEY = 'drive_pham_gia_folder_id';
const PIN_LIBRARY_KEY = 'drive_hop_dong_library_id';
const KNOWN_PHAM_GIA_IDS = ['1gkKh0KfDmmHUvJnL7bkz9iYiUZbj41v0'];
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

export function sanitizeDriveName(value) {
  return String(value || '')
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function shortKhachHang(ten) {
  let s = sanitizeDriveName(ten);
  const prefixes = [
    /^công ty tnhh mtv\s+/i,
    /^công ty tnhh\s+/i,
    /^công ty cổ phần\s+/i,
    /^công ty cp\s+/i,
    /^công ty\s+/i,
    /^cty tnhh\s+/i,
    /^cty cp\s+/i,
    /^cty\s+/i,
    /^cong ty tnhh mtv\s+/i,
    /^cong ty tnhh\s+/i,
    /^cong ty co phan\s+/i,
    /^cong ty cp\s+/i,
    /^cong ty\s+/i,
  ];
  for (const re of prefixes) s = s.replace(re, '');
  const words = s.split(' ').filter(Boolean);
  if (!words.length) return 'KH';
  if (words[0].length <= 2 && words[1]) return `${words[0]} ${words[1]}`.slice(0, 24);
  return words[0].slice(0, 24);
}

export function shortDuAn(ten) {
  return sanitizeDriveName(ten).slice(0, 40);
}

export function sttTuSoHopDong(soHopDong) {
  // STT = số đầu tiên trong số HĐ (không phụ thuộc đuôi /PG-...)
  const m = String(soHopDong || '').trim().match(/^(\d+)/);
  if (!m) return null;
  const stt = parseInt(m[1], 10);
  return Number.isFinite(stt) ? stt : null;
}

export function buildTenFolderHopDong(soHopDong, tenKhachHang, tenDuAn, sttOverride) {
  const stt = sttOverride || sttTuSoHopDong(soHopDong) || 1;
  const sttStr = String(stt).padStart(2, '0');
  const kh = shortKhachHang(tenKhachHang);
  const duAn = shortDuAn(tenDuAn);
  if (kh && duAn) return `${sttStr} ${kh} - ${duAn}`;
  if (kh) return `${sttStr} ${kh}`;
  if (duAn) return `${sttStr} ${duAn}`;
  return sttStr;
}

function folderStt(name) {
  const m = String(name || '').trim().match(/^(\d{1,4})(?:\s|$)/);
  return m ? parseInt(m[1], 10) : null;
}

function findFolderByStt(folders, stt) {
  const prefix = String(stt).padStart(2, '0');
  return (folders || []).find((f) => new RegExp(`^${prefix}(?:\\s|$)`).test(String(f.name || '').trim()));
}

export async function loadCache() {
  try {
    const row = await queryOne('SELECT value FROM cau_hinh WHERE `key` = ?', [CACHE_KEY]);
    if (!row?.value) return {};
    return JSON.parse(row.value);
  } catch {
    return {};
  }
}

export async function saveCache(cache) {
  try {
    const value = JSON.stringify(cache);
    const existing = await queryOne('SELECT `key` FROM cau_hinh WHERE `key` = ?', [CACHE_KEY]);
    if (existing) {
      await query('UPDATE cau_hinh SET value = ?, updated_at = NOW() WHERE `key` = ?', [value, CACHE_KEY]);
    } else {
      await query('INSERT INTO cau_hinh (`key`, value, updated_at) VALUES (?, ?, NOW())', [CACHE_KEY, value]);
    }
  } catch (err) {
    console.warn('drive_folder_cache save skipped:', err.message);
  }
}

async function loadPinnedPhamGiaId() {
  try {
    const row = await queryOne('SELECT value FROM cau_hinh WHERE `key` = ?', [PIN_KEY]);
    return String(row?.value || '').trim();
  } catch {
    return '';
  }
}

async function pinPhamGiaId(id) {
  if (!id) return;
  try {
    const existing = await queryOne('SELECT `key` FROM cau_hinh WHERE `key` = ?', [PIN_KEY]);
    if (existing) {
      await query('UPDATE cau_hinh SET value = ?, updated_at = NOW() WHERE `key` = ?', [id, PIN_KEY]);
    } else {
      await query('INSERT INTO cau_hinh (`key`, value, updated_at) VALUES (?, ?, NOW())', [PIN_KEY, id]);
    }
  } catch (err) {
    console.warn('pinPhamGiaId skipped:', err.message);
  }
}

async function pinLibraryId(id) {
  if (!id) return;
  try {
    const existing = await queryOne('SELECT `key` FROM cau_hinh WHERE `key` = ?', [PIN_LIBRARY_KEY]);
    if (existing) {
      await query('UPDATE cau_hinh SET value = ?, updated_at = NOW() WHERE `key` = ?', [id, PIN_LIBRARY_KEY]);
    } else {
      await query('INSERT INTO cau_hinh (`key`, value, updated_at) VALUES (?, ?, NOW())', [PIN_LIBRARY_KEY, id]);
    }
  } catch (err) {
    console.warn('pinLibraryId skipped:', err.message);
  }
}

async function loadPinnedLibraryId() {
  try {
    const row = await queryOne('SELECT value FROM cau_hinh WHERE `key` = ?', [PIN_LIBRARY_KEY]);
    return String(row?.value || '').trim();
  } catch {
    return '';
  }
}

async function validCachedFolder(accessToken, id, expectedNames) {
  if (!id) return null;
  const file = await getDriveFile(accessToken, id, 'id,name,mimeType,trashed,webViewLink,parents');
  if (!isDriveFolder(file)) return null;
  if (Array.isArray(expectedNames) && expectedNames.length
    && !expectedNames.some((name) => driveNamesEqual(name, file.name))) {
    return null;
  }
  return file;
}

function looksLikePhamGiaName(name) {
  const n = foldDriveName(name);
  return n === foldDriveName('00 Phạm Gia')
    || n === foldDriveName('Phạm Gia')
    || /^00\s*pham\s*gia$/.test(n);
}

function missingPhamGiaError() {
  const err = new Error(
    'Không tìm thấy thư mục "00 Phạm Gia" trên Google Drive. Vào Cài đặt → Google Drive, ngắt kết nối rồi kết nối lại. Khi Google hỏi quyền, giữ nguyên ô xem/chỉnh sửa toàn bộ file Drive.',
  );
  err.status = 400;
  return err;
}

function insufficientDriveScopeError() {
  const err = new Error(
    'Google Drive chưa đủ quyền xem thư mục "00 Phạm Gia". Vào Cài đặt → Google Drive, ngắt kết nối rồi kết nối lại. Khi Google hỏi quyền, giữ nguyên ô xem/chỉnh sửa toàn bộ file Drive (đừng bỏ chọn).',
  );
  err.status = 400;
  return err;
}

async function scorePhamGiaFolder(accessToken, folder) {
  const kids = await listDirectItems(accessToken, folder.id, 25);
  if (!kids.length) return 0;
  let score = 0;
  for (const k of kids) {
    const n = foldDriveName(k.name);
    if (n === foldDriveName('Hợp đồng')) score += 3;
    if (n.includes('cccl') || n.includes('cqcl')) score += 10;
    if (n.includes('cong no')) score += 10;
    if (/^\d{4}$/.test(String(k.name || '').trim())) score += 1;
  }
  if (kids.length <= 15) score += 2;
  return score;
}

async function findPhamGiaFromAncestry(accessToken, fileId) {
  if (!fileId) return null;
  let current = await getDriveFile(accessToken, fileId);
  for (let i = 0; i < 8 && current?.id; i += 1) {
    const folder = await resolveToFolder(accessToken, current);
    if (isDriveFolder(folder) && looksLikePhamGiaName(folder.name)) return folder;
    const parentId = folder?.parents?.[0] || current.parents?.[0];
    if (!parentId || parentId === 'root') break;
    current = await getDriveFile(accessToken, parentId);
  }
  return null;
}

async function collectPhamGiaCandidates(accessToken, hintFileId, cache) {
  const named = [];
  let top = [];
  try {
    top = await listDirectItems(accessToken, 'root', 150, { strict: true });
  } catch (err) {
    console.warn('listDirectItems root:', err.message || err);
    try {
      top = await listChildrenV2(accessToken, 'root', 150);
    } catch (err2) {
      console.warn('listChildrenV2 root:', err2.message || err2);
    }
  }
  console.log('My Drive children:', (top || []).slice(0, 20).map((f) => f.name));
  for (const f of top) {
    if (looksLikePhamGiaName(f.name)) named.push(f);
  }
  if (named.length) return { named, top, fromRoot: true };

  const pinned = await loadPinnedPhamGiaId();
  const ids = [...new Set([
    cache?.rootId,
    pinned,
    ...KNOWN_PHAM_GIA_IDS,
  ].filter(Boolean))];

  for (const id of ids) {
    try {
      const found = await resolveToFolder(accessToken, id);
      if (isDriveFolder(found) && looksLikePhamGiaName(found.name)) named.push(found);
    } catch (err) {
      console.warn('Phạm Gia by id:', id, err.message || err);
    }
  }

  if (!named.length) {
    try {
      named.push(...await findFoldersByNames(accessToken, PHAM_GIA_NAMES));
    } catch (err) {
      console.warn('findFoldersByNames:', err.message || err);
    }
  }

  let fromHint = null;
  try {
    fromHint = await findPhamGiaFromAncestry(accessToken, hintFileId);
  } catch (err) {
    console.warn('findPhamGiaFromAncestry:', err.message || err);
  }
  if (fromHint) named.push(fromHint);
  return { named, top, fromRoot: false };
}

export async function findPhamGiaRoot(accessToken, cache, hintFileId) {
  const { named, top, fromRoot } = await collectPhamGiaCandidates(accessToken, hintFileId, cache);

  const uniq = [];
  const seen = new Set();
  for (const f of named) {
    const real = await resolveToFolder(accessToken, f.id || f);
    const folder = isDriveFolder(real) ? real : null;
    if (!folder?.id || seen.has(folder.id)) continue;
    if (!looksLikePhamGiaName(folder.name) && !looksLikePhamGiaName(f.name)) continue;
    seen.add(folder.id);
    uniq.push(folder);
  }
  if (!uniq.length) {
    console.warn('Drive 00 Phạm Gia not found', {
      myDriveCount: top.length,
      names: (top || []).slice(0, 20).map((item) => item.name),
      namedCount: named.length,
    });
    throw missingPhamGiaError();
  }

  let best = uniq[0];
  let bestScore = -1;
  let myDriveId = 'root';
  try {
    const myDrive = await getDriveFile(accessToken, 'root', 'id,name');
    if (myDrive?.id) myDriveId = myDrive.id;
  } catch {
    myDriveId = 'root';
  }
  for (const f of uniq) {
    let score = await scorePhamGiaFolder(accessToken, f);
    if ((f.parents || []).includes(myDriveId) || (f.parents || []).includes('root')) score += 20;
    if (fromRoot) score += 15;
    if (score > bestScore) {
      bestScore = score;
      best = f;
    }
  }

  cache.rootId = best.id;
  await saveCache(cache);
  await pinPhamGiaId(best.id);
  console.log('Drive Phạm Gia root:', {
    id: best.id,
    name: best.name,
    score: bestScore,
    candidates: uniq.length,
    fromRoot: !!fromRoot,
  });
  return best;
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

export async function findNamedChildFolder(accessToken, parentId, name) {
  const kids = await listDirectItems(accessToken, parentId, 80);
  const matches = [];
  for (const f of kids) {
    if (!driveNamesEqual(f.name, name)) continue;
    const folder = await resolveToFolder(accessToken, f);
    if (!isDriveFolder(folder)) continue;
    matches.push(folder);
  }
  if (!matches.length) {
    if (/^\d{4}$/.test(String(name || '')) || driveNamesEqual(name, 'Hợp đồng') || driveNamesEqual(name, '00 Báo giá') || driveNamesEqual(name, 'Báo giá')) {
      console.log('Drive child not found', { parentId, want: name, have: kids.map((k) => k.name) });
    }
    return null;
  }
  matches.sort((a, b) => String(a.createdTime || '').localeCompare(String(b.createdTime || '')));
  return matches[0];
}

function contractChildNames(kids) {
  return (kids || [])
    .map((f) => String(f.name || '').trim())
    .filter((n) => /^\d{1,2}\s+\S+/.test(n));
}

async function scoreHopDongLibrary(accessToken, folder) {
  if (!isDriveFolder(folder)) return { score: 0, names: [] };
  const kids = await listDirectItems(accessToken, folder.id, 80);
  const names = contractChildNames(kids);
  const unique = [...new Set(names)];
  return { score: unique.length, names: unique, kids };
}

async function considerHopDongCandidate(accessToken, folder, via, candidates, seen) {
  if (!isDriveFolder(folder) || !driveNamesEqual(folder.name, HOP_DONG_DIR)) return;
  if (seen.has(folder.id)) return;
  seen.add(folder.id);
  const scored = await scoreHopDongLibrary(accessToken, folder);
  candidates.push({ folder, via, ...scored });
}

export async function listFolderAndShortcutViews(accessToken, item) {
  const ids = [];
  if (item?.id) ids.push(item.id);
  const resolved = await resolveToFolder(accessToken, item);
  if (resolved?.id && !ids.includes(resolved.id)) ids.push(resolved.id);
  const kids = [];
  for (const id of ids) {
    const listed = await listDirectItems(accessToken, id, 80);
    console.log('Drive view children', { id, mime: item?.mimeType, names: listed.map((k) => k.name) });
    kids.push(...listed);
  }
  return { resolved, kids };
}

async function findHopDongFromAncestry(accessToken, fileId) {
  if (!fileId) return null;
  let current = await getDriveFile(accessToken, fileId);
  for (let i = 0; i < 8 && current?.id; i += 1) {
    const folder = await resolveToFolder(accessToken, current);
    if (isDriveFolder(folder) && driveNamesEqual(folder.name, HOP_DONG_DIR)) return folder;
    const parentId = folder?.parents?.[0] || current.parents?.[0];
    if (!parentId || parentId === 'root') break;
    current = await getDriveFile(accessToken, parentId);
  }
  return null;
}

async function findHopDongLibrary(accessToken, phamGiaItem, yearName) {
  const candidates = [];
  const seen = new Set();

  const pinned = await loadPinnedLibraryId();
  if (pinned) {
    const pinnedFolder = await resolveToFolder(accessToken, pinned);
    await considerHopDongCandidate(accessToken, pinnedFolder, 'pinned', candidates, seen);
  }

  const { kids: pgKids } = await listFolderAndShortcutViews(accessToken, phamGiaItem);
  for (const child of pgKids) {
    const folder = await resolveToFolder(accessToken, child);
    if (!isDriveFolder(folder)) continue;
    if (driveNamesEqual(folder.name, HOP_DONG_DIR)) {
      await considerHopDongCandidate(accessToken, folder, 'phamgia-direct', candidates, seen);
    }
    if (driveNamesEqual(folder.name, yearName) || /^\d{4}$/.test(String(folder.name || '').trim())) {
      const hd = await findNamedChildFolder(accessToken, folder.id, HOP_DONG_DIR);
      await considerHopDongCandidate(accessToken, hd, `year:${folder.name}`, candidates, seen);
    }
  }

  if (!candidates.some((c) => c.score >= 3)) {
    const markers = ['00 Nam Việt - Thành Đạt', '00 Nam Việt', '01 Pidi Quảng Ninh'];
    for (const marker of markers) {
      try {
        const found = await findFoldersByNames(accessToken, [marker]);
        for (const f of found) {
          const hd = await findHopDongFromAncestry(accessToken, f.id);
          await considerHopDongCandidate(accessToken, hd, `marker:${marker}`, candidates, seen);
        }
      } catch (err) {
        console.warn('marker search:', marker, err.message || err);
      }
    }
  }

  if (!candidates.some((c) => c.score >= 3)) {
    const rows = await query(
      `SELECT id_folder_du_an FROM hop_dong
       WHERE id_folder_du_an IS NOT NULL AND id_folder_du_an != ''
       ORDER BY id ASC
       LIMIT 20`,
    );
    for (const row of rows) {
      const fromHint = await findHopDongFromAncestry(accessToken, row.id_folder_du_an);
      await considerHopDongCandidate(accessToken, fromHint, 'db-ancestry', candidates, seen);
      if (candidates.some((c) => c.score >= 8)) break;
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  if (best?.score >= 3) {
    await pinLibraryId(best.folder.id);
    console.log('Drive Hợp đồng library:', {
      id: best.folder.id,
      score: best.score,
      via: best.via,
      names: best.names.slice(0, 8),
    });
    return best.folder;
  }
  console.warn('Drive Hợp đồng library not found', candidates.map((c) => ({
    id: c.folder?.id, score: c.score, via: c.via, names: c.names?.slice(0, 5),
  })));
  return null;
}

async function ensureYearFolder(accessToken, nam, cache, hintFileId) {
  const yearName = String(nam);
  const root = await findPhamGiaRoot(accessToken, cache, hintFileId);
  if (!isDriveFolder(root) || root.id === 'root') {
    throw missingPhamGiaError();
  }

  cache.years = cache.years || {};
  const yearHere = await findNamedChildFolder(accessToken, root.id, yearName);
  if (yearHere) {
    cache.years[yearName] = { id: yearHere.id, parentId: root.id };
    cache.rootId = root.id;
    await saveCache(cache);
    console.log('Drive year folder in Phạm Gia:', {
      id: yearHere.id,
      name: yearHere.name,
    });
    return yearHere;
  }

  const cachedYear = await validCachedFolder(accessToken, cache.years[yearName]?.id, [yearName]);
  if (cachedYear && (!cachedYear.parents?.length || cachedYear.parents.includes(root.id))) {
    cache.years[yearName] = { id: cachedYear.id, parentId: root.id };
    cache.rootId = root.id;
    await saveCache(cache);
    console.log('Drive year folder from cache:', cachedYear.id);
    return cachedYear;
  }

  const yearFolder = await createDriveFolder(accessToken, yearName, root.id);
  if (!isDriveFolder(yearFolder) || !driveNamesEqual(yearFolder.name, yearName)) {
    const err = new Error(`Không tạo được thư mục năm ${yearName} trong "00 Phạm Gia"`);
    err.status = 500;
    throw err;
  }
  cache.years[yearName] = { id: yearFolder.id, parentId: root.id };
  cache.rootId = root.id;
  await saveCache(cache);
  console.log('Drive year folder created:', {
    phamGia: root.name,
    phamGiaId: root.id,
    year: yearFolder.name,
    yearId: yearFolder.id,
  });
  return yearFolder;
}

export async function ensureSubfolders(accessToken, parentId) {
  const parent = await getDriveFile(accessToken, parentId, 'id,name,mimeType,trashed');
  if (!isDriveFolder(parent)) {
    const err = new Error('Không tạo được thư mục con vì thư mục dự án không hợp lệ');
    err.status = 400;
    throw err;
  }
  const existing = await listChildFolders(accessToken, parentId);
  const ids = {};
  const failed = [];
  for (const name of SUBFOLDERS) {
    try {
      const found = existing.find((f) => driveNamesEqual(f.name, name));
      if (isDriveFolder(found) && driveNamesEqual(found.name, name)) {
        ids[name] = found.id;
        continue;
      }
      const created = await createDriveFolder(accessToken, name, parentId);
      if (created.parents?.length && !created.parents.includes(parentId)) {
        failed.push(`${name}: tạo sai vị trí`);
        continue;
      }
      ids[name] = created.id;
      existing.push(created);
    } catch (err) {
      console.error('ensureSubfolder failed:', name, err.message || err);
      failed.push(`${name}: ${err.message || 'lỗi'}`);
    }
  }
  if (failed.length) {
    const err = new Error(`Không tạo đủ thư mục con (${failed.join('; ')})`);
    err.status = 500;
    throw err;
  }
  return ids;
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

async function shareFolderWithEmails(accessToken, folderId, emails) {
  const unique = [...new Set((emails || []).map((e) => String(e || '').trim().toLowerCase()).filter((e) => e.includes('@')))];
  for (const email of unique) {
    await shareDriveFile(accessToken, folderId, email);
  }
}

/**
 * Tạo (hoặc tái sử dụng) cây folder:
 * {năm}/Hợp đồng/{STT KH - dự án}/{BV, Đầu ra, Đầu vào}
 */
export async function ensureHopDongDriveFolders({ userId, hopDong, tenKhachHang, shareWithEmail, forceNew = false }) {
  if (!userId) {
    return { warning: 'Chưa đăng nhập nên chưa tạo được folder Google Drive' };
  }
  const accessToken = await getValidAccessToken(userId);
  if (!accessToken) {
    return { warning: 'Chưa kết nối Google Drive. Vào Cài đặt để kết nối rồi lưu lại hợp đồng.' };
  }
  const tokenRow = await getDriveTokenRow(userId);
  const googleEmail = tokenRow?.google_email || '';
  const tokenInfo = await inspectAccessToken(accessToken);
  if (tokenInfo && !tokenInfo.error && !tokenInfo.hasFullDrive) {
    return { warning: insufficientDriveScopeError().message };
  }

  try {
    const existingId = forceNew ? '' : String(hopDong.id_folder_du_an || '').trim();
    const customName = sanitizeDriveName(hopDong.ten_folder_du_an);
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
    const nam = parseNamFromDate(hopDong.ngay_hop_dong);
    const hintFolderId = String(hopDong.id_folder_du_an || '').trim();
    const phamGia = await findPhamGiaRoot(accessToken, cache, hintFolderId);
    const myDrive = await listDirectItems(accessToken, 'root', 150);
    const pgItem = (myDrive || []).find((f) => looksLikePhamGiaName(f.name)) || phamGia;
    let hopDongRoot = await findHopDongLibrary(accessToken, pgItem, String(nam));
    if (!isDriveFolder(hopDongRoot)) {
      const yearFolder = await ensureYearFolder(accessToken, nam, cache, hintFolderId);
      hopDongRoot = await findNamedChildFolder(accessToken, yearFolder.id, HOP_DONG_DIR);
      if (hopDongRoot) {
        const scored = await scoreHopDongLibrary(accessToken, hopDongRoot);
        if (scored.score < 3) hopDongRoot = null;
      }
    }
    if (!isDriveFolder(hopDongRoot)) {
      const err = new Error(
        'Không tìm thấy thư mục "Hợp đồng" có sẵn (00 Nam Việt, 01 Pidi...). Không tạo thêm folder 2026 mới.',
      );
      err.status = 400;
      throw err;
    }
    const siblings = await listChildFolders(accessToken, hopDongRoot.id);

    let stt = sttTuSoHopDong(hopDong.so_hop_dong);
    if (!stt) {
      let max = 0;
      for (const f of siblings) {
        const n = folderStt(f.name);
        if (n) max = Math.max(max, n);
      }
      stt = max + 1;
    }

    const wantedName = customName || buildTenFolderHopDong(
      hopDong.so_hop_dong,
      tenKhachHang,
      hopDong.ten_du_an,
      stt,
    );

    let contractFolder;
    let created = false;
    if (forceNew) {
      contractFolder = await createDriveFolder(accessToken, wantedName, hopDongRoot.id);
      created = true;
    } else {
      const exact = (siblings || []).find((f) => f.name === wantedName);
      const existingByStt = customName ? null : findFolderByStt(siblings, stt);
      contractFolder = exact || existingByStt;
      if (!contractFolder) {
        contractFolder = await ensureChildFolder(accessToken, hopDongRoot.id, wantedName, { fallbackRoot: false });
        created = !!contractFolder.created;
      }
    }

    if (!isDriveFolder(contractFolder)) {
      const err = new Error('Google Drive trả về file không phải thư mục hợp đồng');
      err.status = 500;
      throw err;
    }
    if (contractFolder.parents?.length && !contractFolder.parents.includes(hopDongRoot.id)) {
      const moved = await moveToParent(accessToken, contractFolder.id, hopDongRoot.id);
      if (isDriveFolder(moved)) contractFolder = moved;
    }

    const subfolders = await ensureSubfolders(accessToken, contractFolder.id);
    await logParentChain(accessToken, contractFolder.id, 'Drive contract path');
    console.log('Drive hop-dong tree:', {
      libraryId: hopDongRoot.id,
      hopDong: hopDongRoot.name,
      contract: contractFolder.name,
      contractId: contractFolder.id,
      subfolders: Object.keys(subfolders),
    });
    await shareFolderWithEmails(accessToken, contractFolder.id, [shareWithEmail, googleEmail]);

    return {
      id_folder: contractFolder.id,
      ten_folder: contractFolder.name || wantedName,
      webViewLink: contractFolder.webViewLink || `https://drive.google.com/open?id=${contractFolder.id}`,
      google_email: googleEmail,
      subfolders: Object.keys(subfolders),
      created,
    };
  } catch (err) {
    console.error('ensureHopDongDriveFolders:', err.message || err);
    return { warning: permissionHint(err) };
  }
}

const DAU_RA_DIR = 'Đầu ra';

/** Upload file (Word/Excel) vào thư mục Đầu ra của folder dự án hợp đồng trên Drive. */
export async function uploadFileToHopDongDauRa({
  userId,
  hopDongId,
  fileName,
  buffer,
  shareWithEmail,
  kind = 'docx',
}) {
  if (!userId) return { warning: 'Chưa đăng nhập nên chưa lưu được file lên Drive' };
  if (!hopDongId) return { warning: 'Thiếu hop_dong_id' };

  const accessToken = await getValidAccessToken(userId);
  if (!accessToken) {
    return { warning: 'Chưa kết nối Google Drive. Vào Cài đặt để kết nối rồi xuất lại.' };
  }

  const hd = await queryOne(
    `SELECT hd.*, kh.ten_cong_ty
     FROM hop_dong hd
     LEFT JOIN khach_hang kh ON hd.khach_hang_id = kh.id
     WHERE hd.id = ?`,
    [hopDongId],
  );
  if (!hd) return { warning: 'Không tìm thấy hợp đồng' };

  let folderId = String(hd.id_folder_du_an || '').trim();
  if (!folderId) {
    const drive = await ensureHopDongDriveFolders({
      userId,
      hopDong: hd,
      tenKhachHang: hd.ten_cong_ty || '',
      shareWithEmail,
    });
    if (drive?.id_folder) {
      folderId = drive.id_folder;
      await query(
        'UPDATE hop_dong SET ten_folder_du_an = ?, id_folder_du_an = ? WHERE id = ?',
        [drive.ten_folder || '', drive.id_folder, hopDongId],
      );
    } else {
      return { warning: drive?.warning || 'Chưa có folder Drive của hợp đồng' };
    }
  }

  try {
    const uploadFn = kind === 'xlsx' ? uploadXlsxToDriveFolder : uploadDocxToDriveFolder;
    const run = async (token) => {
      const subfolders = await ensureSubfolders(token, folderId);
      const parentId = subfolders[DAU_RA_DIR];
      if (!parentId) return { warning: 'Không tìm thấy thư mục Đầu ra trên Drive' };
      const result = await uploadFn(token, fileName, buffer, parentId);
      if (!result?.id) return { warning: 'Không upload được file lên Drive' };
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
    console.log('Uploaded file to Đầu ra', {
      hopDongId,
      fileName,
      kind,
      fileId: result.id,
      folderId,
    });
    return {
      webViewLink: result.webViewLink || `https://drive.google.com/file/d/${result.id}/view`,
    };
  } catch (err) {
    console.error('uploadFileToHopDongDauRa:', err.message || err);
    return { warning: permissionHint(err) };
  }
}

/** Upload file Word vào thư mục Đầu ra của folder dự án hợp đồng trên Drive. */
export async function uploadWordToHopDongDauRa(opts) {
  return uploadFileToHopDongDauRa({ ...opts, kind: 'docx' });
}

/** Upload file Excel vào thư mục Đầu ra của folder dự án hợp đồng trên Drive. */
export async function uploadExcelToHopDongDauRa(opts) {
  return uploadFileToHopDongDauRa({ ...opts, kind: 'xlsx' });
}
