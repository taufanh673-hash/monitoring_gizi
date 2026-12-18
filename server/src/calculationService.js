const activityFactors = new Set([1.2, 1.375, 1.55, 1.725, 1.9]);
const measurementCodes = new Set(['height_cm', 'weight_kg', 'waist_cm', 'activity_factor']);
const factorMetrics = new Set(['bmi', 'bmi_category', 'bmr', 'tdee', 'weight_change', 'waist_height_ratio', 'trend', 'anomaly']);
const operators = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'truthy']);
const priorities = new Set(['low', 'medium', 'high', 'urgent']);

const unavailable = (metricCode, formulaVersion, reason, breakdown = {}) => ({
  metric_code: metricCode,
  value: null,
  category: null,
  calculation_status: 'unavailable',
  formula_version: formulaVersion,
  breakdown_json: { reason, ...breakdown },
});

const computed = (metricCode, value, category, formulaVersion, breakdown = {}) => ({
  metric_code: metricCode,
  value: Number.isFinite(value) ? value : null,
  category: category || null,
  calculation_status: Number.isFinite(value) ? 'computed' : 'unavailable',
  formula_version: formulaVersion,
  breakdown_json: breakdown,
});

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

// PostgreSQL drivers may return DATE and timestamptz as Date objects.
function dateKey(value) {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString().slice(0, 10) : null;
  const match = String(value ?? '').match(/^(\d{4}-\d{2}-\d{2})(?:$|T| )/);
  if (!match) return null;
  const parsed = new Date(`${match[1]}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === match[1] ? match[1] : null;
}

function ageOnDate(birthDate, checkedAt) {
  if (!birthDate || !checkedAt) return null;
  const birth = new Date(`${dateKey(birthDate)}T00:00:00Z`);
  const check = new Date(`${dateKey(checkedAt)}T00:00:00Z`);
  if (!Number.isFinite(birth.getTime()) || !Number.isFinite(check.getTime()) || birth > check) return null;
  let age = check.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday = check.getUTCMonth() < birth.getUTCMonth()
    || (check.getUTCMonth() === birth.getUTCMonth() && check.getUTCDate() < birth.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

function percentile(sorted, probability) {
  const position = (sorted.length - 1) * probability;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function monthIndex(value) {
  const date = new Date(`${dateKey(value)}T00:00:00Z`);
  return Number.isFinite(date.getTime()) ? date.getUTCFullYear() * 12 + date.getUTCMonth() : null;
}

function uniqueMonths(items, key) {
  const seen = new Set();
  return items.filter((item) => {
    const month = item[key];
    if (seen.has(month)) return false;
    seen.add(month);
    return true;
  });
}

function linearTrend(points) {
  if (points.length < 3) return null;
  const xMean = points.reduce((sum, point) => sum + point.x, 0) / points.length;
  const yMean = points.reduce((sum, point) => sum + point.y, 0) / points.length;
  const numerator = points.reduce((sum, point) => sum + (point.x - xMean) * (point.y - yMean), 0);
  const denominator = points.reduce((sum, point) => sum + (point.x - xMean) ** 2, 0);
  if (!denominator) return null;
  const slope = numerator / denominator;
  const intercept = yMean - slope * xMean;
  const total = points.reduce((sum, point) => sum + (point.y - yMean) ** 2, 0);
  const residual = points.reduce((sum, point) => sum + (point.y - (intercept + slope * point.x)) ** 2, 0);
  const rSquared = total === 0 ? 1 : Math.max(0, Math.min(1, 1 - residual / total));
  return { slope, intercept, r_squared: rSquared, points: points.length };
}

function assertRuleConfig(config) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Konfigurasi aturan harus berupa objek JSON.');
  if (!Array.isArray(config.bmi_categories) || !config.bmi_categories.length) throw new Error('Aturan BMI belum memiliki kategori.');
  const categories = [...config.bmi_categories].sort((a, b) => Number(a.min) - Number(b.min));
  if (categories.some((item) => typeof item.label !== 'string' || !item.label.trim() || Array.from(item.label).length > 60
      || !Number.isFinite(Number(item.min)) || Number(item.min) < 0
      || (item.max !== null && item.max !== undefined && (!Number.isFinite(Number(item.max)) || Number(item.max) <= Number(item.min))))) {
    throw new Error('Rentang kategori BMI tidak valid.');
  }
  if (Number(categories[0].min) !== 0) throw new Error('Kategori BMI harus mencakup nilai mulai dari 0.');
  for (let i = 0; i < categories.length - 1; i += 1) {
    if (Number(categories[i].max) !== Number(categories[i + 1].min)) throw new Error('Rentang kategori BMI harus berurutan tanpa celah atau tumpang tindih.');
  }
  if (categories.at(-1).max !== null && categories.at(-1).max !== undefined) throw new Error('Kategori BMI terakhir harus memiliki max null.');

  const anomaly = config.anomaly;
  if (!anomaly || !['change_percent', 'modified_z_score', 'iqr'].includes(anomaly.method)
      || !Number.isFinite(Number(anomaly.threshold)) || Number(anomaly.threshold) <= 0) {
    throw new Error('Konfigurasi deteksi anomali memerlukan method dan threshold positif yang disetujui.');
  }
  if (!config.risk_score || !Array.isArray(config.risk_score.factors) || !config.risk_score.factors.length) {
    throw new Error('Faktor dan bobot risk score belum dikonfigurasi.');
  }
  if (!['block', 'zero_contribution'].includes(config.risk_score.missing_metric_policy)) {
    throw new Error('Kebijakan indikator risiko yang belum tersedia harus ditetapkan secara eksplisit.');
  }
  let weightTotal = 0;
  for (const factor of config.risk_score.factors) {
    if (!factorMetrics.has(factor.metric_code) || !operators.has(factor.operator)
        || !Number.isFinite(Number(factor.weight)) || Number(factor.weight) < 0) {
      throw new Error('Definisi faktor risk score tidak valid.');
    }
    if (factor.operator !== 'truthy' && factor.value === undefined) throw new Error(`Nilai pembanding faktor ${factor.metric_code} wajib diisi.`);
    weightTotal += Number(factor.weight);
  }
  if (Math.abs(weightTotal - 100) > 1e-6) throw new Error('Total bobot risk score harus tepat 100.');
  if (!config.risk_score.factors.some((factor) => factor.metric_code === 'anomaly')) {
    throw new Error('Risk score harus memasukkan faktor anomali sesuai SRS.');
  }
  if (!Array.isArray(config.risk_score.bands) || !config.risk_score.bands.length) throw new Error('Rentang kategori dan SLA risk score belum dikonfigurasi.');
  const bands = [...config.risk_score.bands].sort((a, b) => Number(a.min) - Number(b.min));
  if (Number(bands[0].min) !== 0) throw new Error('Rentang risk score harus dimulai dari 0.');
  for (let i = 0; i < bands.length; i += 1) {
    const band = bands[i];
    if (!Number.isFinite(Number(band.min)) || !Number.isFinite(Number(band.max)) || Number(band.max) < Number(band.min)
        || typeof band.label !== 'string' || !band.label.trim() || Array.from(band.label).length > 60 || !priorities.has(band.priority)
        || !Number.isInteger(Number(band.sla_days)) || Number(band.sla_days) < 1 || typeof band.follow_up !== 'boolean') {
      throw new Error('Rentang risk score harus menyertakan kategori, prioritas, SLA, dan status follow-up.');
    }
    if (i < bands.length - 1 && Math.abs(Number(band.max) - Number(bands[i + 1].min)) > 1e-6) throw new Error('Rentang risk score harus berurutan tanpa celah atau tumpang tindih.');
  }
  if (Number(bands.at(-1).max) !== 100) throw new Error('Rentang risk score harus mencakup nilai sampai 100.');
  const required = config.data_completeness_fields;
  if (!Array.isArray(required) || !required.length || required.some((field) => !measurementCodes.has(field))
      || !required.includes('height_cm') || !required.includes('weight_kg')) {
    throw new Error('Field kelengkapan wajib memasukkan tinggi dan berat serta hanya berisi metrik pemeriksaan.');
  }
}

function resolveBmiCategory(bmi, categories) {
  return categories.find((item) => bmi >= Number(item.min)
    && (item.max === null || item.max === undefined || bmi < Number(item.max)))?.label || null;
}

function calculateAnomaly(method, threshold, changePercent, historyWeights, currentWeight) {
  if (method === 'change_percent') {
    if (changePercent === null) return { value: null, status: 'unavailable', reason: 'Data berat sebelumnya belum cukup.' };
    return { value: Math.abs(changePercent) > threshold ? 1 : 0, status: 'computed', method, threshold, observed: changePercent };
  }
  if (method === 'modified_z_score') {
    if (historyWeights.length < 3) return { value: null, status: 'unavailable', reason: 'Minimal tiga data historis diperlukan untuk Modified Z-Score.' };
    const center = median(historyWeights);
    const mad = median(historyWeights.map((weight) => Math.abs(weight - center)));
    if (mad === 0) return { value: null, status: 'unavailable', reason: 'Median absolute deviation bernilai nol.' };
    const score = 0.6745 * (currentWeight - center) / mad;
    return { value: Math.abs(score) > threshold ? 1 : 0, status: 'computed', method, threshold, observed: score, baseline_median: center, median_absolute_deviation: mad };
  }
  if (historyWeights.length < 4) return { value: null, status: 'unavailable', reason: 'Minimal empat data historis diperlukan untuk metode IQR.' };
  const sorted = [...historyWeights].sort((a, b) => a - b);
  const q1 = percentile(sorted, 0.25);
  const q3 = percentile(sorted, 0.75);
  const iqr = q3 - q1;
  return { value: currentWeight < q1 - threshold * iqr || currentWeight > q3 + threshold * iqr ? 1 : 0,
    status: 'computed', method, threshold, observed: currentWeight, q1, q3, iqr };
}

function matchesFactor(value, factor) {
  const threshold = factor.value;
  switch (factor.operator) {
    case 'eq': return value === threshold;
    case 'neq': return value !== threshold;
    case 'gt': return Number(value) > Number(threshold);
    case 'gte': return Number(value) >= Number(threshold);
    case 'lt': return Number(value) < Number(threshold);
    case 'lte': return Number(value) <= Number(threshold);
    case 'truthy': return Boolean(value);
    default: return false;
  }
}

export function validateRuleConfig(config) {
  assertRuleConfig(config);
  return true;
}

export function calculateNutritionResults({ measurements = {}, employee = {}, checkedAt, history = [], rule }) {
  if (!rule?.code || !Number.isInteger(Number(rule.version)) || Number(rule.version) < 1) throw new Error('Versi aturan kalkulasi tidak valid.');
  if (!dateKey(checkedAt)) throw new Error('Tanggal pemeriksaan tidak valid.');
  const config = typeof rule.config_json === 'string' ? JSON.parse(rule.config_json) : rule.config_json;
  assertRuleConfig(config);
  const formulaVersion = `${rule.code}@${rule.version}`;
  const values = Object.fromEntries(Object.entries(measurements).map(([key, value]) => [key, finiteNumber(value)]));
  const height = values.height_cm ?? null;
  const weight = values.weight_kg ?? null;
  values.activity_factor ??= null;
  if (height === null || height <= 0) throw new Error('Tinggi badan harus lebih besar dari 0 cm.');
  if (weight === null || weight <= 0) throw new Error('Berat badan harus lebih besar dari 0 kg.');
  if (values.activity_factor !== null && !activityFactors.has(values.activity_factor)) throw new Error('Faktor aktivitas tidak sesuai daftar yang ditetapkan SRS.');

  const checkDate = dateKey(checkedAt);
  const sortedHistory = history.filter((item) => dateKey(item.checked_at) && dateKey(item.checked_at) <= checkDate)
    .sort((a, b) => dateKey(b.checked_at).localeCompare(dateKey(a.checked_at)));
  const priorWeights = sortedHistory.map((item) => finiteNumber(item.weight_kg)).filter((value) => value !== null && value > 0);
  const previousWeight = finiteNumber(sortedHistory.find((item) => finiteNumber(item.weight_kg) !== null)?.weight_kg);
  const age = ageOnDate(employee.birth_date, checkedAt);
  const bmi = weight / ((height / 100) ** 2);
  const bmiCategory = resolveBmiCategory(bmi, config.bmi_categories);
  const results = [computed('bmi', bmi, bmiCategory, formulaVersion, { height_cm: height, weight_kg: weight })];

  const sex = String(employee.sex || '').toLowerCase();
  if (age === null || !['male', 'female'].includes(sex)) {
    results.push(unavailable('bmr', formulaVersion, 'Usia atau data jenis kelamin untuk rumus Mifflin-St Jeor belum tersedia.', { age_years: age }));
  } else {
    const bmr = 10 * weight + 6.25 * height - 5 * age + (sex === 'male' ? 5 : -161);
    results.push(computed('bmr', bmr, null, formulaVersion, { age_years: age, sex, formula: 'Mifflin-St Jeor' }));
  }
  const bmrResult = results.find((result) => result.metric_code === 'bmr');
  if (bmrResult.value === null || values.activity_factor === null) {
    results.push(unavailable('tdee', formulaVersion, 'BMR atau faktor aktivitas belum tersedia.'));
  } else {
    results.push(computed('tdee', bmrResult.value * values.activity_factor, null, formulaVersion,
      { bmr: bmrResult.value, activity_factor: values.activity_factor }));
  }

  const changePercent = previousWeight === null || previousWeight === 0 ? null : ((weight - previousWeight) / previousWeight) * 100;
  results.push(changePercent === null
    ? unavailable('weight_change', formulaVersion, previousWeight === 0 ? 'Berat sebelumnya bernilai nol; perubahan persen tidak dihitung.' : 'Data berat sebelumnya belum tersedia.')
    : computed('weight_change', changePercent, null, formulaVersion, { previous_weight_kg: previousWeight, current_weight_kg: weight }));
  const waist = values.waist_cm ?? null;
  results.push(waist === null || waist <= 0
    ? unavailable('waist_height_ratio', formulaVersion, 'Lingkar pinggang positif belum tersedia.')
    : computed('waist_height_ratio', waist / height, null, formulaVersion, { waist_cm: waist, height_cm: height }));

  const currentMonth = monthIndex(checkedAt);
  const trendPoints = uniqueMonths([{ checked_at: checkedAt, weight_kg: weight }, ...sortedHistory]
    .map((item) => ({ x: monthIndex(item.checked_at), y: finiteNumber(item.weight_kg) }))
    .filter((point) => point.x !== null && point.y !== null && point.y > 0 && currentMonth - point.x <= 5 && currentMonth >= point.x)
    .sort((a, b) => a.x - b.x), 'x');
  const trend = linearTrend(trendPoints);
  const movingWeights = uniqueMonths([{ checked_at: checkedAt, weight_kg: weight }, ...sortedHistory]
    .map((item) => ({ month: monthIndex(item.checked_at), weight: finiteNumber(item.weight_kg) }))
    .filter((item) => item.month !== null && item.weight !== null && item.weight > 0 && currentMonth - item.month <= 2 && currentMonth >= item.month)
    .sort((a, b) => b.month - a.month), 'month').slice(0, 3);
  const movingAverage = movingWeights.length < 2 ? null : movingWeights.reduce((sum, item) => sum + item.weight, 0) / movingWeights.length;
  results.push(trend === null
    ? unavailable('trend', formulaVersion, 'Minimal tiga pemeriksaan valid dalam enam bulan diperlukan untuk menghitung tren.', { moving_average_3_month: movingAverage, moving_average_points: movingWeights.length })
    : computed('trend', trend.slope, null, formulaVersion, { slope_kg_per_month: trend.slope, intercept_kg: trend.intercept,
      r_squared: trend.r_squared, points: trend.points, moving_average_3_month: movingAverage, moving_average_points: movingWeights.length }));

  const anomaly = calculateAnomaly(config.anomaly.method, Number(config.anomaly.threshold), changePercent, priorWeights, weight);
  results.push(anomaly.status === 'unavailable'
    ? unavailable('anomaly', formulaVersion, anomaly.reason, { method: config.anomaly.method, threshold: Number(config.anomaly.threshold) })
    : computed('anomaly', anomaly.value, anomaly.value ? 'anomaly_flagged' : 'normal', formulaVersion, anomaly));

  const requiredFields = config.data_completeness_fields;
  const completedFields = requiredFields.filter((field) => values[field] !== null && values[field] > 0);
  const completeness = completedFields.length / requiredFields.length * 100;
  results.push(computed('data_completeness', completeness, null, formulaVersion,
    { required_fields: requiredFields, completed_fields: completedFields, total_fields: requiredFields.length }));

  const byCode = Object.fromEntries(results.map((result) => [result.metric_code, result]));
  const missingFactors = [];
  let score = 0;
  const contributions = config.risk_score.factors.map((factor) => {
    const source = factor.metric_code === 'bmi_category' ? byCode.bmi : byCode[factor.metric_code];
    const value = factor.metric_code === 'bmi_category' ? source?.category : source?.value;
    if (!source || source.calculation_status !== 'computed' || value === null || value === undefined) {
      missingFactors.push(factor.metric_code);
      return { metric_code: factor.metric_code, weight: Number(factor.weight), value: null, triggered: null };
    }
    const triggered = matchesFactor(value, factor);
    const contribution = triggered ? Number(factor.weight) : 0;
    score += contribution;
    return { metric_code: factor.metric_code, weight: Number(factor.weight), value, triggered, contribution };
  });
  if (missingFactors.length && config.risk_score.missing_metric_policy === 'block') {
    results.push(unavailable('risk_score', formulaVersion, 'Satu atau lebih indikator faktor risiko belum dapat dihitung.', { missing_factors: missingFactors, contributions }));
  } else {
    const sortedBands = [...config.risk_score.bands].sort((a, b) => Number(a.min) - Number(b.min));
    const band = sortedBands.find((item, index) => score >= Number(item.min)
      && (index === sortedBands.length - 1 ? score <= Number(item.max) : score < Number(item.max)));
    if (!band) throw new Error('Hasil risk score tidak masuk ke rentang kategori konfigurasi.');
    results.push(computed('risk_score', score, band.label, formulaVersion,
      { contributions, missing_factors: missingFactors, missing_metric_policy: config.risk_score.missing_metric_policy,
        priority: band.priority, sla_days: Number(band.sla_days), follow_up: band.follow_up }));
  }

  const riskResult = results.find((result) => result.metric_code === 'risk_score');
  const anomalyFlag = anomaly.status === 'computed' && anomaly.value === 1;
  const riskBreakdown = riskResult.breakdown_json || {};
  const followUp = riskResult.calculation_status === 'computed'
    && (anomalyFlag || riskBreakdown.follow_up)
    ? { required: true, priority: riskBreakdown.priority, sla_days: riskBreakdown.sla_days, trigger: anomalyFlag ? 'anomaly' : 'risk_score' }
    : { required: false };

  return { results, follow_up: followUp, summary: { bmi, bmi_category: bmiCategory, age_years: age, anomaly_flag: anomalyFlag, risk_score: riskResult.value } };
}
