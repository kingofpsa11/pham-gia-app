import { query, queryOne } from '../db.js';

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
const APP_URL = (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
const GOOGLE_REDIRECT_PATH =
  process.env.GOOGLE_REDIRECT_PATH || '/api/google-drive/callback';
const SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

export function isGoogleDriveConfigured() {
  return Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);
}

export function googleRedirectUri(path = GOOGLE_REDIRECT_PATH) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${APP_URL}${normalized}`;
}

export function buildGoogleAuthUrl(state) {
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: googleRedirectUri(),
    response_type: 'code',
    scope: SCOPES,
    access_type: 'offline',
    prompt: 'consent select_account',
    include_granted_scopes: 'false',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export function parseDriveScopes(scopeStr) {
  return String(scopeStr || '').split(/[\s,]+/).filter(Boolean);
}

export function hasFullDriveScope(scopes) {
  return (Array.isArray(scopes) ? scopes : parseDriveScopes(scopes))
    .includes('https://www.googleapis.com/auth/drive');
}

/** Inspect granted OAuth scopes. Never log the token. */
export async function inspectAccessToken(accessToken) {
  if (!accessToken) return null;
  try {
    const resp = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
    );
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) return { scopes: [], hasFullDrive: false, error: data.error || `HTTP ${resp.status}` };
    const scopes = parseDriveScopes(data.scope);
    return {
      scopes,
      hasFullDrive: hasFullDriveScope(scopes),
      hasDriveFile: scopes.includes('https://www.googleapis.com/auth/drive.file'),
      email: data.email || '',
    };
  } catch (err) {
    return { scopes: [], hasFullDrive: false, error: err.message };
  }
}

export async function revokeGoogleToken(token) {
  const value = String(token || '').trim();
  if (!value) return;
  try {
    await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: value }),
    });
  } catch {
    // ignore — local token row is still deleted
  }
}

async function exchangeCodeForTokens(code, redirectUri = googleRedirectUri()) {
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });
  return resp.json();
}

async function refreshGoogleToken(refreshToken) {
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!data.access_token) {
    console.warn('Google token refresh failed:', data.error || resp.status, data.error_description || '');
    return null;
  }
  return data;
}

function parseTokenExpiry(value) {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  const s = String(value).trim();
  if (!s) return null;
  const naive = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  if (naive && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)) {
    const parsed = new Date(`${naive[1]}T${naive[2]}Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function isInvalidDriveAuth(err) {
  const status = Number(err?.status) || 0;
  const msg = String(err?.message || err || '');
  return status === 401
    || /invalid authentication|invalid credentials|unauthenticated|invalid token|authError/i.test(msg);
}

export function driveAuthExpiredMessage() {
  return 'Phiên Google Drive đã hết hạn. Vào Cài đặt → Google Drive, ngắt kết nối rồi kết nối lại.';
}

function expirySqlFromSeconds(expiresIn) {
  const expiry = new Date(Date.now() + (Number(expiresIn) || 3600) * 1000);
  return expiry.toISOString().slice(0, 19).replace('T', ' ');
}

async function fetchGoogleEmail(accessToken) {
  const resp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!resp.ok) return '';
  const profile = await resp.json();
  return profile.email || '';
}

export async function saveDriveTokens(userId, tokenData, googleEmail) {
  const expiry = new Date(Date.now() + (tokenData.expires_in || 3600) * 1000);
  const expirySql = expiry.toISOString().slice(0, 19).replace('T', ' ');

  await query(
    `INSERT INTO google_drive_tokens
       (user_id, access_token, refresh_token, token_expiry, google_email)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       access_token = VALUES(access_token),
       refresh_token = IF(VALUES(refresh_token) != '', VALUES(refresh_token), refresh_token),
       token_expiry = VALUES(token_expiry),
       google_email = VALUES(google_email),
       updated_at = CURRENT_TIMESTAMP`,
    [
      userId,
      tokenData.access_token,
      tokenData.refresh_token || '',
      expirySql,
      googleEmail,
    ],
  );
}

