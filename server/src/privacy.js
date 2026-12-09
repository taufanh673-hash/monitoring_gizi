export const MINIMUM_COHORT = 5;

export function protectAggregate(row, cohortSize, distributionFields = ['bmi_distribution'], forceSuppress = false) {
  const size = Number(cohortSize) || 0;
  if (forceSuppress || (size > 0 && size < MINIMUM_COHORT)) {
    const protectedRow = { ...row, suppressed: true };
    for (const key of distributionFields) protectedRow[key] = {};
    for (const key of ['screened', 'final_checks', 'finalized', 'average_bmi', 'median_bmi',
      'average_risk_score', 'median_risk_score', 'high_risk', 'anomalies']) {
      if (key in protectedRow) protectedRow[key] = null;
    }
    return protectedRow;
  }
  const protectedRow = { ...row, suppressed: false };
  for (const key of ['high_risk', 'anomalies']) {
    const count = Number(protectedRow[key]);
    if (count > 0 && count < MINIMUM_COHORT) protectedRow[key] = null;
  }
  for (const field of distributionFields) {
    const distribution = protectedRow[field] || {};
    protectedRow[field] = Object.values(distribution).some((count) => Number(count) > 0 && Number(count) < MINIMUM_COHORT) ? {} : distribution;
  }
  return protectedRow;
}
