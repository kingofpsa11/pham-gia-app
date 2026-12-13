import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeOmittedFields, preserveExistingTimeForSameDate } from './utils/patchMerge.js';
import { DEFAULT_JWT_SECRET, getJwtSecret } from './utils/jwtSecret.js';

test('mergeOmittedFields preserves only omitted persisted fields', () => {
  const existing = {
    so_phieu: 'GH-001',
    nguoi_tao: 'Nguyen Van A',
    gia_tri_ghi_no: 1250000,
    ghi_chu: 'old',
  };

  const merged = mergeOmittedFields(
    { ghi_chu: null, gia_tri_ghi_no: 0 },
    existing,
    ['so_phieu', 'nguoi_tao', 'gia_tri_ghi_no', 'ghi_chu'],
  );

  assert.equal(merged.so_phieu, 'GH-001');
  assert.equal(merged.nguoi_tao, 'Nguyen Van A');
  assert.equal(merged.gia_tri_ghi_no, 0);
  assert.equal(merged.ghi_chu, null);
});

test('preserveExistingTimeForSameDate keeps bank-import transaction time on date-only edits', () => {
  assert.equal(
    preserveExistingTimeForSameDate('2026-09-24', '2026-09-24 14:35:22'),
    '2026-09-24 14:35:22',
  );
  assert.equal(preserveExistingTimeForSameDate('2026-09-25', '2026-09-24 14:35:22'), null);
});

test('getJwtSecret rejects the default production secret', () => {
  const oldNodeEnv = process.env.NODE_ENV;
  const oldJwtSecret = process.env.JWT_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.JWT_SECRET;
    assert.throws(() => getJwtSecret(), /JWT_SECRET/);
    process.env.JWT_SECRET = DEFAULT_JWT_SECRET;
    assert.throws(() => getJwtSecret(), /JWT_SECRET/);
  } finally {
    if (oldNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = oldNodeEnv;
    if (oldJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldJwtSecret;
  }
});
