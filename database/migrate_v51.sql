-- ============================================================
-- UniMove AI — ترقية v51: استعادة الوصول ودعوات التفعيل
-- على قاعدة موجودة بالفعل (unimove). الأوامر idempotent —
-- ممكن تتشغّل أكثر من مرة من غير ما باظ حاجة.
--
-- التشغيل من CMD:
--   C:\xampp\mysql\bin\mysql.exe -u root --default-character-set=utf8mb4 unimove < database\migrate_v51.sql
--
-- (السكربت الكامل للقاعدة الجديدة في database/unimove.sql — فيه نفس التعديلات)
-- ============================================================

USE unimove;

-- 1) صلاحية دعوة التفعيل على صف المستخدم (كان رقم مكتوب في التوست بس)
ALTER TABLE users ADD COLUMN IF NOT EXISTS invite_expires_at DATETIME NULL AFTER account_type;

-- 2) طلبات إعادة تعيين كلمة المرور — hash للكود مش نص صريح
CREATE TABLE IF NOT EXISTS password_resets (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  email      VARCHAR(160) NOT NULL,
  otp_hash   CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at    DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY pr_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3) الحسابات المدعوة تتبدأ بصلاحية فاضية (لحد ما الأدمن يعيد الإرسال)
UPDATE users SET invite_expires_at = NULL WHERE status = 'invited';

-- تحقق
SELECT 'users.invite_expires_at' AS item,
       COUNT(*) AS present
  FROM information_schema.columns
 WHERE table_schema = 'unimove' AND table_name = 'users' AND column_name = 'invite_expires_at'
UNION ALL
SELECT 'password_resets table',
       COUNT(*)
  FROM information_schema.tables
 WHERE table_schema = 'unimove' AND table_name = 'password_resets'
UNION ALL
SELECT 'حسابات في الانتظار',
       COUNT(*) FROM users WHERE status = 'invited';
