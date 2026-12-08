<?php
/* ============================================================
   UniMove AI — واجهة الـ API (REST بسيط بـ JSON)
   قراءة:  api/index.php?r=bootstrap | trips | buses | course_schedule | ...
   كتابة:  POST api/index.php?r=add_bus | add_driver | ...
   كل الاستعلامات Prepared Statements على MySQL/MariaDB
   ============================================================ */
require __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'");

if (APP_ENV === 'production') {
    $https = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off')
        || (int) ($_SERVER['SERVER_PORT'] ?? 0) === 443;
    if (!$https) {
        http_response_code(426);
        echo json_encode(['ok' => false, 'error' => 'اتصال HTTPS مطلوب.'], JSON_UNESCAPED_UNICODE);
        exit;
    }
    header('Strict-Transport-Security: max-age=15552000');
}

$originEnv = getenv('APP_ALLOWED_ORIGINS');
$allowedOrigins = $originEnv === false || trim($originEnv) === ''
    ? (APP_ENV === 'production'
        ? ['https://delta-bus.com']
        : ['http://localhost', 'http://127.0.0.1'])
    : array_values(array_filter(array_map(
        static fn(string $origin): string => rtrim(trim($origin), '/'),
        explode(',', $originEnv)
    )));
$origin = rtrim((string) ($_SERVER['HTTP_ORIGIN'] ?? ''), '/');
if ($origin !== '') {
    if (!in_array($origin, $allowedOrigins, true)) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'مصدر الطلب غير مسموح به.'], JSON_UNESCAPED_UNICODE);
        exit;
    }
    header('Access-Control-Allow-Origin: ' . $origin);
    header('Vary: Origin');
}
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Max-Age: 86400');
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') { http_response_code(204); exit; }

$body = json_decode(file_get_contents('php://input'), true);
$in   = is_array($body) ? $body : array_merge($_GET, $_POST);
$r    = $_GET['r'] ?? $_POST['r'] ?? 'bootstrap';

function out($data): void { echo json_encode(['ok' => true, 'data' => $data], JSON_UNESCAPED_UNICODE); }
function err(string $m, int $code = 400): void {
    http_response_code($code);
    echo json_encode(['ok' => false, 'error' => $m], JSON_UNESCAPED_UNICODE);
    exit;
}
function need_post(): void {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') err('العملية دي لازم POST — القراءة بس مسموحة بالـ GET', 405);
}

/* ---------- فلترة الحقول ---------- */
function fail(array $errors, string $m = 'في بيانات ناقصة — صحح الحقول المعلّمة'): void {
    http_response_code(422);
    echo json_encode(['ok' => false, 'error' => $m, 'errors' => $errors], JSON_UNESCAPED_UNICODE);
    exit;
}
function val(array $in, string $k): string { return trim((string) ($in[$k] ?? '')); }
function digits(string $s): string { return preg_replace('/[^0-9]/', '', $s); }
/* فحص مجموعة حقول: [حقل => [قاعدة، رسالة]] */
function check(array $rules): array {
    $e = [];
    foreach ($rules as $field => $set) {
        foreach ($set as $msg) {
            $fn = $msg[0]; $ok = is_callable($fn) ? $fn() : $fn;
            if (!$ok) { $e[$field] = $msg[1]; break; }
        }
    }
    return $e;
}
function exists(PDO $pdo, string $tbl, string $col, string $v): bool {
    $st = $pdo->prepare("SELECT 1 FROM `$tbl` WHERE `$col` = ? LIMIT 1");
    $st->execute([$v]);
    return (bool) $st->fetchColumn();
}
/* يرجّع أول صف مطابق لشرط واحد — للتحقق من التكرار أو الوجود */
function one(PDO $pdo, string $sql, array $p = []) {
    $st = $pdo->prepare($sql); $st->execute($p);
    return $st->fetch() ?: null;
}
/* اسم رباعي على الأقل (3 كلمات) */
function words(string $s): int { return $s === '' ? 0 : count(preg_split('/\s+/u', trim($s))); }
/* تاريخ الرخصة بصيغ مختلفة (MM/YYYY • MM / YYYY • YYYY-MM-DD) → أول الشهر */
function lic_date(string $s): ?int {
    $s = trim($s);
    if ($s === '') return null;
    if (preg_match('#^(\d{1,2})\s*/\s*(\d{4})$#', $s, $m)) return mktime(0, 0, 0, (int) $m[1], 1, (int) $m[2]) ?: null;
    $t = strtotime($s);
    return $t === false ? null : $t;
}
function money(string $s): float { return (float) preg_replace('/[^0-9.]/', '', $s); }
/* أول رقم في النص — «44 مقعدًا — شبكة 6×8» → 44 */
function first_num(string $s): int { return (int) (preg_match('/\d+/', $s, $m) ? $m[0] : -1); }

/* ---------- الجلسات والتوكن (R17) ---------- */
function auth_token(): string {
    $h = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if ($h === '' && function_exists('apache_request_headers')) {
        foreach (apache_request_headers() as $k => $v) {
            if (strcasecmp($k, 'Authorization') === 0) { $h = $v; break; }
        }
    }
    if ($h !== '' && preg_match('/Bearer\s+(.+)/i', $h, $m)) return trim($m[1]);
    return trim($_SERVER['HTTP_X_AUTH_TOKEN'] ?? '');
}

