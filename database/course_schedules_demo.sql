-- UniMove AI: add-on schedule table and clearly marked sample records.
-- In phpMyAdmin, select the existing `unimove` database before importing.
-- This file does not drop or replace any existing tables.
-- Existing installations created with an earlier version should also import
-- `migrate_course_schedules_multiple_lectures.sql` to allow repeated sessions.

SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS course_schedules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  faculty VARCHAR(120) NOT NULL,
  study_level VARCHAR(80) NOT NULL,
  semester ENUM('الفصل الأول', 'الفصل الثاني', 'الفصل الصيفي') NOT NULL,
  academic_year CHAR(9) NOT NULL,
  day_of_week ENUM('السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة') NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  course_code VARCHAR(48) NOT NULL DEFAULT '',
  course_name VARCHAR(160) NOT NULL,
  instructor VARCHAR(160) NOT NULL,
  classroom VARCHAR(100) NOT NULL,
  location VARCHAR(160) NOT NULL DEFAULT '',
  is_demo TINYINT(1) NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_course_schedules_code (course_code),
  KEY idx_course_schedules_filter (faculty(48), study_level(32), semester, academic_year, day_of_week, start_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Sample schedules cover every existing faculty and level, all three semesters,
-- three academic years, and the six usual teaching days. Replace these samples
-- with the university's approved course data before using the timetable officially.
INSERT IGNORE INTO course_schedules
  (faculty, study_level, semester, academic_year, day_of_week, start_time, end_time,
   course_code, course_name, instructor, classroom, location, is_demo)
SELECT
  f.faculty,
  l.study_level,
  s.semester,
  y.academic_year,
  d.day_of_week,
  t.start_time,
  t.end_time,
  CONCAT('DEMO-', f.faculty_code, '-L', LPAD(l.level_no, 2, '0'), '-', s.semester_code,
         '-', y.year_code, '-', d.day_code, '-S', t.slot_no),
  CONCAT('مقرر تجريبي ', t.slot_no),
  'محاضر تجريبي',
  CONCAT('قاعة تجريبية ', t.slot_no),
  CONCAT('مبنى تجريبي ', t.slot_no),
  1
FROM (
  SELECT 'الهندسة' AS faculty, 'ENG' AS faculty_code
  UNION ALL SELECT 'الحاسبات والمعلومات', 'CS'
  UNION ALL SELECT 'الذكاء الاصطناعي', 'AI'
  UNION ALL SELECT 'الطب', 'MED'
  UNION ALL SELECT 'طب الأسنان', 'DENT'
  UNION ALL SELECT 'الصيدلة', 'PHR'
  UNION ALL SELECT 'العلاج الطبيعي', 'PT'
  UNION ALL SELECT 'التمريض', 'NUR'
  UNION ALL SELECT 'التجارة', 'BUS'
  UNION ALL SELECT 'إدارة الأعمال', 'MGT'
  UNION ALL SELECT 'الحقوق', 'LAW'
  UNION ALL SELECT 'الآداب', 'ART'
  UNION ALL SELECT 'العلوم', 'SCI'
) AS f
CROSS JOIN (
  SELECT 1 AS level_no, 'الفرقة الأولى' AS study_level
  UNION ALL SELECT 2, 'الفرقة الثانية'
  UNION ALL SELECT 3, 'الفرقة الثالثة'
  UNION ALL SELECT 4, 'الفرقة الرابعة'
  UNION ALL SELECT 5, 'الفرقة الخامسة'
  UNION ALL SELECT 6, 'الفرقة السادسة'
) AS l
CROSS JOIN (
  SELECT 'الفصل الأول' AS semester, 'T1' AS semester_code
  UNION ALL SELECT 'الفصل الثاني', 'T2'
  UNION ALL SELECT 'الفصل الصيفي', 'TS'
) AS s
CROSS JOIN (
  SELECT '2025-2026' AS academic_year, '2526' AS year_code
  UNION ALL SELECT '2026-2027', '2627'
  UNION ALL SELECT '2027-2028', '2728'
) AS y
CROSS JOIN (
  SELECT 'السبت' AS day_of_week, 'SAT' AS day_code
  UNION ALL SELECT 'الأحد', 'SUN'
  UNION ALL SELECT 'الاثنين', 'MON'
  UNION ALL SELECT 'الثلاثاء', 'TUE'
  UNION ALL SELECT 'الأربعاء', 'WED'
  UNION ALL SELECT 'الخميس', 'THU'
) AS d
CROSS JOIN (
  SELECT 1 AS slot_no, '08:00:00' AS start_time, '09:30:00' AS end_time
  UNION ALL SELECT 2, '10:00:00', '11:30:00'
  UNION ALL SELECT 3, '12:00:00', '13:30:00'
) AS t
WHERE NOT EXISTS (
  SELECT 1
  FROM course_schedules existing
  WHERE existing.course_code = CONCAT('DEMO-', f.faculty_code, '-L', LPAD(l.level_no, 2, '0'), '-',
    s.semester_code, '-', y.year_code, '-', d.day_code, '-S', t.slot_no)
);
