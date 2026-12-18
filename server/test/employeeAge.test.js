import test from 'node:test';
import assert from 'node:assert/strict';
import { employeeAgeAtDate } from '../../src/utils/employeeAge.js';

test('age follows the examination date and birthday', () => {
  assert.equal(employeeAgeAtDate('1990-12-16', '2026-12-15'), 35);
  assert.equal(employeeAgeAtDate('1990-12-16', '2026-12-16'), 36);
  assert.equal(employeeAgeAtDate('1990-12-16', '2025-12-16'), 35);
});

test('missing, invalid and future birth dates remain unavailable', () => {
  assert.equal(employeeAgeAtDate(null, '2026-12-15'), null);
  assert.equal(employeeAgeAtDate('1990-02-30', '2026-12-15'), null);
  assert.equal(employeeAgeAtDate('2027-01-01', '2026-12-15'), null);
  assert.equal(employeeAgeAtDate('1990-01-01', ''), null);
});