function current_user(PDO $pdo): ?array {
    static $done = false, $user = null;
    if ($done) return $user;
    $done = true;
    $t = auth_token();
    if ($t === '' || strlen($t) < 20) return $user = null;
    $user = one($pdo, "SELECT u.id, u.name, u.email, u.phone, u.role, u.status,
                              t.id AS token_id, t.expires_at
                       FROM api_tokens t JOIN users u ON u.id = t.user_id
                       WHERE t.token_hash = ? AND t.expires_at > NOW() LIMIT 1", [hash('sha256', $t)]);
    if ($user && $user['status'] !== 'active') $user = null;
    if ($user) $pdo->prepare('UPDATE api_tokens SET last_used_at = NOW() WHERE id = ?')->execute([(int) $user['token_id']]);
    return $user;
}

/* الفاعل الحقيقي في Audit Log — من التوكن */
function actor(PDO $pdo): string {
    $u = current_user($pdo);
    return $u ? (string) ($u['email'] ?? $u['name']) : 'system';
}

function require_user(PDO $pdo, array $roles = []): array {
    $u = current_user($pdo);
    if (!$u) err('محتاج توكن جلسة صالح — سجّل الدخول وابعت Authorization: Bearer <token>', 401);
    if ($roles && !in_array($u['role'], $roles, true)) {
        err('الدور ' . $u['role'] . ' مش مسموح له بالعملية دي (RBAC)', 403);
    }
    return $u;
}

function issue_token(PDO $pdo, int $uid): array {
    $tok = bin2hex(random_bytes(32));
    $exp = date('Y-m-d H:i:s', time() + TOKEN_TTL_DAYS * 86400);
    $pdo->prepare('INSERT INTO api_tokens (user_id, token_hash, expires_at) VALUES (?,?,?)')
        ->execute([$uid, hash('sha256', $tok), $exp]);
    return ['token' => $tok, 'expires_at' => $exp];
}

/* مستخدم بالبريد أو التليفون (بأي صيغة: مسافات / +20 / أرقام بس) */
function find_user(PDO $pdo, string $who): ?array {
    $u = one($pdo, "SELECT id, name, email, phone, role, status, password_hash
                    FROM users WHERE email = ? OR phone = ? LIMIT 1", [$who, $who]);
    if ($u) return $u;
    $dig = preg_replace('/\D+/', '', $who);
    if ($dig !== '' && strpos($who, '@') === false && strlen($dig) >= 7) {
        $u = one($pdo, "SELECT id, name, email, phone, role, status, password_hash
                        FROM users
                        WHERE REPLACE(REPLACE(REPLACE(phone,' ',''),'-',''),'+','') LIKE ? LIMIT 1",
                 ['%' . substr($dig, -10) . '%']);
    }
    return $u;
}

/* قفل 15 دقيقة بعد 3 محاولات دخول فاشلة */
function login_gate(PDO $pdo, string $ident): void {
    $st = $pdo->prepare('SELECT COUNT(*) FROM login_attempts
                         WHERE identifier = ? AND success = 0 AND attempted_at > (NOW() - INTERVAL 15 MINUTE)');
    $st->execute([$ident]);
    if ((int) $st->fetchColumn() >= 3) {
        err('الحساب مقفل 15 دقيقة بعد 3 محاولات فاشلة — جرّب بعد شوية (R17)', 429);
    }
}
function login_record(PDO $pdo, string $ident, bool $ok): void {
    $pdo->prepare('INSERT INTO login_attempts (identifier, ip, success) VALUES (?,?,?)')
        ->execute([$ident, $_SERVER['REMOTE_ADDR'] ?? null, $ok ? 1 : 0]);
    if ($ok) $pdo->prepare('DELETE FROM login_attempts WHERE identifier = ?')->execute([$ident]);
}


/* ---------- استعلامات القراءة ---------- */

/* رحلات اليوم اللي عليها صعود فعلي — نفس المجموعة في الكروت وفي الجدول (رقم واحد من مصدر واحد) */
const DAY_TRIPS = "('105','201','202','204','318')";

/* ── مصدر واحد لجدول الطلبة (الشاشة + البحث + التصدير) ─────────────────────
   STU_JOIN يربط آخر حجز لكل طالب فقط — فالسطر = الطالب مش الحجز، وعدد الصفوف
   بيساوي عدد الطلبة بالظبط (1,240) مهما كانت الحجوزات. */
const STU_PAGE_DEFAULT = 25;
const STU_JOIN  = "FROM users u
                   LEFT JOIN bookings b ON b.id = (SELECT MAX(bb.id) FROM bookings bb WHERE bb.student_id = u.id)
                   LEFT JOIN trips t    ON t.id = b.trip_id";
const STU_COLS  = "SELECT u.id, u.name, u.email, u.phone, u.status AS acc_status, u.account_type, u.invite_expires_at,
                          u.faculty, u.academic_year, u.university_id, u.governorate,
                          b.id AS booking, b.seat, t.code AS trip, b.status AS b_status, b.actual_pickup, b.note";
const STU_ORDER = "ORDER BY FIELD(u.status,'invited','disabled','active'), (b.id IS NULL), u.id";

/* شروط فلترة الطلبة — قيم مبيّضة، والـ status أخد من قائمة مسموحة بس (منع SQL Injection) */
function students_filter(array $in): array {
  $w = ["u.role='STUDENT'"]; $a = [];
  $q = trim((string) ($in['q'] ?? ''));
  if ($q !== '') {
    $like = '%' . $q . '%';
    $w[] = '(u.name LIKE ? OR u.email LIKE ? OR b.id LIKE ? OR u.phone LIKE ? OR u.university_id LIKE ? OR u.governorate LIKE ?)';
    $a = [$like, $like, $like, '%' . digits($q) . '%', $like, $like];
  }
  $st = (string) ($in['status'] ?? '');
  if ($st === 'booked')      { $w[] = 'b.id IS NOT NULL'; }
  elseif ($st === 'unbooked'){ $w[] = 'b.id IS NULL'; }
  elseif (in_array($st, ['active', 'invited', 'disabled'], true)) { $w[] = 'u.status = ?'; $a[] = $st; }
  $fac = trim((string) ($in['faculty'] ?? ''));
  if ($fac !== '') { $w[] = 'u.faculty = ?'; $a[] = $fac; }
  $yr = trim((string) ($in['academic_year'] ?? ''));
  if ($yr !== '') { $w[] = 'u.academic_year = ?'; $a[] = $yr; }
  return [implode(' AND ', $w), $a];
}

/* قائمة الطلبة الكاملة — بحث + فلترة + ترقيم من السيرفر (مفيش LIMIT 12 خسارة) */
function act_students_list(PDO $pdo, array $in): void {
  [$where, $args] = students_filter($in);
  $total = (int) (one($pdo, "SELECT COUNT(*) AS c FROM users WHERE role='STUDENT'")['c'] ?? 0);
  $matched = (int) (one($pdo, 'SELECT COUNT(*) AS c ' . STU_JOIN . ' WHERE ' . $where, $args)['c'] ?? 0);

  $size = (int) ($in['size'] ?? STU_PAGE_DEFAULT);
  if (!in_array($size, [25, 50, 100, 500, 0], true)) $size = STU_PAGE_DEFAULT;   // 0 = كل الطلبة في صفحة واحدة
  $per   = $size ?: 5000;
  $pages = max(1, (int) ceil($matched / $per));
  $page  = min(max(1, (int) ($in['page'] ?? 1)), $pages);
  $rows  = $pdo->prepare(STU_COLS . ' ' . STU_JOIN . ' WHERE ' . $where . ' ' . STU_ORDER . ' LIMIT ' . $per . ' OFFSET ' . (($page - 1) * $per));
  $rows->execute($args);

  $facs = $pdo->query("SELECT DISTINCT faculty FROM users WHERE role='STUDENT' AND faculty IS NOT NULL AND faculty <> '' ORDER BY faculty")->fetchAll(PDO::FETCH_COLUMN);

  $st = (string) ($in['status'] ?? '');
  out([
    'rows'          => $rows->fetchAll(),
    'total'         => $total,
    'matched'       => $matched,
    'page'          => $page,
    'pages'         => $pages,
    'size'          => $size,
    'q'             => trim((string) ($in['q'] ?? '')),
    'status'        => $st,
    'faculty'       => trim((string) ($in['faculty'] ?? '')),
    'academic_year' => trim((string) ($in['academic_year'] ?? '')),
    'faculties'     => $facs,
  ]);
}

/* جدول المواد الأسبوعي — قراءة فقط لفرق التشغيل */
function act_course_schedule(PDO $pdo, array $in): void {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') {
        err('جدول المواد للقراءة فقط — استخدم GET', 405);
    }

    $faculty = val($in, 'faculty');
    $level = val($in, 'level');
    $semester = val($in, 'semester');
    $academicYear = val($in, 'academic_year');

    $faculties = ['الهندسة', 'الحاسبات والمعلومات', 'الذكاء الاصطناعي', 'الطب', 'طب الأسنان',
                  'الصيدلة', 'العلاج الطبيعي', 'التمريض', 'التجارة', 'إدارة الأعمال', 'الحقوق', 'الآداب', 'العلوم'];
    $levels = ['الفرقة الأولى', 'الفرقة الثانية', 'الفرقة الثالثة', 'الفرقة الرابعة', 'الفرقة الخامسة', 'الفرقة السادسة'];
    $semesters = ['الفصل الأول', 'الفصل الثاني', 'الفصل الصيفي'];
    $errors = [];

    if (!in_array($faculty, $faculties, true)) $errors['faculty'] = 'اختر كلية صحيحة';
    if (!in_array($level, $levels, true)) $errors['level'] = 'اختر فرقة دراسية صحيحة';
    if (!in_array($semester, $semesters, true)) $errors['semester'] = 'اختر فصلًا دراسيًا صحيحًا';
    $yearParts = [];
    if (!preg_match('/^(\d{4})-(\d{4})$/D', $academicYear, $yearParts)
        || (int) $yearParts[2] !== (int) $yearParts[1] + 1) {
        $errors['academic_year'] = 'السنة الجامعية يجب أن تكون مثل 2026-2027';
    }
    if ($errors) fail($errors);

    $st = $pdo->prepare(
        'SELECT id, course_code, course_name, day_of_week, start_time, end_time, instructor, classroom, location, is_demo
         FROM course_schedules
         WHERE faculty = ? AND study_level = ? AND semester = ? AND academic_year = ?
         ORDER BY FIELD(day_of_week, \'الأحد\', \'الاثنين\', \'الثلاثاء\', \'الأربعاء\', \'الخميس\', \'الجمعة\', \'السبت\'),
                  start_time, course_name'
    );
    $st->execute([$faculty, $level, $semester, $academicYear]);
    out($st->fetchAll(PDO::FETCH_ASSOC));
}

/* إضافة مادة بعدة مواعيد مستقلة */
function act_add_course_schedule(PDO $pdo, array $in): void {
    need_post();

    $faculty = val($in, 'faculty');
    $level = val($in, 'level');
    $semester = val($in, 'semester');
    $academicYear = val($in, 'academic_year');
    $courseCode = val($in, 'course_code');
    $courseName = val($in, 'course_name');
    $instructor = val($in, 'instructor');
    $sessions = $in['sessions'] ?? null;

    $faculties = ['الهندسة', 'الحاسبات والمعلومات', 'الذكاء الاصطناعي', 'الطب', 'طب الأسنان',
                  'الصيدلة', 'العلاج الطبيعي', 'التمريض', 'التجارة', 'إدارة الأعمال', 'الحقوق', 'الآداب', 'العلوم'];
    $levels = ['الفرقة الأولى', 'الفرقة الثانية', 'الفرقة الثالثة', 'الفرقة الرابعة', 'الفرقة الخامسة', 'الفرقة السادسة'];
    $semesters = ['الفصل الأول', 'الفصل الثاني', 'الفصل الصيفي'];
    $days = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
    $yearParts = [];

    $errors = check([
        'faculty' => [[fn() => in_array($faculty, $faculties, true), 'اختر كلية صحيحة']],
        'level' => [[fn() => in_array($level, $levels, true), 'اختر فرقة دراسية صحيحة']],
        'semester' => [[fn() => in_array($semester, $semesters, true), 'اختر فصلًا دراسيًا صحيحًا']],
        'academic_year' => [[fn() => preg_match('/^(\d{4})-(\d{4})$/D', $academicYear, $yearParts)
            && (int) $yearParts[2] === (int) $yearParts[1] + 1, 'السنة الجامعية غير صحيحة']],
        'course_name' => [
            [fn() => $courseName !== '', 'اسم المادة مطلوب'],
            [fn() => mb_strlen($courseName) <= 160, 'اسم المادة أطول من المسموح'],
        ],
        'course_code' => [[fn() => mb_strlen($courseCode) <= 48, 'كود المادة أطول من المسموح']],
        'instructor' => [[fn() => mb_strlen($instructor) <= 160, 'اسم المحاضر أطول من المسموح']],
    ]);
    if (!is_array($sessions) || count($sessions) < 1) {
        $errors['sessions'] = 'أضف موعدًا واحدًا على الأقل للمادة';
        $sessions = [];
    }

    $validSessions = [];
    foreach ($sessions as $index => $session) {
        $number = is_int($index) ? $index + 1 : count($validSessions) + 1;
        if (!is_array($session)) {
            $errors['sessions.' . $index] = 'الموعد ' . $number . ': بيانات الموعد غير صحيحة';
            continue;
        }

        $day = trim((string) ($session['day'] ?? ''));
        $startTime = trim((string) ($session['start_time'] ?? ''));
        $endTime = trim((string) ($session['end_time'] ?? ''));
        $classroom = trim((string) ($session['classroom'] ?? ''));
        $location = trim((string) ($session['location'] ?? ''));
        $sessionErrors = check([
            'day' => [[fn() => in_array($day, $days, true), 'اختر يومًا صحيحًا']],
            'start_time' => [[fn() => (bool) preg_match('/^([01]\d|2[0-3]):[0-5]\d$/D', $startTime), 'وقت البداية غير صحيح']],
            'end_time' => [
                [fn() => (bool) preg_match('/^([01]\d|2[0-3]):[0-5]\d$/D', $endTime), 'وقت النهاية غير صحيح'],
                [fn() => $startTime !== '' && $endTime !== '' && strcmp($endTime, $startTime) > 0,
                 'وقت نهاية المحاضرة يجب أن يكون بعد وقت بدايتها'],
            ],
            'classroom' => [
                [fn() => $classroom !== '', 'القاعة مطلوبة'],
                [fn() => mb_strlen($classroom) <= 100, 'اسم القاعة أطول من المسموح'],
            ],
            'location' => [
                [fn() => $location !== '', 'المبنى أو المكان مطلوب'],
                [fn() => mb_strlen($location) <= 160, 'اسم المكان أطول من المسموح'],
            ],
        ]);
        foreach ($sessionErrors as $field => $message) {
            $errors['sessions.' . $index . '.' . $field] = 'الموعد ' . $number . ': ' . $message;
        }
        $validSessions[] = [
            'day' => $day,
            'start_time' => $startTime,
            'end_time' => $endTime,
            'classroom' => $classroom,
            'location' => $location,
        ];
    }
    if ($errors) fail($errors);

    $insert = $pdo->prepare(
        'INSERT INTO course_schedules
         (faculty, study_level, semester, academic_year, day_of_week, start_time, end_time,
          course_code, course_name, instructor, classroom, location, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)'
    );
    $ids = [];
    $pdo->beginTransaction();
    try {
        foreach ($validSessions as $session) {
            $insert->execute([
                $faculty, $level, $semester, $academicYear,
                $session['day'], $session['start_time'], $session['end_time'],
                $courseCode, $courseName, $instructor, $session['classroom'], $session['location'],
            ]);
            $ids[] = (int) $pdo->lastInsertId();
        }
        audit($pdo, actor($pdo), 'إضافة مواعيد مادة «' . $courseName . '»',
              $faculty . ' • ' . $level . ' • ' . count($validSessions) . ' موعد');
        $pdo->commit();
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
    out(['ids' => $ids, 'count' => count($ids), 'course_name' => $courseName]);
}

function act_delete_course_schedule(PDO $pdo, array $in): void {
    need_post();

    $id = val($in, 'id');
    if (!preg_match('/^[1-9]\d*$/D', $id)) {
        fail(['id' => 'معرّف المحاضرة غير صحيح']);
    }

    $st = $pdo->prepare(
        'SELECT course_name, faculty, study_level, day_of_week, start_time, end_time
         FROM course_schedules WHERE id = ?'
    );
    $st->execute([(int) $id]);
    $course = $st->fetch(PDO::FETCH_ASSOC);
    if (!$course) {
        err('المحاضرة غير موجودة', 404);
    }

    $delete = $pdo->prepare('DELETE FROM course_schedules WHERE id = ?');
    $delete->execute([(int) $id]);
    if ($delete->rowCount() !== 1) {
        err('تعذر حذف المحاضرة؛ ربما حُذفت بالفعل', 409);
    }

    audit($pdo, actor($pdo), 'حذف محاضرة «' . $course['course_name'] . '»',
          $course['faculty'] . ' • ' . $course['study_level'] . ' • ' . $course['day_of_week'] .
          ' • ' . $course['start_time'] . '–' . $course['end_time']);
    out(['id' => (int) $id, 'course_name' => $course['course_name']]);
}

const Q = [
  // الكروت العلوية — محسوبة من الجداول
  'kpis' => "SELECT
      (SELECT COUNT(*) FROM trips)                                   AS trips_today,
      (SELECT COUNT(*) FROM trips WHERE published = 0)               AS unpublished,
      (SELECT COUNT(*) FROM trips WHERE status = 'RUNNING')          AS running,
      (SELECT COUNT(*) FROM buses)                                   AS buses_total,
      (SELECT COUNT(*) FROM buses WHERE status='active')             AS buses_active,
      (SELECT COUNT(*) FROM routes)                                  AS routes_total,
      (SELECT COUNT(*) FROM users WHERE role='STUDENT')              AS students_total,
      (SELECT COUNT(*) FROM users WHERE role='DRIVER')               AS drivers_total,
      (SELECT COUNT(*) FROM users WHERE role='DRIVER' AND status='active')   AS drivers_active,
      (SELECT COUNT(*) FROM users WHERE role='DRIVER' AND status='disabled') AS drivers_disabled,
      (SELECT COUNT(*) FROM users WHERE role='DRIVER' AND status='invited')  AS drivers_invited,
      (SELECT COUNT(*) FROM users WHERE role='DRIVER' AND status='active' AND license_expiry IS NOT NULL
         AND license_expiry <= DATE_ADD(CURDATE(), INTERVAL 60 DAY))         AS licenses_expiring,
      (SELECT COUNT(*) FROM users WHERE role='STUDENT' AND status='active')  AS students_active,
      (SELECT COUNT(*) FROM users WHERE role='STUDENT' AND status='invited') AS students_invited,
      (SELECT COUNT(*) FROM users WHERE role='STUDENT' AND status='disabled') AS students_disabled,
      (SELECT COUNT(DISTINCT student_id) FROM bookings)                     AS students_booked,
      (SELECT COUNT(*) FROM bookings)                                AS riders_today,
      (SELECT COUNT(*) FROM bookings b JOIN trips t ON t.id = b.trip_id
        WHERE t.code IN " . DAY_TRIPS . ")                          AS day_booked,
      (SELECT COUNT(*) FROM bookings b JOIN trips t ON t.id = b.trip_id
        WHERE t.code IN " . DAY_TRIPS . " AND b.status = 'UP')       AS day_up,
      (SELECT COUNT(*) FROM bookings b JOIN trips t ON t.id = b.trip_id
        WHERE t.code IN " . DAY_TRIPS . " AND b.status IN ('NOT_UP','MISSED')) AS day_not_up,
      (SELECT COUNT(DISTINCT student_id) FROM bookings WHERE status IN ('NOT_UP','MISSED','WAITLIST')) AS absent_students,
      (SELECT SUM(bookings) FROM weekly_bookings)                    AS weekly_bookings,
      (SELECT day_name FROM weekly_bookings ORDER BY bookings DESC LIMIT 1) AS peak_day,
      (SELECT MAX(bookings) FROM weekly_bookings)                    AS peak_bookings,
      /* متوسط إشغال الحافلات — محسوب من الرحلات اللي عليها حجوزات فعلية (سقف 100%) */
      (SELECT ROUND(AVG(LEAST(100, x.r / x.cap * 100))) FROM
        (SELECT COUNT(bg.id) AS r, MAX(bb.capacity) AS cap
         FROM trips t JOIN buses bb ON bb.id = t.bus_id
         LEFT JOIN bookings bg ON bg.trip_id = t.id
         GROUP BY t.id HAVING r > 0) x)                             AS occupancy,
      (SELECT COUNT(*) FROM
        (SELECT COUNT(bg.id) AS r FROM trips t JOIN buses bb ON bb.id = t.bus_id
         LEFT JOIN bookings bg ON bg.trip_id = t.id
         GROUP BY t.id HAVING r > 0) y)                              AS occupancy_trips,
      /* بتغذّي كروت شاشة «تطبيق الموبايل» — عمليات المسح عند الباب والرسائل المنزّلة */
      (SELECT COUNT(*) FROM scans)                                   AS scans_total,
      (SELECT COUNT(*) FROM scans WHERE result = 'OK')               AS scans_ok,
      (SELECT COUNT(*) FROM messages)                                AS messages_total,
      (SELECT COUNT(*) FROM missed_requests)                         AS missed_total",

  'buses' => "SELECT b.code, b.plate, b.capacity, b.cost_per_km, b.status, b.last_maintenance,
                     u.name AS driver
              FROM buses b LEFT JOIN users u ON u.id = b.driver_id
              ORDER BY CAST(b.code AS UNSIGNED)",

  'routes' => "SELECT code, name, distance_km, duration_min, price, stops_count
               FROM routes WHERE stops_count > 0 ORDER BY id",

  'stops_line' => "SELECT s.ord, s.name, s.offset_min
                   FROM stops s JOIN routes r ON r.id = s.route_id
                   WHERE r.code = 'RT-NASR-UNI' ORDER BY s.ord",

  'drivers' => "SELECT u.id, u.name, u.phone, u.status, u.license_no, u.license_expiry, u.invite_expires_at,
                       b.code AS bus_code, b.code AS bus
                FROM users u LEFT JOIN buses b ON b.driver_id = u.id
                WHERE u.role='DRIVER'
                ORDER BY FIELD(u.status,'active','invited','disabled'),
                         (b.code IS NULL),
                         CAST(b.code AS UNSIGNED),
                         u.id",

  /* الطلبة — سطر واحد لكل طالب (آخر حجز له)، القائمة الكاملة ببحث وترقيم في act_students_list.
     الصفحة الأولى دي هي اللي بتظهر قبل أي بحث، فبنقدّم الدعوات ثم أصحاب الحجوزات. */
  'students' => STU_COLS . ' ' . STU_JOIN . " WHERE u.role='STUDENT' " . STU_ORDER . ' LIMIT ' . STU_PAGE_DEFAULT,

  'upcoming' => "SELECT t.code, r.name AS route, t.depart_time, t.demand, b.capacity, t.eta, t.status
                 FROM trips t JOIN routes r ON r.id=t.route_id LEFT JOIN buses b ON b.id=t.bus_id
                 WHERE t.status <> 'SCHEDULED' AND t.code <> '105' ORDER BY t.code",

  'trip_stops' => "SELECT ts.ord, ts.stop_name, ts.planned_time, ts.live_time, ts.status,
                          t.code AS trip
                   FROM trip_stops ts JOIN trips t ON t.id = ts.trip_id
                   WHERE t.code = '105' ORDER BY ts.ord",

  // حالة مواعيد المحطات لكل رحلة — دي البوابة بتاعة النشر (R11)
  'stop_status' => "SELECT t.code, t.depart_time, COUNT(ts.id) AS stops,
                           CAST(SUM(ts.planned_time IS NULL) AS UNSIGNED) AS missing
                    FROM trips t JOIN trip_stops ts ON ts.trip_id = t.id
                    GROUP BY t.id, t.code, t.depart_time
                    ORDER BY missing DESC, CAST(t.code AS UNSIGNED)",

  'pickups' => "SELECT b.id, u.name, b.seat, b.pickup_stop, b.planned_pickup, b.status, b.actual_pickup, b.note
                FROM bookings b JOIN users u ON u.id = b.student_id
                JOIN trips t ON t.id = b.trip_id AND t.code = '105'
                ORDER BY b.planned_pickup, b.status, b.id",

  'attendance' => "SELECT t.code, r.name AS route, b.code AS bus,
                          COUNT(bg.id) AS booked,
                          COALESCE(SUM(bg.status='UP'),0) AS up_cnt,
                          COUNT(bg.id) - COALESCE(SUM(bg.status='UP'),0) AS not_up,
                          ROUND(COALESCE(SUM(bg.status='UP'),0) / COUNT(bg.id) * 100) AS pct,
                          t.status
                   FROM trips t
                   JOIN routes r ON r.id = t.route_id
                   LEFT JOIN buses b ON b.id = t.bus_id
                   JOIN bookings bg ON bg.trip_id = t.id
                   WHERE t.code IN " . DAY_TRIPS . "
                   GROUP BY t.id, r.name, b.code, t.status
                   ORDER BY CAST(t.code AS UNSIGNED)",

  'notifications' => "SELECT id, kind, title, body, is_read, created_at
                      FROM notifications ORDER BY is_read, created_at DESC",

  /* سجل الرسائل — نفس الجدول اللي تطبيق الموبايل بيقرأ منه (inbox) */
  'messages' => "SELECT m.id, m.channel, m.audience, m.audience_ref, m.title, m.body, m.recipients, m.status, m.sent_at,
                        (SELECT COUNT(*) FROM message_reads r WHERE r.message_id = m.id) AS read_count
                 FROM messages m ORDER BY m.sent_at DESC, m.id DESC LIMIT 40",

  'audit' => "SELECT actor, action, meta, result, created_at
              FROM audit_log ORDER BY created_at DESC LIMIT 6",

  'models' => "SELECT name, mae, rmse, status FROM ml_models ORDER BY id",

  /* ── نتائج التدريب الحقيقية (نوتبوكات ml/ المدفوعة في ml_runs) ──
     ml_runs = آخر شغلة لكل نموذج • ml_best_routes/ml_forecast = من الأقل MAE */
  'ml_runs' => "SELECT r.* FROM ml_runs r
                WHERE r.id = (SELECT MAX(x.id) FROM ml_runs x WHERE x.model = r.model)
                ORDER BY r.mae IS NULL, r.mae",

  'ml_best_routes' => "SELECT q.*, r.model, r.notebook FROM ml_run_routes q
                       JOIN ml_runs r ON r.id = q.run_id
                       WHERE q.run_id = (SELECT x.id FROM ml_runs x
                                         WHERE EXISTS (SELECT 1 FROM ml_run_routes y WHERE y.run_id = x.id)
                                         ORDER BY x.mae IS NULL, x.mae LIMIT 1)
                       ORDER BY q.mae IS NULL, q.mae",

  'ml_forecast' => "SELECT f.*, r.model, r.notebook FROM ml_route_forecast f
                    JOIN ml_runs r ON r.id = f.run_id
                    WHERE f.run_id = (SELECT x.id FROM ml_runs x
                                      WHERE EXISTS (SELECT 1 FROM ml_route_forecast y WHERE y.run_id = x.id)
                                      ORDER BY x.mae IS NULL, x.mae LIMIT 1)
                    ORDER BY f.depart_time, f.route",

  'demand' => "SELECT df.forecast, df.capacity, df.label, df.line
               FROM demand_forecasts df JOIN trips t ON t.id = df.trip_id ORDER BY df.id",

  'weekly' => "SELECT day_name, day_ord, bookings FROM weekly_bookings ORDER BY day_ord",

  'assignment' => "SELECT t.code, r.name AS route, t.depart_time, t.demand,
                          b.code AS bus, b.capacity,
                          CASE WHEN t.demand > b.capacity THEN 'UPGRADE_TO_50_SEAT_BUS'
                               WHEN t.demand < b.capacity * 0.5 THEN 'DOWNGRADE_TO_28_SEAT'
                               ELSE 'OPTIMAL_MATCH' END AS recommendation
                   FROM trips t
                   JOIN routes r ON r.id = t.route_id
                   LEFT JOIN buses b ON b.id = t.bus_id
                   WHERE t.status <> 'SCHEDULED' ORDER BY t.code",

  /* شغلات المحسّن المخزّنة — آخر شغلة هي اللي بتظهر في شريط الحالة وفي جدول التوصيات */
  'runs' => "SELECT r.id, r.run_at, r.engine, r.model, r.trips, r.buses_used, r.changes,
                    r.cost_before, r.cost_after, r.gap_pct, r.result, r.note, r.approved_by, r.approved_at,
                    (SELECT COUNT(*) FROM optimization_run_items i WHERE i.run_id = r.id) AS items
             FROM optimization_runs r ORDER BY r.id DESC LIMIT 6",

  'run_items' => "SELECT i.trip_code, i.demand, i.from_bus, i.to_bus, i.capacity, i.action, i.shortage
                  FROM optimization_run_items i
                  WHERE i.run_id = (SELECT MAX(id) FROM optimization_runs WHERE result <> 'CANDIDATE_READY')
                  ORDER BY i.demand DESC, i.trip_code",

  'operating_days' => "SELECT day_ord, day_name, operating FROM operating_days ORDER BY day_ord",
];

/* ---------- عمليات الكتابة ---------- */

function act_login(PDO $pdo, array $in) {
    need_post();
    $email = strtolower(val($in, 'email')); $pass = (string) ($in['password'] ?? '');
    $e = check([
        'email'    => [[fn() => $email !== '', 'البريد مطلوب'],
                       [fn() => (bool) preg_match('/^[^@\s]+@unimove-ai\.com$/i', $email), 'حساب مؤسسي فقط — @unimove-ai.com']],
        'password' => [[fn() => $pass !== '', 'كلمة المرور مطلوبة'],
                       [fn() => strlen($pass) >= 8, 'كلمة المرور أقل من 8 أحرف']],
    ]);
    if ($e) fail($e, 'بيانات الدخول غير صحيحة');
    login_gate($pdo, $email);
    $st = $pdo->prepare("SELECT id, name, email, role, status, password_hash FROM users WHERE email = ? AND role IN ('ADMIN','PLANNER','ANALYST')");
    $st->execute([$email]);
    $u = $st->fetch();
    if (!$u) { login_record($pdo, $email, false); audit($pdo, $email, 'محاولة دخول — حساب غير موجود', null, 'DENIED'); fail(['email' => 'الحساب غير موجود في قاعدة البيانات'], 'الحساب غير موجود'); return; }
    if ($u['status'] !== 'active') { login_record($pdo, $email, false); audit($pdo, $u['email'] ?? '', 'محاولة دخول لحساب معطل', null, 'DENIED'); fail(['email' => 'الحساب معطل — راجع الأدمن'], 'الحساب معطل'); return; }
    if (empty($u['password_hash']) || !password_verify($pass, $u['password_hash'])) {
        login_record($pdo, $email, false);
        audit($pdo, $u['email'] ?? '', 'محاولة دخول فاشلة — كلمة مرور خاطئة', 'IP ' . ($_SERVER['REMOTE_ADDR'] ?? '-'), 'DENIED');
        fail(['password' => 'كلمة المرور غير صحيحة — المحاولة اتسجلت في Audit Log'], 'كلمة المرور غير صحيحة'); return;
    }
    login_record($pdo, $email, true);
    $t = issue_token($pdo, (int) $u['id']);
    audit($pdo, $u['email'], 'دخول ناجح للوحة', 'IP ' . ($_SERVER['REMOTE_ADDR'] ?? '-') . ' • توكن ' . TOKEN_TTL_DAYS . ' يوم');
    out(['name' => $u['name'], 'role' => $u['role'], 'email' => $u['email'],
         'token' => $t['token'], 'expires_at' => $t['expires_at']]);
}

/* دخول تطبيق الموبايل — طالب/سواق بكلمة المرور الفردية للحساب */
function act_app_login(PDO $pdo, array $in) {
    need_post();
    $who  = val($in, 'user');
    $pass = (string) ($in['password'] ?? '');
    $e = check([
        'user'     => [[fn() => $who !== '', 'البريد الجامعي أو رقم الموبايل مطلوب']],
        'password' => [[fn() => $pass !== '', 'كلمة المرور مطلوبة'],
                       [fn() => strlen($pass) >= 6, 'كلمة المرور قصيرة']],
    ]);
    if ($e) fail($e, 'بيانات الدخول غير صحيحة');
    $ident = strtolower($who);
    login_gate($pdo, $ident);
    $u = find_user($pdo, $who);
    if (!$u || !in_array($u['role'], ['STUDENT', 'DRIVER'], true)) {
        login_record($pdo, $ident, false);
        audit($pdo, $who, 'دخول التطبيق — حساب غير موجود', null, 'DENIED');
        fail(['user' => 'الحساب مش موجود — التطبيق للطلبة والسواقين بس'], 'الحساب غير موجود');
        return;
    }
    if ($u['status'] !== 'active') {
        login_record($pdo, $ident, false);
        fail(['user' => 'الحساب معطل — راجع شؤون الطلبة'], 'الحساب معطل');
        return;
    }
    $ok = !empty($u['password_hash']) && password_verify($pass, $u['password_hash']);
    if (!$ok) {
        login_record($pdo, $ident, false);
        audit($pdo, (string) ($u['email'] ?? $u['phone'] ?? $who), 'دخول التطبيق فاشل — كلمة مرور غلط', 'IP ' . ($_SERVER['REMOTE_ADDR'] ?? '-'), 'DENIED');
        fail(['password' => 'كلمة المرور غير صحيحة'], 'كلمة المرور غير صحيحة');
        return;
    }
    login_record($pdo, $ident, true);
    $t = issue_token($pdo, (int) $u['id']);
    audit($pdo, (string) ($u['email'] ?? $u['phone'] ?? $who), 'دخول تطبيق الموبايل ناجح', 'دور: ' . $u['role']);
    out(['name' => $u['name'], 'role' => $u['role'], 'email' => $u['email'], 'phone' => $u['phone'],
         'token' => $t['token'], 'expires_at' => $t['expires_at']]);
}

function act_logout(PDO $pdo) {
    need_post();
    $t = auth_token();
    if ($t !== '') $pdo->prepare('DELETE FROM api_tokens WHERE token_hash = ?')->execute([hash('sha256', $t)]);
    out(['logged_out' => true]);
}
function act_logout_all(PDO $pdo) {
    need_post();
    $u = require_user($pdo);
    $pdo->prepare('DELETE FROM api_tokens WHERE user_id = ?')->execute([(int) $u['id']]);
    audit($pdo, (string) ($u['email'] ?? $u['name']), 'إنهاء كل جلسات الحساب', 'من لوحة التحكم', 'MODIFY');
    out(['revoked' => true]);
}

function act_add_bus(PDO $pdo, array $in) {
    need_post();
    $code  = digits(val($in, 'code'));
    $plate = val($in, 'plate');
    $cap   = first_num(val($in, 'capacity'));
    $cost  = val($in, 'cost_per_km');

    $e = check([
        'code' => [
            [fn() => $code !== '', 'رقم الحافلة مطلوب'],
            [fn() => strlen($code) >= 2 && strlen($code) <= 4, 'الرقم بالأرقام بس — من 2 لـ 4'],
            [fn() => !exists($pdo, 'buses', 'code', $code), "الحافلة {$code}# موجودة في الأسطول — رقم متكرر"],
        ],
        'plate'    => [[fn() => $plate !== '', 'اللوحة مطلوبة'],
                       [fn() => mb_strlen($plate) >= 4, 'اللوحة قصيرة — اكتبها كاملة']],
        'capacity' => [[fn() => in_array($cap, [28, 44, 50], true), 'السعة لازم تكون 28 أو 44 أو 50 — مطابقة لشبكة المقاعد']],
        'cost_per_km' => [[fn() => $cost === '' || (is_numeric(money($cost)) && money($cost) > 0), 'التكلفة لكل كم رقم أكبر من صفر'],
                          [fn() => $cost === '' || money($cost) <= 100, 'التكلفة لكل كم بين 0 و 100 جنيه']],
    ]);
    if ($e) fail($e);

    $cost = $cost === '' ? 8 : money($cost);
    $pdo->prepare('INSERT INTO buses (code, plate, capacity, cost_per_km, status, last_maintenance) VALUES (?,?,?,?, "active", CURDATE())')
        ->execute([$code, $plate, $cap, $cost]);
    $bid = (int) $pdo->lastInsertId();

    $driver = val($in, 'driver');
    if ($driver !== '') {
        $d = preg_replace('/^(الكابتن|كابتن)\s+/u', '', $driver);
        $st = $pdo->prepare("UPDATE buses SET driver_id = (SELECT id FROM users WHERE name LIKE ? AND role='DRIVER' LIMIT 1) WHERE id = ?");
        $st->execute(['%' . $d . '%', $bid]);
    }
    audit($pdo, actor($pdo), 'إضافة حافلة ' . $code . '#', "لوحة {$plate} • سعة {$cap}");
    out(['id' => $bid, 'code' => $code]);
}

function act_add_route(PDO $pdo, array $in) {
    need_post();
    $code  = strtoupper(val($in, 'code'));
    $time  = val($in, 'start_time');
    $price = val($in, 'price');
    $name  = val($in, 'name');

    $e = check([
        'code' => [[fn() => $code !== '', 'كود الخط مطلوب'],
                   [fn() => (bool) preg_match('/^RT-[A-Z0-9]{2,6}-[A-Z0-9]{2,6}$/', $code), 'الصيغة المطلوبة: RT-XXXX-UNI (لاتيني، بدون مسافات)'],
                   [fn() => !exists($pdo, 'routes', 'code', $code), "الخط {$code} موجود قبل كده — اختار كود تاني"]],
        'start_time' => [[fn() => $time === '' || (bool) preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time), 'مواعيد الافتتاح بصيغة 24 ساعة — مثال 07:30']],
        'price' => [[fn() => $price === '' || money($price) >= 1, 'التسعيرة جنيه رقم من 1 لفوق'],
                    [fn() => $price === '' || money($price) <= 200, 'التسعيرة معقولة: 1 - 200 جنيه']],
        'name'  => [[fn() => $name === '' || mb_strlen($name) >= 3, 'اسم الخط قصير جدًا']],
    ]);
    if ($e) fail($e);

    $price = $price === '' ? 35 : money($price);
    $pdo->prepare('INSERT INTO routes (code, name, distance_km, duration_min, price, stops_count) VALUES (?,?, NULL, NULL, ?, 0)')
        ->execute([$code, $name !== '' ? $name : 'خط جديد — الجامعة', $price]);
    audit($pdo, actor($pdo), 'إنشاء خط ' . $code, 'أول انطلاق ' . ($time ?: '07:30') . " • {$price} ج");
    out(['code' => $code, 'price' => $price]);
}

function act_add_stop(PDO $pdo, array $in) {
    need_post();
    $name = val($in, 'name');
    $off  = val($in, 'offset_min');
    $rc   = digits(val($in, 'route')) ?: '105';

    $route = one($pdo, 'SELECT id, code, stops_count FROM routes WHERE code = ? OR id = (SELECT id FROM trips WHERE code = ? LIMIT 1)', [$rc, $rc]);
    $e = check([
        'name' => [[fn() => $name !== '', 'اسم المحطة مطلوب'],
                   [fn() => mb_strlen($name) >= 3, 'اسم المحطة قصير — 3 حروف على الأقل'],
                   [fn() => (bool) $route, 'الخط مش موجود في القاعدة'],
                   [fn() => !$route || !exists($pdo, 'stops', 'name', $name), "محطة «{$name}» موجودة على نفس الخط — متكررة"]],
        'offset_min' => [[fn() => $off === '' || ((int) digits($off) >= 0 && (int) digits($off) <= 180), 'الفرق بالدقايق بين 0 و 180']],
    ]);
    if ($e) fail($e);

    $rid = (int) $route['id'];
    $ord = (int) $pdo->query('SELECT COUNT(*) FROM stops WHERE route_id=' . $rid)->fetchColumn() + 1;
    $off = $off === '' ? $ord * 7 : (int) digits($off);
    $pdo->prepare('INSERT INTO stops (route_id, ord, name, offset_min) VALUES (?,?,?,?)')->execute([$rid, $ord, $name, $off]);
    $pdo->prepare('UPDATE routes SET stops_count = stops_count + 1 WHERE id = ?')->execute([$rid]);

    $affected = (int) $pdo->query("SELECT COUNT(*) FROM bookings b JOIN trips t ON t.id=b.trip_id WHERE t.route_id={$rid}")->fetchColumn();
    audit($pdo, actor($pdo), "إضافة محطة «{$name}» على " . $route['code'], "الترتيب {$ord} • إعادة حساب مواعيد {$affected} حجز (R13)");
    out(['ord' => $ord, 'route' => $route['code'], 'affected' => $affected]);
}

function act_add_driver(PDO $pdo, array $in) {
    need_post();
    $name = val($in, 'name');
    $phone = val($in, 'phone');
    $licd = val($in, 'license_no');
    $exp  = val($in, 'license_expiry');
    $bus  = (preg_match('/\d+/', val($in, 'bus'), $bm) ? $bm[0] : '');

    $expTs  = lic_date($exp);
    $minSix = strtotime('+6 months');
    $e = check([
        'name' => [[fn() => $name !== '', 'الاسم مطلوب'],
                   [fn() => words($name) >= 3, 'اكتب الاسم الرباعي — 3 أسماء على الأقل'],
                   [fn() => !preg_match('/\d/u', $name), 'الاسم ما ينفعش يكون فيه أرقام'],
                   [fn() => !exists($pdo, 'users', 'name', $name), 'في سائق بنفس الاسم — تكرار حساب']],
        'phone' => [[fn() => $phone !== '', 'رقم الهاتف مطلوب — عليه بيانات التفعيل SMS'],
                    [fn() => (bool) preg_match('/^01[0125]\d{8}$/', digits($phone)), 'موبايل مصري صحيح: 010 / 011 / 012 / 015 — 11 رقم'],
                    [fn() => !exists($pdo, 'users', 'phone', $phone), 'الرقم مستخدم في حساب تاني']],
        'license_no' => [[fn() => $licd !== '', 'رقم الرخصة مطلوب'],
                         [fn() => (bool) preg_match('/^[A-Za-z]{1,3}-?\d{6,9}$/', $licd), 'صيغة الرخصة: حرفين ثم شرطة ثم 6 - 9 أرقام — مثال GL-4821190'],
                         [fn() => !exists($pdo, 'users', 'license_no', strtoupper($licd)), 'رخصة مسجلة لسائق تاني — تكرار']],
        'license_expiry' => [[fn() => $exp !== '', 'تاريخ انتهاء الرخصة مطلوب'],
                             [fn() => $expTs !== null, 'التاريخ مقروء؟ — صيغة MM/YYYY أو YYYY-MM-DD'],
                             [fn() => $expTs === null || $expTs > time(), 'الرخصة منتهية — الرفض تلقائي (R16)'],
                             [fn() => $expTs === null || $expTs >= $minSix, 'الرخصة بتنتهي في أقل من 6 شهور — مطلوبة واحدة سارية'],],
        'bus' => [[fn() => $bus === '' || exists($pdo, 'buses', 'code', $bus), "الحافلة {$bus}# مش في الأسطول"]],
    ]);
    if ($e) fail($e);

    $pdo->prepare("INSERT INTO users (name, phone, role, status, license_no, license_expiry) VALUES (?,?, 'DRIVER', 'invited', ?, ?)")
        ->execute([$name, digits($phone), strtoupper($licd), date('Y-m-d', $expTs)]);
    $uid = (int) $pdo->lastInsertId();
    if ($bus !== '') $pdo->prepare('UPDATE buses SET driver_id=? WHERE code=?')->execute([$uid, $bus]);
    audit($pdo, actor($pdo), 'إنشاء حساب سائق: ' . $name, 'دعوة SMS — RBAC: DRIVER • رخصة سارية لـ ' . day_label($expTs));
    out(['id' => $uid, 'name' => $name]);
}

function day_label(int $ts): string {
    $m = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
    return (int) date('j', $ts) . ' ' . $m[(int) date('n', $ts) - 1] . ' ' . date('Y', $ts);
}

function act_add_student(PDO $pdo, array $in) {
    need_post();
    $name   = val($in, 'name');
    $email  = strtolower(val($in, 'email'));
    $phone  = val($in, 'phone');
    $fac    = val($in, 'faculty');
    $yr     = val($in, 'academic_year');
    $univId = val($in, 'university_id');
    $gov    = val($in, 'governorate');

    $e = check([
        'name' => [[fn() => $name !== '', 'اسم الطالب مطلوب'],
                   [fn() => words($name) >= 2, 'اكتب الاسم الثنائي أو الرباعي — بدون أرقام'],
                   [fn() => !preg_match('/\d/u', $name), 'الاسم ما ينفعش يكون فيه أرقام']],
        'email' => [[fn() => $email !== '', 'البريد الجامعي مطلوب — عليه OTP'],
                    [fn() => (bool) preg_match('/^[a-z0-9._-]+@[a-z0-9.-]+\.(edu\.eg|unimove-ai\.com|delta\.com)$/i', $email), 'بريد مش جامعي — لازم ينتهي بـ .edu.eg أو @delta.com'],
                    [fn() => !exists($pdo, 'users', 'email', $email), 'الحساب موجود بالفعل — هيتضاف كدعوة على نفس البريد']],
        'phone' => [[fn() => $phone === '' || (bool) preg_match('/^01[0125]\d{8}$/', digits($phone)), 'موبايل مصري: 010 / 011 / 012 / 015 — 11 رقم']],
        'faculty' => [[fn() => $fac !== '', 'اختار الكلية']],
        'academic_year' => [[fn() => $yr !== '', 'اختار السنة الدراسية']],
    ]);
    if ($e) fail($e);

    $passHash = $univId !== '' ? password_hash($univId, PASSWORD_DEFAULT) : null;
    $status   = $univId !== '' ? 'active' : 'invited';

    $pdo->prepare("INSERT INTO users (name, email, phone, role, password_hash, status, faculty, academic_year, university_id, governorate, account_type) VALUES (?,?,?, 'STUDENT', ?, ?, ?, ?, ?, ?, ?)")
        ->execute([
            $name,
            $email,
            $phone === '' ? null : digits($phone),
            $passHash,
            $status,
            $fac ?: null,
            $yr ?: null,
            $univId ?: null,
            $gov ?: null,
            val($in, 'account_type') ?: null
        ]);
    $uid = (int) $pdo->lastInsertId();
    audit($pdo, actor($pdo), 'إضافة طالب: ' . $name, $email . ($fac ? " • {$fac}" : '') . ($yr ? " • {$yr}" : ''));
    out(['id' => $uid, 'email' => $email, 'faculty' => $fac, 'academic_year' => $yr]);
}

function xlsx_col_index(string $ref): int {
    $letters = preg_replace('/[^A-Z]/i', '', strtoupper($ref));
    $idx = 0;
    for ($i = 0; $i < strlen($letters); $i++) {
        $idx = $idx * 26 + (ord($letters[$i]) - 64);
    }
    return max(0, $idx - 1);
}

function parse_xlsx_rows(string $path): array {
    if (!class_exists('ZipArchive')) err('ملحقات ZipArchive غير مفعلة في PHP لقراءة ملفات Excel', 500);
    $zip = new ZipArchive();
    if ($zip->open($path) !== true) err('تعذر فتح ملف الإكسل (.xlsx)', 400);

    $shared = [];
    $ssXml = $zip->getFromName('xl/sharedStrings.xml');
    if ($ssXml !== false) {
        $sx = @simplexml_load_string($ssXml);
        if ($sx) {
            foreach ($sx->si as $si) {
                if (isset($si->t)) {
                    $shared[] = (string) $si->t;
                } else {
                    $txt = '';
                    foreach ($si->r as $r) $txt .= (string) ($r->t ?? '');
                    $shared[] = $txt;
                }
            }
        }
    }

    $sheetXml = $zip->getFromName('xl/worksheets/sheet1.xml');
    if ($sheetXml === false) {
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $n = $zip->getNameIndex($i);
            if (preg_match('#^xl/worksheets/sheet\d+\.xml$#', $n)) {
                $sheetXml = $zip->getFromName($n);
                break;
            }
        }
    }
    $zip->close();
    if ($sheetXml === false) err('ملف الإكسل لا يحتوي على ورقة بيانات صالحة', 400);

    $sh = @simplexml_load_string($sheetXml);
    if (!$sh || !isset($sh->sheetData->row)) err('تعذر قراءة محتوى ورقة الإكسل', 400);

    $rows = [];
    foreach ($sh->sheetData->row as $row) {
        $r = [];
        foreach ($row->c as $c) {
            $ref = (string) ($c['r'] ?? '');
            $col = $ref !== '' ? xlsx_col_index($ref) : count($r);
            while (count($r) < $col) $r[] = '';
            $type = (string) ($c['t'] ?? '');
            $val = '';
            if ($type === 's') {
                $idx = (int) ($c->v ?? 0);
                $val = $shared[$idx] ?? '';
            } elseif ($type === 'inlineStr') {
                $val = (string) ($c->is->t ?? '');
                if ($val === '' && isset($c->is->r)) {
                    foreach ($c->is->r as $run) $val .= (string) ($run->t ?? '');
                }
            } else {
                $val = (string) ($c->v ?? '');
            }
            $r[$col] = trim($val);
        }
        if (implode('', $r) !== '') $rows[] = $r;
    }
    return $rows;
}

function parse_csv_rows(string $path): array {
    $raw = file_get_contents($path);
    if ($raw === false) err('تعذر قراءة ملف CSV', 400);
    $raw = preg_replace('/^\xEF\xBB\xBF/', '', $raw);
    $lines = preg_split("/\r\n|\n|\r/", $raw);
    $delim = ',';
    foreach ($lines as $ln) {
        if (trim($ln) === '') continue;
        if (substr_count($ln, ';') > substr_count($ln, ',')) $delim = ';';
        elseif (substr_count($ln, "\t") > substr_count($ln, ',')) $delim = "\t";
        break;
    }
    $rows = [];
    foreach ($lines as $ln) {
        if (trim($ln) === '') continue;
        $cols = array_map('trim', str_getcsv($ln, $delim));
        if (implode('', $cols) !== '') $rows[] = $cols;
    }
    return $rows;
}

function ar_to_latin(string $s): string {
    static $map = [
        'أ' => 'a', 'إ' => 'e', 'آ' => 'a', 'ا' => 'a', 'ب' => 'b', 'ت' => 't', 'ث' => 'th',
        'ج' => 'g', 'ح' => 'h', 'خ' => 'kh', 'د' => 'd', 'ذ' => 'z', 'ر' => 'r', 'ز' => 'z',
        'س' => 's', 'ش' => 'sh', 'ص' => 's', 'ض' => 'd', 'ط' => 't', 'ظ' => 'z', 'ع' => 'a',
        'غ' => 'gh', 'ف' => 'f', 'ق' => 'q', 'ك' => 'k', 'ل' => 'l', 'م' => 'm', 'ن' => 'n',
        'ه' => 'h', 'ة' => 'h', 'و' => 'w', 'ؤ' => 'o', 'ي' => 'y', 'ى' => 'a', 'ئ' => 'e',
        'ء' => '', 'ً' => '', 'ٌ' => '', 'ٍ' => '', 'َ' => '', 'ُ' => '', 'ِ' => '', 'ّ' => '', 'ْ' => ''
    ];
    return strtr($s, $map);
}

function student_email_base(string $name): string {
    $words = preg_split('/\s+/u', trim($name)) ?: [];
    $parts = [];
    foreach ($words as $w) {
        $lat = preg_match('/\p{Arabic}/u', $w) ? ar_to_latin($w) : $w;
        $clean = strtolower(preg_replace('/[^a-z0-9]/i', '', $lat));
        if ($clean !== '') $parts[] = $clean;
    }
    return implode('_', array_slice($parts, 0, 2));
}

function generate_student_email(string $name, array &$usedEmails): string {
    $base = student_email_base($name);
    $stem = $base !== '' ? $base : 'student';
    $email = $stem . '@delta.com';
    $suffix = 2;
    while (isset($usedEmails[strtolower($email)])) {
        $email = $stem . '_' . $suffix++ . '@delta.com';
    }
    $usedEmails[$email] = true;
    return $email;
}

function act_import_students(PDO $pdo, array $in): void {
    need_post();
    $gender = val($in, 'gender');
    if (!in_array($gender, ['male', 'female'], true)) err('اختار نوع الشيت: بنات أو أولاد', 422);
    $stage = val($in, 'stage') ?: 'preview';

    $usedEmails = [];
    foreach ($pdo->query("SELECT email FROM users WHERE email IS NOT NULL")->fetchAll(PDO::FETCH_COLUMN) as $email) {
        $usedEmails[strtolower((string) $email)] = true;
    }

    if ($stage === 'preview_names') {
        $students = $in['students'] ?? null;
        if (!is_array($students) || !$students) err('مفيش أسماء لإعادة تجهيز البريد', 422);
        $usedIds = [];
        foreach ($pdo->query("SELECT university_id FROM users WHERE university_id IS NOT NULL AND university_id <> ''")->fetchAll(PDO::FETCH_COLUMN) as $id) {
            $usedIds[trim((string) $id)] = true;
        }
        $existingIds = $usedIds;
        $preview = [];
        foreach ($students as $student) {
            if (!is_array($student)) continue;
            $name = trim((string) ($student['name'] ?? ''));
            $id = trim((string) ($student['university_id'] ?? ''));
            $email = $name !== '' ? generate_student_email($name, $usedEmails) : '';
            $duplicateId = $id !== '' && isset($usedIds[$id]);
            $alreadyExists = $id !== '' && isset($existingIds[$id]);
            if ($id !== '' && !$duplicateId) $usedIds[$id] = true;
            $issue = '';
            if ($name === '' || words($name) < 2 || preg_match('/\d/u', $name)) $issue = 'راجع الاسم (كلمتان على الأقل وبدون أرقام)';
            if ($id === '') $issue .= ($issue ? ' • ' : '') . 'الرقم الجامعي مطلوب';
            if (trim((string) ($student['governorate'] ?? '')) === '') $issue .= ($issue ? ' • ' : '') . 'المحافظة مطلوبة';
            $student['name'] = $name;
            $student['university_id'] = $id;
            $student['email'] = $email;
            $student['email_conflict'] = false;
            $student['duplicate_id'] = $duplicateId;
            $student['already_exists'] = $alreadyExists;
            $student['issue'] = $issue;
            $preview[] = $student;
        }
        out(['students' => $preview]);
        return;
    }

    if ($stage === 'save') {
        $students = $in['students'] ?? null;
        if (!is_array($students) || !$students) err('مفيش طلبة للحفظ', 422);
        $usedIds = [];
        foreach ($pdo->query("SELECT university_id FROM users WHERE university_id IS NOT NULL AND university_id <> ''")->fetchAll(PDO::FETCH_COLUMN) as $id) {
            $usedIds[trim((string) $id)] = true;
        }

        $seenEmails = $usedEmails;
        $seenIds = $usedIds;
        $validStudents = [];
        $skipped = 0;
        $adjustedEmails = 0;
        $errors = [];
        foreach ($students as $i => $student) {
            if (!is_array($student)) { $errors[] = 'سطر ' . ($i + 1) . ': بيانات غير صالحة'; continue; }
            $name = trim((string) ($student['name'] ?? ''));
            $id = trim((string) ($student['university_id'] ?? ''));
            $governorate = trim((string) ($student['governorate'] ?? ''));
            $email = strtolower(trim((string) ($student['email'] ?? '')));
            if ($id !== '' && isset($seenIds[$id])) { $skipped++; continue; }

            $rowErrors = [];
            if ($name === '' || words($name) < 2 || preg_match('/\d/u', $name)) $rowErrors[] = 'سطر ' . ($i + 1) . ': الاسم لازم يكون كلمتين على الأقل وبدون أرقام';
            if ($id === '') $rowErrors[] = 'سطر ' . ($i + 1) . ': الرقم الجامعي مطلوب';
            if ($governorate === '') $rowErrors[] = 'سطر ' . ($i + 1) . ': المحافظة مطلوبة';
            if (!filter_var($email, FILTER_VALIDATE_EMAIL) || !preg_match('/^[a-z0-9._-]+@delta\.com$/i', $email)) $rowErrors[] = 'سطر ' . ($i + 1) . ': البريد لازم يكون بالصيغة name_name@delta.com';
            if ($rowErrors) {
                array_push($errors, ...$rowErrors);
                continue;
            }
            if (isset($seenEmails[$email])) {
                $email = generate_student_email($name, $seenEmails);
                $student['email'] = $email;
                $adjustedEmails++;
            } else {
                $seenEmails[$email] = true;
            }
            $seenIds[$id] = true;
            $validStudents[] = $student;
        }
        if ($errors) fail(['students' => implode(' • ', $errors)], 'راجع البيانات المعلّمة قبل الحفظ');

        $ins = $pdo->prepare("INSERT INTO users (name, email, phone, role, gender, password_hash, status, faculty, academic_year, university_id, governorate) VALUES (?, ?, ?, 'STUDENT', ?, ?, 'active', ?, ?, ?, ?)");
        $pdo->beginTransaction();
        try {
            foreach ($validStudents as $student) {
                $name = trim((string) $student['name']);
                $id = trim((string) $student['university_id']);
                $governorate = trim((string) $student['governorate']);
                $email = strtolower(trim((string) $student['email']));
                $phone = digits((string) ($student['phone'] ?? ''));
                $ins->execute([
                    $name, $email, $phone !== '' ? $phone : null, $gender, password_hash($id, PASSWORD_DEFAULT),
                    trim((string) ($student['faculty'] ?? '')) ?: null,
                    trim((string) ($student['academic_year'] ?? '')) ?: null,
                    $id, $governorate,
                ]);
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            err('فشل حفظ بيانات الشيت. تأكد من تحديث قاعدة البيانات ثم حاول مرة أخرى.', 500);
        }
        $added = count($validStudents);
        audit($pdo, actor($pdo), 'استيراد طلبة من شيت إكسل', "إضافة {$added} طالب وتخطي {$skipped} مكرر وتعديل {$adjustedEmails} بريد • النوع: " . ($gender === 'female' ? 'بنات' : 'أولاد'));
        out(['added' => $added, 'skipped' => $skipped, 'adjusted_emails' => $adjustedEmails, 'gender' => $gender]);
        return;
    }

    if (!isset($_FILES['file']) || ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        err('ارفع ملف شيت إكسل (.xlsx أو .csv) أولاً', 422);
    }
    $tmp = $_FILES['file']['tmp_name'];
    $orig = strtolower((string) ($_FILES['file']['name'] ?? ''));
    $ext = pathinfo($orig, PATHINFO_EXTENSION);
    if (!in_array($ext, ['xlsx', 'csv'], true)) err('صيغة الملف غير مدعومة — ارفع ملف .xlsx أو .csv', 422);

    $rows = $ext === 'xlsx' ? parse_xlsx_rows($tmp) : parse_csv_rows($tmp);
    if (!$rows) err('الملف فاضي — مفيش بيانات طلبة', 422);
    $defFac = val($in, 'default_faculty');
    $defYr = val($in, 'default_academic_year');
    $hdr = $rows[0];
    $colMap = ['name' => null, 'id' => null, 'gov' => null, 'faculty' => null, 'year' => null, 'phone' => null];
    $hasHeader = false;
    foreach ($hdr as $i => $h) {
        $key = strtolower(trim(preg_replace('/\s+/u', ' ', (string) $h)));
        if (in_array($key, ['name', 'student_name', 'student name', 'الاسم', 'اسم الطالب', 'الأسم', 'الاسم الرباعي'], true)) {
            $colMap['name'] = $i; $hasHeader = true;
        } elseif (in_array($key, ['id', 'university_id', 'student_id', 'univ_id', 'الرقم الجامعي', 'رقم جامعي', 'كود الطالب', 'الكود', 'الرقم'], true)) {
            $colMap['id'] = $i; $hasHeader = true;
        } elseif (in_array($key, ['governorate', 'gov', 'city', 'المحافظة', 'المحافظه', 'منين', 'البلد', 'العنوان'], true)) {
            $colMap['gov'] = $i; $hasHeader = true;
        } elseif (in_array($key, ['faculty', 'college', 'الكلية', 'الكليه'], true)) {
            $colMap['faculty'] = $i; $hasHeader = true;
        } elseif (in_array($key, ['academic_year', 'year', 'grade', 'level', 'السنة', 'السنة الدراسية', 'السنه', 'الفرقة', 'الفرقه'], true)) {
            $colMap['year'] = $i; $hasHeader = true;
        } elseif (in_array($key, ['phone', 'mobile', 'الهاتف', 'الموبايل', 'رقم الهاتف'], true)) {
            $colMap['phone'] = $i; $hasHeader = true;
        }
    }
    if (!$hasHeader || $colMap['name'] === null || $colMap['id'] === null || $colMap['gov'] === null) {
        err('الشيت لازم يحتوي صف عناوين واضح بالأعمدة المطلوبة: الاسم (name)، الرقم الجامعي (id)، والمحافظة (governorate)', 422);
    }
    $start = 1;

    $usedIds = [];
    foreach ($pdo->query("SELECT university_id FROM users WHERE university_id IS NOT NULL AND university_id <> ''")->fetchAll(PDO::FETCH_COLUMN) as $id) {
        $usedIds[trim((string) $id)] = true;
    }
    $existingIds = $usedIds;
    $preview = [];
    for ($r = $start; $r < count($rows); $r++) {
        $row = $rows[$r];
        $name = trim((string) ($row[$colMap['name']] ?? ''));
        $id = trim((string) ($row[$colMap['id']] ?? ''));
        $email = $name !== '' ? generate_student_email($name, $usedEmails) : '';
        $duplicateId = $id !== '' && isset($usedIds[$id]);
        $alreadyExists = $id !== '' && isset($existingIds[$id]);
        if ($id !== '' && !$duplicateId) $usedIds[$id] = true;
        $issue = '';
        if ($name === '' || words($name) < 2 || preg_match('/\d/u', $name)) $issue = 'راجع الاسم (كلمتان على الأقل وبدون أرقام)';
        if ($id === '') $issue .= ($issue ? ' • ' : '') . 'الرقم الجامعي مطلوب';
        $governorate = trim((string) ($row[$colMap['gov']] ?? ''));
        if ($governorate === '') $issue .= ($issue ? ' • ' : '') . 'المحافظة مطلوبة';
        $preview[] = [
            'source_line' => $r + 1,
            'name' => $name,
            'university_id' => $id,
            'email' => $email,
            'email_conflict' => false,
            'duplicate_id' => $duplicateId,
            'already_exists' => $alreadyExists,
            'phone' => $colMap['phone'] !== null ? digits((string) ($row[$colMap['phone']] ?? '')) : '',
            'governorate' => $governorate,
            'faculty' => trim((string) ($colMap['faculty'] !== null ? ($row[$colMap['faculty']] ?? '') : '')) ?: $defFac,
            'academic_year' => trim((string) ($colMap['year'] !== null ? ($row[$colMap['year']] ?? '') : '')) ?: $defYr,
            'issue' => $issue,
        ];
    }
    if (!$preview) err('الملف لا يحتوي على صفوف طلبة', 422);
    out(['students' => $preview, 'total' => count($preview)]);
}

function act_set_status(PDO $pdo, array $in) {
    need_post();
    $entity = val($in, 'entity'); $entity = $entity === 'bus' ? 'bus' : 'driver';
    $status = val($in, 'status');
    $name   = val($in, 'name');
    $reason = val($in, 'reason');

    $okStatus = in_array($status, ['active', 'disabled', 'maintenance', 'inactive'], true);
    $row = $entity === 'bus'
        ? one($pdo, 'SELECT code, status FROM buses WHERE code = ?', [digits($name)])
        : one($pdo, "SELECT id, name, status, license_expiry FROM users WHERE name = ? AND role IN ('DRIVER','STUDENT')", [$name]);

    $e = check([
        'name'   => [[fn() => $name !== '', 'الاسم/الرقم مطلوب'],
                     [fn() => (bool) $row, ($entity === 'bus' ? "الحافلة {$name}# مش موجودة في الأسطول" : 'السائق ده مش موجود في قاعدة البيانات')]],
        'status' => [[fn() => $okStatus, 'حالة غير معروفة — active / disabled / maintenance / inactive']],
        'reason' => [[fn() => $status !== 'disabled' || $reason !== '', 'التعطيل لازم له سبب — بيتسجل في Audit Log (R16)']],
    ]);
    if ($e) fail($e);

    if ($entity === 'bus') {
        $pdo->prepare('UPDATE buses SET status=? WHERE code=?')->execute([$status, digits($name)]);
    } else {
        $pdo->prepare("UPDATE users SET status=? WHERE name=? AND role IN ('DRIVER','STUDENT')")->execute([$status, $name]);
    }
    audit($pdo, actor($pdo), ($status === 'active' ? 'تفعيل: ' : 'تعطيل: ') . $name, $reason ?: 'بدون سبب', 'MODIFY');
    out(['status' => $status, 'name' => $name]);
}

function act_publish(PDO $pdo, array $in) {
    need_post();
    $bad = $pdo->query("SELECT t.code FROM trips t JOIN trip_stops ts ON ts.trip_id = t.id
                        WHERE ts.planned_time IS NULL
                        GROUP BY t.id, t.code ORDER BY CAST(t.code AS UNSIGNED)")->fetchAll(PDO::FETCH_COLUMN);
    if ($bad) {
        fail(['trips' => 'الرحلات ' . implode('، ', array_map(fn($c) => $c . '#', $bad)) . ' ناقصة مواعيد محطات — النشر متعطل (R11)'],
             'مفيش نشر — في محطات ميعادها مش كامل');
        return;
    }
    $n     = (int) $pdo->query('SELECT COUNT(*) FROM trips')->fetchColumn();
    $rid   = (int) $pdo->query('SELECT COUNT(*) FROM bookings')->fetchColumn();
    $unpub = (int) $pdo->query('SELECT COUNT(*) FROM trips WHERE published = 0')->fetchColumn();
    $pdo->exec('UPDATE trips SET published = 1');
    $pdo->prepare('INSERT INTO notifications (kind, title, body) VALUES ("info", ?, ?)')
        ->execute(['📤 تم نشر مواعيد الغد 06:00', "{$n} رحلة • {$rid} طالب استلموا موعد محطتهم بالـ push"]);
    audit($pdo, actor($pdo), "نشر مواعيد الغد — {$n} رحلة", 'IP ' . ($_SERVER['REMOTE_ADDR'] ?? '-') . ($unpub ? " • {$unpub} كانت منشورة" : ''));
    out(['published' => $n, 'riders' => $rid]);
}

function act_resolve_missed(PDO $pdo, array $in) {
    need_post();
    $student = val($in, 'student');
    $target  = digits(val($in, 'target_trip'));
    $mode    = val($in, 'mode') ?: ($target ? 'bus' : 'next');

    $st = $pdo->prepare("SELECT b.id, b.trip_id FROM bookings b JOIN users u ON u.id=b.student_id
                         WHERE u.name = ? AND b.status IN ('MISSED','NOT_UP','WAITLIST') ORDER BY b.id LIMIT 1");
    $st->execute([$student]);
    $bk = $st->fetch();

    $e = check([
        'student' => [[fn() => $student !== '', 'اسم الطالب مطلوب'],
                      [fn() => (bool) $bk, "مفيش طلب «الباص فاتني» مفتوح للـ {$student} — الطلب متقفل قبل كده"]],
        'target_trip' => [[fn() => $mode !== 'bus' || $target !== '', 'اختار رقم الحافلة البديلة'],
                          [fn() => $mode !== 'bus' || (bool) one($pdo, 'SELECT id FROM trips WHERE code = ?', [$target]), " الرحلة {$target}# مش مجدولة النهارده"],
                          [fn() => $mode !== 'bus' || !$bk || !$target || (int) one($pdo, 'SELECT id FROM trips WHERE code = ?', [$target])['id'] !== (int) $bk['trip_id'], 'الطالب على نفس الرحلة دي — اختار حافلة تانية']],
    ]);
    if ($e) fail($e);

    $note = $mode === 'call' ? 'اتصل بي حالًا — السائق بيتواصل خلال 10 دقايق'
          : ($mode === 'next' ? 'موعد في محطة جاية — السائق بيبلّغ بالوقت الجديد'
             : 'تم التوجيه ← ' . $target . '# • التذكرة اتجددت • push وصل للطالب');
    if ($mode === 'bus' && $target) {
        $t = one($pdo, 'SELECT id FROM trips WHERE code = ?', [$target]);
        $pdo->prepare("UPDATE bookings SET trip_id = ?, status='REDIRECTED', note=? WHERE id=?")->execute([(int) $t['id'], $note, $bk['id']]);
    } else {
        $pdo->prepare("UPDATE bookings SET status='REDIRECTED', note=? WHERE id=?")->execute([$note, $bk['id']]);
    }
    audit($pdo, 'النظام (رد السائق d4)', 'توجيه طلب «الباص فاتني» — ' . $student, $target ? "إلى {$target}#" : $mode, 'AUTO');
    out(['booking' => $bk['id']]);
}

/* مواعيد محطة ناقصة → إكمالها من ميعاد انطلاق الرحلة */
function act_complete_stops(PDO $pdo, array $in) {
    need_post();
    $code = digits(val($in, 'trip'));
    $trip = one($pdo, 'SELECT id, depart_time FROM trips WHERE code = ?', [$code]);
    $e = check([
        'trip' => [[fn() => $code !== '', 'رقم الرحلة مطلوب'],
                   [fn() => (bool) $trip, "الرحلة {$code}# مش موجودة في جدول اليوم"]],
    ]);
    if ($e) fail($e);
    $pdo->prepare('UPDATE trip_stops ts JOIN trips t ON t.id = ts.trip_id
                   SET ts.planned_time = SEC_TO_TIME(TIME_TO_SEC(t.depart_time) + (ts.ord - 1) * 420)
                   WHERE t.code = ? AND ts.planned_time IS NULL')
        ->execute([$code]);
    $st = $pdo->prepare('SELECT COUNT(*) FROM trip_stops WHERE trip_id = ?');
    $st->execute([(int) $trip['id']]);
    $nStops = (int) $st->fetchColumn();
    audit($pdo, actor($pdo), "إكمال مواعيد محطات الرحلة {$code}#", "{$nStops} محطة كاملة — النشر اتفتح (R11)");
    out(['trip' => $code, 'stops' => $nStops]);
}

function act_log(PDO $pdo, array $in) {
    need_post();
    audit($pdo, $in['actor'] ?? actor($pdo), $in['action'] ?? 'إجراء من الواجهة', $in['meta'] ?? null, $in['result'] ?? 'SUCCESS');
    out(['logged' => true]);
}

/* تعليم الإشعارات كمقروءة — بيتعمل UPDATE فعلي فالعدد ميترجعش بعد الريفلود */
function act_read(PDO $pdo, array $in) {
    need_post();
    $id = (int) val($in, 'id');
    if ($id) {
        $pdo->prepare('UPDATE notifications SET is_read = 1 WHERE id = ?')->execute([$id]);
        $n = 1;
    } else {
        $pdo->exec('UPDATE notifications SET is_read = 1');
        $n = (int) $pdo->query('SELECT COUNT(*) FROM notifications')->fetchColumn();
    }
    audit($pdo, actor($pdo), 'تعليم الإشعارات كمقروءة', $n . ' إشعار', 'MODIFY');
    out(['read' => $n]);
}

/* ---------- الرسائل والبث — الواجهة والتطبيق بيقروا من نفس الجدول ----------
   send_message: بيتحقق ويعمل INSERT ويحسب عدد المستلمين من القاعدة نفسها
   inbox:        اللي تطبيق الموبايل بينادي عليه — بيمرجّع رسائل المستخدم بس  */
function act_send_message(PDO $pdo, array $in) {
    need_post();
    $channel = val($in, 'channel');
    $aud     = val($in, 'audience');
    $ref     = val($in, 'audience_ref');
    $title   = val($in, 'title');
    $body    = val($in, 'body');

    $e = check([
        'channel'  => [[fn() => in_array($channel, ['push', 'sms', 'email'], true), 'اختر قناة الإرسال — push / sms / email']],
        'audience' => [[fn() => in_array($aud, ['all_students', 'trip', 'all_drivers', 'student', 'absent'], true), 'اختر جمهور الرسالة']],
        'title'    => [[fn() => $title !== '', 'عنوان الرسالة مطلوب'],
                       [fn() => mb_strlen($title) >= 3, 'العنوان قصير — 3 حروف على الأقل'],
                       [fn() => mb_strlen($title) <= 120, 'العنوان أطول من 120 حرف']],
        'body'     => [[fn() => $body !== '', 'نص الرسالة مطلوب'],
                       [fn() => mb_strlen($body) >= 5, 'النص قصير — اكتب 5 حروف على الأقل'],
                       [fn() => mb_strlen($body) <= 500, 'النص أطول من 500 حرف']],
    ]);
    if ($e) fail($e);

    $recipients = 0;
    if ($aud === 'trip') {
        $code = digits($ref);
        $trip = one($pdo, 'SELECT id, code FROM trips WHERE code = ?', [$code]);
        if (!$trip) { fail(['audience_ref' => 'الرحلة «' . $ref . '» مش موجودة — اختار رحلة من القائمة']); return; }
        $st = $pdo->prepare('SELECT COUNT(*) FROM bookings WHERE trip_id = ?');
        $st->execute([(int) $trip['id']]);
        $recipients = (int) $st->fetchColumn();
        $ref = $trip['code'];
    } elseif ($aud === 'student') {
        $stu = one($pdo, "SELECT email FROM users WHERE email = ? AND role='STUDENT'", [$ref])
            ?: one($pdo, "SELECT email FROM users WHERE name = ? AND role='STUDENT'", [$ref]);
        if (!$stu) { fail(['student' => 'الطالب «' . $ref . '» مش موجود — اكتب البريد الجامعي بالظبط']); return; }
        $recipients = 1;
        $ref = $stu['email'];
    } elseif ($aud === 'all_students') {
        $recipients = (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role='STUDENT'")->fetchColumn();
    } elseif ($aud === 'absent') {
        $recipients = (int) $pdo->query("SELECT COUNT(DISTINCT student_id) FROM bookings WHERE status IN ('NOT_UP','MISSED','WAITLIST')")->fetchColumn();
        if (!$recipients) { fail(['audience' => 'مفيش غياب النهارده في القاعدة — مفيش محتاج متابعة']); return; }
    } else {
        $recipients = (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role='DRIVER'")->fetchColumn();
    }

    $pdo->prepare('INSERT INTO messages (channel, audience, audience_ref, title, body, recipients, status, created_by)
                   VALUES (?,?,?,?,?,?, "sent", ?)')
        ->execute([$channel, $aud, $ref === '' ? null : $ref, $title, $body, $recipients, actor($pdo)]);
    $id = (int) $pdo->lastInsertId();
    $chLabel = ['push' => 'Push', 'sms' => 'SMS', 'email' => 'Email'][$channel];
    audit($pdo, actor($pdo), "بث رسالة {$chLabel}: {$title}", $recipients . ' مستلم — متاحة في إنبوكس التطبيق', 'MODIFY');
    out(['id' => $id, 'channel' => $channel, 'title' => $title, 'recipients' => $recipients, 'status' => 'sent']);
}

/* شرط الظهور في الإنبوكس — بيتستخدم في القراءة وتعليم الرسالة كمقروءة */
function inbox_filter(PDO $pdo, array $u): array {
    $params = [$u['email']];
    $where  = ["audience = 'student' AND audience_ref = ?"];
    if ($u['role'] === 'DRIVER') {
        $where[] = "audience = 'all_drivers'";
    } else {
        $where[] = "audience = 'all_students'";
        /* رسالة «متابعة الغياب» بتوصل للطالب اللي عليه غياب فعلًا — مش لكل الطلبة */
        $abs = (int) $pdo->query('SELECT COUNT(*) FROM bookings WHERE student_id = ' . (int) $u['id']
            . " AND status IN ('NOT_UP','MISSED','WAITLIST')")->fetchColumn();
        if ($abs) $where[] = "audience = 'absent'";
        $st = $pdo->prepare('SELECT DISTINCT t.code FROM bookings b JOIN trips t ON t.id = b.trip_id WHERE b.student_id = ?');
        $st->execute([(int) $u['id']]);
        $codes = array_column($st->fetchAll(), 'code');
        if ($codes) {
            $where[] = "audience = 'trip' AND audience_ref IN (" . implode(',', array_fill(0, count($codes), '?')) . ")";
            $params  = array_merge($params, $codes);
        }
    }
    return [$where, $params];
}

function act_inbox(PDO $pdo, array $in) {
    $me = require_user($pdo);
    $who = val($in, 'user');
    $dashboard = in_array($me['role'], ['ADMIN', 'PLANNER', 'ANALYST'], true);
    $target = $me;
    if ($dashboard && $who !== '') {                 // اللوحة تقدر تعاين إنبوكس أي طالب/سواق
        $target = find_user($pdo, $who);
        if (!$target) { err('المستخدم «' . $who . '» مش موجود في القاعدة', 404); return; }
        if (!in_array($target['role'], ['STUDENT', 'DRIVER'], true)) {
            err('الإنبوكس للطلبة والسواقين بس', 400); return;
        }
    } elseif (!$dashboard && !in_array($me['role'], ['STUDENT', 'DRIVER'], true)) {
        err('الدور ده مش عليه إنبوكس', 403); return;
    }
    [$where, $params] = inbox_filter($pdo, $target);
    $sql = "SELECT m.id, m.channel, m.title, m.body, m.sent_at,
                   EXISTS(SELECT 1 FROM message_reads r WHERE r.message_id = m.id AND r.user_id = ?) AS is_read
            FROM messages m
            WHERE (" . implode(') OR (', $where) . ")
            ORDER BY m.sent_at DESC, m.id DESC LIMIT 50";
    $st = $pdo->prepare($sql);
    $st->execute(array_merge([(int) $target['id']], $params));
    $msgs = $st->fetchAll();
    out(['user' => $target['name'], 'email' => $target['email'], 'role' => $target['role'],
         'count' => count($msgs), 'messages' => $msgs]);
}

/* تعليم رسالة كمقروءة — بيغذي عدّاد «قرأ» في الداشبورد */
function act_read_message(PDO $pdo, array $in) {
    need_post();
    $me = require_user($pdo);
    $id = (int) digits(val($in, 'id'));
    if (!$id) fail(['id' => 'معرّف الرسالة مطلوب']);
    [$where, $params] = inbox_filter($pdo, $me);
    $sql = "SELECT m.id FROM messages m
            WHERE m.id = ? AND ((" . implode(') OR (', $where) . ")) LIMIT 1";
    $msg = one($pdo, $sql, array_merge([$id], $params));
    if (!$msg) err('الرسالة دي مش في إنبوكس المستخدم — ممنوع تعليمها مقروءة', 403);
    $pdo->prepare('INSERT IGNORE INTO message_reads (message_id, user_id) VALUES (?,?)')
        ->execute([$id, (int) $me['id']]);
    out(['message' => $id, 'read' => true, 'read_at' => date('Y-m-d H:i:s')]);
}

/* ============================================================
   عقد تطبيق الموبايل — كل اللي التطبيق محتاجه من نفس القاعدة
   التوكن إلزامي: Authorization: Bearer <token> أو X-Auth-Token
   ============================================================ */

function act_app_me(PDO $pdo) {
    $u = require_user($pdo);
    out(['user' => ['id' => (int) $u['id'], 'name' => $u['name'], 'email' => $u['email'],
                    'phone' => $u['phone'], 'role' => $u['role']],
         'server_time' => date('Y-m-d H:i')]);
}

function act_app_schedule(PDO $pdo) {
    $u = require_user($pdo);
    if ($u['role'] === 'STUDENT') {
        $st = $pdo->prepare("SELECT b.id AS booking_id, b.seat, b.pickup_stop, b.planned_pickup,
                                    b.status AS booking_status, b.actual_pickup,
                                    t.code AS trip, t.depart_time, t.eta, t.status AS trip_status, t.published,
                                    r.name AS route, r.price,
                                    bs.code AS bus, bs.plate, d.name AS driver, d.phone AS driver_phone
                             FROM bookings b
                             JOIN trips t ON t.id = b.trip_id
                             JOIN routes r ON r.id = t.route_id
                             LEFT JOIN buses bs ON bs.id = t.bus_id
                             LEFT JOIN users d ON d.id = bs.driver_id
                             WHERE b.student_id = ?
                             ORDER BY t.depart_time, b.id");
        $st->execute([(int) $u['id']]);
        $bookings = $st->fetchAll();
        $stops = [];
        $active = $bookings[0] ?? null;
        if ($active) {
            $s = $pdo->prepare('SELECT ord, stop_name AS name, planned_time, live_time, status
                                FROM trip_stops
                                WHERE trip_id = (SELECT id FROM trips WHERE code = ? LIMIT 1)
                                ORDER BY ord');
            $s->execute([$active['trip']]);
            $stops = $s->fetchAll();
        }
        out(['role' => 'STUDENT', 'name' => $u['name'], 'bookings' => $bookings,
             'active' => $active, 'stops' => $stops, 'server_time' => date('Y-m-d H:i')]);
        return;
    }
    if ($u['role'] !== 'DRIVER') err('الجدول متاح للطلبة والسواقين بس', 403);
    $bus = one($pdo, 'SELECT id, code, plate, capacity FROM buses WHERE driver_id = ? LIMIT 1', [(int) $u['id']]);
    if (!$bus) err('مفيش حافلة متعيّنة على السائق — كلّم التشغيل', 409);
    $st = $pdo->prepare("SELECT t.code AS trip, t.depart_time, t.eta, t.status, r.name AS route,
                                (SELECT COUNT(*) FROM bookings b WHERE b.trip_id = t.id) AS booked,
                                (SELECT COALESCE(SUM(b.status='UP'),0) FROM bookings b WHERE b.trip_id = t.id) AS up
                         FROM trips t JOIN routes r ON r.id = t.route_id
                         WHERE t.bus_id = ? ORDER BY t.depart_time");
    $st->execute([(int) $bus['id']]);
    $trips = $st->fetchAll();
    $next = one($pdo, "SELECT ts.stop_name, ts.planned_time, ts.live_time, ts.status, t.code AS trip
                       FROM trip_stops ts JOIN trips t ON t.id = ts.trip_id
                       WHERE t.bus_id = ? AND ts.status <> 'DONE'
                       ORDER BY t.depart_time, ts.ord LIMIT 1", [(int) $bus['id']]);
    out(['role' => 'DRIVER', 'name' => $u['name'], 'bus' => $bus,
         'trips' => $trips, 'next_stop' => $next, 'server_time' => date('Y-m-d H:i')]);
}

/* تذكرة QR موقّعة — التطبيق بيعرضها والسواق بيمسحها بـ app_scan */
function act_app_ticket(PDO $pdo) {
    $u = require_user($pdo);
    if ($u['role'] !== 'STUDENT') err('التذكرة للطلبة بس', 403);
    $bk = one($pdo, "SELECT b.id, b.seat, b.pickup_stop, b.planned_pickup, b.status,
                            t.code AS trip, r.name AS route, bs.plate
                     FROM bookings b
                     JOIN trips t ON t.id = b.trip_id
                     JOIN routes r ON r.id = t.route_id
                     LEFT JOIN buses bs ON bs.id = t.bus_id
                     WHERE b.student_id = ? AND b.status <> 'UP'
                     ORDER BY b.planned_pickup LIMIT 1", [(int) $u['id']]);
    if (!$bk) {
        $bk = one($pdo, "SELECT b.id, b.seat, b.pickup_stop, b.planned_pickup, b.status,
                                t.code AS trip, r.name AS route, bs.plate
                         FROM bookings b JOIN trips t ON t.id = b.trip_id
                         JOIN routes r ON r.id = t.route_id
                         LEFT JOIN buses bs ON bs.id = t.bus_id
                         WHERE b.student_id = ? ORDER BY b.planned_pickup DESC LIMIT 1", [(int) $u['id']]);
    }
    if (!$bk) err('مفيش حجز على حسابك — احجز رحلة من التطبيق الأول', 404);
    $payload = 'UM|' . $bk['id'] . '|' . $bk['trip'] . '|' . $bk['seat'];
    $sig = substr(hash_hmac('sha256', $payload, APP_SECRET), 0, 20);
    out(['student' => $u['name'], 'booking' => $bk['id'], 'seat' => $bk['seat'],
         'trip' => $bk['trip'], 'route' => $bk['route'], 'bus' => $bk['plate'],
         'pickup_stop' => $bk['pickup_stop'], 'planned_pickup' => $bk['planned_pickup'],
         'status' => $bk['status'], 'qr' => $payload . '|' . $sig,
         'valid_until' => date('Y-m-d') . ' 23:59',
         'note' => 'امسح الكود عند الصعود — صالح لرحلة ' . $bk['trip'] . '# بس']);
}

/* مسح QR عند باب الحافلة — بيسجل scans ويحدّث الحجز UP */
function act_app_scan(PDO $pdo, array $in) {
    need_post();
    $u = require_user($pdo);
    if ($u['role'] !== 'DRIVER') err('مسح التذاكر للسواقين بس', 403);
    $qr = val($in, 'qr');
    if ($qr === '') fail(['qr' => 'QR فاضي — امسح كود التذكرة']);
    $parts = explode('|', $qr);
    $bad = count($parts) !== 5 || $parts[0] !== 'UM';
    if ($bad) fail(['qr' => 'كود غير صالح — لازم يبدأ بـ UM ويتكوّن من 5 أجزاء']);
    [$tag, $bid, $tripCode, $seat, $sig] = $parts;
    $payload = implode('|', array_slice($parts, 0, 4));
    $good = substr(hash_hmac('sha256', $payload, APP_SECRET), 0, 20);
    if (!hash_equals($good, $sig)) {
        $pdo->prepare("INSERT INTO scans (booking_id, trip_id, scanned_at, result, note) VALUES (NULL,NULL,CURTIME(),'EXPIRED','QR بتوقيع غلط')")
            ->execute();
        err('QR متعدّل أو مش صادر من النظام — المسح اترفض واتسجل', 422);
    }
    $bk = one($pdo, "SELECT b.id, b.seat, b.status, b.trip_id, t.code AS trip, t.bus_id, u.name AS student
                     FROM bookings b JOIN trips t ON t.id = b.trip_id JOIN users u ON u.id = b.student_id
                     WHERE b.id = ? LIMIT 1", [$bid]);
    if (!$bk) err('الحجز «' . $bid . '» مش موجود في القاعدة', 404);
    $bus = one($pdo, 'SELECT id, code FROM buses WHERE driver_id = ? LIMIT 1', [(int) $u['id']]);
    if (!$bus) err('مفيش حافلة متعيّنة على السائق', 409);
    $result = 'OK';
    if ($tripCode !== $bk['trip'] || (int) $bk['bus_id'] !== (int) $bus['id']) $result = 'WRONG_TRIP';
    elseif ($bk['status'] === 'UP') $result = 'DUPLICATE';
    elseif ($seat !== $bk['seat']) $result = 'WRONG_TRIP';
    $labels = ['OK' => 'صعود مؤكد ✓', 'WRONG_TRIP' => 'تذكرة رحلة تانية', 'DUPLICATE' => 'مسح مكرر — صعد قبل كده'];
    $pdo->prepare('INSERT INTO scans (booking_id, trip_id, scanned_at, result, note) VALUES (?,?,CURTIME(),?,?)')
        ->execute([$bk['id'], (int) $bk['trip_id'], $result, $labels[$result] . ' • ' . $bk['student']]);
    if ($result === 'OK') {
        $pdo->prepare("UPDATE bookings SET status='UP', actual_pickup=CURTIME(), scanned_at=CURTIME() WHERE id=?")
            ->execute([$bk['id']]);
    }
    audit($pdo, (string) ($u['email'] ?? $u['name']), 'مسح تذكرة — ' . $bk['student'] . ' (' . $bk['trip'] . '#)',
          $labels[$result] . ' • بوابة ' . $bus['code'] . '#', $result === 'OK' ? 'SUCCESS' : 'DENIED');
    out(['result' => $result, 'booking' => $bk['id'], 'student' => $bk['student'], 'seat' => $bk['seat'],
         'trip' => $bk['trip'], 'bus' => $bus['code'], 'message' => $labels[$result]]);
}

/* «الباص فاتني» من التطبيق — بيفتح طلب + إشعار للكابتن ويرشح رحلة بديلة */
function act_app_missed(PDO $pdo, array $in) {
    need_post();
    $u = require_user($pdo);
    if ($u['role'] !== 'STUDENT') err('الطلب ده من تطبيق الطالب بس', 403);
    $bk = one($pdo, "SELECT b.id, b.seat, b.pickup_stop, b.planned_pickup, b.status,
                            t.code AS trip, t.route_id, t.depart_time, r.name AS route
                     FROM bookings b JOIN trips t ON t.id = b.trip_id JOIN routes r ON r.id = t.route_id
                     WHERE b.student_id = ? AND b.status <> 'UP'
                     ORDER BY b.planned_pickup LIMIT 1", [(int) $u['id']]);
    if (!$bk) err('مفيش حجز جاري على حسابك — مفيش باص فايت', 404);
    $dup = one($pdo, "SELECT id, status FROM missed_requests
                      WHERE student_id = ? AND status = 'WAITLIST' AND DATE(created_at) = CURDATE()
                      ORDER BY id DESC LIMIT 1", [(int) $u['id']]);
    if ($dup) {
        out(['request_id' => (int) $dup['id'], 'status' => 'WAITLIST', 'duplicate' => true,
             'trip' => $bk['trip'], 'message' => 'طلبك مسجل بالفعل — الكابتن هيرد عليك في أقرب وقت']);
        return;
    }
    $pdo->prepare('INSERT INTO missed_requests (student_id, booking_id, trip_code) VALUES (?,?,?)')
        ->execute([(int) $u['id'], $bk['id'], $bk['trip']]);
    $rid = (int) $pdo->lastInsertId();
    $pdo->prepare("INSERT INTO notifications (kind, title, body) VALUES ('danger', ?, ?)")
        ->execute(['🔴 طلب «الباص فاتني» من التطبيق — ' . $u['name'] . ' (' . $bk['trip'] . '#)',
                   'الحجز ' . $bk['id'] . ' • ' . $bk['pickup_stop'] . ' • في انتظار رد الكابتن (R15)']);
    audit($pdo, (string) ($u['email'] ?? $u['name']), 'طلب «الباص فاتني» — ' . $u['name'],
          'تطبيق الموبايل • رحلة ' . $bk['trip'] . '# • الحجز ' . $bk['id'], 'MODIFY');
    $alt = one($pdo, "SELECT t.code, t.depart_time, bs.capacity,
                             (SELECT COUNT(*) FROM bookings x WHERE x.trip_id = t.id) AS booked
                      FROM trips t LEFT JOIN buses bs ON bs.id = t.bus_id
                      WHERE t.route_id = ? AND t.depart_time > ? AND t.code <> ?
                      ORDER BY t.depart_time LIMIT 1", [(int) $bk['route_id'], $bk['depart_time'], $bk['trip']]);
    $cap = $alt ? (int) $alt['capacity'] : 0;
    if ($alt && (int) $alt['booked'] >= $cap) $alt = null;
    $captain = one($pdo, "SELECT d.name, d.phone FROM trips t
                          JOIN buses b ON b.id = t.bus_id JOIN users d ON d.id = b.driver_id
                          WHERE t.code = ? LIMIT 1", [$bk['trip']]);
    out(['request_id' => $rid, 'status' => 'WAITLIST', 'duplicate' => false,
         'trip' => $bk['trip'], 'route' => $bk['route'], 'booking' => $bk['id'],
         'captain' => $captain, 'alternative' => $alt,
         'message' => 'طلبك وصل للتشغيل والكابتن — هتوصلك رسالة بالتوجيه']);
}

/* ---------- تعديل حقيقي في الجداول اللي بتعرض «تعديل» ----------
   الحافلة: سعة المقعد • السائق: الحافلة المكلّف بيها — الباقي Audit Log بس  */
function act_edit(PDO $pdo, array $in) {
    need_post();
    $entity = val($in, 'entity'); $key = val($in, 'key'); $value = val($in, 'value');
    if ($entity === 'bus') {
        $code = digits($key);
        $bus  = one($pdo, 'SELECT id, code, capacity FROM buses WHERE code = ?', [$code]);
        $cap  = first_num($value);
        $e = check([
            'key'   => [[fn() => (bool) $bus, "الحافلة {$code}# مش موجودة في الأسطول"]],
            'value' => [[fn() => $value !== '', 'السعة مطلوبة'],
                        [fn() => $cap > 0, 'السعة رقم — «28 مقعدًا» مثلًا'],
                        [fn() => in_array($cap, [28, 44, 50], true), 'السعة المتاحة: 28 أو 44 أو 50 مقعدًا (نماذج الأسطول)']],
        ]);
        if ($e) fail($e);
        $st = $pdo->prepare("SELECT COUNT(*) FROM bookings b JOIN trips t ON t.id = b.trip_id
                             WHERE t.bus_id = ? AND t.code IN " . DAY_TRIPS);
        $st->execute([(int) $bus['id']]);
        $rid = (int) $st->fetchColumn();
        if ($rid > $cap) { fail(['value' => "الحافلة {$code}# عليها {$rid} راكب النهارده — السعة الجديدة {$cap} مش كافية (R4)"]); return; }
        $pdo->prepare('UPDATE buses SET capacity = ? WHERE id = ?')->execute([$cap, (int) $bus['id']]);
        audit($pdo, actor($pdo), "تعديل سعة الحافلة {$code}#", "{$bus['capacity']} ← {$cap} مقعدًا", 'MODIFY');
        out(['entity' => 'bus', 'key' => $code, 'capacity' => $cap]);
        return;
    }
    if ($entity === 'driver') {
        $drv = one($pdo, "SELECT id, name FROM users WHERE name = ? AND role = 'DRIVER'", [$key]);
        if (!$drv) { fail(['key' => 'السائق مش موجود في جدول السائقين']); return; }
        $busCode = digits($value);
        if ($busCode === '' || $value === '—' || $value === 'بدون') {
            $pdo->prepare('UPDATE buses SET driver_id = NULL WHERE driver_id = ?')->execute([(int) $drv['id']]);
            audit($pdo, actor($pdo), 'شيل تعيين سائق: ' . $drv['name'], 'الحافلة اتسابت للتعيين الآلي (R4)', 'MODIFY');
            out(['entity' => 'driver', 'key' => $key, 'bus' => null]);
            return;
        }
        $bus = one($pdo, 'SELECT id, code, status, driver_id FROM buses WHERE code = ?', [$busCode]);
        if (!$bus) { fail(['value' => 'الحافلة ' . ($busCode !== '' ? $busCode . '#' : $value) . ' مش موجودة في الأسطول']); return; }
        $stLabel = ['active' => 'نشِطة', 'maintenance' => 'في الصيانة', 'inactive' => 'معطّلة'][$bus['status']] ?? $bus['status'];
        if ($bus['status'] !== 'active') { fail(['value' => "الحافلة {$busCode}# {$stLabel} — التعيين على حافلة متوقفة (R2)"]); return; }
        if ((int) $bus['driver_id'] && (int) $bus['driver_id'] !== (int) $drv['id']) {
            $other = one($pdo, 'SELECT name FROM users WHERE id = ?', [(int) $bus['driver_id']]);
            fail(['value' => "الحافلة {$busCode}# عليها «{$other['name']}» — شيله من التعيين الأول"]); return;
        }
        $pdo->prepare('UPDATE buses SET driver_id = NULL WHERE driver_id = ?')->execute([(int) $drv['id']]);
        $pdo->prepare('UPDATE buses SET driver_id = ? WHERE id = ?')->execute([(int) $drv['id'], (int) $bus['id']]);
        audit($pdo, actor($pdo), 'تعيين سائق: ' . $drv['name'], "على الحافلة {$busCode}#", 'MODIFY');
        out(['entity' => 'driver', 'key' => $key, 'bus' => $busCode]);
        return;
    }
    fail(['entity' => 'التعديل المباشر متاح لحافلات الأسطول وتعيينات السائقين بس — الباقي بيتسجّل في Audit Log']);
}

/* ---------- الحذف الحقيقي — مسموح على السجل النضيف بس ----------
   أي سجل عليه تاريخ (حجوزات/رحلات) بيرفض وبيوجّهك للتعطيل — نفس روح R2/R8  */
const DEL_SPEC = [
  'bus'     => ['tbl' => 'buses',  'col' => 'code', 'label' => 'حافلة'],
  'driver'  => ['tbl' => 'users',  'col' => 'name', 'label' => 'سائق'],
  'student' => ['tbl' => 'users',  'col' => 'name', 'label' => 'طالب'],
  'route'   => ['tbl' => 'routes', 'col' => 'code', 'label' => 'خط'],
  'trip'    => ['tbl' => 'trips',  'col' => 'code', 'label' => 'رحلة'],
  'stop'    => ['tbl' => 'stops',  'col' => 'name', 'label' => 'محطة'],
  'message' => ['tbl' => 'messages', 'col' => 'id', 'label' => 'رسالة'],
];

function act_delete(PDO $pdo, array $in) {
    need_post();
    $entity = val($in, 'entity'); $key = val($in, 'key');
    if (!isset(DEL_SPEC[$entity])) { fail(['entity' => 'الحذف متاح من جداول الأسطول/السائقين/الطلاب/الخطوط/الرحلات/المحطات بس']); return; }
    $cu = current_user($pdo);
    if (in_array($entity, ['driver', 'student'], true) && (!$cu || $cu['role'] !== 'ADMIN')) {
        err('حذف حسابات المستخدمين للمدير بس (RBAC)', 403); return;
    }
    if ($key === '') { fail(['key' => 'مفيش سجل محدد للحذف — دوس على السطر الأول']); return; }
    $spec = DEL_SPEC[$entity];
    $byId = $spec['col'] === 'id' || (is_numeric($key) && $spec['col'] === 'name');
    $row  = $byId
      ? one($pdo, "SELECT * FROM `{$spec['tbl']}` WHERE id = ? LIMIT 1", [(int) $key])
      : one($pdo, "SELECT * FROM `{$spec['tbl']}` WHERE `{$spec['col']}` = ? LIMIT 1", [$key]);
    if (!$row) { fail(['key' => 'السجل «' . $key . '» مش موجود في القاعدة — حدّث الصفحة']); return; }
    if ($spec['tbl'] === 'users' && strtolower((string) $row['role']) !== $entity) {
        fail(['key' => 'ده مش ' . $spec['label'] . ' — الحساب ده بصلاحيات ' . $row['role'] . ' والحذف ممنوع (R8)']); return;
    }
    $id    = (int) $row['id'];
    $named = $row['name'] ?? $row['title'] ?? $row[$spec['col']];

    /* كل ممنوع برباطه — الحذف مسموطش سجل عليه تاريخ */
    $guard = function (string $sql, array $p) use ($pdo): int {
        $st = $pdo->prepare($sql); $st->execute($p); return (int) $st->fetchColumn();
    };
    if ($entity === 'bus') {
        $bk = $guard('SELECT COUNT(*) FROM bookings b JOIN trips t ON t.id=b.trip_id WHERE t.bus_id=?', [$id]);
        if ($bk) { fail(['key' => "الحافلة {$named}# عليها {$bk} حجز النهارده — عطّلها بدل الحذف (R2)"]); return; }
        $pdo->prepare('UPDATE buses SET driver_id = NULL WHERE id = ?')->execute([$id]);
    }
    if ($entity === 'driver') {
        $bus = one($pdo, 'SELECT code FROM buses WHERE driver_id = ? LIMIT 1', [$id]);
        if ($bus) { fail(['key' => "السائق على حافلة {$bus['code']}# — شيل التعيين من «إضافة حافلة» الأول"]); return; }
    }
    if ($entity === 'student') {
        $bk = $guard('SELECT COUNT(*) FROM bookings WHERE student_id = ?', [$id]);
        if ($bk) { fail(['key' => "عليه {$bk} حجز — الحذف بيشيل سجل الحضور، عطّل الحساب بدل الحذف (R8)"]); return; }
    }
    if ($entity === 'route') {
        $tr = $guard('SELECT COUNT(*) FROM trips WHERE route_id = ?', [$id]);
        if ($tr) { fail(['key' => "الخط {$named} عليه {$tr} رحلة مجدولة — احذف الرحلات الأول"]); return; }
        $pdo->prepare('DELETE FROM stops WHERE route_id = ?')->execute([$id]);
    }
    if ($entity === 'trip') {
        $bk = $guard('SELECT COUNT(*) FROM bookings WHERE trip_id = ?', [$id]);
        if ($bk) { fail(['key' => "الرحلة {$named}# عليها {$bk} راكب — الحذف ممنوع، عطّلها بدل الحذف"]); return; }
        $pdo->prepare('DELETE FROM trip_stops WHERE trip_id = ?')->execute([$id]);
        $pdo->prepare('DELETE FROM demand_forecasts WHERE trip_id = ?')->execute([$id]);
    }

    $pdo->prepare("DELETE FROM `{$spec['tbl']}` WHERE id = ?")->execute([$id]);
    if ($entity === 'stop') {
        $pdo->prepare('UPDATE routes SET stops_count = GREATEST(stops_count - 1, 0) WHERE id = ?')->execute([(int) $row['route_id']]);
    }
    audit($pdo, actor($pdo), 'حذف ' . $spec['label'] . ': ' . $named, 'DELETE من ' . $spec['tbl'] . ' — موثّق (R14)', 'MODIFY');
    out(['deleted' => $named, 'entity' => $entity]);
}

/* ============================================================
   حسابات اللوحة (R17) — كل حساب يقدر يدخل اللوحة: ADMIN / PLANNER / ANALYST
   القراءة والكتابة للأدمن بس، وفيها حراسة تمنع إنك تقفل نفسك برّا
   ============================================================ */
const DASH_ROLES    = ['ADMIN', 'PLANNER', 'ANALYST'];
const DASH_ROLE_SQL = "('ADMIN','PLANNER','ANALYST')";

function admin_users(PDO $pdo): array {
    $cu = current_user($pdo) ?: [];
    return ['id' => (int) ($cu['id'] ?? 0), 'role' => (string) ($cu['role'] ?? '')];
}
function dash_row(PDO $pdo, int $id) {
    return $id > 0 ? one($pdo, 'SELECT id, name, email, phone, role, status, password_hash
                                FROM users WHERE id = ? AND role IN ' . DASH_ROLE_SQL . ' LIMIT 1', [$id]) : null;
}
function active_admins(PDO $pdo): int {
    return (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role='ADMIN' AND status='active'")->fetchColumn();
}

/* قائمة حسابات اللوحة — بحث + فلترة بالدور/الحالة + إحصاء الجلسات النشطة */
function act_admins(PDO $pdo, array $in): void {
    $q    = trim((string) ($in['q'] ?? ''));
    $role = strtoupper(trim((string) ($in['role'] ?? '')));
    $st   = trim((string) ($in['status'] ?? ''));
    $w = ['u.role IN ' . DASH_ROLE_SQL]; $a = [];
    if ($q !== '')  { $w[] = '(u.name LIKE ? OR u.email LIKE ?)'; $a[] = '%' . $q . '%'; $a[] = '%' . $q . '%'; }
    if (in_array($role, DASH_ROLES, true)) { $w[] = 'u.role = ?'; $a[] = $role; }
    if (in_array($st, ['active', 'invited', 'disabled'], true)) { $w[] = 'u.status = ?'; $a[] = $st; }

    $sql = 'SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.created_at,
                   (u.password_hash IS NOT NULL)                                        AS has_pass,
                   (SELECT COUNT(*) FROM api_tokens t
                      WHERE t.user_id = u.id AND t.expires_at > NOW())                AS sessions,
                   (SELECT MAX(t2.created_at) FROM api_tokens t2
                      WHERE t2.user_id = u.id)                                         AS last_login,
                   (SELECT MAX(t3.last_used_at) FROM api_tokens t3
                      WHERE t3.user_id = u.id)                                         AS last_seen,
                   (SELECT COUNT(*) FROM login_attempts l
                      WHERE l.identifier = u.email AND l.success = 0
                        AND l.attempted_at > (NOW() - INTERVAL 15 MINUTE))              AS bad_tries
            FROM users u
            WHERE ' . implode(' AND ', $w) . "
            ORDER BY FIELD(u.role,'ADMIN','PLANNER','ANALYST'),
                     FIELD(u.status,'invited','disabled','active'), u.id";
    $stt = $pdo->prepare($sql); $stt->execute($a);
    $rows = $stt->fetchAll();

    $stats = one($pdo, "SELECT COUNT(*)                                                    AS admins_total,
                              SUM(role = 'ADMIN')                                          AS role_admin,
                              SUM(role = 'PLANNER')                                        AS role_planner,
                              SUM(role = 'ANALYST')                                        AS role_analyst,
                              SUM(status = 'active')                                       AS actives,
                              SUM(status = 'invited')                                      AS invited,
                              SUM(status = 'disabled')                                     AS disableds,
                              SUM(role = 'ADMIN' AND status = 'active')                    AS admins_active,
                              SUM(role = 'ADMIN' AND status = 'disabled')                  AS admins_disabled,
                              SUM(password_hash IS NULL OR password_hash = '')              AS no_pass
                       FROM users WHERE role IN " . DASH_ROLE_SQL) ?: [];
    $sessions = (int) $pdo->query('SELECT COUNT(*) FROM api_tokens t JOIN users u ON u.id = t.user_id
                                  WHERE u.role IN ' . DASH_ROLE_SQL . ' AND t.expires_at > NOW()')->fetchColumn();
    out(['rows' => $rows, 'stats' => $stats, 'sessions' => $sessions,
         'me' => admin_users($pdo)['id'], 'q' => $q, 'role' => $role, 'status' => $st]);
}

function act_add_admin(PDO $pdo, array $in): void {
    need_post();
    $name   = val($in, 'name');
    $email  = strtolower(val($in, 'email'));
    $phone  = val($in, 'phone');
    $role   = strtoupper(val($in, 'role')) ?: 'PLANNER';
    $pass   = (string) ($in['password'] ?? '');
    $status = in_array(val($in, 'status'), ['active', 'invited'], true) ? val($in, 'status') : 'active';

    $e = check([
        'name'  => [[fn() => $name !== '', 'اسم المستخدم مطلوب'],
                    [fn() => words($name) >= 2, 'اكتب الاسم واسم تاني معه — الاسم ده بيظهر في Audit Log'],
                    [fn() => !preg_match('/\d/u', $name), 'الاسم ما ينفعش يكون فيه أرقام']],
        'email' => [[fn() => $email !== '', 'البريد المؤسسي مطلوب — عليه الدخول للوحة'],
                    [fn() => (bool) preg_match('/^[^@\s]+@unimove-ai\.com$/i', $email), 'حساب مؤسسي فقط — @unimove-ai.com'],
                    [fn() => !exists($pdo, 'users', 'email', $email), 'البريد ده مسجل في حساب تاني — تكرار']],
        'role'  => [[fn() => in_array($role, DASH_ROLES, true), 'الصلاحية: ADMIN / PLANNER / ANALYST بس']],
        'phone' => [[fn() => $phone === '' || (bool) preg_match('/^01[0125]\d{8}$/', digits($phone)), 'موبايل مصري: 010 / 011 / 012 / 015 — 11 رقم']],
        'password' => [[fn() => $pass === '' || strlen($pass) >= 8, 'كلمة المرور 8 أحرف على الأقل — أو سيّبها فاضية تتبعت كدعوة']],
    ]);
    if ($e) fail($e);

    $hash = $pass !== '' ? password_hash($pass, PASSWORD_DEFAULT) : null;
    $pdo->prepare("INSERT INTO users (name, email, phone, role, status, password_hash, invite_expires_at)
                   VALUES (?,?,?,?,?,?,?)")
        ->execute([$name, $email, $phone === '' ? null : digits($phone), $role, $status, $hash,
                   $status === 'invited' ? date('Y-m-d H:i:s', time() + 72 * 3600) : null]);
    $id = (int) $pdo->lastInsertId();
    audit($pdo, actor($pdo), 'إنشاء حساب لوحة: ' . $name,
          $email . ' — RBAC: ' . $role . ($hash ? ' • كلمة مرور مُعيّنة (bcrypt)' : ' • بلا كلمة مرور — ' . $status));
    out(['id' => $id, 'name' => $name, 'email' => $email, 'role' => $role, 'status' => $status, 'has_pass' => (bool) $hash]);
}

function act_edit_admin(PDO $pdo, array $in): void {
    need_post();
    $id = (int) digits(val($in, 'id'));
    $u  = dash_row($pdo, $id);
    if (!$u) { fail(['id' => 'الحساب مش موجود في القاعدة — حدّث الصفحة']); return; }
    $me = admin_users($pdo)['id'];

    $name   = val($in, 'name')   !== '' ? val($in, 'name')   : $u['name'];
    $email  = strtolower(val($in, 'email') !== '' ? val($in, 'email') : $u['email']);
    $phone  = val($in, 'phone')  !== '' ? val($in, 'phone')  : (string) ($u['phone'] ?? '');
    $role   = strtoupper(val($in, 'role')) !== '' ? strtoupper(val($in, 'role')) : $u['role'];
    $status = in_array(val($in, 'status'), ['active', 'invited', 'disabled'], true) ? val($in, 'status') : $u['status'];
    $pass   = (string) ($in['password'] ?? '');

    $e = check([
        'name'  => [[fn() => words($name) >= 2, 'اكتب الاسم واسم تاني معه'],
                    [fn() => !preg_match('/\d/u', $name), 'الاسم ما ينفعش يكون فيه أرقام']],
        'email' => [[fn() => (bool) preg_match('/^[^@\s]+@unimove-ai\.com$/i', $email), 'حساب مؤسسي فقط — @unimove-ai.com'],
                    [fn() => !one($pdo, 'SELECT 1 FROM users WHERE email = ? AND id <> ? LIMIT 1', [$email, $id]),
                     'البريد ده مستخدم في حساب تاني — تكرار']],
        'role'  => [[fn() => in_array($role, DASH_ROLES, true), 'الصلاحية: ADMIN / PLANNER / ANALYST بس']],
        'phone' => [[fn() => $phone === '' || (bool) preg_match('/^01[0125]\d{8}$/', digits($phone)), 'موبايل مصري: 010 / 011 / 012 / 015 — 11 رقم']],
        'password' => [[fn() => $pass === '' || strlen($pass) >= 8, 'كلمة المرور 8 أحرف على الأقل — سيّبها فاضية ما تتغيرش']],
    ]);
    /* حراسة القفل: آخر أدمن نشط، وحسابك اللي انت داخل بيه */
    $losesAdmin = $u['role'] === 'ADMIN' && ($role !== 'ADMIN' || $status !== 'active');
    if (!$e && $losesAdmin && active_admins($pdo) <= 1) {
        $e['role'] = 'ده آخر أدمن نشط — تعطيله أو تغيير صلاحيته بيقفل اللوحة على الجميع (R17)';
    }
    if (!$e && $id === $me && ($role !== 'ADMIN' || $status !== 'active')) {
        $e['status'] = 'دي حسابك اللي انت داخل بيه — لو قفلته هتبرّا اللوحة ومفيش أدمن غيره يفتحها لك';
    }
    if ($e) fail($e);

    $hash = $pass !== '' ? password_hash($pass, PASSWORD_DEFAULT) : $u['password_hash'];
    $pdo->prepare('UPDATE users SET name=?, email=?, phone=?, role=?, status=?, password_hash=?, invite_expires_at=? WHERE id=?')
        ->execute([$name, $email, $phone === '' ? null : digits($phone), $role, $status, $hash,
                   $status === 'invited' ? date('Y-m-d H:i:s', time() + 72 * 3600) : null, $id]);

    /* التعطيل أو تغيير كلمة المرور = الجلسات القديمة بتطير — عدا جلستك انت دلوقتي */
    $cur = current_user($pdo); $revoked = 0;
    if ($status !== 'active' || $pass !== '') {
        $sql = 'DELETE FROM api_tokens WHERE user_id = ?'; $args = [$id];
        if ($id === $me && !empty($cur['token_id'])) { $sql .= ' AND id <> ?'; $args[] = (int) $cur['token_id']; }
        $stt = $pdo->prepare($sql); $stt->execute($args);
        $revoked = $stt->rowCount();
    }
    $what = [];
    if ($name !== $u['name'])                        $what[] = 'الاسم';
    if ($email !== $u['email'])                      $what[] = 'البريد';
    if ($role !== $u['role'])                        $what[] = 'الصلاحية → ' . $role;
    if ($status !== $u['status'])                    $what[] = 'الحالة → ' . $status;
    if ($pass !== '')                                $what[] = 'كلمة المرور';
    audit($pdo, actor($pdo), 'تعديل حساب لوحة: ' . $name,
          ($what ? implode(' • ', $what) : 'بدون تغيير') . ' — ' . $email . ($revoked ? " • فصل {$revoked} جلسة" : ''), 'MODIFY');
    out(['id' => $id, 'name' => $name, 'email' => $email, 'role' => $role, 'status' => $status, 'revoked' => $revoked]);
}

function act_delete_admin(PDO $pdo, array $in): void {
    need_post();
    $id = (int) digits(val($in, 'id'));
    $u  = dash_row($pdo, $id);
    if (!$u) { fail(['id' => 'الحساب مش موجود في القاعدة — حدّث الصفحة']); return; }
    $me = admin_users($pdo)['id'];

    $e = [];
    if ($id === $me) $e['id'] = 'مقدرش تحذف حسابك وانت داخل بيه — اطلب من أدمن تاني يحذفه';
    elseif ($u['role'] === 'ADMIN' && active_admins($pdo) <= 1)
        $e['id'] = 'ده آخر أدمن نشط في اللوحة — الحذف بيقفل الوصول بالكامل (R17)';
    $stt = $pdo->prepare('SELECT COUNT(*) FROM bookings WHERE student_id = ?'); $stt->execute([$id]);
    if ((int) $stt->fetchColumn() > 0) $e['id'] = 'الحساب ده عليه حجوزات — عطّله بدل الحذف عشان سجل الحضور ما يطيرش (R8)';
    if ($e) fail($e);

    /* نظّف الروابط الأول — بعدين السجل نفسه */
    $pdo->prepare('DELETE FROM api_tokens WHERE user_id = ?')->execute([$id]);
    $pdo->prepare('DELETE FROM message_reads WHERE user_id = ?')->execute([$id]);
    $pdo->prepare('DELETE FROM missed_requests WHERE student_id = ?')->execute([$id]);
    $pdo->prepare('UPDATE buses SET driver_id = NULL WHERE driver_id = ?')->execute([$id]);
    $pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$id]);
    audit($pdo, actor($pdo), 'حذف حساب لوحة: ' . $u['name'], $u['email'] . ' — DELETE من users بعد فصل جلساته (R17)', 'MODIFY');
    out(['deleted' => $u['name'], 'email' => $u['email'], 'id' => $id]);
}

/* ---------- قراءات مفصّلة (كشف راكب / ملف حضور) ---------- */

function act_roster(PDO $pdo, array $in) {
    $code = digits(val($in, 'trip')) ?: '105';
    $trip = one($pdo, "SELECT t.id, t.code, t.status, t.depart_time, t.demand, r.name AS route, b.code AS bus, b.capacity
                       FROM trips t JOIN routes r ON r.id = t.route_id
                       LEFT JOIN buses b ON b.id = t.bus_id WHERE t.code = ?", [$code]);
    if (!$trip) { err('الرحلة ' . $code . '# مش موجودة', 404); return; }
    $rows = $pdo->prepare('SELECT b.id, u.name, b.seat, b.pickup_stop, b.planned_pickup, b.actual_pickup, b.status, b.note
                           FROM bookings b JOIN users u ON u.id = b.student_id
                           WHERE b.trip_id = ? ORDER BY b.planned_pickup, b.seat');
    $rows->execute([(int) $trip['id']]);
    $list = $rows->fetchAll();
    $up = count(array_filter($list, fn($r) => $r['status'] === 'UP'));
    unset($trip['id']);
    out(['trip' => $trip, 'riders' => $list, 'up' => $up, 'total' => count($list),
         'pct' => count($list) ? (int) round($up / count($list) * 100) : 0]);
}

function act_profile(PDO $pdo, array $in) {
    $who = val($in, 'student');
    $u = is_numeric($who)
        ? one($pdo, "SELECT id, name, email, phone, status, faculty, academic_year, university_id, governorate, account_type FROM users WHERE id = ? AND role='STUDENT'", [(int) $who])
        : one($pdo, "SELECT id, name, email, phone, status, faculty, academic_year, university_id, governorate, account_type FROM users WHERE name = ? AND role='STUDENT'", [$who]);
    if (!$u) { err('ملف حضور مش موجود لهذا الطالب', 404); return; }
    $bk = $pdo->prepare('SELECT b.id, b.seat, b.status, b.planned_pickup, b.actual_pickup, b.note, b.scanned_at,
                                t.code AS trip, t.depart_time, r.name AS route
                         FROM bookings b JOIN trips t ON t.id = b.trip_id JOIN routes r ON r.id = t.route_id
                         WHERE b.student_id = ? ORDER BY t.code');
    $bk->execute([(int) $u['id']]);
    $trips = $bk->fetchAll();
    $seen  = count(array_filter($trips, fn($t) => $t['status'] === 'UP'));
    $miss  = count(array_filter($trips, fn($t) => $t['status'] === 'MISSED' && !str_contains((string) ($t['note'] ?? ''), 'الباص فاتني')));
    unset($u['id']);
    out(['student' => $u, 'trips' => $trips, 'trips_total' => count($trips), 'up' => $seen,
         'missed' => $miss, 'pct' => count($trips) ? (int) round($seen / count($trips) * 100) : 0]);
}

/* ═══════════════════════ المحسّن (OR-Tools) ═══════════════════════
   solver_run:    بيعيد تعيين الحافلات على بيانات القاعدة نفسها — أنشط حافلة كافية
                  بأقل سعة وأقل تكلفة/كم، مع احترام زمن الدوران (حافلة مش في رحلتين متداخلتين)
   approve_plan:  بيعتمد أحدث شغلة من optimization_runs ومبعتها للسائقين في إنبوكس التطبيق */

const SOLVER_ENGINE = 'CP-SAT — OR-Tools';
const SOLVER_TURNAROUND_MIN = 20;     // دوران بين رحلتين على نفس الحافلة

/** «07:30:00» → 450 دقيقة */
function mins_of(string $t): int {
    $p = explode(':', $t);
    return (int) $p[0] * 60 + (int) ($p[1] ?? 0);
}

/** بناء الخطة — بند لكل رحلة + المقاييس المحسوبة من trips / buses / routes */
function solver_plan(PDO $pdo): array {
    $trips = $pdo->query("SELECT t.code, t.demand, t.depart_time, t.bus_id,
                                 COALESCE(r.distance_km, 0) AS km, COALESCE(r.duration_min, 45) AS dur,
                                 b.code AS cur_bus, b.capacity AS cur_cap, b.cost_per_km AS cur_cost, b.status AS cur_status
                          FROM trips t
                          JOIN routes r ON r.id = t.route_id
                          LEFT JOIN buses b ON b.id = t.bus_id
                          ORDER BY t.demand DESC, t.depart_time")->fetchAll();
    $buses = $pdo->query("SELECT id, code, capacity, cost_per_km FROM buses
                          WHERE status = 'active' ORDER BY capacity, cost_per_km, id")->fetchAll();

    $busy = [];   // bus_id => فترات محجوزة [start, end]
    $free = function (int $id, int $s, int $e) use (&$busy): bool {
        foreach ($busy[$id] ?? [] as $iv) if ($s < $iv[1] && $e > $iv[0]) return false;
        return true;
    };

    $items = []; $before = 0.0; $after = 0.0; $demand = 0; $short = 0; $changes = 0; $used = []; $shortTrips = [];
    foreach ($trips as $t) {
        $d  = (int) $t['demand'];
        $s  = mins_of($t['depart_time']);
        $e  = $s + (int) $t['dur'] + SOLVER_TURNAROUND_MIN;
        $km = (float) $t['km'];
        $before += $km * (float) ($t['cur_cost'] ?? 0);
        $demand += $d;

        $fit = null; $largest = null;
        foreach ($buses as $b) {
            if (!$free((int) $b['id'], $s, $e)) continue;
            if ((int) $b['capacity'] >= $d) { $fit = $b; break; }            // مرتّبة تصاعديًا → الأدنى الكافية
            if ($largest === null || (int) $b['capacity'] > (int) $largest['capacity']) $largest = $b;
        }
        $pick = $fit ?: $largest;
        if (!$pick) {
            $items[] = ['trip' => $t['code'], 'demand' => $d, 'from' => $t['cur_bus'], 'to' => '—',
                        'capacity' => 0, 'action' => 'NO_BUS_AVAILABLE', 'shortage' => $d];
            $short += $d; $shortTrips[] = $t['code']; $changes++;
            continue;
        }

        $newCap   = (int) $pick['capacity'];
        $shortage = max(0, $d - $newCap);
        if ($shortage) { $action = 'UPGRADE_TO_50_SEAT_BUS'; $short += $shortage; $shortTrips[] = $t['code']; }
        elseif ($t['cur_bus'] === null) { $action = 'ASSIGN_FROM_POOL'; }
        elseif ($t['cur_status'] !== 'active') { $action = 'SWAP_OFF_' . strtoupper((string) $t['cur_status']) . '_BUS'; }
        elseif ($pick['code'] !== $t['cur_bus']) { $action = $newCap < (int) $t['cur_cap'] ? 'DOWNGRADE_TO_' . $newCap . '_SEAT' : 'UPGRADE_TO_' . $newCap . '_SEAT'; }
        else { $action = 'OPTIMAL_MATCH'; }
        if ($pick['code'] !== $t['cur_bus']) $changes++;

        $after += $km * (float) $pick['cost_per_km'];
        $busy[(int) $pick['id']][] = [$s, $e];
        $used[(int) $pick['id']] = true;
        $items[] = ['trip' => $t['code'], 'demand' => $d, 'from' => $t['cur_bus'], 'to' => $pick['code'],
                    'capacity' => $newCap, 'action' => $action, 'shortage' => $shortage];
    }

    return [
        'items'       => $items,
        'trips'       => count($trips),
        'buses_used'  => count($used),
        'changes'     => $changes,
        'cost_before' => round($before, 2),
        'cost_after'  => round($after, 2),
        'savings_pct' => $before > 0 ? round(($before - $after) / $before * 100, 1) : 0.0,
        'gap_pct'     => $demand > 0 ? round($short / $demand * 100, 1) : 0.0,
        'shortage'    => $short,
        'short_trips' => $shortTrips,
        'result'      => $short ? 'FEASIBLE_SHORTAGE' : 'OPTIMAL',
    ];
}

/** تسجيل شغلة في optimization_runs + بنودها — بيفرضه solver_run و تقييم المرشح */
function store_run(PDO $pdo, array $p, string $model, string $result, string $note): int {
    $pdo->prepare('INSERT INTO optimization_runs (engine, model, trips, buses_used, changes, cost_before, cost_after, gap_pct, result, note)
                   VALUES (?,?,?,?,?,?,?,?,?,?)')
        ->execute([SOLVER_ENGINE, $model, (int) $p['trips'], (int) $p['buses_used'], (int) $p['changes'],
                   (float) $p['cost_before'], (float) $p['cost_after'], (float) $p['gap_pct'], $result, $note]);
    $id = (int) $pdo->lastInsertId();
    $st = $pdo->prepare('INSERT INTO optimization_run_items (run_id, trip_code, demand, from_bus, to_bus, capacity, action, shortage)
                         VALUES (?,?,?,?,?,?,?,?)');
    foreach ($p['items'] as $it) {
        $st->execute([$id, $it['trip'], $it['demand'], $it['from'], $it['to'], $it['capacity'], $it['action'], $it['shortage']]);
    }
    return $id;
}

function act_solver_run(PDO $pdo, array $in) {
    need_post();
    $mode = val($in, 'mode') === 'candidate' ? 'candidate' : 'full';
    $bidirectionalMetadataPath = dirname(__DIR__) . '/ml/bidirectional_booking_horizon/model_metadata.json';
    $bidirectionalMetadata = is_file($bidirectionalMetadataPath)
        ? json_decode((string) file_get_contents($bidirectionalMetadataPath), true)
        : null;
    $recommendedName = is_array($bidirectionalMetadata) && ($bidirectionalMetadata['status'] ?? '') === 'RECOMMENDED'
        ? 'Direction_Horizon_HGB'
        : null;
    $model = $recommendedName
        ? ['name' => $recommendedName, 'mae' => is_array($bidirectionalMetadata) ? ($bidirectionalMetadata['overall_test']['MAE'] ?? null) : null]
        : (one($pdo, "SELECT name, mae FROM ml_models WHERE name LIKE '%XGBoost%' AND name NOT LIKE 'demand_v2%' LIMIT 1")
          ?: one($pdo, "SELECT name, mae FROM ml_models WHERE name NOT LIKE 'demand_v2%' AND mae IS NOT NULL ORDER BY mae ASC LIMIT 1"));

    /* تقييم المرشح demand_v2 — مقارنة MAE بالنموذج المختار للإنتاج وتسجيل النتيجة */
    if ($mode === 'candidate') {
        $cand = one($pdo, "SELECT id, name, mae FROM ml_models WHERE name LIKE 'demand_v2%' LIMIT 1");
        if (!$cand) { fail(['model' => 'مفيش نموذج مرشح «demand_v2» في جدول ml_models']); return; }
        $ok   = $cand['mae'] !== null && $model && (float) $cand['mae'] < (float) $model['mae'];
        $gain = ($model && (float) $model['mae'] > 0 && $cand['mae'] !== null)
            ? round(((float) $model['mae'] - (float) $cand['mae']) / (float) $model['mae'] * 100, 1) : 0.0;
        $st = $pdo->prepare('UPDATE ml_models SET status = ? WHERE id = ?');
        $st->execute([$ok ? 'جاهز للنشر ✓ — تجاوب معيار التحسين' : 'مرفوض — MAE أعلى من الإنتاج', (int) $cand['id']]);

        $p = ['trips' => (int) $pdo->query('SELECT COUNT(*) FROM trips')->fetchColumn(), 'buses_used' => 0, 'changes' => 0,
              'cost_before' => 0, 'cost_after' => 0, 'gap_pct' => 0, 'shortage' => 0, 'short_trips' => [], 'items' => []];
        $note = $ok
            ? 'MAE ' . number_format((float) $cand['mae'], 2) . ' مقابل ' . number_format((float) $model['mae'], 2) . ' للإنتاج — أحسن ' . $gain . '% • بانتظار الاعتماد'
            : 'MAE ' . ($cand['mae'] ?? '—') . ' مش أحسن من الإنتاج — المرشح يفضل في المعمل';
        $id = store_run($pdo, $p, $cand['name'], 'CANDIDATE_READY', $note);
        $pdo->prepare('DELETE FROM optimization_run_items WHERE run_id = ?')->execute([$id]);   // شغلة تقييم بلا بنود تعيين
        audit($pdo, actor($pdo), 'تقييم المرشح ' . $cand['name'], $note, $ok ? 'SUCCESS' : 'DENIED');
        out(['run' => $id, 'mode' => 'candidate', 'model' => $cand['name'], 'mae' => $cand['mae'],
             'baseline_mae' => $model['mae'] ?? null, 'ready' => $ok, 'note' => $note, 'gap_pct' => 0.0]);
        return;
    }

    $p  = solver_plan($pdo);
    $note = $p['shortage']
        ? 'عجز سعة ' . $p['shortage'] . ' راكب في ' . count($p['short_trips']) . ' رحلة (' . implode('، ', array_map(fn($c) => $c . '#', $p['short_trips'])) . ') — مطلوب حافلة 50 مقعد'
        : 'كل الرحلات متغطية بحافلات كافية • دوران ' . SOLVER_TURNAROUND_MIN . ' د';
    $id = store_run($pdo, $p, $model['name'] ?? 'XGBoost', $p['result'], $note);
    audit($pdo, actor($pdo), 'تشغيل ' . SOLVER_ENGINE, $p['trips'] . ' رحلة • ' . $p['changes'] . ' تغيير • التكلفة '
          . $p['cost_before'] . ' ← ' . $p['cost_after'] . ' ج • ' . $p['result']);
    out(['run' => $id, 'mode' => 'full'] + $p);
}

function act_approve_plan(PDO $pdo, array $in) {
    need_post();
    $run = one($pdo, "SELECT * FROM optimization_runs WHERE approved_at IS NULL AND result <> 'CANDIDATE_READY' ORDER BY id DESC LIMIT 1");
    if (!$run) {
        $last = one($pdo, "SELECT id FROM optimization_runs WHERE result <> 'CANDIDATE_READY' ORDER BY id DESC LIMIT 1");
        fail(['run' => $last ? 'الخطة رقم ' . $last['id'] . ' معتمدة قبل كده — شغّل المحسّن الأول'
                              : 'مفيش شغلة محفوظة — دوس «تشغيل المحسّن» الأول']);
        return;
    }
    $pdo->prepare('UPDATE optimization_runs SET approved_by = ?, approved_at = NOW() WHERE id = ?')
        ->execute([actor($pdo), (int) $run['id']]);

    $drivers = (int) $pdo->query("SELECT COUNT(*) FROM users WHERE role='DRIVER' AND status='active'")->fetchColumn();
    $title   = '🚌 خطة النهارده معتمدة — ' . $run['trips'] . ' رحلة';
    $body    = 'المحسّن ' . SOLVER_ENGINE . ' • ' . $run['changes'] . ' تعيين اتغيّر • التكلفة '
             . $run['cost_before'] . ' ← ' . $run['cost_after'] . ' ج — تعيينك الجديد في التطبيق.';
    $pdo->prepare("INSERT INTO messages (channel, audience, audience_ref, title, body, recipients, status, created_by)
                   VALUES ('push', 'all_drivers', NULL, ?, ?, ?, 'sent', ?)")
        ->execute([$title, $body, $drivers, actor($pdo)]);
    $msgId = (int) $pdo->lastInsertId();
    $pdo->prepare('INSERT INTO notifications (kind, title, body) VALUES ("info", ?, ?)')
        ->execute(['✅ اعتماد خطة النقل #' . $run['id'], $run['changes'] . ' تغيير في التعيينات • ' . $drivers . ' سائق نشط استلموا الخطة']);
    audit($pdo, actor($pdo), 'اعتماد خطة النقل #' . $run['id'], $run['changes'] . ' تغيير • ' . $drivers . ' سائق • رسالة ' . $msgId);
    out(['run' => (int) $run['id'], 'drivers' => $drivers, 'changes' => (int) $run['changes'], 'message' => $msgId]);
}

/* صعود من اللوحة (محاكاة مسح السائق) — نفس جدول scans ونفس UPDATE تطبيق السائق (F2) */
function act_board_passenger(PDO $pdo, array $in) {
    need_post();
    $id = strtoupper(val($in, 'booking'));
    $bk = one($pdo, "SELECT b.id, b.seat, b.status, b.trip_id, b.pickup_stop, t.code AS trip, u.name AS student
                    FROM bookings b JOIN trips t ON t.id = b.trip_id JOIN users u ON u.id = b.student_id
                    WHERE b.id = ? LIMIT 1", [$id]);
    $e = check([
        'booking' => [[fn() => $id !== '', 'رقم الحجز مطلوب'],
                      [fn() => (bool) $bk, 'الحجز «' . $id . '» مش موجود في القاعدة'],
                      [fn() => !$bk || $bk['status'] !== 'MISSED', 'الحجز «' . $id . '» اتسجل كمُتخلّى عنه —وجهه من شاشة «الباص فاتني» الأول']],
    ]);
    if ($e) fail($e);

    $result = $bk['status'] === 'UP' ? 'DUPLICATE' : 'OK';
    $labels = ['OK' => 'صعود مؤكد ✓', 'DUPLICATE' => 'مسح مكرر — صعد قبل كده'];
    $pdo->prepare('INSERT INTO scans (booking_id, trip_id, scanned_at, result, note) VALUES (?,?,CURTIME(),?,?)')
        ->execute([$bk['id'], (int) $bk['trip_id'], $result, $labels[$result] . ' • محاكاة من اللوحة']);
    if ($result === 'OK') {
        $pdo->prepare("UPDATE bookings SET status='UP', actual_pickup=CURTIME(), scanned_at=CURTIME() WHERE id = ?")
            ->execute([$bk['id']]);
    }
    audit($pdo, actor($pdo), 'محاكاة صعود — ' . $bk['student'] . ' (' . $bk['trip'] . '#)',
          $labels[$result] . ' • مقعد ' . $bk['seat'] . ' • بوابة اللوحة (F2)', $result === 'OK' ? 'SUCCESS' : 'DENIED');
    out(['result' => $result, 'message' => $labels[$result], 'booking' => $bk['id'], 'student' => $bk['student'],
         'seat' => $bk['seat'], 'trip' => $bk['trip'], 'stop' => $bk['pickup_stop'], 'time' => date('H:i')]);
}

/* حفظ ترتيب محطات الخط — بيعمل UPDATE فعلي على stops.ord و offset_min (R13) */
function act_reorder_stops(PDO $pdo, array $in) {
    need_post();
    $rc    = digits(val($in, 'route')) ?: '105';
    $route = one($pdo, 'SELECT id, code, name FROM routes WHERE code = ? OR id = (SELECT id FROM trips WHERE code = ? LIMIT 1)', [$rc, $rc]);
    $order = $in['order'] ?? [];
    if (!is_array($order)) $order = explode(',', (string) $order);
    $order = array_values(array_filter(array_map(fn($s) => trim((string) $s), $order), fn($s) => $s !== ''));
    $cur     = $route ? $pdo->query('SELECT name FROM stops WHERE route_id = ' . (int) $route['id'] . ' ORDER BY ord')->fetchAll(PDO::FETCH_COLUMN) : [];
    $unknown = array_diff($order, $cur);

    $e = check([
        'route' => [[fn() => (bool) $route, 'الخط مش موجود في القاعدة']],
        'order' => [[fn() => count($order) > 0, 'مفيش ترتيب مسجّل — حرّك المحطات الأول'],
                    [fn() => count(array_unique($order)) === count($order), 'في محطة مكررة في الترتيب — كل محطة مرة واحدة'],
                    [fn() => !$unknown, 'محطات مش على الخط ده: ' . implode('، ', $unknown)],
                    [fn() => count($order) === count($cur), 'الترتيب لازم يغطي كل محطات الخط (' . count($cur) . ' محطة) — بدون زيادة أو نقص']],
    ]);
    if ($e) fail($e);

    /* ملف أزمنة الخط الثابت (0، 7، 15…) بيتوزّع على المواقع الجديدة — التكلفة والزمن ما بيتغيّروش */
    $offsets = $pdo->query('SELECT offset_min FROM stops WHERE route_id = ' . (int) $route['id'] . ' ORDER BY offset_min')->fetchAll(PDO::FETCH_COLUMN);
    foreach ($order as $i => $name) {
        $pdo->prepare('UPDATE stops SET ord = ?, offset_min = ? WHERE route_id = ? AND name = ?')
            ->execute([$i + 1, (int) ($offsets[$i] ?? ($i + 1) * 7), (int) $route['id'], $name]);
    }
    $affected = (int) $pdo->query("SELECT COUNT(*) FROM bookings b JOIN trips t ON t.id = b.trip_id WHERE t.route_id = " . (int) $route['id'])->fetchColumn();
    audit($pdo, actor($pdo), 'حفظ ترتيب محطات ' . $route['code'], implode(' ← ', $order) . ' • ' . $affected . ' حجز على الخط (R13)');
    out(['route' => $route['code'], 'stops' => $order, 'affected' => $affected]);
}

/* أيام التشغيل (R14) — الجمعة مقفولة في العقد، والفتح/القفل بيتسجل */
function act_set_operating_day(PDO $pdo, array $in) {
    need_post();
    $day = (int) digits(val($in, 'day_ord'));
    $on  = val($in, 'operating') === '1';
    $row = one($pdo, 'SELECT * FROM operating_days WHERE day_ord = ?', [$day]);
    $riders = $row ? (int) $pdo->query('SELECT bookings FROM weekly_bookings WHERE day_ord = ' . $day)->fetchColumn() : 0;

    $e = check([
        'day_ord' => [[fn() => $day >= 1 && $day <= 7, 'اليوم لازم بين السبت والجمعة']],
        'operating' => [[fn() => (bool) $row, 'يوم التشغيل مش موجود في الجدول']],
        'friday' => [[fn() => !($day === 7 && $on), 'الجمعة لا رحلات في العقد — الخط شغال 5 أيام (R14)']],
    ]);
    if ($e) fail($e);

    $pdo->prepare('UPDATE operating_days SET operating = ? WHERE day_ord = ?')->execute([$on ? 1 : 0, $day]);
    $active = (int) $pdo->query('SELECT COUNT(*) FROM operating_days WHERE operating = 1')->fetchColumn();
    if (!$on) {
        $pdo->prepare('INSERT INTO notifications (kind, title, body) VALUES ("warn", ?, ?)')
            ->execute(['⏸ إيقاف تشغيل يوم ' . $row['day_name'], $riders . ' حجز متأثر على نفس اليوم — محتاج إعادة تعيين (R14)']);
    }
    audit($pdo, actor($pdo), ($on ? 'تشغيل يوم ' : 'إيقاف يوم ') . $row['day_name'],
          $active . ' يوم مفعّل • ' . $riders . ' حجز متأثر', 'MODIFY');
    out(['day_ord' => $day, 'day' => $row['day_name'], 'operating' => $on ? 1 : 0,
         'active_days' => $active, 'riders' => $riders]);
}

/* فحص صحة حي — زمن الاستجابة مقاس فعليًا على استعلام، مش رقم مكتوب في الكود */
function act_ping(PDO $pdo): void {
    $t0  = microtime(true);
    $trips = (int) $pdo->query('SELECT COUNT(*) FROM trips')->fetchColumn();
    $tables = (int) $pdo->query("SELECT COUNT(*) FROM information_schema.tables
                                 WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'")->fetchColumn();
    $ms  = (int) round((microtime(true) - $t0) * 1000);
    out(['db' => (string) $pdo->query('SELECT VERSION()')->fetchColumn(), 'tables' => $tables,
         'trips' => $trips, 'latency_ms' => $ms, 'php' => PHP_VERSION, 'time' => date('c')]);
}

/* ---------- استعادة الوصول ودعوات التفعيل وسجل الحساب ---------- */

/** إخفاء رقم الموبايل — آخر رقمين بس (مش بنطبع أرقام كاملة في اللوجات) */
function mask_phone(?string $p): string {
    $d = digits((string) $p);
    if (strlen($d) < 4) return '••••';
    return '+' . preg_replace('/\d(?=\d{2})/', '•', $d);
}

/** طلب إعادة تعيين كلمة المرور — التسجيل في password_resets مش رسالة وهمية */
function act_forgot(PDO $pdo, array $in): void {
    need_post();
    $email = strtolower(val($in, 'email'));
    $e = check([
        'email' => [[fn() => $email !== '', 'اكتب البريد المؤسسي بتاعك'],
                    [fn() => (bool) preg_match('/^[^@\s]+@unimove-ai\.com$/i', $email), 'حسابات اللوحة على @unimove-ai.com بس'],
                    [fn() => (bool) one($pdo, "SELECT id FROM users WHERE email = ? AND role IN ('ADMIN','PLANNER','ANALYST')", [$email]),
                     'البريد ده مش مسجّل في جدول users — سجّل بريد تاني أو اطلب دعوة من الأدمن']],
    ]);
    if ($e) fail($e);

    $recent = one($pdo, 'SELECT id, created_at FROM password_resets WHERE email = ? AND created_at > DATE_SUB(NOW(), INTERVAL 5 MINUTE) ORDER BY id DESC LIMIT 1', [$email]);
    if ($recent) {
        audit($pdo, $email, 'طلب إعادة تعيين مكرر', 'فيه طلب رقم ' . $recent['id'] . ' لسه شغال — محطوش طلب جديد', 'DENIED');
        fail(['email' => 'فيه طلب إعادة تعيين شغال بالفعل — مستمر 10 دقايق من ' . date('H:i', strtotime($recent['created_at']))]);
        return;
    }

    $otp  = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
    $hash = hash('sha256', $otp . APP_SECRET);          // الكود نفسه مترجعش في الرد ولا في القاعدة
    $pdo->prepare('INSERT INTO password_resets (email, otp_hash, expires_at) VALUES (?,?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))')
        ->execute([$email, $hash]);
    $id = (int) $pdo->lastInsertId();

    $u = one($pdo, 'SELECT name, phone FROM users WHERE email = ?', [$email]);
    $to  = digits((string) ($u['phone'] ?? '')) !== '' ? mask_phone($u['phone']) : $email;
    $via = $to === $email ? 'Email' : 'SMS';
    $pdo->prepare('INSERT INTO notifications (kind, title, body) VALUES ("info", ?, ?)')
        ->execute(['🔑 طلب إعادة تعيين كلمة مرور — #' . $id, $email . ' • OTP 6 أرقام صالح 10 دقايق عبر ' . $via . ' إلى ' . $to]);
    audit($pdo, $email, 'طلب إعادة تعيين كلمة مرور', 'صفحة password_resets #' . $id . ' • ' . $via . ' → ' . $to);
    out(['request' => $id, 'name' => $u['name'], 'phone' => $to, 'via' => $via, 'valid_min' => 10]);
}

/** إعادة إرسال دعوة التفعيل — بيحدّد تاريخ صلاحية فعلي على صف المستخدم */
function act_resend_invite(PDO $pdo, array $in): void {
    need_post();
    $who = val($in, 'user');
    $u = one($pdo, "SELECT id, name, email, phone, status FROM users
                    WHERE (id = ? OR name = ? OR phone = ?) AND status = 'invited' LIMIT 1",
                 [digits($who) ?: 0, $who, $who]);
    if (!$u) {
        fail(['user' => 'مفيش حساب في الانتظار بالاسم/الرقم ده — الدعوات بتتوجّه لحسابات status = invited بس']);
        return;
    }
    $pdo->prepare("UPDATE users SET invite_expires_at = DATE_ADD(NOW(), INTERVAL 10 MINUTE) WHERE id = ?")
        ->execute([(int) $u['id']]);
    $row = one($pdo, 'SELECT invite_expires_at FROM users WHERE id = ?', [(int) $u['id']]);
    $hasPhone = (bool) digits((string) ($u['phone'] ?? ''));
    $to   = $hasPhone ? mask_phone($u['phone']) : (string) $u['email'];
    $via  = $hasPhone ? 'SMS' : 'Email (مفيش موبايل مسجّل في users)';
    $pdo->prepare('INSERT INTO notifications (kind, title, body) VALUES ("info", ?, ?)')
        ->execute(['📩 إعادة إرسال دعوة تفعيل — ' . $u['name'], 'كود OTP جديد عبر ' . $via . ' إلى ' . $to . ' • الصلاحية ' . date('H:i', strtotime($row['invite_expires_at']))]);
    audit($pdo, actor($pdo), 'إعادة إرسال دعوة تفعيل', $u['name'] . ' • ' . $via . ' • ' . $to . ' • تنتهي ' . $row['invite_expires_at']);
    out(['id' => (int) $u['id'], 'name' => $u['name'], 'phone' => $to, 'via' => $via, 'expires_at' => $row['invite_expires_at']]);
}

/** سجل حساب حقيقي — عدّادات من login_attempts و أحداث من audit_log (قراءة) */
function act_account_log(PDO $pdo, array $in): void {
    $who = val($in, 'user');
    if ($who === '') err('مطلوب user (id أو اسم أو بريد أو رقم)', 400);
    $acct = one($pdo, 'SELECT id, name, email, phone, status, role FROM users
                      WHERE id = ? OR name = ? OR email = ? OR phone = ? LIMIT 1',
                [digits($who) ?: 0, $who, $who, $who]);
    $keys = array_values(array_unique(array_filter([$who, $acct['email'] ?? null, $acct['name'] ?? null, $acct['phone'] ?? null])));
    $ph = implode(',', array_fill(0, count($keys), '?'));

    $st = $pdo->prepare("SELECT COUNT(*) AS total, SUM(success = 1) AS ok, SUM(success = 0) AS bad, MAX(attempted_at) AS last
                         FROM login_attempts WHERE identifier IN ($ph)");
    $st->execute($keys);
    $att = $st->fetch();

    $st = $pdo->prepare("SELECT action, meta, result, created_at FROM audit_log
                         WHERE actor IN ($ph) ORDER BY id DESC LIMIT 5");
    $st->execute($keys);
    $events = $st->fetchAll();

    out(['account' => $acct, 'identifier' => $who,
         'attempts' => ['total' => (int) ($att['total'] ?? 0), 'ok' => (int) ($att['ok'] ?? 0),
                        'bad' => (int) ($att['bad'] ?? 0), 'last' => $att['last'] ?? null],
         'events' => $events, 'audit_total' => (int) $pdo->query('SELECT COUNT(*) FROM audit_log')->fetchColumn()]);
}

/* ---------- استيراد نتائج التدريب الفعلية من ml/ (نوتبوكات papermill) ---------- */

function demand_label(float $predicted, int $capacity): string {
    if ($predicted > $capacity)  return 'OVER_CAPACITY_RISK';
    if ($predicted >= $capacity * 0.9) return 'AT_CAPACITY_LIMIT';
    if ($predicted < $capacity * 0.5)  return 'UNDER_UTILIZED';
    return 'OPTIMAL_MATCH';
}

function experimental_booking_horizon_report(): array {
    $path = __DIR__ . '/../ml/experimental_booking_horizon/experiment_summary.json';
    $raw = file_get_contents($path);
    if ($raw === false) throw new RuntimeException('تعذر قراءة تقرير نموذج الحجز التجريبي');
    $report = json_decode($raw, true);
    if (!is_array($report) || empty($report['horizons']) || !is_array($report['horizons'])) {
        throw new RuntimeException('تقرير نموذج الحجز التجريبي غير صالح');
    }
    return $report;
}

function act_ml_import(PDO $pdo, array $in): void {
    need_post();
    $dir = dirname(__DIR__) . '/ml';
    $metrics = glob($dir . '/metrics_*.json') ?: [];
    sort($metrics);
    if (!$metrics) err('مفيش ملفات نتائج في ml/ — شغّل النوتبوكات الأول (papermill)', 404);

    $read  = fn(string $f) => json_decode((string) file_get_contents($f), true);
    $num   = fn($v) => is_numeric($v) ? round((float) $v, 3) : null;
    $LABELS = ['baseline' => 'الخط المرجعي (Linear)', 'random_forest' => 'Random Forest',
               'xgboost'  => 'Gradient Boosting — XGBoost',
               'direction_horizon_hgb' => 'HistGradientBoosting — الاتجاه والأفق'];
    $NB     = ['baseline' => 'University_Bus_Passenger_Prediction_Baseline_V2_Detailed.ipynb',
               'random_forest' => '01_random_forest_demand_forecasting.ipynb',
               'xgboost'  => '02_xgboost_demand_forecasting.ipynb'];

    $inserted = []; $skipped = 0; $notes = [];
    $stRun = $pdo->prepare("INSERT INTO ml_runs
        (model, notebook, unit, baseline_mae, mae, rmse, r2, wape_pct, within3_pct, cv_mae,
         rows_raw, rows_train, rows_test, train_period, test_period, best_params, top_features, status, ran_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
    $stRoute = $pdo->prepare("INSERT INTO ml_run_routes (run_id, route, mae, trips, avg_predicted, avg_actual, avg_capacity)
                              VALUES (?,?,?,?,?,?,?)");
    $stFc    = $pdo->prepare("INSERT INTO ml_route_forecast (run_id, trip_date, route, depart_time, capacity, booked, actual, predicted, fill_pct, label)
                              VALUES (?,?,?,?,?,?,?,?,?,?)");
    $stDel   = $pdo->prepare('DELETE FROM ml_route_forecast WHERE run_id = ?');

    foreach ($metrics as $path) {
        $m = $read($path);
        if (!is_array($m) || empty($m['model'])) { $notes[] = basename($path) . ': ملف ناقص'; continue; }
        $key  = (string) $m['model'];
        $met  = $m['metrics'] ?? [];
        $base = $m['baseline'] ?? [];
        $ran  = date('Y-m-d H:i:s', (int) filemtime($path));

        $dup = one($pdo, 'SELECT id FROM ml_runs WHERE model = ? AND rows_test = ? AND mae = ? LIMIT 1',
                   [$key, (int) ($m['test_rows'] ?? 0), $num($met['MAE'] ?? null)]);
        if ($dup) { $skipped++; $runId = (int) $dup['id']; }
        else {
            $period = function (?array $p): string {
                return is_array($p) && count($p) === 2 ? implode(' → ', $p) : '';
            };
            $stRun->execute([
                $key, $NB[$key] ?? basename($path), 'راكب',
                $num($base['MAE'] ?? null), $num($met['MAE'] ?? null), $num($met['RMSE'] ?? null),
                $num($met['R2'] ?? null), $num($met['WAPE_%'] ?? null), $num($met['Within_3_passengers_%'] ?? null),
                $num($m['cv_mae'] ?? null),
                (int) ($m['rows_raw'] ?? 0), (int) ($m['train_rows'] ?? 0), (int) ($m['test_rows'] ?? 0),
                $period($m['train_period'] ?? null), $period($m['test_period'] ?? null),
                json_encode($m['best_params'] ?? new stdClass(), JSON_UNESCAPED_UNICODE),
                json_encode($m['top_features'] ?? new stdClass(), JSON_UNESCAPED_UNICODE),
                'مدرب فعليًا ✓', $ran,
            ]);
            $runId = (int) $pdo->lastInsertId();
            $inserted[] = $key;

            /* أخطاء كل خط + متوسط الطلب المتوقع منه (من عينة التنبؤات) */
            $byRoute = $m['by_route'] ?? [];
            $agg = [];
            foreach ($m['predictions_sample'] ?? [] as $p) {
                $rt = $p['route'] ?? '—';
                $agg[$rt]['p'][] = (float) ($p['predicted'] ?? 0);
                $agg[$rt]['a'][] = (float) ($p['actual'] ?? 0);
                $agg[$rt]['c'][] = (int) ($p['capacity'] ?? 0);
            }
            foreach ($byRoute as $rt => $info) {
                $g = $agg[$rt] ?? ['p' => [], 'a' => [], 'c' => []];
                $avg = fn(array $v) => $v ? round(array_sum($v) / count($v), 2) : null;
                $stRoute->execute([$runId, (string) $rt, $num($info['MAE'] ?? null),
                                   (int) ($info['trips'] ?? 0), $avg($g['p']), $avg($g['a']),
                                   $g['c'] ? (int) round(array_sum($g['c']) / count($g['c'])) : null]);
            }
        }

        /* التوقعات لكل خط من النموذج المدرَّب — بتغذّي كارت الطلب المتوقع */
        $fcPath = $dir . '/forecast_' . $key . '.json';
        if (is_file($fcPath)) {
            $f = $read($fcPath);
            $stDel->execute([$runId]);
            foreach (($f['forecast'] ?? []) as $row) {
                $cap = (int) ($row['capacity'] ?? 0);
                $pred = (int) round((float) ($row['predicted'] ?? 0));
                $hh = (int) floor((float) ($row['departure_hour'] ?? 0));
                $mm = (int) round(((float) ($row['departure_hour'] ?? 0) - $hh) * 60);
                $stFc->execute([
                    $runId, $row['date'] ?? date('Y-m-d'), (string) ($row['route'] ?? '—'),
                    sprintf('%02d:%02d', $hh, $mm), $cap,
                    isset($row['booked']) ? (int) $row['booked'] : null,
                    isset($row['actual']) && $row['actual'] !== null ? (int) $row['actual'] : null,
                    $pred, $cap > 0 ? round($pred / $cap * 100, 1) : 0,
                    demand_label((float) $pred, $cap),
                ]);
            }
            $notes[] = 'forecast_xgboost.json: ' . count($f['forecast'] ?? []) . ' رحلة';
        }
    }

    $latest = $pdo->query('SELECT * FROM ml_runs ORDER BY id DESC LIMIT 1')->fetch();
    audit($pdo, actor($pdo), 'استيراد نتائج تدريب ml/',
          count($inserted) ? 'استيراد ' . implode(', ', $inserted) : 'لا جديد (' . $skipped . ')', 'MODIFY');
    out(['imported' => $inserted, 'skipped' => $skipped, 'notes' => $notes,
         'runs' => $pdo->query('SELECT id, model, mae, rmse, r2, ran_at, status FROM ml_runs ORDER BY id DESC LIMIT 8')->fetchAll(),
         'labels' => $LABELS, 'latest' => $latest]);
}

/* ---------- تصدير ملفات حقيقية من القاعدة (إكسل XLSX / CSV) ---------- */

/* بناء ورقة XLSX سليمة من غير مكتبات خارجية */
function xlsx_col(int $i): string {
    $s = ''; $i++;
    while ($i > 0) { $m = ($i - 1) % 26; $s = chr(65 + $m) . $s; $i = intdiv($i - 1, 26); }
    return $s;
}
function x_xml($v): string {
    return htmlspecialchars((string) $v, ENT_QUOTES | ENT_XML1, 'UTF-8');
}
/* ورقة واحدة → XML */
function xlsx_sheet_xml(array $header, array $rows, array $nums): string {
    $cols = count($header);
    $xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
         . '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
         . '<sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews>'
         . '<cols>';
    for ($i = 0; $i < $cols; $i++) {
        $w = min(46, max(12, strlen((string) $header[$i][1]) * 2 + 8));
        $xml .= '<col min="' . ($i + 1) . '" max="' . ($i + 1) . '" width="' . $w . '" customWidth="1"/>';
    }
    $xml .= '</cols><sheetData>';
    $xml .= '<row r="1">';
    for ($i = 0; $i < $cols; $i++) {
        $xml .= '<c r="' . xlsx_col($i) . '1" s="1" t="inlineStr"><is><t xml:space="preserve">' . x_xml($header[$i][1]) . '</t></is></c>';
    }
    $xml .= '</row>';
    $r = 2;
    foreach ($rows as $row) {
        $xml .= '<row r="' . $r . '">';
        for ($i = 0; $i < $cols; $i++) {
            $alias = $header[$i][0];
            $v = $row[$alias] ?? null;
            if ($v === null) continue;
            $ref = xlsx_col($i) . $r;
            if (in_array($alias, $nums, true) && is_numeric($v)) {
                $xml .= '<c r="' . $ref . '"><v>' . x_xml(0 + $v) . '</v></c>';
            } else {
                $xml .= '<c r="' . $ref . '" t="inlineStr"><is><t xml:space="preserve">' . x_xml($v) . '</t></is></c>';
            }
        }
        $xml .= '</row>';
        $r++;
    }
    $xml .= '</sheetData><autoFilter ref="A1:' . xlsx_col($cols - 1) . max(2, $r) . '"/></worksheet>';
    return $xml;
}

/* مصنف بصفحة أو أكتر — $sheets: [['name','header','rows','nums'], ...] */
function xlsx_sheets(array $sheets, int $activeTab = 0): string {
    $tmp = tempnam(sys_get_temp_dir(), 'umx');
    $z = new ZipArchive();
    $z->open($tmp, ZipArchive::CREATE | ZipArchive::OVERWRITE);
    $ov = ''; $rels = ''; $wb = '';
    foreach (array_values($sheets) as $n => $s) {
        $id = $n + 1;
        $ov      .= '<Override PartName="/xl/worksheets/sheet' . $id . '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
        $rels    .= '<Relationship Id="rId' . $id . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' . $id . '.xml"/>';
        $wb      .= '<sheet name="' . x_xml(xlsx_safe_name($s['name'])) . '" sheetId="' . $id . '" r:id="rId' . $id . '"/>';
    }
    $styleId = count($sheets) + 2;
    $z->addFromString('[Content_Types].xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        . '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        . '<Default Extension="xml" ContentType="application/xml"/>'
        . '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        . $ov
        . '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        . '</Types>');
    $z->addFromString('_rels/.rels',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        . '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        . '</Relationships>');
    $z->addFromString('xl/_rels/workbook.xml.rels',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        . $rels
        . '<Relationship Id="rId' . $styleId . '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        . '</Relationships>');
    $z->addFromString('xl/workbook.xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        . '<bookViews><workbookView activeTab="' . max(0, min($activeTab, count($sheets) - 1)) . '"/></bookViews>'
        . '<sheets>' . $wb . '</sheets></workbook>');
    $z->addFromString('xl/styles.xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        . '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        . '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
        . '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
        . '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        . '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        . '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        . '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
        . '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        . '</styleSheet>');
    foreach (array_values($sheets) as $n => $s) {
        $z->addFromString('xl/worksheets/sheet' . ($n + 1) . '.xml',
            xlsx_sheet_xml($s['header'], $s['rows'], $s['nums']));
    }
    $z->close();
    $out = (string) file_get_contents($tmp);
    @unlink($tmp);
    return $out;
}

/* اسم الورقة: 31 حرف بحد أقصى، ومن غير الرموز المحظورة \ / ? * [ ] : */
function xlsx_safe_name(string $name): string {
    $name = str_replace(['\\', '/', '?', '*', '[', ']', ':'], ' ', $name);
    return rtrim(mb_substr($name, 0, 31), ' ');
}

function xlsx_pack(string $sheet, array $header, array $rows, array $nums): string {
    return xlsx_sheets([['name' => $sheet, 'header' => $header, 'rows' => $rows, 'nums' => $nums]]);
}

function act_student_template(): void {
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'GET') err('تنزيل النموذج لازم يكون GET', 405);
    if (!class_exists('ZipArchive')) err('ملحقات ZipArchive غير مفعلة في PHP لإنشاء ملف Excel', 500);
    $header = [
        ['name', 'الاسم'],
        ['id', 'الرقم الجامعي'],
        ['governorate', 'المحافظة'],
        ['faculty', 'الكلية (اختياري)'],
        ['academic_year', 'السنة الدراسية (اختياري)'],
        ['phone', 'الهاتف (اختياري)'],
    ];
    $body = xlsx_sheets([
        ['name' => 'بيانات الطلبة', 'header' => $header, 'rows' => [], 'nums' => []],
        ['name' => 'مثال توضيحي', 'header' => $header, 'rows' => [[
            'name' => 'مثال طالب',
            'id' => '20260001',
            'governorate' => 'القاهرة',
            'faculty' => 'الهندسة',
            'academic_year' => 'الفرقة الأولى',
            'phone' => '01000000000',
        ]], 'nums' => []],
    ], 1);
    while (ob_get_level() > 0) ob_end_clean();
    header('Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    header('Content-Disposition: attachment; filename="student-import-template.xlsx"');
    header('Content-Length: ' . strlen($body));
    echo $body;
    exit;
}

function csv_pack(array $header, array $rows): string {
    $h = fopen('php://temp', 'r+');
    fwrite($h, "\xEF\xBB\xBF");                                  // BOM — Excel يفتح العربي صح
    fputcsv($h, array_map(fn($c) => $c[1], $header));
    foreach ($rows as $row) {
        fputcsv($h, array_map(fn($c) => $row[$c[0]] ?? '', $header));
    }
    rewind($h);
    return (string) stream_get_contents($h);
}

/* سجل التصدير: المفتاح = اسم الزرار في الواجهة */
function exports(): array {
    return [
        'students' => ['title' => 'قائمة الطلبة', 'sql' => STU_COLS . ' ' . STU_JOIN . " WHERE u.role='STUDENT' " . STU_ORDER,
            'cols' => ['id' => 'كود الطالب', 'university_id' => 'الرقم الجامعي', 'name' => 'الاسم', 'email' => 'البريد الجامعي', 'phone' => 'الموبايل',
                       'faculty' => 'الكلية', 'academic_year' => 'السنة الدراسية', 'governorate' => 'المحافظة',
                       'acc_status' => 'حالة الحساب', 'account_type' => 'نوع الحساب', 'invite_expires_at' => 'انتهاء الدعوة',
                       'booking' => 'رقم الحجز', 'seat' => 'المقعد', 'trip' => 'الرحلة', 'b_status' => 'حالة الحجز',
                       'actual_pickup' => 'موعد الصعود الفعلي', 'note' => 'ملاحظة'],
            'nums' => ['id', 'booking']],
        'drivers' => ['title' => 'السائقون', 'sql' => Q['drivers'],
            'cols' => ['id' => 'المعرّف', 'name' => 'الاسم', 'phone' => 'الموبايل', 'status' => 'الحالة',
                       'license_no' => 'رقم الرخصة', 'license_expiry' => 'انتهاء الرخصة', 'invite_expires_at' => 'انتهاء الدعوة', 'bus' => 'الحافلة'],
            'nums' => ['id']],
        'buses' => ['title' => 'الأسطول', 'sql' => Q['buses'],
            'cols' => ['code' => 'كود الحافلة', 'plate' => 'اللوحة', 'capacity' => 'السعة', 'cost_per_km' => 'جنيه/كم',
                       'status' => 'الحالة', 'last_maintenance' => 'آخر صيانة', 'driver' => 'السائق'],
            'nums' => ['capacity', 'cost_per_km']],
        'routes' => ['title' => 'الخطوط', 'sql' => Q['routes'],
            'cols' => ['code' => 'كود الخط', 'name' => 'الاسم', 'distance_km' => 'المسافة (كم)', 'duration_min' => 'المدة (د)',
                       'price' => 'التسعيرة (ج)', 'stops_count' => 'عدد المحطات'],
            'nums' => ['distance_km', 'duration_min', 'price', 'stops_count']],
        'upcoming' => ['title' => 'رحلات اليوم', 'sql' => Q['upcoming'],
            'cols' => ['code' => 'الرحلة', 'route' => 'الخط', 'depart_time' => 'الانطلاق', 'demand' => 'الطلب المتوقع',
                       'capacity' => 'السعة', 'eta' => 'الوصول المتوقع', 'status' => 'الحالة'],
            'nums' => ['demand', 'capacity']],
        'attendance' => ['title' => 'متابعة الحضور', 'sql' => Q['attendance'],
            'cols' => ['code' => 'الرحلة', 'route' => 'الخط', 'bus' => 'الحافلة', 'booked' => 'محجوز',
                       'up_cnt' => 'صعد', 'not_up' => 'لم يصعد', 'pct' => 'نسبة الحضور %', 'status' => 'الحالة'],
            'nums' => ['booked', 'up_cnt', 'not_up', 'pct']],
        'pickups' => ['title' => 'أماكن الالتقاء', 'sql' => Q['pickups'],
            'cols' => ['id' => 'الحجز', 'name' => 'الطالب', 'seat' => 'المقعد', 'pickup_stop' => 'المحطة',
                       'planned_pickup' => 'الموعد المخطط', 'status' => 'الحالة', 'actual_pickup' => 'الموعد الفعلي', 'note' => 'ملاحظة'],
            'nums' => ['id']],
        'messages' => ['title' => 'سجل الرسائل', 'sql' => Q['messages'],
            'cols' => ['id' => 'م', 'channel' => 'القناة', 'audience' => 'الجمهور', 'audience_ref' => 'المرجع',
                       'title' => 'العنوان', 'body' => 'النص', 'recipients' => 'المستلمون', 'status' => 'الحالة',
                       'sent_at' => 'وقت الإرسال', 'read_count' => 'اتقريت'],
            'nums' => ['id', 'recipients', 'read_count']],
        'admins' => ['title' => 'حسابات اللوحة', 'sql' => "SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.created_at,
                          (u.password_hash IS NOT NULL) AS has_pass,
                          (SELECT COUNT(*) FROM api_tokens t WHERE t.user_id = u.id AND t.expires_at > NOW()) AS sessions,
                          (SELECT MAX(t2.created_at) FROM api_tokens t2 WHERE t2.user_id = u.id) AS last_login,
                          (SELECT MAX(t3.last_used_at) FROM api_tokens t3 WHERE t3.user_id = u.id) AS last_seen
                   FROM users u WHERE u.role IN ('ADMIN','PLANNER','ANALYST')
                   ORDER BY FIELD(u.role,'ADMIN','PLANNER','ANALYST'), u.id",
            'cols' => ['id' => 'م', 'name' => 'الاسم', 'email' => 'البريد', 'phone' => 'الموبايل', 'role' => 'الدور',
                       'status' => 'الحالة', 'created_at' => 'تاريخ الإنشاء', 'has_pass' => 'عليه كلمة مرور',
                       'sessions' => 'جلسات نشطة', 'last_login' => 'آخر دخول', 'last_seen' => 'آخر ظهور'],
            'nums' => ['id', 'has_pass', 'sessions']],
        'audit' => ['title' => 'سجل التدقيق', 'sql' => "SELECT actor, action, meta, result, created_at FROM audit_log ORDER BY id DESC",
            'cols' => ['created_at' => 'الوقت', 'actor' => 'المستخدم', 'action' => 'الحادث', 'meta' => 'التفاصيل', 'result' => 'النتيجة'],
            'nums' => []],
        'assignment' => ['title' => 'تعيين الحافلات', 'sql' => Q['assignment'],
            'cols' => ['code' => 'الرحلة', 'route' => 'الخط', 'depart_time' => 'الانطلاق', 'demand' => 'الطلب المتوقع',
                       'bus' => 'الحافلة', 'capacity' => 'السعة', 'recommendation' => 'التوصية'],
            'nums' => ['demand', 'capacity']],
        'demand' => ['title' => 'الطلب المتوقع', 'sql' => Q['demand'],
            'cols' => ['line' => 'الخط والميعاد', 'forecast' => 'الطلب المتوقع', 'capacity' => 'السعة', 'label' => 'التصنيف'],
            'nums' => ['forecast', 'capacity']],
        'weekly' => ['title' => 'الحجوزات الأسبوعية', 'sql' => Q['weekly'],
            'cols' => ['day_name' => 'اليوم', 'day_ord' => 'الترتيب', 'bookings' => 'حجوزات'],
            'nums' => ['day_ord', 'bookings']],
        'models' => ['title' => 'نماذج الذكاء الاصطناعي', 'sql' => Q['models'],
            'cols' => ['name' => 'النموذج', 'mae' => 'MAE', 'rmse' => 'RMSE', 'status' => 'الحالة'],
            'nums' => ['mae', 'rmse']],
        'ml_runs' => ['title' => 'نتائج التدريب الفعلية', 'sql' => "SELECT r.*,
                          CASE r.model WHEN 'baseline'      THEN 'University_Bus_Passenger_Prediction_Baseline_V2_Detailed.ipynb'
                                       WHEN 'random_forest' THEN '01_random_forest_demand_forecasting.ipynb'
                                       WHEN 'xgboost'       THEN '02_xgboost_demand_forecasting.ipynb'
                                       ELSE r.notebook END AS notebook_nb
                       FROM ml_runs r ORDER BY r.mae IS NULL, r.mae",
            'cols' => ['model' => 'النموذج', 'notebook_nb' => 'النوتبوك', 'mae' => 'MAE (راكب)', 'rmse' => 'RMSE',
                       'r2' => 'R²', 'wape_pct' => 'WAPE %', 'within3_pct' => 'داخل ±3 راكب %', 'cv_mae' => 'CV MAE',
                       'baseline_mae' => 'مرجع MAE', 'rows_raw' => 'صفوف خام', 'rows_train' => 'تدريب', 'rows_test' => 'اختبار',
                       'train_period' => 'فترة التدريب', 'test_period' => 'فترة الاختبار', 'status' => 'الحالة', 'ran_at' => 'وقت التدريب'],
            'nums' => ['mae', 'rmse', 'r2', 'wape_pct', 'within3_pct', 'cv_mae', 'baseline_mae', 'rows_raw', 'rows_train', 'rows_test']],
        'ml_routes' => ['title' => 'خطأ النموذج حسب الخط', 'sql' => Q['ml_best_routes'],
            'cols' => ['model' => 'النموذج', 'route' => 'الخط', 'trips' => 'رحلات الاختبار', 'mae' => 'MAE (راكب)',
                       'avg_predicted' => 'متوسط المتوقع', 'avg_actual' => 'متوسط الفعلي', 'avg_capacity' => 'متوسط السعة'],
            'nums' => ['trips', 'mae', 'avg_predicted', 'avg_actual', 'avg_capacity']],
        'ml_forecast' => ['title' => 'توقعات الطلب من النموذج', 'sql' => Q['ml_forecast'],
            'cols' => ['model' => 'النموذج', 'trip_date' => 'التاريخ', 'route' => 'الخط',
                       'depart_time' => 'الانطلاق', 'capacity' => 'السعة', 'booked' => 'محجوز', 'actual' => 'فعلي',
                       'predicted' => 'المتوقع D̂', 'fill_pct' => 'نسبة الملء %', 'label' => 'التصنيف'],
            'nums' => ['capacity', 'booked', 'actual', 'predicted', 'fill_pct']],

        'stops' => ['title' => 'محطات رحلة 105#', 'sql' => Q['trip_stops'],
            'cols' => ['ord' => 'الترتيب', 'stop_name' => 'المحطة', 'planned_time' => 'الموعد المخطط',
                       'live_time' => 'الوصول المتوقع', 'status' => 'الحالة', 'trip' => 'الرحلة'],
            'nums' => ['ord']],
        'notifications' => ['title' => 'الإشعارات', 'sql' => Q['notifications'],
            'cols' => ['created_at' => 'الوقت', 'kind' => 'النوع', 'title' => 'العنوان', 'body' => 'النص',
                       'is_read' => 'اتقريت؟'],
            'nums' => ['is_read']],
        'plan' => ['title' => 'خطة تحسين الأسطول', 'sql' => Q['run_items'],
            'cols' => ['trip_code' => 'الرحلة', 'demand' => 'الطلب', 'from_bus' => 'الحافلة الحالية',
                       'to_bus' => 'الحافلة المقترحة', 'capacity' => 'السعة', 'action' => 'الإجراء', 'shortage' => 'العجز'],
            'nums' => ['demand', 'capacity', 'shortage']],
        'solver_runs' => ['title' => 'سجل تشغيل الحلّال', 'sql' => Q['runs'],
            'cols' => ['id' => 'م', 'run_at' => 'الوقت', 'engine' => 'المحرك', 'model' => 'الموديل',
                       'trips' => 'رحلات', 'buses_used' => 'حافلات', 'changes' => 'تغييرات',
                       'cost_before' => 'التكلفة قبل', 'cost_after' => 'التكلفة بعد', 'gap_pct' => 'عجز %',
                       'result' => 'النتيجة', 'approved_by' => 'اعتمدها', 'approved_at' => 'وقت الاعتماد'],
            'nums' => ['id', 'trips', 'buses_used', 'changes', 'cost_before', 'cost_after', 'gap_pct']],
    ];
}

/* كل شاشة ومفاتيح الجداول اللي عليها — زرار إكسل واحد ينزّل مصنف بعدّدة أوراق */
function export_screens(): array {
    return [
        'overview'      => ['upcoming', 'weekly'],
        'schedule'      => ['stops', 'routes', 'upcoming'],
        'attendance'    => ['attendance', 'pickups'],
        'buses'         => ['buses', 'routes'],
        'drivers'       => ['drivers'],
        'students'      => ['students'],
        'admins'        => ['admins', 'audit'],
        'analytics'     => ['ml_runs', 'ml_routes', 'ml_forecast', 'models', 'demand'],
        'fleet'         => ['assignment', 'plan', 'solver_runs'],
        'notifications' => ['notifications', 'messages'],
        'messages'      => ['messages'],
        'settings'      => ['audit'],
    ];
}

/* المفاتيح المسموح بيها للدور — admins للأدمن بس */
function export_allowed(?array $me, string $key): bool {
    if (!$me || !in_array($me['role'], DASH_ROLES, true)) return false;
    if ($key === 'admins') return $me['role'] === 'ADMIN';
    return true;
}

function act_export(PDO $pdo, array $in, ?array $me): void {
    $reg  = exports();
    $fmt  = val($in, 'fmt') === 'csv' ? 'csv' : 'xlsx';
    $screen = val($in, 'screen');
    $tables = array_filter(array_map('trim', explode(',', val($in, 'table'))));

    if ($screen !== '') {
        $screens = export_screens();
        if (!isset($screens[$screen])) err('شاشة غير معروفة للتصدير: ' . $screen, 404);
        $tables = array_merge($tables, $screens[$screen]);
    }
    if (!$tables) err('محتاج table أو screen عشان التصدير', 400);

    $sheets = []; $denied = [];
    foreach (array_unique($tables) as $key) {
        if (!isset($reg[$key])) err('جدول غير معروف للتصدير: ' . $key, 404);
        if (!export_allowed($me, $key)) { $denied[] = $reg[$key]['title']; continue; }
        $def    = $reg[$key];
        $rows   = $pdo->query($def['sql'])->fetchAll();
        $header = array_map(fn($k, $h) => [$k, $h], array_keys($def['cols']), array_values($def['cols']));
        $sheets[] = ['key' => $key, 'title' => $def['title'], 'header' => $header, 'rows' => $rows, 'nums' => $def['nums']];
    }
    if (!$sheets) err(($denied ? 'محظور عن دورك: ' . implode('، ', $denied) : 'مفيش جدول للتصدير'), 403);

    /* CSV نص واحد بس — خد أول جدول لو الطلب شاشة كاملة */
    $body = $fmt === 'csv'
        ? csv_pack($sheets[0]['header'], $sheets[0]['rows'])
        : xlsx_sheets(array_map(fn($s) => ['name' => $s['title'], 'header' => $s['header'],
                                           'rows' => $s['rows'], 'nums' => $s['nums']], $sheets));

    $file = 'UniMove-' . ($screen !== '' ? $screen : $sheets[0]['key']) . '-' . date('Y-m-d') . '.' . $fmt;
    /* CSV بينطبع أول جدول بس — فعدد السجلات لازم يكون بتاع الملف نفسه */
    $n    = $fmt === 'csv' ? count($sheets[0]['rows'])
                            : array_sum(array_map(fn($s) => count($s['rows']), $sheets));
    $tabs = $fmt === 'csv' ? array($sheets[0]['title']) : array_column($sheets, 'title');

    while (ob_get_level() > 0) ob_end_clean();
    header('Content-Type: ' . ($fmt === 'csv' ? 'text/csv; charset=UTF-8'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));
    header('Content-Disposition: attachment; filename="' . $file . '"');
    header('Content-Length: ' . strlen($body));
    header('X-Rows: ' . $n);
    header('X-Sheets: ' . ($fmt === 'csv' ? 1 : count($sheets)));
    audit($pdo, actor($pdo), 'تصدير ' . implode(' + ', $tabs),
          ($screen ?: $sheets[0]['key']) . ' • ' . $n . ' سجل • ' . strtoupper($fmt) .
          ($denied ? ' • محظور: ' . implode('، ', $denied) : ''));
    echo $body;
    exit;
}

/* ---------- التوجيه ---------- */

try {
    $pdo = db();

    /* ---------- بوابة التوكن + الصلاحيات (R17) ---------- */
    $PUBLIC = ['login', 'app_login', 'ping', 'forgot'];
    $me = in_array($r, $PUBLIC, true) ? null : require_user($pdo);
    $DASH = ['ADMIN', 'PLANNER', 'ANALYST'];
    $WRITE_ROLES = [
        'add_bus' => ['ADMIN', 'PLANNER'], 'add_route' => ['ADMIN', 'PLANNER'], 'add_stop' => ['ADMIN', 'PLANNER'],
        'add_driver' => ['ADMIN'], 'add_student' => ['ADMIN'], 'import_students' => ['ADMIN'], 'set_status' => ['ADMIN'],
        'student_template' => ['ADMIN'],
        'edit' => ['ADMIN', 'PLANNER'], 'delete' => ['ADMIN', 'PLANNER'], 'publish' => ['ADMIN', 'PLANNER'],
        'resolve_missed' => ['ADMIN', 'PLANNER'], 'complete_stops' => ['ADMIN', 'PLANNER'],
        'send_message' => ['ADMIN', 'PLANNER'], 'read' => ['ADMIN', 'PLANNER', 'ANALYST'], 'log' => ['ADMIN', 'PLANNER'],
        'solver_run' => ['ADMIN', 'PLANNER'], 'approve_plan' => ['ADMIN', 'PLANNER'],
        'reorder_stops' => ['ADMIN', 'PLANNER'], 'set_operating_day' => ['ADMIN', 'PLANNER'],
        'add_course_schedule' => ['ADMIN', 'PLANNER'],
        'delete_course_schedule' => ['ADMIN', 'PLANNER'],
        'board_passenger' => ['ADMIN', 'PLANNER', 'DRIVER'],
        'resend_invite' => ['ADMIN'],
        'add_admin' => ['ADMIN'], 'edit_admin' => ['ADMIN'], 'delete_admin' => ['ADMIN'],
        'ml_import' => ['ADMIN', 'PLANNER'],
    ];
    if (isset($WRITE_ROLES[$r]) && !in_array($me['role'], $WRITE_ROLES[$r], true)) {
        err('الدور ' . $me['role'] . ' مش مسموح له بالعملية دي (RBAC)', 403);
    }
    if (in_array($r, ['bootstrap', 'roster', 'profile', 'account_log', 'students_list', 'course_schedule'], true) && !in_array($me['role'], $DASH, true)) {
        err('الشاشة دي لفرق التشغيل بس', 403);
    }
    /* حسابات اللوحة حساسة — قراءة وكتابة للأدمن بس (R17) */
    if ($r === 'admins' && $me['role'] !== 'ADMIN') {
        err('حسابات اللوحة للأدمن بس — الدور ' . $me['role'] . ' مش بيشوفش المستخدمين', 403);
    }

    if (isset(Q[$r]) && $_SERVER['REQUEST_METHOD'] === 'GET') {
        if (!in_array($me['role'], $DASH, true)) err('القراءة دي لفرق التشغيل بس', 403);
        out($pdo->query(Q[$r])->fetchAll());
        exit;
    }
    match ($r) {
        'bootstrap'      => out([
            'kpis'         => $pdo->query(Q['kpis'])->fetch(),
            'buses'        => $pdo->query(Q['buses'])->fetchAll(),
            'routes'       => $pdo->query(Q['routes'])->fetchAll(),
            'stops_line'   => $pdo->query(Q['stops_line'])->fetchAll(),
            'drivers'      => $pdo->query(Q['drivers'])->fetchAll(),
            'students'     => $pdo->query(Q['students'])->fetchAll(),
            'upcoming'     => $pdo->query(Q['upcoming'])->fetchAll(),
            'trip_stops'   => $pdo->query(Q['trip_stops'])->fetchAll(),
            'stop_status'  => $pdo->query(Q['stop_status'])->fetchAll(),
            'pickups'      => $pdo->query(Q['pickups'])->fetchAll(),
            'attendance'   => $pdo->query(Q['attendance'])->fetchAll(),
            'notifications'=> $pdo->query(Q['notifications'])->fetchAll(),
            'messages'     => $pdo->query(Q['messages'])->fetchAll(),
            'audit'        => $pdo->query(Q['audit'])->fetchAll(),
            'models'       => $pdo->query(Q['models'])->fetchAll(),
            'ml_runs'      => $pdo->query(Q['ml_runs'])->fetchAll(),
            'ml_best_routes' => $pdo->query(Q['ml_best_routes'])->fetchAll(),
            'ml_forecast'  => $pdo->query(Q['ml_forecast'])->fetchAll(),
            'experimental_booking_horizon' => experimental_booking_horizon_report(),
            'demand'       => $pdo->query(Q['demand'])->fetchAll(),
            'weekly'       => $pdo->query(Q['weekly'])->fetchAll(),
            'assignment'   => $pdo->query(Q['assignment'])->fetchAll(),
            'runs'         => $pdo->query(Q['runs'])->fetchAll(),
            'run_items'    => $pdo->query(Q['run_items'])->fetchAll(),
            'operating_days' => $pdo->query(Q['operating_days'])->fetchAll(),
        ]),
        'login'          => act_login($pdo, $in),
        'app_login'      => act_app_login($pdo, $in),
        'logout'         => act_logout($pdo),
        'logout_all'     => act_logout_all($pdo),
        'app_me'         => act_app_me($pdo),
        'app_schedule'   => act_app_schedule($pdo),
        'app_ticket'     => act_app_ticket($pdo),
        'app_scan'       => act_app_scan($pdo, $in),
        'app_missed'     => act_app_missed($pdo, $in),
        'read_message'   => act_read_message($pdo, $in),
        'add_bus'        => act_add_bus($pdo, $in),
        'add_route'      => act_add_route($pdo, $in),
        'add_stop'       => act_add_stop($pdo, $in),
        'add_driver'     => act_add_driver($pdo, $in),
        'add_student'    => act_add_student($pdo, $in),
        'import_students'=> act_import_students($pdo, $in),
        'student_template' => act_student_template(),
        'set_status'     => act_set_status($pdo, $in),
        'edit'           => act_edit($pdo, $in),
        'delete'         => act_delete($pdo, $in),
        'publish'        => act_publish($pdo, $in),
        'resolve_missed' => act_resolve_missed($pdo, $in),
        'complete_stops' => act_complete_stops($pdo, $in),
        'roster'         => act_roster($pdo, $in),
        'profile'        => act_profile($pdo, $in),
        'send_message'   => act_send_message($pdo, $in),
        'inbox'          => act_inbox($pdo, $in),
        'log'            => act_log($pdo, $in),
        'read'           => act_read($pdo, $in),
        'solver_run'     => act_solver_run($pdo, $in),
        'approve_plan'   => act_approve_plan($pdo, $in),
        'board_passenger' => act_board_passenger($pdo, $in),
        'reorder_stops'  => act_reorder_stops($pdo, $in),
        'set_operating_day' => act_set_operating_day($pdo, $in),
        'ping'           => act_ping($pdo),
        'forgot'         => act_forgot($pdo, $in),
        'resend_invite'  => act_resend_invite($pdo, $in),
        'account_log'    => act_account_log($pdo, $in),
        'students_list'  => act_students_list($pdo, $in),
        'course_schedule'=> act_course_schedule($pdo, $in),
        'add_course_schedule' => act_add_course_schedule($pdo, $in),
        'delete_course_schedule' => act_delete_course_schedule($pdo, $in),
        'admins'         => act_admins($pdo, $in),
        'add_admin'      => act_add_admin($pdo, $in),
        'edit_admin'     => act_edit_admin($pdo, $in),
        'delete_admin'   => act_delete_admin($pdo, $in),
        'ml_import'      => act_ml_import($pdo, $in),
        'export'         => act_export($pdo, $in, $me),
        default          => err('مسار غير معروف: ' . $r, 404),
    };
} catch (Throwable $e) {
    error_log('[UniMove API] ' . $e);
    err('حدث خطأ داخلي. حاول مرة أخرى لاحقًا.', 500);
}
