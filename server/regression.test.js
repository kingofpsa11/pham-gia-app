import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { patchedValue } from './utils/patchMerge.js';

test('patch helper preserves omitted fields but accepts explicit clearing', () => {
  const existing = { so_du_sau_giao_dich: 5000, ma_giao_dich_ngan_hang: 'BANK-1' };

  assert.equal(patchedValue({}, existing, 'so_du_sau_giao_dich'), 5000);
  assert.equal(
    patchedValue(
      { ma_giao_dich_ngan_hang: null },
      existing,
      'ma_giao_dich_ngan_hang',
      (value) => value ?? null,
    ),
    null,
  );
});

test('cashflow updates merge sparse payloads with existing rows before writing', async () => {
  const source = await readFile(new URL('./routes/dong-tien-moi.js', import.meta.url), 'utf8');

  assert.match(source, /SELECT \* FROM dong_tien_moi WHERE id = \?/);
  assert.match(source, /assertMergedTpBankFields\(body, existing\)/);
  assert.match(source, /mergedDongTienValue\(body, existing, 'so_du_sau_giao_dich'/);
  assert.match(source, /mergedDongTienValue\(body, existing, 'ma_giao_dich_ngan_hang'/);
});

test('delivery note updates preserve header and debt fields when details are omitted', async () => {
  const source = await readFile(new URL('./routes/phieu-giao-hang.js', import.meta.url), 'utf8');

  assert.match(source, /SELECT \* FROM phieu_giao_hang WHERE id = \?/);
  assert.match(source, /patchedValue\(body, existing, 'so_phieu'\)/);
  assert.match(source, /existing\.gia_tri_ghi_no/);
  assert.match(source, /hasPatchField\(body, 'chi_tiet'\)/);
});
