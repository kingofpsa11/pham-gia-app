import assert from 'node:assert/strict';
import test from 'node:test';

import pool from '../db.js';
import { findReusableHopDongFolder } from './hopDongDrive.js';

test.after(async () => {
  await pool.end();
});

test('contract Drive folder reuse requires an exact folder name match', () => {
  const siblings = [
    { id: 'existing-01', name: '01 Nam Viet - Existing Project' },
    { id: 'existing-02', name: '02 Pidi - Other Project' },
  ];

  assert.equal(
    findReusableHopDongFolder(siblings, '01 New Customer - New Project'),
    null,
  );
});

test('contract Drive folder reuse keeps exact-name reuse', () => {
  const exact = { id: 'folder-01', name: '01 Nam Viet - Existing Project' };
  const siblings = [
    exact,
    { id: 'folder-02', name: '02 Pidi - Other Project' },
  ];

  assert.equal(
    findReusableHopDongFolder(siblings, '01 Nam Viet - Existing Project'),
    exact,
  );
});
