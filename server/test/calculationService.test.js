import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateNutritionResults, validateRuleConfig } from '../src/calculationService.js';

// Synthetic configuration for arithmetic and contract tests only. It is not a
// recommended clinical rule and is never installed as an active database rule.
const testRule = {
  code: 'TEST-ONLY',
  version: 1,
  config_json: {
    bmi_categories: [
      { label: 'test-low', min: 0, max: 18.5 },
      { label: 'test-middle', min: 18.5, max: 25 },
      { label: 'test-high', min: 25, max: null },
    ],
    anomaly: { method: 'change_percent', threshold: 25 },
    risk_score: {
      missing_metric_policy: 'zero_contribution',
      factors: [
        { metric_code: 'bmi', operator: 'gt', value: 30, weight: 50 },
        { metric_code: 'anomaly', operator: 'truthy', weight: 50 },
      ],
      bands: [
        { min: 0, max: 50, label: 'test-low-risk', priority: 'low', sla_days: 14, follow_up: false },
        { min: 50, max: 100, label: 'test-high-risk', priority: 'high', sla_days: 3, follow_up: true },
      ],
    },
    data_completeness_fields: ['height_cm', 'weight_kg'],
  },
};

const check = (overrides = {}) => calculateNutritionResults({
  measurements: { height_cm: 180, weight_kg: 80, waist_cm: 90, activity_factor: 1.2 },
  employee: { sex: 'male', birth_date: '1990-12-01' },
  checkedAt: '2026-12-08',
  history: [
    { checked_at: '2026-11-08', weight_kg: 79 },
    { checked_at: '2026-10-08', weight_kg: 78 },
  ],
  rule: testRule,
  ...overrides,
});

const metric = (result, code) => result.results.find((item) => item.metric_code === code);

test('validates rule structure and explicit thresholds', () => {
  assert.equal(validateRuleConfig(testRule.config_json), true);
  assert.throws(() => validateRuleConfig({ ...testRule.config_json, anomaly: null }), /anomali/);
});

test('computes BMI, Mifflin-St Jeor BMR, TDEE, waist ratio, and completeness', () => {
  const result = check();
  assert.equal(metric(result, 'bmi').value, 80 / 1.8 ** 2);
  assert.equal(metric(result, 'bmr').value, 1750);
  assert.equal(metric(result, 'tdee').value, 2100);
  assert.equal(metric(result, 'waist_height_ratio').value, 0.5);
  assert.equal(metric(result, 'data_completeness').value, 100);
});

test('returns null weight-change for a zero baseline without blocking other metrics', () => {
  const result = check({ history: [{ checked_at: '2026-11-08', weight_kg: 0 }] });
  assert.equal(metric(result, 'weight_change').value, null);
  assert.equal(metric(result, 'weight_change').calculation_status, 'unavailable');
  assert.equal(metric(result, 'bmi').calculation_status, 'computed');
  assert.equal(metric(result, 'bmr').calculation_status, 'computed');
});

test('computes monthly moving average and six-month linear trend details', () => {
  const result = check();
  const trend = metric(result, 'trend');
  assert.ok(Math.abs(trend.breakdown_json.moving_average_3_month - 79) < 1e-12);
  assert.ok(Math.abs(trend.breakdown_json.slope_kg_per_month - 1) < 1e-12);
  assert.equal(trend.breakdown_json.r_squared, 1);
});

test('flags an approved-configured weight-change anomaly and creates its follow-up', () => {
  const result = check({
    measurements: { height_cm: 180, weight_kg: 110, waist_cm: 120, activity_factor: 1.2 },
    history: [{ checked_at: '2026-11-08', weight_kg: 80 }, { checked_at: '2026-10-08', weight_kg: 79 }],
  });
  assert.equal(metric(result, 'anomaly').value, 1);
  assert.equal(result.follow_up.required, true);
  assert.equal(result.follow_up.priority, 'high');
  assert.equal(result.follow_up.sla_days, 3);
});

