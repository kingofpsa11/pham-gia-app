import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_secret_for_regressions';

const { default: app } = await import('./index.js');
const { mergeOmittedFields, applyExistingTimeToDateOnly } = await import('./utils/patchMerge.js');
const { findDirectYearFolder, findExactDriveFolderByName } = await import('./utils/hopDongDrive.js');

async function withServer(fn) {
  const server = app.listen(0);
  try {
    await new Promise((resolve) => server.once('listening', resolve));
    const { port } = server.address();
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

test('protected API routes reject anonymous requests before touching handlers', async () => {
  await withServer(async (baseUrl) => {
    const dashboard = await fetch(`${baseUrl}/api/dashboard-stats`);
    assert.equal(dashboard.status, 401);

    const tables = await fetch(`${baseUrl}/api/tables`);
    assert.equal(tables.status, 401);

    const exportResp = await fetch(`${baseUrl}/api/xuat-bao-gia-excel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bao_gia_id: 1, mau_key: 'default' }),
    });
    assert.equal(exportResp.status, 401);
  });
});

test('/api/tables requires an admin token', async () => {
  const token = jwt.sign({ id: 7, email: 'staff@example.com', role: 'staff' }, process.env.JWT_SECRET);

  await withServer(async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/tables`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(resp.status, 403);
  });
});

test('Google Drive OAuth callback remains public', async () => {
  await withServer(async (baseUrl) => {
    const resp = await fetch(`${baseUrl}/api/google-drive/callback`, { redirect: 'manual' });
    assert.equal(resp.status, 302);
    assert.match(resp.headers.get('location') || '', /drive_error=invalid_state/);
  });
});

test('sparse patches preserve existing persisted fields and date-only edits keep time', () => {
  const existing = {
    ngay_giao_dich: '2026-12-05 14:15:16',
    so_du_sau_giao_dich: 123456,
    ma_giao_dich_ngan_hang: 'BANK-123',
    chieu_tien: 'chi',
  };

  const merged = mergeOmittedFields({ ngay_giao_dich: '2026-12-06', ghi_chu: 'updated' }, existing, [
    'ngay_giao_dich',
    'so_du_sau_giao_dich',
    'ma_giao_dich_ngan_hang',
    'chieu_tien',
    'ghi_chu',
  ]);

  assert.equal(merged.so_du_sau_giao_dich, 123456);
  assert.equal(merged.ma_giao_dich_ngan_hang, 'BANK-123');
  assert.equal(merged.chieu_tien, 'chi');
  assert.equal(applyExistingTimeToDateOnly(merged.ngay_giao_dich, existing.ngay_giao_dich), '2026-12-06 14:15:16');
});

test('Drive folder helpers only reuse direct/exact matches', () => {
  const folders = [
    { id: 'unrelated-year', name: '2026', mimeType: 'application/vnd.google-apps.folder', parents: ['other-root'] },
    { id: 'direct-year', name: '2026', mimeType: 'application/vnd.google-apps.folder', parents: ['pham-gia-root'] },
  ];
  assert.equal(findDirectYearFolder(folders, '2026', 'pham-gia-root')?.id, 'direct-year');
  assert.equal(findDirectYearFolder(folders.slice(0, 1), '2026', 'pham-gia-root'), undefined);

  const contractFolders = [
    { id: 'old', name: '01 Other Customer', mimeType: 'application/vnd.google-apps.folder', parents: ['hop-dong'] },
    { id: 'wanted', name: '01 Pham Gia - New Project', mimeType: 'application/vnd.google-apps.folder', parents: ['hop-dong'] },
  ];
  assert.equal(findExactDriveFolderByName(contractFolders, '01 Pham Gia - New Project')?.id, 'wanted');
  assert.equal(findExactDriveFolderByName(contractFolders, '01 Pham Gia'), undefined);
});

