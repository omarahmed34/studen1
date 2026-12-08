<?php
/* فحص محلي لموديل التصدير — بيشيل الدوال من api/index.php ويشغّلها من غير HTTP.
   بيكتب الملفات المؤقتة في تمب ويندوز (مش جوه الويب روت — بيانات الطلبة ما تتخزنش هنا).
   Usage: php tools/export_check.php            → يفحص كل الجداول والشاشات
          php tools/export_check.php skip cleanup → يشيل ملفات الفحص */
$root = dirname(__DIR__);
$outDir = sys_get_temp_dir() . '/unimove-export-check';
if (($argv[2] ?? '') === 'cleanup') {
  if (is_dir($outDir)) { foreach (glob($outDir . '/*') as $f) @unlink($f); @rmdir($outDir); }
  echo "cleaned: $outDir\n"; exit;
}
@mkdir($outDir, 0777, true);

$src = file_get_contents($root . '/api/index.php');

/* 1) الثوابت اللي سجل التصدير بيشير لها */
preg_match('/const Q = \[.*?\n\];/s', $src, $mQ) or die("Q not found\n");
$a = strpos($src, 'const DAY_TRIPS');
$b = strpos($src, 'const STU_ORDER');
if ($a === false || $b === false) die("constants not found\n");
$b = strpos($src, "\n", $b);
$consts = substr($src, $a, $b - $a) . "\n";

/* 2) كتلة التصدير كاملة */
$start = strpos($src, '/* ---------- تصدير ملفات حقيقية');
$end   = strpos($src, '/* ---------- التوجيه ---------- */');
if ($start === false || $end === false || $end <= $start) die("export block not found\n");
$block = substr($src, $start, $end - $start);
$block = preg_replace('/function act_export\(.*?\n\}\n/s', '', $block);  // دي بتتطلب HTTP

eval($consts . "\n" . $mQ[0] . "\n" . $block);

require $root . '/api/config.php';
$pdo = db();

/* 3) نفس مسار act_export بالظبط: استعلام → هيدر → بايتات */
$reg = exports();
$fail = 0;
foreach ($reg as $key => $def) {
  $header = array_map(fn($k, $h) => [$k, $h], array_keys($def['cols']), array_values($def['cols']));
  try {
    $rows = $pdo->query($def['sql'])->fetchAll();
  } catch (Throwable $e) {
    printf("%-12s SQL FAIL: %s\n", $key, $e->getMessage()); $fail++; continue;
  }
  /* أعمدة مش موجودة في النتيجة = خلايا فاضلة صامتة */
  $missing = [];
  if ($rows) {
    $have = array_keys($rows[0]);
    foreach ($header as $h) if (!in_array($h[0], $have, true)) $missing[] = $h[0];
  }
  $xlsx = xlsx_pack($def['title'], $header, $rows, $def['nums']);
  $csv  = csv_pack($header, $rows);
  file_put_contents("$outDir/$key.xlsx", $xlsx);
  file_put_contents("$outDir/$key.csv",  $csv);
  printf("%-12s rows=%-6d xlsx=%-8d csv=%-7d missing=%s\n",
         $key, count($rows), strlen($xlsx), strlen($csv),
         $missing ? implode(',', $missing) : '—');
  if ($missing) $fail++;
  if (substr($xlsx, 0, 2) !== 'PK') { printf("  XLSX MAGIC BAD\n"); $fail++; }
}

/* 4) سجل الشاشات: كل مفتاح موجود + مصنف متعدد الأوراق */
$screens = export_screens();
foreach ($screens as $scr => $keys) {
  $sh = [];
  foreach ($keys as $k) {
    if (!isset($reg[$k])) { printf("SCREEN %s: مفتاح مجهول %s\n", $scr, $k); $fail++; continue; }
    $def    = $reg[$k];
    $header = array_map(fn($a, $h) => [$a, $h], array_keys($def['cols']), array_values($def['cols']));
    $sh[]   = ['name' => $def['title'], 'header' => $header,
               'rows' => $pdo->query($def['sql'])->fetchAll(), 'nums' => $def['nums']];
  }
  if (!count($sh)) continue;
  $bytes = xlsx_sheets($sh);
  file_put_contents("$outDir/screen-$scr.xlsx", $bytes);
  printf("screen %-12s sheets=%d %s\n", $scr, count($sh),
         implode(' | ', array_map(fn($s) => $s['name'] . '(' . count($s['rows']) . ')', $sh)));
  if (substr($bytes, 0, 2) !== 'PK') { printf("  MULTI XLSX MAGIC BAD\n"); $fail++; }
}
echo $fail ? "FAIL: $fail\n" : "ALL OK\n";