test('supports the configured Modified Z-Score and IQR anomaly methods', () => {
  const modified = structuredClone(testRule);
  modified.config_json.anomaly = { method: 'modified_z_score', threshold: 3.5 };
  const modifiedResult = check({
    rule: modified,
    measurements: { height_cm: 180, weight_kg: 110, waist_cm: 120, activity_factor: 1.2 },
    history: [{ checked_at: '2026-11-08', weight_kg: 80 }, { checked_at: '2026-10-08', weight_kg: 81 }, { checked_at: '2026-09-08', weight_kg: 82 }],
  });
  assert.equal(metric(modifiedResult, 'anomaly').value, 1);

  const iqr = structuredClone(testRule);
  iqr.config_json.anomaly = { method: 'iqr', threshold: 1.5 };
  const iqrResult = check({
    rule: iqr,
    measurements: { height_cm: 180, weight_kg: 120, waist_cm: 125, activity_factor: 1.2 },
    history: [70, 71, 72, 73].map((weight_kg, index) => ({ checked_at: `2026-${String(index + 8).padStart(2, '0')}-08`, weight_kg })),
  });
  assert.equal(metric(iqrResult, 'anomaly').value, 1);
});

test('blocks risk score when its configured policy requires unavailable indicators', () => {
  const rule = structuredClone(testRule);
  rule.config_json.anomaly = { method: 'modified_z_score', threshold: 3.5 };
  rule.config_json.risk_score.missing_metric_policy = 'block';
  const result = check({ rule, history: [{ checked_at: '2026-11-08', weight_kg: 79 }] });
  assert.equal(metric(result, 'anomaly').calculation_status, 'unavailable');
  assert.equal(metric(result, 'risk_score').calculation_status, 'unavailable');
  assert.equal(result.follow_up.required, false);
});

test('rejects invalid final height and activity factors', () => {
  assert.throws(() => check({ measurements: { height_cm: 0, weight_kg: 80 } }), /Tinggi badan/);
  assert.throws(() => check({ measurements: { height_cm: 180, weight_kg: 80, activity_factor: 1.3 } }), /Faktor aktivitas/);
});

test('accepts PostgreSQL Date values for age and monthly trends', () => {
  const result = check({
    checkedAt: new Date('2026-12-08T10:00:00Z'),
    employee: { sex: 'female', birth_date: '1990-12-09' },
    history: [
      { checked_at: new Date('2026-11-08T10:00:00Z'), weight_kg: 79 },
      { checked_at: new Date('2026-10-08T10:00:00Z'), weight_kg: 78 },
    ],
  });
  assert.equal(result.summary.age_years, 35);
  assert.equal(metric(result, 'bmr').value, 10 * 80 + 6.25 * 180 - 5 * 35 - 161);
  assert.equal(metric(result, 'trend').breakdown_json.slope_kg_per_month, 1);
});

test('classifies exact BMI boundaries before display rounding', () => {
  const atBoundary = check({ measurements: { height_cm: 200, weight_kg: 100, activity_factor: 1.2 } });
  const belowBoundary = check({ measurements: { height_cm: 200, weight_kg: 99.99, activity_factor: 1.2 } });
  assert.equal(metric(atBoundary, 'bmi').category, 'test-high');
  assert.equal(metric(belowBoundary, 'bmi').category, 'test-middle');
});

test('ignores future history and handles missing optional activity', () => {
  const result = check({ measurements: { height_cm: 180, weight_kg: 80 }, history: [
    { checked_at: '2027-01-01', weight_kg: 100 },
    { checked_at: '2026-11-08', weight_kg: 79 },
  ] });
  assert.equal(metric(result, 'tdee').calculation_status, 'unavailable');
  assert.equal(metric(result, 'weight_change').breakdown_json.previous_weight_kg, 79);
  assert.throws(() => check({ checkedAt: '2026-02-30' }), /Tanggal/);
  assert.throws(() => check({ measurements: {} }), /Tinggi/);
});

test('keeps unavailable explanations in JSON, not the 60-character category column', () => {
  const result = check({ employee: { sex: 'other' }, history: [], measurements: { height_cm: 180, weight_kg: 80 } });
  for (const row of result.results.filter((item) => item.calculation_status === 'unavailable')) {
    assert.equal(row.category, null);
    assert.ok(row.breakdown_json.reason, row.metric_code);
  }
  assert.equal(metric(result, 'bmr').calculation_status, 'unavailable');
  const invalid = structuredClone(testRule.config_json);
  invalid.bmi_categories[0].label = 'x'.repeat(61);
  assert.throws(() => validateRuleConfig(invalid), /kategori BMI/);
  const invalidBand = structuredClone(testRule.config_json);
  invalidBand.risk_score.bands[0].label = 'x'.repeat(61);
  assert.throws(() => validateRuleConfig(invalidBand), /Rentang risk score/);
});
