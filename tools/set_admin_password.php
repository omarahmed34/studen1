<?php
if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/../api/config.php';

$email = strtolower(trim($argv[1] ?? ''));
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    fwrite(STDERR, "Usage: php tools/set_admin_password.php admin@example.com\n");
    exit(2);
}

$stmt = db()->prepare("SELECT id FROM users WHERE email = ? AND role = 'ADMIN' LIMIT 1");
$stmt->execute([$email]);
$userId = $stmt->fetchColumn();
if (!$userId) {
    fwrite(STDERR, "No administrator account found for that email.\n");
    exit(1);
}

$password = bin2hex(random_bytes(24));
$hash = password_hash($password, PASSWORD_DEFAULT);
$stmt = db()->prepare('UPDATE users SET password_hash = ? WHERE id = ?');
$stmt->execute([$hash, (int) $userId]);

fwrite(STDOUT, "Generated password for {$email}: {$password}\n");
fwrite(STDOUT, "Store it securely; rerunning this utility will replace it.\n");
