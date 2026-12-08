<?php
/* ============================================================
   UniMove AI — إعدادات قاعدة البيانات والأسرار من بيئة التشغيل
   ============================================================ */

function config_fail(string $reason): void
{
    error_log('[UniMove configuration] ' . $reason);
    if (PHP_SAPI !== 'cli' && !headers_sent()) {
        http_response_code(503);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode(
            ['ok' => false, 'error' => 'إعدادات الخادم غير مكتملة. راجع مسؤول النظام.'],
            JSON_UNESCAPED_UNICODE
        );
    }
    exit(1);
}

$requestHost = strtolower((string) parse_url(
    'http://' . ($_SERVER['HTTP_HOST'] ?? 'localhost'),
    PHP_URL_HOST
));
$localHost = in_array($requestHost, ['localhost', '127.0.0.1', '::1'], true);
$loopbackAddresses = ['127.0.0.1', '::1'];
$localRequest = $localHost
    && in_array((string) ($_SERVER['REMOTE_ADDR'] ?? ''), $loopbackAddresses, true)
    && in_array((string) ($_SERVER['SERVER_ADDR'] ?? ''), $loopbackAddresses, true);
$defaultEnv = PHP_SAPI === 'cli' || $localRequest
    ? 'development'
    : 'production';
$configuredEnv = getenv('APP_ENV');
$appEnv = strtolower(trim($configuredEnv === false || $configuredEnv === '' ? $defaultEnv : $configuredEnv));
if (!in_array($appEnv, ['development', 'production'], true)) {
    config_fail('APP_ENV must be development or production.');
}

$dbDefaults = [
    'DB_HOST' => '127.0.0.1',
    'DB_NAME' => 'unimove',
    'DB_USER' => 'root',
    'DB_PASS' => '',
];
$dbConfig = [];
foreach ($dbDefaults as $name => $default) {
    $value = getenv($name);
    $dbConfig[$name] = $value === false ? $default : $value;
}

$secretEnv = getenv('APP_SECRET');
if ($appEnv === 'production') {
    foreach (['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASS'] as $name) {
        if (trim($dbConfig[$name]) === '') {
            config_fail($name . ' must be configured in production.');
        }
    }
    if (strtolower($dbConfig['DB_USER']) === 'root') {
        config_fail('A dedicated non-root database account is required in production.');
    }
    if ($secretEnv === false || strlen($secretEnv) < 64) {
        config_fail('APP_SECRET must contain at least 64 characters in production.');
    }
}

$appSecret = $secretEnv === false || $secretEnv === ''
    ? 'unimove-graduation-2026-change-me'
    : $secretEnv;
if (strlen($appSecret) < 32) {
    config_fail('APP_SECRET must contain at least 32 characters.');
}

$ttlEnv = getenv('TOKEN_TTL_DAYS');
$tokenTtlDays = $ttlEnv === false || $ttlEnv === ''
    ? ($appEnv === 'production' ? 7 : 30)
    : filter_var($ttlEnv, FILTER_VALIDATE_INT);
if ($tokenTtlDays === false || $tokenTtlDays < 1 || $tokenTtlDays > 30) {
    config_fail('TOKEN_TTL_DAYS must be an integer between 1 and 30.');
}

define('APP_ENV', $appEnv);
define('DB_HOST', $dbConfig['DB_HOST']);
define('DB_NAME', $dbConfig['DB_NAME']);
define('DB_USER', $dbConfig['DB_USER']);
define('DB_PASS', $dbConfig['DB_PASS']);
define('APP_SECRET', $appSecret);
define('TOKEN_TTL_DAYS', $tokenTtlDays);

function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $pdo = new PDO(
            'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4',
            DB_USER,
            DB_PASS,
            [
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES   => false,
            ]
        );
    }
    return $pdo;
}

/** تسجيل حدث في سجل التدقيق — كل عملية كتابة بتنادي عليه */
function audit(PDO $pdo, string $actor, string $action, ?string $meta = null, string $result = 'SUCCESS'): void
{
    $pdo->prepare('INSERT INTO audit_log (actor, action, meta, result) VALUES (?,?,?,?)')
        ->execute([$actor, $action, $meta, $result]);
}
