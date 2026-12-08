-- UniMove AI v54: Store student gender for imports
USE unimove;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS gender ENUM('male','female') NULL AFTER role;