export async function getDriveTokenRow(userId) {
  return queryOne(
    `SELECT access_token, refresh_token, token_expiry, google_email
     FROM google_drive_tokens WHERE user_id = ? LIMIT 1`,
    [userId],
  );
}

export async function deleteDriveTokens(userId) {
  const row = await getDriveTokenRow(userId);
  await revokeGoogleToken(row?.refresh_token || row?.access_token);
  await query('DELETE FROM google_drive_tokens WHERE user_id = ?', [userId]);
}

export async function getValidAccessToken(userId, { forceRefresh = false } = {}) {
  const row = await getDriveTokenRow(userId);
  if (!row?.access_token && !row?.refresh_token) return null;

  let accessToken = row.access_token || '';
  const expiry = parseTokenExpiry(row.token_expiry);
  const expired = !expiry || expiry.getTime() - Date.now() < 60_000;
  const needsRefresh = forceRefresh || expired;

  if (needsRefresh && row.refresh_token) {
    const refreshed = await refreshGoogleToken(row.refresh_token);
    if (refreshed?.access_token) {
      accessToken = refreshed.access_token;
      await query(
        `UPDATE google_drive_tokens
         SET access_token = ?, token_expiry = ?, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = ?`,
        [accessToken, expirySqlFromSeconds(refreshed.expires_in), userId],
      );
      return accessToken;
    }
    if (forceRefresh || expired) return null;
  }

  if (!accessToken || (expired && !row.refresh_token)) return null;
  return accessToken;
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export async function uploadBufferToDriveFolder(accessToken, fileName, buffer, options = {}) {
  const mimeType = options.mimeType || 'application/octet-stream';
  const metadata = { name: fileName, mimeType };
  if (options.parentId) metadata.parents = [options.parentId];
  const boundary = '-------phamgia_boundary';
  const metaJson = JSON.stringify(metadata);
  const prefix = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaJson}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    'utf8',
  );
  const suffix = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  const body = Buffer.concat([prefix, buffer, suffix]);

  const uploadResp = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,mimeType,webViewLink,webContentLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(body.length),
      },
      body,
    },
  );

  if (!uploadResp.ok) {
    const errText = await uploadResp.text().catch(() => '');
    console.error('Drive upload failed:', uploadResp.status, errText);
    const err = new Error(errText || `Drive HTTP ${uploadResp.status}`);
    err.status = uploadResp.status;
    if (uploadResp.status === 401) throw err;
    return null;
  }

  const data = await uploadResp.json();
  if (data.mimeType === 'application/vnd.google-apps.spreadsheet') {
    console.warn('Drive converted xlsx to Google Sheets:', data.id);
  }
  return data;
}

export async function uploadBufferToDrive(accessToken, fileName, buffer) {
  return uploadBufferToDriveFolder(accessToken, fileName, buffer, { mimeType: XLSX_MIME });
}

export async function uploadDocxToDriveFolder(accessToken, fileName, buffer, parentId) {
  return uploadBufferToDriveFolder(accessToken, fileName, buffer, {
    mimeType: DOCX_MIME,
    parentId,
  });
}

export async function uploadXlsxToDriveFolder(accessToken, fileName, buffer, parentId) {
  return uploadBufferToDriveFolder(accessToken, fileName, buffer, {
    mimeType: XLSX_MIME,
    parentId,
  });
}

export async function completeOAuth(code, redirectUri) {
  const tokenData = await exchangeCodeForTokens(code, redirectUri || googleRedirectUri());
  if (!tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
  }
  const googleEmail = await fetchGoogleEmail(tokenData.access_token);
  return { tokenData, googleEmail };
}

