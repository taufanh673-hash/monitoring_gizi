import test from 'node:test';
import assert from 'node:assert/strict';
import { protectAggregate } from '../src/privacy.js';

test('cohort 1-4 suppresses clinical aggregates and distributions', () => {
  const result = protectAggregate({ screened: 4, final_checks: 4, average_bmi: 23, high_risk: 1, bmi_distribution: { A: 4 }, risk_distribution: { High: 1 } }, 4, ['bmi_distribution', 'risk_distribution']);
  assert.equal(result.suppressed, true);
  assert.equal(result.screened, null);
  assert.equal(result.average_bmi, null);
  assert.deepEqual(result.bmi_distribution, {});
  assert.deepEqual(result.risk_distribution, {});
});

test('hides category distributions containing a sub-five cell for large cohorts', () => {
  const result = protectAggregate({ screened: 20, bmi_distribution: { A: 17, B: 3 }, risk_distribution: { low: 10, high: 10 } }, 20, ['bmi_distribution', 'risk_distribution']);
  assert.equal(result.suppressed, false);
  assert.deepEqual(result.bmi_distribution, {});
  assert.deepEqual(result.risk_distribution, { low: 10, high: 10 });
});

test('preserves data when each bucket meets minimum and allows an empty cohort', () => {
  const safe = protectAggregate({ screened: 10, average_bmi: 22, bmi_distribution: { A: 10 } }, 10);
  assert.equal(safe.average_bmi, 22);
  assert.deepEqual(safe.bmi_distribution, { A: 10 });
  assert.equal(protectAggregate({ screened: 0, bmi_distribution: {} }, 0).suppressed, false);
});

test('hides small secondary counts and can apply complementary suppression to totals', () => {
  const secondary = protectAggregate({ screened: 12, high_risk: 2, anomalies: 0, bmi_distribution: { A: 12 } }, 12);
  assert.equal(secondary.high_risk, null);
  assert.equal(secondary.anomalies, 0);
  const total = protectAggregate({ screened: 18, high_risk: 6, bmi_distribution: { A: 18 } }, 18, ['bmi_distribution'], true);
  assert.equal(total.suppressed, true);
  assert.equal(total.screened, null);
  assert.deepEqual(total.bmi_distribution, {});
});
