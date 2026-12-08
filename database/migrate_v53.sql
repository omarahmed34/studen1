-- UniMove AI v53: Add academic_year, university_id, governorate to users table
USE unimove;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS academic_year VARCHAR(40) NULL AFTER faculty,
  ADD COLUMN IF NOT EXISTS university_id VARCHAR(64) NULL AFTER academic_year,
  ADD COLUMN IF NOT EXISTS governorate   VARCHAR(80) NULL AFTER university_id;
