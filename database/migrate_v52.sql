-- ============================================================
-- UniMove AI — ترقية v52: نتائج التدريب الفعلية (مجلد ml/)
--   ml_runs          كل مرة تدريب اتشغّلت على النوتبوكات الحقيقية
--                    (MAE/RMSE/R²/WAPE/%±3 راكب) + بيانات التدريب والفترة
--   ml_run_routes    خطأ النموذج لكل خط + متوسط الطلب المتوقع عنه
--   ml_route_forecast  توقع الطلب لكل رحلة من النموذج المدرَّب — يغذّي
--                    كارت «الطلب المتوقع مقابل سعة الحافلة»
-- الجداول idempotent — ممكن تتشغّل أكتر من مرة من غير ما تباظ حاجة.
-- التشغيل من CMD:
--   C:\xampp\mysql\bin\mysql.exe -u root --default-character-set=utf8mb4 unimove < database\migrate_v52.sql
-- ============================================================

USE unimove;

CREATE TABLE IF NOT EXISTS ml_runs (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  model         VARCHAR(60)  NOT NULL,                 -- random_forest / xgboost / baseline
  notebook      VARCHAR(140) NOT NULL DEFAULT '',      -- اسم ملف النوتبوك
  unit          VARCHAR(20)  NOT NULL DEFAULT 'راكب',  -- وحدة MAE/RMSE
  baseline_mae  DECIMAL(7,3) NULL,                     -- المرجع في نفس النوتبوك
  mae           DECIMAL(7,3) NULL,
  rmse          DECIMAL(7,3) NULL,
  r2            DECIMAL(6,3) NULL,
  wape_pct      DECIMAL(7,2) NULL,
  within3_pct   DECIMAL(7,2) NULL,                     -- نسبة التوقعات داخل ±3 راكب
  cv_mae        DECIMAL(7,3) NULL,                     -- MAE متوسط التحقق الزمني
  rows_raw      INT NULL,
  rows_train    INT NULL,
  rows_test     INT NULL,
  train_period  VARCHAR(40) NULL,
  test_period   VARCHAR(40) NULL,
  best_params   LONGTEXT NULL,                         -- JSON بأفضل هايبر باراميترز
  top_features  LONGTEXT NULL,                         -- JSON بأهم الـ features
  status        VARCHAR(60)  NOT NULL DEFAULT 'مدرب ✓',
  ran_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ml_run (model, ran_at),
  KEY idx_ml_run_model (model, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ml_run_routes (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  run_id        INT NOT NULL,
  route         VARCHAR(70) NOT NULL,
  mae           DECIMAL(7,3) NULL,
  trips         INT NULL,
  avg_predicted DECIMAL(8,2) NULL,
  avg_actual    DECIMAL(8,2) NULL,
  avg_capacity  INT NULL,
  KEY idx_ml_route_run (run_id),
  CONSTRAINT fk_ml_route_run FOREIGN KEY (run_id) REFERENCES ml_runs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS ml_route_forecast (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  run_id      INT NOT NULL,
  trip_date   DATE NOT NULL,
  route       VARCHAR(70) NOT NULL,
  depart_time VARCHAR(5) NOT NULL,
  capacity    INT NOT NULL,
  booked      INT NULL,
  actual      INT NULL,
  predicted   INT NOT NULL,
  fill_pct    DECIMAL(5,1) NOT NULL DEFAULT 0,
  label       VARCHAR(40) NOT NULL DEFAULT '',
  KEY idx_ml_fc_run (run_id),
  CONSTRAINT fk_ml_fc_run FOREIGN KEY (run_id) REFERENCES ml_runs (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