export async function uploadExcelToUserDrive(userId, fileName, buffer) {
  if (!userId) return null;
  const accessToken = await getValidAccessToken(userId);
  if (!accessToken) return null;
  const result = await uploadBufferToDrive(accessToken, fileName, buffer);
  if (!result?.id) return null;
  // Link tải trực tiếp file .xlsx (không mở Google Sheets editor)
  return result.webContentLink || `https://drive.google.com/uc?export=download&id=${result.id}`;
}

export const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

export function isDriveFolder(file) {
  return Boolean(file?.id) && file.mimeType === FOLDER_MIME && file.trashed !== true;
}

export function foldDriveName(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function driveNamesEqual(a, b) {
  return foldDriveName(a) === foldDriveName(b);
}

function driveEscape(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

async function driveFetch(accessToken, url, { method = 'GET', body } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  let resp;
  try {
    resp = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error('Google Drive hết thời gian chờ');
      timeoutErr.status = 504;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
  const text = await resp.text().catch(() => '');
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!resp.ok) {
    const msg = data?.error?.message || data?.error_description || text || `Drive HTTP ${resp.status}`;
    const err = new Error(msg);
    err.status = resp.status;
    err.code = data?.error?.errors?.[0]?.reason || data?.error?.status;
    throw err;
  }
  return data;
}

function withDriveQuery(base, path, qs) {
  const url = new URL(`${base}${String(path || '').replace(/^\//, '')}`);
  if (qs) {
    for (const [k, v] of Object.entries(qs)) {
      if (v != null && v !== '') url.searchParams.set(k, String(v));
    }
  }
  return url;
}

export async function driveApi(accessToken, path, { method = 'GET', query: qs, body } = {}) {
  return driveFetch(accessToken, withDriveQuery('https://www.googleapis.com/drive/v3/', path, qs), { method, body });
}

async function driveApiV2(accessToken, path, { method = 'GET', query: qs, body } = {}) {
  return driveFetch(accessToken, withDriveQuery('https://www.googleapis.com/drive/v2/', path, qs), { method, body });
}

function mapV2File(item) {
  if (!item?.id) return null;
  const parents = (item.parents || [])
    .map((p) => (typeof p === 'string' ? p : p?.id))
    .filter(Boolean);
  return {
    id: item.id,
    name: item.title || item.name,
    mimeType: item.mimeType,
    parents,
    trashed: item.labels?.trashed === true || item.trashed === true,
    createdTime: item.createdDate || item.createdTime,
    webViewLink: item.alternateLink || item.webViewLink,
    shortcutDetails: item.shortcutDetails,
  };
}

/** Drive v3 files.list often ignores `q`; v2 listing still honors parent filters. */
export async function listChildrenV2(accessToken, parentId, maxFiles = 50) {
  const parent = parentId || 'root';
  const items = [];
  let pageToken = '';
  const limit = Math.max(1, Number(maxFiles) || 50);
  do {
    const data = await driveApiV2(accessToken, 'files', {
      qs: {
        q: `'${driveEscape(parent)}' in parents and trashed=false`,
        maxResults: String(Math.max(1, Math.min(100, limit - items.length))),
        fields: 'nextPageToken,items(id,title,mimeType,parents(id),labels(trashed),createdDate,alternateLink)',
        ...(pageToken ? { pageToken } : {}),
      },
    });
    for (const raw of data.items || []) {
      const file = mapV2File(raw);
      if (file?.id && file.trashed !== true) items.push(file);
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken && items.length < limit);
  return items;
}

export async function getDriveFile(accessToken, fileId, fields = 'id,name,mimeType,webViewLink,trashed,parents,createdTime,shortcutDetails') {
  if (!fileId) return null;
  try {
    return await driveApi(accessToken, `files/${fileId}`, { qs: { fields, supportsAllDrives: 'true' } });
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

async function getFilesByIds(accessToken, ids) {
  const out = [];
  const chunkSize = 6;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const files = await Promise.all(chunk.map((id) => getDriveFile(accessToken, id).catch(() => null)));
    for (const file of files) {
      if (file?.id && file.trashed !== true) out.push(file);
    }
  }
  return out;
}

/**
 * Drive v2 children.list — actual children of a folder ID.
 * v3 files.list often ignores `q` and returns unrelated recent files.
 */
export async function listChildrenEndpoint(accessToken, parentId, maxFiles = 50) {
  let parent = parentId || 'root';
  if (parent === 'root') {
    const root = await getDriveFile(accessToken, 'root', 'id,name');
    if (root?.id) parent = root.id;
  }
  const ids = [];
  let pageToken = '';
  const limit = Math.max(1, Number(maxFiles) || 50);
  do {
    const data = await driveApiV2(accessToken, `files/${parent}/children`, {
      qs: {
        maxResults: String(Math.max(1, Math.min(100, limit - ids.length))),
        fields: 'nextPageToken,items(id)',
        ...(pageToken ? { pageToken } : {}),
      },
    });
    for (const item of data.items || []) {
      if (item?.id) ids.push(item.id);
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken && ids.length < limit);
  return getFilesByIds(accessToken, ids);
}

async function listDriveFiles(accessToken, q, pageSize = 50, maxFiles = 50, extraQs = {}) {
  const files = [];
  let pageToken = '';
  const limit = Math.max(1, Number(maxFiles) || 50);
  const { supportsAllDrives = 'true', ...rest } = extraQs;
  do {
    const data = await driveApi(accessToken, 'files', {
      qs: {
        q,
        pageSize: String(Math.max(1, Math.min(pageSize, limit - files.length))),
        fields: 'nextPageToken,files(id,name,parents,mimeType,trashed,shortcutDetails,webViewLink,createdTime)',
        ...rest,
        ...(supportsAllDrives && supportsAllDrives !== 'false'
          ? { supportsAllDrives: String(supportsAllDrives) }
          : {}),
        ...(pageToken ? { pageToken } : {}),
      },
    });
    files.push(...(data.files || []).filter((f) => f?.id && f.trashed !== true));
    pageToken = data.nextPageToken || '';
  } while (pageToken && files.length < limit);
  return files;
}

const MY_DRIVE_LIST_QS = {
  corpora: 'user',
  spaces: 'drive',
  orderBy: 'folder,name',
  supportsAllDrives: 'false',
};

export async function listMyDriveItems(accessToken, maxFiles = 200) {
  try {
    return await listDriveFiles(
      accessToken,
      `'root' in parents and trashed=false`,
      100,
      maxFiles,
      MY_DRIVE_LIST_QS,
    );
  } catch (err) {
    console.warn('listMyDriveItems fallback:', err.message || err);
    return listDriveFiles(
      accessToken,
      `'root' in parents and trashed=false`,
      100,
      maxFiles,
      { corpora: 'user', spaces: 'drive', supportsAllDrives: 'false' },
    );
  }
}

function uniqueById(files) {
  const seen = new Set();
  const out = [];
  for (const f of files || []) {
    if (!f?.id || seen.has(f.id)) continue;
    seen.add(f.id);
    out.push(f);
  }
  return out;
}

function queryLooksHonored(files, expectedName) {
  if (!files.length) return true;
  if (files.length > 20) return false;
  if (!expectedName) return files.length <= 20;
  return files.every((f) => driveNamesEqual(f.name, expectedName));
}

function looksLikeGlobalFolderDump(files) {
  if ((files || []).length >= 40) return true;
  const names = (files || []).map((f) => foldDriveName(f.name));
  const hasYear = names.some((n) => /^\d{4}$/.test(n));
  const hasHopDong = names.includes(foldDriveName('Hợp đồng'));
  const hasBV = names.includes('bv');
  const hasDauRa = names.includes(foldDriveName('Đầu ra'));
  if (hasYear && hasHopDong && (hasBV || hasDauRa)) return true;
  const contractLike = (files || []).filter((f) => /^\d{1,2}\s+\S+/.test(String(f.name || ''))).length;
  return contractLike >= 3;
}

export async function searchDriveFolders(accessToken, q, pageSize = 50, maxFiles = 50) {
  const files = await listDriveFiles(accessToken, q, pageSize, maxFiles);
  return files.filter((f) => isDriveFolder(f));
}

export async function resolveToFolder(accessToken, fileOrId) {
  if (!fileOrId) return null;
  let file = typeof fileOrId === 'string'
    ? await getDriveFile(accessToken, fileOrId)
    : fileOrId;
  if (!file?.id || file.trashed === true) return null;
  if (!file.mimeType) {
    file = await getDriveFile(accessToken, file.id) || file;
  }
  if (file.mimeType === SHORTCUT_MIME) {
    const targetId = file.shortcutDetails?.targetId
      || (await getDriveFile(accessToken, file.id, 'id,shortcutDetails'))?.shortcutDetails?.targetId;
    if (!targetId) return null;
    const target = await getDriveFile(accessToken, targetId);
    return isDriveFolder(target) ? target : null;
  }
  if (isDriveFolder(file)) return file;
  if (file.id && !file.mimeType) {
    const again = await getDriveFile(accessToken, file.id);
    return isDriveFolder(again) ? again : null;
  }
  return null;
}

export async function listDirectItems(accessToken, parentId, maxFiles = 25, { strict = true } = {}) {
  const parent = parentId || 'root';
  const isRoot = parent === 'root';
  const limit = isRoot ? Math.max(Number(maxFiles) || 25, 100) : maxFiles;

  try {
    const children = await listChildrenEndpoint(accessToken, parent, limit);
    return children;
  } catch (err) {
    console.warn('listChildrenEndpoint:', parent, err.message || err);
  }

  let files = [];
  try {
    files = await listDriveFiles(
      accessToken,
      `'${driveEscape(parent)}' in parents and trashed=false`,
      isRoot ? 100 : maxFiles,
      limit,
      isRoot ? MY_DRIVE_LIST_QS : {},
    );
  } catch (err) {
    console.warn('listDirectItems v3:', err.message || err);
  }
  const withParent = files.filter((f) => (f.parents || []).includes(parent));
  const v3Trusted = withParent.length
    ? withParent
    : (!looksLikeGlobalFolderDump(files) && files.length && files.length <= 25 ? files : []);
  if (v3Trusted.length) return v3Trusted;

  try {
    const v2 = await listChildrenV2(accessToken, parent, limit);
    if (v2.length && !looksLikeGlobalFolderDump(v2)) return v2;
    if (v2.length) return v2;
  } catch (err) {
    console.warn('listChildrenV2:', err.message || err);
  }

  if (!strict && files.length && !looksLikeGlobalFolderDump(files)) return files;
  return [];
}

export async function findFoldersByNames(accessToken, names) {
  const wanted = [...new Set((names || []).map((n) => String(n || '').trim()).filter(Boolean))];
  if (!wanted.length) return [];
  const matches = [];
  const queries = [];
  for (const name of wanted) {
    const escaped = driveEscape(name);
    queries.push(`name='${escaped}' and trashed=false`);
    queries.push(`name='${escaped}' and mimeType='${FOLDER_MIME}' and trashed=false`);
    queries.push(`name contains '${escaped}' and trashed=false`);
  }
  for (const q of queries) {
    const files = await listDriveFiles(accessToken, q, 50, 50, {
      corpora: 'user',
      spaces: 'drive',
    });
    const hit = files.filter((f) => wanted.some((n) => driveNamesEqual(f.name, n)));
    if (!hit.length) continue;
    for (const f of hit) {
      const resolved = await resolveToFolder(accessToken, f.id || f);
      if (resolved) matches.push(resolved);
      else if (f.id) matches.push(f);
    }
    if (matches.length) break;
  }
  return uniqueById(matches);
}

export async function findFolderByNames(accessToken, names) {
  const found = await findFoldersByNames(accessToken, names);
  return found[0] || null;
}

export async function listChildFolders(accessToken, parentId) {
  const items = await listDirectItems(accessToken, parentId, 80);
  return items.filter((f) => isDriveFolder(f));
}

function foldersNamed(files, want) {
  return uniqueById((files || []).filter((f) => isDriveFolder(f) && driveNamesEqual(f.name, want)));
}

function sortOldestFirst(files) {
  return [...(files || [])].sort((a, b) =>
    String(a.createdTime || '').localeCompare(String(b.createdTime || '')),
  );
}

export async function findAllFoldersNamed(accessToken, name, maxFiles = 100) {
  const want = String(name || '').trim();
  if (!want) return [];
  const files = await listDriveFiles(
    accessToken,
    `name='${driveEscape(want)}' and mimeType='${FOLDER_MIME}' and trashed=false`,
    100,
    maxFiles,
  );
  return foldersNamed(files, want);
}

export async function moveToParent(accessToken, fileId, parentId) {
  if (!fileId || !parentId || parentId === 'root') {
    return getDriveFile(accessToken, fileId);
  }
  const current = await getDriveFile(accessToken, fileId);
  const prev = (current?.parents || []).filter((p) => p !== parentId);
  try {
    return await driveApi(accessToken, `files/${fileId}`, {
      method: 'PATCH',
      qs: {
        addParents: parentId,
        ...(prev.length ? { removeParents: prev.join(',') } : {}),
        supportsAllDrives: 'true',
        fields: 'id,name,mimeType,parents,webViewLink,trashed,createdTime',
      },
    });
  } catch (err) {
    console.warn('moveToParent:', err.message || err);
    return getDriveFile(accessToken, fileId);
  }
}

export async function findChildFolder(accessToken, parentId, name) {
  const want = String(name || '').trim();
  if (!want || !parentId) return null;

  const direct = await listDirectItems(accessToken, parentId, 50);
  const local = foldersNamed(direct, want);
  if (local.length) return sortOldestFirst(local)[0];

  const queried = await listDriveFiles(
    accessToken,
    `'${driveEscape(parentId)}' in parents and name='${driveEscape(want)}' and mimeType='${FOLDER_MIME}' and trashed=false`,
    50,
    50,
  );
  const named = foldersNamed(queried, want);
  const underParent = named.filter((f) => (f.parents || []).includes(parentId));
  if (underParent.length) return sortOldestFirst(underParent)[0];
  if (named.length && queryLooksHonored(queried, want)) return sortOldestFirst(named)[0];
  return null;
}

export async function createDriveFolder(accessToken, name, parentId) {
  let parent = parentId || undefined;
  if (parent && parent !== 'root') {
    const real = await resolveToFolder(accessToken, parent);
    parent = real?.id || parent;
  }
  const created = await driveApi(accessToken, 'files', {
    method: 'POST',
    qs: { fields: 'id,name,mimeType,webViewLink,parents', supportsAllDrives: 'true' },
    body: {
      name,
      mimeType: FOLDER_MIME,
      parents: parent ? [parent] : undefined,
    },
  });
  if (!isDriveFolder(created)) {
    const err = new Error('Google Drive trả về file không phải thư mục');
    err.status = 500;
    throw err;
  }
  if (parent && parent !== 'root') {
    const parents = created.parents || [];
    if (!parents.length || !parents.includes(parent)) {
      const moved = await moveToParent(accessToken, created.id, parent);
      if (isDriveFolder(moved)) return moved;
    }
  }
  return created;
}

/** Chia sẻ folder cho email khác (Drive 404 nếu mở bằng tài khoản không có quyền). */
export async function shareDriveFile(accessToken, fileId, email, role = 'writer') {
  const address = String(email || '').trim().toLowerCase();
  if (!fileId || !address || !address.includes('@')) return false;
  try {
    await driveApi(accessToken, `files/${fileId}/permissions`, {
      method: 'POST',
      qs: {
        supportsAllDrives: 'true',
        sendNotificationEmail: 'false',
      },
      body: {
        type: 'user',
        role,
        emailAddress: address,
      },
    });
    return true;
  } catch (err) {
    const msg = String(err?.message || '');
    if (err?.status === 400 || err?.status === 409 || /already|exists|owner/i.test(msg)) {
      return true;
    }
    console.warn('shareDriveFile:', address, err.message || err);
    return false;
  }
}

export async function renameDriveFile(accessToken, fileId, name) {
  return driveApi(accessToken, `files/${fileId}`, {
    method: 'PATCH',
    qs: { fields: 'id,name,webViewLink,trashed,parents', supportsAllDrives: 'true' },
    body: { name },
  });
}

export async function ensureChildFolder(accessToken, parentId, name, { fallbackRoot = true } = {}) {
  let parent = parentId || 'root';
  if (parent !== 'root') {
    const parentFile = await resolveToFolder(accessToken, parent);
    if (!isDriveFolder(parentFile)) {
      if (!fallbackRoot) {
        const err = new Error('Thư mục cha không hợp lệ trên Google Drive');
        err.status = 400;
        throw err;
      }
      parent = 'root';
    } else {
      parent = parentFile.id;
    }
  }
  const existing = await findChildFolder(accessToken, parent, name);
  if (isDriveFolder(existing) && driveNamesEqual(existing.name, name)) {
    return { ...existing, created: false };
  }
  const created = await createDriveFolder(accessToken, name, parent);
  return { ...created, created: true };
}

/** Sao chép một file Drive sang thư mục đích (không đệ quy). */
export async function copyDriveFile(accessToken, fileId, { name, parents } = {}) {
  return driveApi(accessToken, `files/${fileId}/copy`, {
    method: 'POST',
    qs: {
      fields: 'id,name,mimeType,parents,webViewLink',
      supportsAllDrives: 'true',
    },
    body: {
      ...(name ? { name } : {}),
      ...(parents?.length ? { parents } : {}),
    },
  });
}

/**
 * Sao chép toàn bộ nội dung thư mục nguồn → đích (file + thư mục con).
 * Thư mục cùng tên được gộp; file cùng tên trong cùng cấp được bỏ qua.
 */
export async function copyDriveFolderContents(
  accessToken,
  sourceFolderId,
  destFolderId,
  { depth = 0, maxDepth = 8 } = {},
) {
  if (!sourceFolderId || !destFolderId || sourceFolderId === destFolderId) {
    return { copied: 0, folders: 0 };
  }
  if (depth > maxDepth) return { copied: 0, folders: 0 };

  const items = await listDirectItems(accessToken, sourceFolderId, 200);
  const destItems = await listDirectItems(accessToken, destFolderId, 200);
  const destNameKeys = new Set(
    (destItems || [])
      .filter((f) => !isDriveFolder(f))
      .map((f) => String(f.name || '').trim().toLowerCase())
      .filter(Boolean),
  );

  let copied = 0;
  let folders = 0;

  for (const item of items || []) {
    if (!item?.id) continue;
    if (isDriveFolder(item)) {
      try {
        const child = await ensureChildFolder(accessToken, destFolderId, item.name, {
          fallbackRoot: false,
        });
        folders += 1;
        const nested = await copyDriveFolderContents(accessToken, item.id, child.id, {
          depth: depth + 1,
          maxDepth,
        });
        copied += nested.copied;
        folders += nested.folders;
      } catch (err) {
        console.warn('copyDriveFolderContents folder:', item.name, err.message || err);
      }
      continue;
    }

    const key = String(item.name || '').trim().toLowerCase();
    if (key && destNameKeys.has(key)) continue;
    try {
      await copyDriveFile(accessToken, item.id, {
        name: item.name,
        parents: [destFolderId],
      });
      copied += 1;
      if (key) destNameKeys.add(key);
    } catch (err) {
      console.warn('copyDriveFile failed:', item.name, err.message || err);
    }
  }

  return { copied, folders };
}
