-- ============================================================
-- UniMove AI — ترقية v50 (idempotent): الجداول اللي كانت ناقصة
--   operating_days          أيام تشغيل الخط (R14) — الجمعة لا رحلات
--   optimization_runs       سجل شغلات المحسّن CP-SAT + اعتماد الخطة (R6 / RBAC)
--   optimization_run_items  بنود التعيين المقترح لكل رحلة
--   messages.audience       + 'absent' (متابعة الغياب — بتوصل لطلبة الغياب الفعلي بس)
-- التشغيل على قاعدة موجودة:
--   C:\xampp\mysql\bin\mysql.exe -u root unimove < database\migrate_v50.sql
-- ============================================================

CREATE TABLE IF NOT EXISTS operating_days (
  day_ord    TINYINT PRIMARY KEY,                    -- 1 = سبت … 7 = جمعة
  day_name   VARCHAR(20) NOT NULL,
  operating  TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS optimization_runs (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  run_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  engine      VARCHAR(60)  NOT NULL DEFAULT 'CP-SAT — OR-Tools',
  model       VARCHAR(40)  NOT NULL DEFAULT 'XGBoost',
  trips       INT NOT NULL DEFAULT 0,
  buses_used  INT NOT NULL DEFAULT 0,
  changes     INT NOT NULL DEFAULT 0,
  cost_before DECIMAL(10,2) NOT NULL DEFAULT 0,
  cost_after  DECIMAL(10,2) NOT NULL DEFAULT 0,
  gap_pct     DECIMAL(4,1) NOT NULL DEFAULT 0,        -- عجز السعة مقابل الطلب الكلي
  result      VARCHAR(28) NOT NULL DEFAULT 'OPTIMAL', -- OPTIMAL / FEASIBLE_SHORTAGE / CANDIDATE_READY
  note        VARCHAR(200) NULL,
  approved_by VARCHAR(160) NULL,
  approved_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS optimization_run_items (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  run_id    INT NOT NULL,
  trip_code VARCHAR(8)  NOT NULL,
  demand    INT NOT NULL DEFAULT 0,
  from_bus  VARCHAR(8)  NULL,
  to_bus    VARCHAR(8)  NOT NULL,
  capacity  INT NOT NULL DEFAULT 0,
  action    VARCHAR(32) NOT NULL,
  shortage  INT NOT NULL DEFAULT 0,
  FOREIGN KEY (run_id) REFERENCES optimization_runs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- جمهور «متابعة الغياب» في جدول الرسائل
ALTER TABLE messages
  MODIFY audience ENUM('all_students','trip','all_drivers','student','absent')
  NOT NULL DEFAULT 'all_students';

-- أيام الأسبوع — الجمعة مقفولة حسب العقد (R14)
INSERT IGNORE INTO operating_days (day_ord, day_name, operating) VALUES
(1, 'سبت', 1), (2, 'أحد', 1), (3, 'اثنين', 1), (4, 'ثلاثاء', 1),
(5, 'أربعاء', 1), (6, 'خميس', 1), (7, 'جمعة', 0);

SELECT '✓ migrate_v50خلص — الجداول دي بقت موجودة:' AS info;
SELECT TABLE_NAME, TABLE_ROWS FROM information_schema.tables
WHERE table_schema = DATABASE()
  AND TABLE_NAME IN ('operating_days','optimization_runs','optimization_run_items');
