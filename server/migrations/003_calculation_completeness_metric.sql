ALTER TABLE calculation_results DROP CONSTRAINT IF EXISTS calculation_results_metric_code_check;
ALTER TABLE calculation_results ADD CONSTRAINT calculation_results_metric_code_check
  CHECK (metric_code IN ('bmi','bmr','tdee','weight_change','waist_height_ratio','trend','anomaly','risk_score','data_completeness'));

INSERT INTO schema_migrations(version)
VALUES('003_calculation_completeness_metric')
ON CONFLICT(version) DO NOTHING;
