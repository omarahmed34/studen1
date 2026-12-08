-- Run this once in phpMyAdmin with the `unimove` database selected.
-- Keeps all existing timetable rows and permits repeating a course code
-- for multiple lecture sessions on the same or different days.

SET NAMES utf8mb4;

SELECT COUNT(*) INTO @has_unique_course_code
FROM information_schema.statistics
WHERE table_schema = DATABASE()
  AND table_name = 'course_schedules'
  AND index_name = 'uq_course_schedules_code'
  AND non_unique = 0;

SET @drop_unique_course_code_sql = IF(
  @has_unique_course_code > 0,
  'ALTER TABLE course_schedules DROP INDEX uq_course_schedules_code',
  'SELECT 1'
);
PREPARE drop_unique_course_code_stmt FROM @drop_unique_course_code_sql;
EXECUTE drop_unique_course_code_stmt;
DEALLOCATE PREPARE drop_unique_course_code_stmt;

ALTER TABLE course_schedules
  MODIFY course_code VARCHAR(48) NOT NULL DEFAULT '';

SELECT COUNT(*) INTO @has_course_code_index
FROM information_schema.statistics
WHERE table_schema = DATABASE()
  AND table_name = 'course_schedules'
  AND index_name = 'idx_course_schedules_code';

SET @add_course_code_index_sql = IF(
  @has_course_code_index = 0,
  'ALTER TABLE course_schedules ADD INDEX idx_course_schedules_code (course_code)',
  'SELECT 1'
);
PREPARE add_course_code_index_stmt FROM @add_course_code_index_sql;
EXECUTE add_course_code_index_stmt;
DEALLOCATE PREPARE add_course_code_index_stmt;

SELECT COUNT(*) INTO @has_course_location
FROM information_schema.columns
WHERE table_schema = DATABASE()
  AND table_name = 'course_schedules'
  AND column_name = 'location';

SET @add_course_location_sql = IF(
  @has_course_location = 0,
  CONCAT('ALTER TABLE course_schedules ADD COLUMN location VARCHAR(160) NOT NULL DEFAULT ',
         CHAR(39), CHAR(39), ' AFTER classroom'),
  'SELECT 1'
);
PREPARE add_course_location_stmt FROM @add_course_location_sql;
EXECUTE add_course_location_stmt;
DEALLOCATE PREPARE add_course_location_stmt;
