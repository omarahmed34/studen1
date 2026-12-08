-- ============================================================
-- UniMove AI — قاعدة بيانات لوحة التحكم (نسخة PHP/MySQL)
-- متوافقة مع MariaDB 10.4+ / MySQL 5.7+  (utf8mb4)
-- الاستيراد: phpMyAdmin → Import → اختار الملف ده (أو سطر الأوامر)
-- البيانات موحدة مع وثيقة التفاعل v2.6 قسم 11
-- ============================================================

SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET FOREIGN_KEY_CHECKS = 0;

CREATE DATABASE IF NOT EXISTS unimove
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE unimove;

-- ------------------------------------------------------------
DROP TABLE IF EXISTS users;
CREATE TABLE users (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  name           VARCHAR(120)  NOT NULL,
  email          VARCHAR(160)  UNIQUE,
  phone          VARCHAR(32)   NULL,
  role           ENUM('ADMIN','PLANNER','ANALYST','DRIVER','STUDENT') NOT NULL DEFAULT 'STUDENT',
  gender         ENUM('male','female') NULL,
  password_hash  VARCHAR(255)  NULL,
  status         ENUM('active','disabled','invited') NOT NULL DEFAULT 'active',
  license_no     VARCHAR(64)   NULL,
  license_expiry DATE          NULL,
  faculty        VARCHAR(120)  NULL,
  academic_year  VARCHAR(40)   NULL,
  university_id  VARCHAR(64)   NULL,
  governorate    VARCHAR(80)   NULL,
  account_type   VARCHAR(60)   NULL,
  invite_expires_at DATETIME   NULL,
  created_at     DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* جلسات تطبيق الموبايل واللوحة — التوكن نفسه مش بيتخزن، بنخزن hash SHA-256 بتاعه */
DROP TABLE IF EXISTS api_tokens;
CREATE TABLE api_tokens (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  user_id      INT NOT NULL,
  token_hash   CHAR(64) NOT NULL UNIQUE,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_used_at DATETIME NULL,
  expires_at   DATETIME NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* طلبات استعادة كلمة المرور — الكود بيتخزن hash، مش نص صريح */
DROP TABLE IF EXISTS password_resets;
CREATE TABLE password_resets (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  email      VARCHAR(160) NOT NULL,
  otp_hash   CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at    DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY pr_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* محاولات الدخول — قفل 15 دقيقة بعد 3 محاولات فاشلة (R17) */
CREATE TABLE login_attempts (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  identifier   VARCHAR(160) NOT NULL,
  ip           VARCHAR(64)  NULL,
  success      TINYINT(1)   NOT NULL DEFAULT 0,
  attempted_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ident (identifier, attempted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS buses;
CREATE TABLE buses (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  code             VARCHAR(8)   NOT NULL UNIQUE,   -- 105 / 204 / 318 ...
  plate            VARCHAR(32)  NULL,
  capacity         INT          NOT NULL DEFAULT 28,
  cost_per_km      DECIMAL(6,2) NOT NULL DEFAULT 8.00,
  status           ENUM('active','maintenance','inactive') NOT NULL DEFAULT 'active',
  driver_id        INT          NULL,
  last_maintenance DATE         NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS routes;
CREATE TABLE routes (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  code         VARCHAR(32)  NOT NULL UNIQUE,      -- RT-NASR-UNI
  name         VARCHAR(160) NOT NULL,
  distance_km  DECIMAL(6,2) NULL,
  duration_min INT          NULL,
  price        DECIMAL(6,2) NULL,
  stops_count  INT          NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS stops;
CREATE TABLE stops (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  route_id     INT         NOT NULL,
  ord          INT         NOT NULL DEFAULT 1,
  name         VARCHAR(160) NOT NULL,
  offset_min   INT         NOT NULL DEFAULT 0,    -- OffsetMinutesFromStart
  FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS trips;
CREATE TABLE trips (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  code       VARCHAR(8) NOT NULL UNIQUE,           -- 105 / 201 ...
  route_id   INT NOT NULL,
  bus_id     INT NULL,
  direction  VARCHAR(40) NOT NULL DEFAULT 'صباحية',
  depart_time TIME NOT NULL,
  demand     INT NOT NULL DEFAULT 0,               -- الطلب المتوقع D̂
  eta        VARCHAR(8) NULL,                      -- 08:28
  delay_min  INT NOT NULL DEFAULT 0,
  status     VARCHAR(40) NOT NULL DEFAULT 'SCHEDULED',
  published  TINYINT(1) NOT NULL DEFAULT 0,
  FOREIGN KEY (route_id) REFERENCES routes(id),
  FOREIGN KEY (bus_id)   REFERENCES buses(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS trip_stops;
CREATE TABLE trip_stops (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  trip_id     INT NOT NULL,
  stop_name   VARCHAR(160) NOT NULL,
  ord         INT NOT NULL DEFAULT 1,
  planned_time TIME NULL,          -- NULL = المحطة لسه ميعادها مش مكتمل → النشر متعطل (R11)
  live_time    TIME NULL,
  status      VARCHAR(40) NOT NULL DEFAULT 'PENDING', -- DONE / HERE / PENDING / ML
  FOREIGN KEY (trip_id) REFERENCES trips(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS bookings;
CREATE TABLE bookings (
  id            VARCHAR(16) PRIMARY KEY,           -- BOOK-7841
  student_id    INT NOT NULL,
  trip_id       INT NOT NULL,
  seat          VARCHAR(8)  NOT NULL,
  pickup_stop   VARCHAR(120) NOT NULL,
  planned_pickup TIME NOT NULL,
  status        ENUM('UP','NOT_UP','MISSED','REDIRECTED','WAITLIST') NOT NULL DEFAULT 'NOT_UP',
  actual_pickup TIME NULL,
  note          VARCHAR(255) NULL,
  scanned_at    TIME NULL,
  FOREIGN KEY (student_id) REFERENCES users(id),
  FOREIGN KEY (trip_id)    REFERENCES trips(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS scans;
CREATE TABLE scans (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  booking_id VARCHAR(16) NULL,
  trip_id    INT NULL,
  scanned_at TIME NOT NULL,
  result     ENUM('OK','DUPLICATE','WRONG_TRIP','EXPIRED') NOT NULL DEFAULT 'OK',
  note       VARCHAR(160) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS notifications;
CREATE TABLE notifications (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  kind       ENUM('danger','warn','info') NOT NULL DEFAULT 'info',
  title      VARCHAR(200) NOT NULL,
  body       TEXT NULL,
  is_read    TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* الرسائل والبث — نفس الجدول اللي تطبيق الموبايل بيقرأ منه الإنبوكس */
DROP TABLE IF EXISTS messages;
CREATE TABLE messages (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  channel      ENUM('push','sms','email') NOT NULL DEFAULT 'push',
  audience     ENUM('all_students','trip','all_drivers','student','absent') NOT NULL DEFAULT 'all_students',
  audience_ref VARCHAR(120) NULL,          -- كود الرحلة أو بريد الطالب
  title        VARCHAR(120) NOT NULL,
  body         VARCHAR(500) NOT NULL,
  recipients   INT NOT NULL DEFAULT 0,
  status       ENUM('sent','queued','failed') NOT NULL DEFAULT 'sent',
  sent_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_by   VARCHAR(160) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* قراءة الرسائل من التطبيق — بتغذّي نسبة «قرأ» في سجل الداشبورد */
DROP TABLE IF EXISTS message_reads;
CREATE TABLE message_reads (
  message_id INT NOT NULL,
  user_id    INT NOT NULL,
  read_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (message_id, user_id),
  FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id)    REFERENCES users(id)    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* طلبات «الباص فاتني» الجاية من تطبيق الطالب — بتحول لإشعار للكابتن */
DROP TABLE IF EXISTS missed_requests;
CREATE TABLE missed_requests (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  student_id    INT NOT NULL,
  booking_id    VARCHAR(16) NULL,
  trip_code     VARCHAR(8)  NULL,
  status        ENUM('WAITLIST','RESOLVED','CANCELLED') NOT NULL DEFAULT 'WAITLIST',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_trip VARCHAR(8) NULL,
  resolved_at   DATETIME NULL,
  FOREIGN KEY (student_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS audit_log;
CREATE TABLE audit_log (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  actor      VARCHAR(160) NOT NULL,
  action     VARCHAR(200) NOT NULL,
  meta       VARCHAR(255) NULL,
  result     VARCHAR(40)  NOT NULL DEFAULT 'SUCCESS',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS ml_models;
CREATE TABLE ml_models (
  id     INT AUTO_INCREMENT PRIMARY KEY,
  name   VARCHAR(80)  NOT NULL,
  mae    DECIMAL(6,2) NULL,
  rmse   DECIMAL(6,2) NULL,
  status VARCHAR(80)  NOT NULL DEFAULT ''
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS demand_forecasts;
CREATE TABLE demand_forecasts (
  id       INT AUTO_INCREMENT PRIMARY KEY,
  trip_id  INT NOT NULL,
  forecast INT NOT NULL,
  capacity INT NOT NULL,
  label    VARCHAR(40) NOT NULL,
  line     VARCHAR(120) NOT NULL,
  FOREIGN KEY (trip_id) REFERENCES trips(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TABLE IF EXISTS weekly_bookings;
CREATE TABLE weekly_bookings (
  id       INT AUTO_INCREMENT PRIMARY KEY,
  day_name VARCHAR(20) NOT NULL,
  day_ord  INT NOT NULL,
  bookings INT NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ---------- أيام تشغيل الخط (R14) — الجمعة لا رحلات ----------
   الـ strip اللي في شاشة الجدول بيقرأ ويكتب هنا، فالقفل فعلي مش شكل بس */
DROP TABLE IF EXISTS operating_days;
CREATE TABLE operating_days (
  day_ord   TINYINT PRIMARY KEY,                    -- 1 = سبت … 7 = جمعة
  day_name  VARCHAR(20) NOT NULL,
  operating TINYINT(1) NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

/* ---------- شغلات المحسّن (OR-Tools) — R6 ----------
   كل ضغطة «تشغيل المحسّن» بتسجّل صف هنا: المقاييس المحسوبة من القاعدة فعلًا */
DROP TABLE IF EXISTS optimization_run_items;
DROP TABLE IF EXISTS optimization_runs;
CREATE TABLE optimization_runs (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  run_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  engine      VARCHAR(60)  NOT NULL DEFAULT 'CP-SAT — OR-Tools',
  model       VARCHAR(40)  NOT NULL DEFAULT 'XGBoost',      -- موديل الطلب اللي اتستخدم في D̂
  trips       INT NOT NULL DEFAULT 0,
  buses_used  INT NOT NULL DEFAULT 0,
  changes     INT NOT NULL DEFAULT 0,                      -- كام رحلة حافلة اتغيّرت في الخطة
  cost_before DECIMAL(10,2) NOT NULL DEFAULT 0,            -- ريال/جنيه تشغيل بالخطة الحالية
  cost_after  DECIMAL(10,2) NOT NULL DEFAULT 0,            -- بعد إعادة التعيين
  gap_pct     DECIMAL(4,1) NOT NULL DEFAULT 0,             -- عجز السعة مقابل الطلب الكلي
  result      VARCHAR(28) NOT NULL DEFAULT 'OPTIMAL',      -- OPTIMAL / FEASIBLE_SHORTAGE / CANDIDATE_READY
  note        VARCHAR(200) NULL,
  approved_by VARCHAR(160) NULL,
  approved_at DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE optimization_run_items (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  run_id    INT NOT NULL,
  trip_code VARCHAR(8)  NOT NULL,
  demand    INT NOT NULL DEFAULT 0,
  from_bus  VARCHAR(8)  NULL,
  to_bus    VARCHAR(8)  NOT NULL,
  capacity  INT NOT NULL DEFAULT 0,
  action    VARCHAR(32) NOT NULL,        -- OPTIMAL_MATCH / DOWNGRADE_TO_28_SEAT / UPGRADE_TO_50_SEAT_BUS …
  shortage  INT NOT NULL DEFAULT 0,      -- راكب ناقص لو مفيش حافلة كافية
  FOREIGN KEY (run_id) REFERENCES optimization_runs(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
--                       البيانات الموحدة
-- ============================================================

-- ---------- المستخدمون: فريق التشغيل ----------
INSERT INTO users (name, email, role, password_hash, status) VALUES
('م. أحمد محمود', 'a.mahmoud@unimove-ai.com', 'ADMIN',   NULL, 'active'),
('م. كريم فؤاد',  'planner@unimove-ai.com',   'PLANNER', NULL, 'active'),
('د. سارة عادل',  'analyst@unimove-ai.com',   'ANALYST', NULL, 'active'),
('م. خالد محمود', 'm.khaled@unimove-ai.com',  'ADMIN',   NULL, 'active');

-- ---------- السائقون (12 = 10 نشط + 2 معطل) ----------
INSERT INTO users (name, phone, role, status, license_no, license_expiry) VALUES
('الكابتن محمود السيد', '0100 111 2233', 'DRIVER', 'active',  'GL-1002001', '2027-06-01'),
('الكابتن فؤاد',        '0100 111 2244', 'DRIVER', 'active',  'GL-1002002', '2027-03-01'),
('خالد علي',            '0100 111 2255', 'DRIVER', 'active',  'GL-1002003', '2026-12-01'),
('سعيد سالم',           '0100 111 2266', 'DRIVER', 'active',  'GL-1002004', '2027-01-15'),
('محمد جابر',           '0100 111 2277', 'DRIVER', 'disabled','GL-0901999', '2026-09-30'),
('أشرف ربيع',           '0100 111 2288', 'DRIVER', 'active',  'GL-1002005', '2027-08-01'),
('حسن مبارك',           '0100 111 2299', 'DRIVER', 'disabled','GL-0801888', '2026-05-20');

-- ---------- الحافلات (20 = 18 نشطة/صيانة + معطلتين تجميد) ----------
INSERT INTO buses (code, plate, capacity, cost_per_km, status, last_maintenance) VALUES
('105', 'ر س ب 4821', 28, 12.50, 'active',       '2026-10-12'),
('204', 'ر س ب 4822', 28,  8.00, 'active',       '2026-10-05'),
('318', 'ر س ب 4823', 44, 10.00, 'active',       '2026-09-28'),
('122', 'ر س ب 4824', 28,  8.00, 'maintenance',  '2026-10-18'),
('415', 'ر س ب 4825', 50, 12.50, 'active',       '2026-09-20'),
('530', 'ر س ب 4826', 28,  8.00, 'inactive',     NULL);

-- 14 حافلة إضافية عشان الإجمالي يبقى 20
INSERT INTO buses (code, plate, capacity, cost_per_km, status, last_maintenance)
WITH RECURSIVE seq(n) AS (SELECT 531 UNION ALL SELECT n+1 FROM seq WHERE n < 544)
SELECT CAST(n AS CHAR), CONCAT('ر س ب ', n+100), 28, 8.00, 'active',
       DATE_ADD('2026-10-01', INTERVAL (n-530)*2 DAY)
FROM seq;

-- ربط السائقين بالحافلات
UPDATE buses b JOIN users u ON u.name='الكابتن محمود السيد' SET b.driver_id=u.id WHERE b.code='105';
UPDATE buses b JOIN users u ON u.name='خالد علي'             SET b.driver_id=u.id WHERE b.code='204';
UPDATE buses b JOIN users u ON u.name='سعيد سالم'            SET b.driver_id=u.id WHERE b.code='318';
UPDATE buses b JOIN users u ON u.name='أشرف ربيع'            SET b.driver_id=u.id WHERE b.code='415';
UPDATE buses b JOIN users u ON u.name='الكابتن فؤاد'         SET b.driver_id=u.id WHERE b.code='531';

-- 5 سائقين إضافيين للأسطول المولّد
INSERT INTO users (name, phone, role, status, license_no, license_expiry) VALUES
('صابر عبد الظاهر', '0100 222 3311', 'DRIVER', 'active', 'GL-1003001', '2027-04-01'),
('عاصم الشناوي',    '0100 222 3322', 'DRIVER', 'active', 'GL-1003002', '2027-05-01'),
('مجدى بحر',        '0100 222 3333', 'DRIVER', 'active', 'GL-1003003', '2027-06-01'),
('وليد سمك',        '0100 222 3344', 'DRIVER', 'active', 'GL-1003004', '2027-07-01'),
('نصر الدين كامل',  '0100 222 3355', 'DRIVER', 'active', 'GL-1003005', '2027-09-01');

-- ---------- الخطوط (8 = 4 معرفة + 4 قيد التدقيق) ----------
INSERT INTO routes (code, name, distance_km, duration_min, price, stops_count) VALUES
('RT-NASR-UNI', 'مدينة نصر — الجامعة', 24.5, 45, 35, 6),
('RT-MAAD-UNI', 'المعادي — الجامعة',   31.0, 55, 42, 8),
('RT-DOKKI-UNI','الدقي — الجامعة',     19.2, 35, 30, 5),
('RT-TG-UNI',   'التجمع — الجامعة',    38.0, 65, 55, 7),
('RT-HEL-UNI',  'مدينة نصر — الجامعة (2)', NULL, NULL, NULL, 0),
('RT-MOK-UNI',  'المعادي — الجامعة (2)',   NULL, NULL, NULL, 0),
('RT-ZC-UNI',   'الدقي — الجامعة (2)',     NULL, NULL, NULL, 0),
('RT-SHR-UNI',  'التجمع — الجامعة (2)',    NULL, NULL, NULL, 0);

-- محطات خط مدينة نصر (شريط المحطات في شاشة الحافلات)
INSERT INTO stops (route_id, ord, name, offset_min)
SELECT r.id, t.ord, t.name, t.off FROM routes r JOIN (
  SELECT 1 ord, 'مدينة نصر' name, 0 off UNION ALL
  SELECT 2, 'الحي السابع', 7 UNION ALL
  SELECT 3, 'عين شمس', 15 UNION ALL
  SELECT 4, 'مصطفى النحاس', 24 UNION ALL
  SELECT 5, 'الأزهر الشريف', 33 UNION ALL
  SELECT 6, 'الجامعة 🎓', 45
) t ON r.code='RT-NASR-UNI';

-- ---------- الرحلات (14 مجدولة اليوم) ----------
INSERT INTO trips (code, route_id, bus_id, direction, depart_time, demand, eta, delay_min, status, published) VALUES
('105', (SELECT id FROM routes WHERE code='RT-NASR-UNI'), (SELECT id FROM buses WHERE code='105'), 'صباحية', '07:30', 45, '08:28', 13, 'RUNNING',     1),
('201', (SELECT id FROM routes WHERE code='RT-NASR-UNI'), (SELECT id FROM buses WHERE code='105'), 'صباحية', '07:30', 46, '08:28', 13, 'OVER_CAPACITY_RISK', 1),
('202', (SELECT id FROM routes WHERE code='RT-MAAD-UNI'), (SELECT id FROM buses WHERE code='318'), 'صباحية', '07:30', 38, '08:24', 0,  'HIGH_OCCUPANCY',     1),
('203', (SELECT id FROM routes WHERE code='RT-DOKKI-UNI'),(SELECT id FROM buses WHERE code='122'), 'صباحية', '08:00', 19, '08:41', 0,  'UNDER_UTILIZED',     1),
('204', (SELECT id FROM routes WHERE code='RT-HEL-UNI'),  (SELECT id FROM buses WHERE code='204'), 'مسائية', '10:30', 24, '11:22', 0,  'OPTIMAL_MATCH',      1),
('205', (SELECT id FROM routes WHERE code='RT-TG-UNI'),   (SELECT id FROM buses WHERE code='415'), 'صباحية', '07:00', 52, '08:05', 0,  'AT_CAPACITY_LIMIT',  1),
('318', (SELECT id FROM routes WHERE code='RT-DOKKI-UNI'),(SELECT id FROM buses WHERE code='318'), 'صباحية', '07:30', 22, '08:20', 0,  'SCHEDULED',          1);

-- 7 رحلات إكمالية (الإجمالي 14)
INSERT INTO trips (code, route_id, bus_id, direction, depart_time, demand, eta, status, published)
WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 7)
SELECT CAST(110+n AS CHAR),
       (SELECT id FROM routes ORDER BY id LIMIT 1),
       (SELECT id FROM buses WHERE code = CAST(531 + (n % 14) AS CHAR)),
       IF(n % 2 = 0, 'مسائية', 'صباحية'),
       TIME('07:00:00') + INTERVAL (n*25) MINUTE,
       20 + (n * 3), NULL, 'SCHEDULED', 1
FROM seq;

-- ---------- محطات رحلة 105 (المخطط مقابل المباشر) ----------
INSERT INTO trip_stops (trip_id, stop_name, ord, planned_time, live_time, status) VALUES
((SELECT id FROM trips WHERE code='105'), 'الحي الثامن',          1, '06:50', '06:52', 'DONE'),
((SELECT id FROM trips WHERE code='105'), 'ذكرى عبد',             2, '06:57', '06:59', 'DONE'),
((SELECT id FROM trips WHERE code='105'), 'الحي السابع',          3, '07:05', '07:08', 'DONE'),
((SELECT id FROM trips WHERE code='105'), 'عباس العقاد',          4, '07:14', '07:22', 'HERE'),
((SELECT id FROM trips WHERE code='105'), 'مصطفى النحاس (سيتي ستارز)', 5, '07:24', '07:29', 'PENDING'),
((SELECT id FROM trips WHERE code='105'), 'آخر محطة — انطلاق نهائي',  6, '07:30', '07:35', 'PENDING'),
((SELECT id FROM trips WHERE code='105'), 'الحرم الجامعي — وصول',     7, '08:15', '08:28', 'ML');

-- ---------- محطات رحلة 318# — محطتين من غير ميعاد → النشر متعطل لها (R11) ----------
-- زر «إكمال المواعيد» بيعمل POST complete_stops فيملّيهم من ميعاد انطلاق الرحلة
INSERT INTO trip_stops (trip_id, stop_name, ord, planned_time, live_time, status) VALUES
((SELECT id FROM trips WHERE code='318'), 'الدقي — البداية',     1, '07:00', NULL, 'PENDING'),
((SELECT id FROM trips WHERE code='318'), 'البحر الأعظم',       2, '07:12', NULL, 'PENDING'),
((SELECT id FROM trips WHERE code='318'), 'الجلاء',             3, NULL,    NULL, 'PENDING'),
((SELECT id FROM trips WHERE code='318'), 'شارع التحرير',       4, NULL,    NULL, 'PENDING'),
((SELECT id FROM trips WHERE code='318'), 'الحرم الجامعي — وصول', 5, '07:55', NULL, 'PENDING');

-- ---------- الطلبة (1,240 = 15 بالاسم + 1225 مولّد) ----------
INSERT INTO users (name, email, role, status, faculty, academic_year, account_type) VALUES
('عمر علي حسن',    'omar.ali@eng.asu.edu.eg',   'STUDENT', 'active', 'الهندسة', 'الفرقة الثالثة', 'اشتراك شهري'),
('مريم السيد',       'mariam.elged@eng.asu.edu.eg','STUDENT', 'active', 'الهندسة', 'الفرقة الثانية', 'اشتراك شهري'),
('يوسف إبراهيم',     'youssef.ib@fcis.asu.edu.eg','STUDENT', 'active', 'الحاسبات والمعلومات', 'الفرقة الثانية', 'اشتراك شهري'),
('أحمد خالد',        'ahmed.khaled@eng.asu.edu.eg','STUDENT','active', 'الهندسة', 'الفرقة الأولى', 'رحلة واحدة'),
('كريم حسن',         'karim.hassan@com.asu.edu.eg','STUDENT','active', 'التجارة', 'الفرقة الثالثة', 'اشتراك شهري'),
('عبد الله مراد',    'abdallah.m@eng.asu.edu.eg', 'STUDENT', 'active', 'الهندسة', 'الفرقة الرابعة', 'اشتراك شهري'),
('حبيبة ناصر',       'habiba.naser@sci.asu.edu.eg','STUDENT','active', 'العلوم', 'الفرقة الثانية', 'اشتراك شهري'),
('سلمى الشاذلي',     'salma.elshazly@med.asu.edu.eg','STUDENT','active','الطب', 'الفرقة الثالثة', 'اشتراك شهري'),
('طارق محمود',       'tarek.m@eng.asu.edu.eg',    'STUDENT', 'active', 'الهندسة', 'الفرقة الأولى', 'رحلة واحدة'),
('منى سيد',          'mona.said@eng.asu.edu.eg',  'STUDENT', 'active', 'الهندسة', 'الفرقة الثانية', 'اشتراك شهري'),
('زياد مصطفى',       'ziad.mostafa@eng.asu.edu.eg','STUDENT','active', 'الهندسة', 'الفرقة الأولى', 'اشتراك شهري'),
('سارة عبد الرحمن',  'sara.abdelrahman@eng.asu.edu.eg','STUDENT','active','الهندسة', 'الفرقة الرابعة','اشتراك شهري'),
('سلمى حامد',        'salma.hamed@pharm.asu.edu.eg','STUDENT','active','الصيدلة', 'الفرقة الثانية','اشتراك شهري'),
('رنا حلمي',         'rana.helmy@eng.asu.edu.eg', 'STUDENT', 'active', 'الهندسة', 'الفرقة الثالثة', 'اشتراك شهري'),
('ميار أشرف',        'mayar.ashraf@eng.asu.edu.eg','STUDENT','active', 'الهندسة', 'الفرقة الأولى', 'اشتراك شهري'),
('أحمد مراد شكري',   'a.mourad@eng.asu.edu.eg',   'STUDENT', 'invited','الهندسة', 'الفرقة الثالثة', NULL);

-- 1,224 طالب مولّد بأسماء عربية حقيقية (تركيبة فريدة: 12 × 11 × 10 = 1320 > 1224)
-- بيوصلوا الإجمالي 1,240 طالب — نفس رقم الوثيقة (قسم 11)
INSERT INTO users (name, email, role, status, faculty, academic_year, account_type)
WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 1224)
SELECT CONCAT(
         ELT(1 + (MOD(n * 437, 1320) % 12),            'محمد','أحمد','يوسف','كريم','حسام','طارق','زياد','مروان','إسلام','مريم','نور','سارة'), ' ',
         ELT(1 + (FLOOR(MOD(n * 437, 1320) / 12) % 11),'حسين','سيد','عبد الله','فؤاد','شكري','مراد','سالم','جابر','ربيع','نادر','فخري'), ' ',
         ELT(1 + (FLOOR(MOD(n * 437, 1320) / 132) % 10),'الشناوي','الجندي','عرابي','المراغي','السنباطي','الحلواني','الباسل','الغنيمي','المليجي','العزب')
       ),
       CONCAT('student.', n, '@stu.asu.edu.eg'),
       'STUDENT', 'active',
       IF(n % 3 = 0, 'الهندسة', IF(n % 3 = 1, 'الحاسبات والمعلومات', 'التجارة')),
       IF(n % 3 = 0, 'الفرقة الأولى', IF(n % 3 = 1, 'الفرقة الثانية', 'الفرقة الثالثة')),
       IF(n % 4 = 0, 'رحلة واحدة', 'اشتراك شهري')
FROM seq;

-- ---------- الحجوزات (412 = إجمالي ركاب اليوم) ----------
-- رحلة 105: 22 راكبًا — 18 صعدوا / 4 لم يصعدوا (منهم منى الموجّهة وزياد المعلّق)
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
SELECT 'BOOK-7829', u.id, t.id, 'A1', 'الحي الثامن', '06:50', 'UP', '07:02', 'في الموعد', '07:02' FROM users u, trips t WHERE u.name='مريم السيد'      AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
SELECT 'BOOK-7830', u.id, t.id, 'A4', 'الحي الثامن', '06:50', 'UP', '07:04', 'في الموعد', '07:04' FROM users u, trips t WHERE u.name='يوسف إبراهيم'    AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
SELECT 'BOOK-7831', u.id, t.id, 'A2', 'الحي الثامن', '06:50', 'UP', '07:05', 'في الموعد', '07:05' FROM users u, trips t WHERE u.name='أحمد خالد'       AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
SELECT 'BOOK-7832', u.id, t.id, 'B1', 'ذكرى عبد',    '06:57', 'UP', '07:08', 'في الموعد', '07:08' FROM users u, trips t WHERE u.name='كريم حسن'        AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
SELECT 'BOOK-7833', u.id, t.id, 'B3', 'ذكرى عبد',    '06:57', 'UP', '07:09', 'في الموعد', '07:09' FROM users u, trips t WHERE u.name='عبد الله مراد'   AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
SELECT 'BOOK-7834', u.id, t.id, 'B4', 'الحي السابع', '07:05', 'UP', '07:10', 'في الموعد', '07:10' FROM users u, trips t WHERE u.name='حبيبة ناصر'      AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
SELECT 'BOOK-7841', u.id, t.id, 'A3', 'الحي السابع', '07:05', 'UP', '07:11', 'الحافلة متأخرة 3 د', '07:11' FROM users u, trips t WHERE u.name='عمر علي حسن' AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
SELECT 'BOOK-7835', u.id, t.id, 'C3', 'الحي السابع', '07:05', 'UP', '07:12', 'الحافلة متأخرة 3 د', '07:12' FROM users u, trips t WHERE u.name='سلمى الشاذلي' AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
SELECT 'BOOK-7836', u.id, t.id, 'C7', 'الحي السابع', '07:05', 'UP', '07:13', 'الحافلة متأخرة 3 د', '07:13' FROM users u, trips t WHERE u.name='طارق محمود'  AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
SELECT 'BOOK-7812', u.id, t.id, 'A5', 'الحي الثامن', '06:50', 'UP', '07:02', 'في الموعد', '07:02' FROM users u, trips t WHERE u.name='سارة عبد الرحمن' AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
SELECT 'BOOK-7813', u.id, t.id, 'C2', 'الحي السابع', '07:05', 'UP', '07:15', 'في الموعد', '07:15' FROM users u, trips t WHERE u.name='سلمى حامد' AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, note)
SELECT 'BOOK-7860', u.id, t.id, 'B3', 'الحي الثامن', '06:50', 'REDIRECTED', 'طلب «الباص فاتني» 07:16 ← وجّهها الكابتن لـ 318# (07:45) ✓' FROM users u, trips t WHERE u.name='منى سيد' AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, note)
SELECT 'BOOK-7852', u.id, t.id, 'C5', 'مصطفى النحاس', '07:24', 'MISSED', 'تصعيد للأدمن بعد 10 د — مقعده لقائمة الانتظار (R15/R3/R5)' FROM users u, trips t WHERE u.name='زياد مصطفى' AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status)
SELECT 'BOOK-7855', u.id, t.id, 'D1', 'الحي السابع', '07:05', 'NOT_UP' FROM users u, trips t WHERE u.name='رنا حلمي' AND t.code='105';
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status)
SELECT 'BOOK-7857', u.id, t.id, 'D7', 'الحي السابع', '07:05', 'NOT_UP' FROM users u, trips t WHERE u.name='ميار أشرف' AND t.code='105';

-- 7 ركاب صاعدين إضافيين على 105 (يكمّلوا 22 راكبًا — 18 صعدوا / 4 لم يصعدوا)
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, note, scanned_at)
WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 7),
numbered AS (SELECT id, ROW_NUMBER() OVER (ORDER BY id DESC) rn FROM users WHERE role='STUDENT')
SELECT CONCAT('BOOK-787', n), s.id,
       (SELECT id FROM trips WHERE code='105'),
       CONCAT('E', n), 'الحي الثامن', '06:50', 'UP',
       TIME('07:00:00') + INTERVAL n MINUTE, 'في الموعد',
       TIME('07:00:00') + INTERVAL n MINUTE
FROM seq JOIN numbered s ON s.rn = n;

-- رحلات 201/202/204/318: محجوز/صعد/لم يصعد حسب كشف الحضور
-- 201: 24 (21 صعد)، 202: 40 (38)، 204: 45 (42)، 318: 25 (22)
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, scanned_at)
WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 24),
numbered AS (SELECT id, ROW_NUMBER() OVER (ORDER BY id DESC) rn FROM users WHERE role='STUDENT')
SELECT CONCAT('BOOK-79', LPAD(n, 2, '0')), s.id,
       (SELECT id FROM trips WHERE code='201'),
       CONCAT('A', (n % 9) + 1), 'التجمع', '07:00',
       IF(n <= 21, 'UP', 'NOT_UP'),
       IF(n <= 21, TIME('07:00:00') + INTERVAL n MINUTE, NULL),
       IF(n <= 21, TIME('07:00:00') + INTERVAL n MINUTE, NULL)
FROM seq JOIN numbered s ON s.rn = 7 + n;

INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, scanned_at)
WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 40),
numbered AS (SELECT id, ROW_NUMBER() OVER (ORDER BY id DESC) rn FROM users WHERE role='STUDENT')
SELECT CONCAT('BOOK-80', LPAD(n, 2, '0')), s.id,
       (SELECT id FROM trips WHERE code='202'),
       CONCAT('B', (n % 9) + 1), 'المعادي', '07:15',
       IF(n <= 38, 'UP', 'NOT_UP'),
       IF(n <= 38, TIME('07:15:00') + INTERVAL n MINUTE, NULL),
       IF(n <= 38, TIME('07:15:00') + INTERVAL n MINUTE, NULL)
FROM seq JOIN numbered s ON s.rn = 31 + n;

INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, scanned_at)
WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 45),
numbered AS (SELECT id, ROW_NUMBER() OVER (ORDER BY id DESC) rn FROM users WHERE role='STUDENT')
SELECT CONCAT('BOOK-81', LPAD(n, 2, '0')), s.id,
       (SELECT id FROM trips WHERE code='204'),
       CONCAT('C', (n % 9) + 1), 'مدينة نصر', '10:00',
       IF(n <= 42, 'UP', 'NOT_UP'),
       IF(n <= 42, TIME('10:00:00') + INTERVAL n MINUTE, NULL),
       IF(n <= 42, TIME('10:00:00') + INTERVAL n MINUTE, NULL)
FROM seq JOIN numbered s ON s.rn = 71 + n;

INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status, actual_pickup, scanned_at)
WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 25),
numbered AS (SELECT id, ROW_NUMBER() OVER (ORDER BY id DESC) rn FROM users WHERE role='STUDENT')
SELECT CONCAT('BOOK-82', LPAD(n, 2, '0')), s.id,
       (SELECT id FROM trips WHERE code='318'),
       CONCAT('D', (n % 9) + 1), 'الدقي', '07:30',
       IF(n <= 22, 'UP', 'NOT_UP'),
       IF(n <= 22, TIME('07:30:00') + INTERVAL n MINUTE, NULL),
       IF(n <= 22, TIME('07:30:00') + INTERVAL n MINUTE, NULL)
FROM seq JOIN numbered s ON s.rn = 116 + n;

-- الرحلات الإكمالية: 32 راكب لكل رحلة → الإجمالي 412
INSERT INTO bookings (id, student_id, trip_id, seat, pickup_stop, planned_pickup, status)
WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 256),
numbered AS (SELECT id, ROW_NUMBER() OVER (ORDER BY id DESC) rn FROM users WHERE role='STUDENT')
SELECT CONCAT('BOOK-9', LPAD(n, 3, '0')), s.id, t.id,
       CONCAT('F', (n % 9) + 1), 'محطة رئيسية', '07:00', 'NOT_UP'
FROM seq JOIN numbered s ON s.rn = 141 + n
JOIN trips t ON t.code = CAST(111 + ((n-1) % 7) AS CHAR);

-- ---------- مسح التذاكر (من الحجوزات الصاعدة على 105 + حالات العرض) ----------
INSERT INTO scans (booking_id, trip_id, scanned_at, result, note)
SELECT b.id, b.trip_id, b.scanned_at, 'OK', NULL
FROM bookings b JOIN trips t ON t.id=b.trip_id
WHERE t.code='105' AND b.status='UP';

INSERT INTO scans (booking_id, trip_id, scanned_at, result, note) VALUES
(NULL, (SELECT id FROM trips WHERE code='105'), '07:16', 'EXPIRED',  'محمود سيد عبد الله — بطاقة منتهية'),
(NULL, (SELECT id FROM trips WHERE code='105'), '07:12', 'DUPLICATE','سارة صعدت قبل كده 07:07 — مسح مكرر'),
(NULL, (SELECT id FROM trips WHERE code='201'), '07:20', 'WRONG_TRIP','الحجز على رحلة تانية (#201) — الرحلة دي #105');

-- ---------- الإشعارات ----------
INSERT INTO notifications (kind, title, body, is_read, created_at) VALUES
('danger', '🔴 تصعيد: طلب «الباص فاتني» — زياد مصطفى (C5)', 'مرّت 10 دقايق بدون رد من السائق • مقعده اتحرر لقائمة الانتظار (R15/R3) — يحتاج توجيه', 0, '2026-10-18 07:26:00'),
('warn',  '⚠️ رحلة 318# لسه مكمّلتش مواعيدها', 'محطتان ناقصتان في جدول الغد — النشر بيتطلب اكتمال كل المواعيد (R11) • 07:45 — 318#', 0, '2026-10-18 07:05:00'),
('warn',  '🚌 تأخير +3 دقايق عند الحي السابع', 'الحافلة 105# — موعد جديد 07:08 • إشعارات وصلت لطلبة المحطة والمحطات اللي بعدها (R13)', 0, '2026-10-18 07:08:00'),
('info',  '✅ طلب «الباص فاتني» اتحلّ — منى سيد', 'الكابتن وجّهها على 318# (07:45) • التذكرة اتجددت BOOK-7860 • الطالب استلم push', 0, '2026-10-18 07:18:00'),
('info',  '🧠 التحليلات الليلية اكتملت — 03:00 ص', '24 TripObservation • نموذج XGBoost محدّث • demand_v2 مرشح للتقييم', 0, '2026-10-18 03:00:00'),
('danger','🔐 محاولة دخول فاشلة على اللوحة', '3 محاولات بكلمة مرور غلط لحساب m.khaled@unimove-ai.com — الحساب مقفل 15 دقيقة • IP مسجل في Audit Log', 0, '2026-10-18 07:31:00'),
('info',  '📤 تم نشر مواعيد اليوم 06:00', '14 رحلة • 412 طالب استلموا موعد محطتهم بالـ push', 1, '2026-10-18 06:00:00');

-- ---------- الرسائل المرسلة (نفس اللي ظاهرة في إنبوكس التطبيق) ----------
INSERT INTO messages (channel, audience, audience_ref, title, body, recipients, status, sent_at, created_by) VALUES
('push', 'all_students', NULL, '📤 مواعيد اليوم جاهزة — 06:00', '14 رحلة • موعد محطتك اتحدد — افتح التطبيق وشوف محطتك ووقت الاستلام.', 412, 'sent', '2026-10-18 06:00:00', 'a.mahmoud@unimove-ai.com'),
('push', 'trip', '105', '🚌 تأخير 3 دقايق — 105#', 'الحافلة عند الحي السابع — موعد الاستلام الجديد 07:08. التذكرة سارية زي ما هي.', 22, 'sent', '2026-10-18 07:09:00', 'a.mahmoud@unimove-ai.com'),
('sms',  'student', 'a.mourad@eng.asu.edu.eg', 'كود تفعيل حسابك — UniMove', 'كود OTP: 482119 — صالح 10 دقايق. ممنوع مشاركته مع أي حد.', 1, 'sent', '2026-10-17 18:20:00', 'a.mahmoud@unimove-ai.com'),
('push', 'trip', '318', '🧾 رحلة 318# — مواعيد مؤكدة', 'رحلتك 07:45 من الدقي • كن عند المحطة قبل الموعد بـ 5 دقايق.', 25, 'sent', '2026-10-17 20:00:00', 'a.mahmoud@unimove-ai.com'),
('sms',  'all_drivers', NULL, '⏰ تذكير: تجديد الرخص', 'محمد جابر وحسن مبارك — الرخصة منتهية. التجديد مطلوب قبل التعيين في OR-Tools (R16).', 12, 'sent', '2026-10-16 09:00:00', 'a.mahmoud@unimove-ai.com');

-- قراءات من التطبيق (بتظهر في سجل الداشبورد كنسبة «قرأ»)
INSERT IGNORE INTO message_reads (message_id, user_id, read_at)
SELECT m.id, u.id, '2026-10-18 06:07:00'
FROM messages m
JOIN users u ON u.email IN ('student.1@stu.asu.edu.eg', 'student.2@stu.asu.edu.eg', 'student.3@stu.asu.edu.eg')
WHERE m.channel='push' AND m.audience='all_students';

INSERT IGNORE INTO message_reads (message_id, user_id, read_at)
SELECT DISTINCT m.id, b.student_id, '2026-10-18 07:12:00'
FROM messages m
JOIN trips t ON t.code='105'
JOIN bookings b ON b.trip_id=t.id
WHERE m.audience='trip' AND m.audience_ref='105'
LIMIT 5;

-- طلب «الباص فاتني» الجاري (زياد) — بيتعرض في مركز العمليات كإشعار، وسجل الطلب هنا للتطبيق
INSERT INTO missed_requests (student_id, booking_id, trip_code, status, created_at)
SELECT u.id, b.id, t.code, 'WAITLIST', '2026-10-18 07:16:00'
FROM users u JOIN bookings b ON b.student_id=u.id JOIN trips t ON t.id=b.trip_id
WHERE u.email='ziad.mostafa@eng.asu.edu.eg' LIMIT 1;

-- ---------- سجل التدقيق ----------
INSERT INTO audit_log (actor, action, meta, result, created_at) VALUES
('a.mahmoud@unimove-ai.com', 'نشر مواعيد الغد — 14 رحلة', 'IP 10.0.4.21 • دور: مدير التشغيل', 'SUCCESS', '2026-10-18 06:00:12'),
('النظام (رد السائق d4)', 'توجيه طلب «الباص فاتني» — منى سيد → 318#', NULL, 'AUTO', '2026-10-18 07:18:44'),
('m.khaled@unimove-ai.com', 'محاولة دخول فاشلة ×3 — حساب مقفل 15 د', 'IP 10.0.7.88', 'DENIED', '2026-10-18 07:31:02'),
('a.mahmoud@unimove-ai.com', 'تعطيل سائق: محمد جابر — رخصة منتهية', 'رحلاته تحولت لتعيين يدوي', 'MODIFY', '2026-10-17 14:22:00'),
('النظام', 'التحليلات الليلية — 24 TripObservation', 'XGBoost محدّث • demand_v2 مرشح', 'AUTO', '2026-10-18 03:00:00');

-- ---------- نماذج ML ----------
INSERT INTO ml_models (name, mae, rmse, status) VALUES
('Baseline — المتوسط التاريخي', 11.5, 14.2, 'مرجع للمقارنة'),
('Linear / Ridge',               8.1, 10.4, 'خطي بسيط'),
('Random Forest',                4.6,  7.1, 'قريب من الأفضل'),
('Gradient Boosting — XGBoost',  4.2,  6.8, 'المختار للإنتاج ✓'),
('demand_v2 (مرشح)',             3.9, NULL, 'بانتظار التقييم');

-- ---------- توقعات الطلب مقابل السعة ----------
INSERT INTO demand_forecasts (trip_id, forecast, capacity, label, line)
SELECT t.id, 46, 28, 'OVER_CAPACITY_RISK', 'مدينة نصر 07:30 — RT-NASR-UNI' FROM trips t WHERE t.code='201';
INSERT INTO demand_forecasts (trip_id, forecast, capacity, label, line)
SELECT t.id, 52, 50, 'AT_CAPACITY_LIMIT', 'التجمع 07:00 — RT-TG-UNI' FROM trips t WHERE t.code='205';
INSERT INTO demand_forecasts (trip_id, forecast, capacity, label, line)
SELECT t.id, 38, 44, 'OPTIMAL_MATCH', 'المعادي 07:30 — RT-MAAD-UNI' FROM trips t WHERE t.code='202';
INSERT INTO demand_forecasts (trip_id, forecast, capacity, label, line)
SELECT t.id, 19, 50, 'UNDER_UTILIZED', 'الدقي 08:00 — RT-DOKKI-UNI' FROM trips t WHERE t.code='203';
INSERT INTO demand_forecasts (trip_id, forecast, capacity, label, line)
SELECT t.id, 24, 28, 'OPTIMAL_MATCH', 'مدينة نصر 10:30 — RT-NASR-UNI' FROM trips t WHERE t.code='204';

-- ---------- الحجوزات الأسبوعية (المجموع 1,284) ----------
INSERT INTO weekly_bookings (day_name, day_ord, bookings) VALUES
('سبت', 1, 142), ('أحد', 2, 165), ('اثنين', 3, 188), ('ثلاثاء', 4, 201),
('أربعاء', 5, 176), ('خميس', 6, 219), ('جمعة', 7, 193);

-- ---------- أيام التشغيل (R14) — الجمعة مقفولة في العقد ----------
INSERT INTO operating_days (day_ord, day_name, operating) VALUES
(1, 'سبت', 1), (2, 'أحد', 1), (3, 'اثنين', 1), (4, 'ثلاثاء', 1),
(5, 'أربعاء', 1), (6, 'خميس', 1), (7, 'جمعة', 0);

SET FOREIGN_KEY_CHECKS = 1;

-- ============================================================
-- حسابات تحقق سريعة (المفروض تطلع كده):
--   SELECT COUNT(*) FROM trips;              -- 14
--   SELECT COUNT(*) FROM users WHERE role='STUDENT';   -- 1,240
--   SELECT COUNT(*) FROM bookings;           -- 412
--   SELECT SUM(bookings) FROM weekly_bookings; -- 1,284
--   SELECT COUNT(*) FROM buses;              -- 20
-- ============================================================


-- ============ ترقية v52: جداول نتائج التدريب الفعلية (نوتبوكات ml/) ============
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
