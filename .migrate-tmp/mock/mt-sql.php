<?php
/**
 * Scratch SQL runner for the migration rehearsal (no host mysql client is installed).
 *   php mt-sql.php <database> <sql>            # statement, rows as TSV
 *   php mt-sql.php <database> -f <file.sql>    # statements from a file
 * Credentials come from the repository .env files; the root set is used because the
 * rehearsal creates and drops its own throwaway schema.
 */
declare(strict_types=1);

$root = dirname(__DIR__, 2);
$env = static function (string $p): array {
    $o = [];
    if (!is_file($p)) { return $o; }
    foreach (file($p, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $l) {
        $l = trim($l);
        if ($l === '' || $l[0] === '#' || !str_contains($l, '=')) { continue; }
        [$k, $v] = explode('=', $l, 2);
        $o[trim($k)] = trim(trim($v), "\"'");
    }
    return $o;
};
$E = array_merge($env("$root/.env"), $env("$root/server/.env"));

$db = $argv[1] ?? '';
$mode = $argv[2] ?? '';
$sql = '';
if ($mode === '-f') {
    $sql = (string) file_get_contents($argv[3] ?? '');
} else {
    $sql = $mode;
}
if ($db === '' || $sql === '') {
    fwrite(STDERR, "usage: mt-sql.php <database> <sql>|-f <file>\n");
    exit(2);
}

$pdo = new PDO('mysql:host=' . ($E['DB_HOST'] ?? '127.0.0.1') . ':3306;dbname=' . $db, 'root', $E['MYSQL_ROOT_PASSWORD'] ?? '', [
    PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
]);
foreach (array_filter(array_map('trim', preg_split('/;\s*\n/', $sql))) as $stmt) {
    if ($stmt === '') { continue; }
    if (stripos(ltrim($stmt), 'select') === 0 || stripos(ltrim($stmt), 'show') === 0) {
        $q = $pdo->query($stmt);
        if ($q !== false) {
            while (($row = $q->fetch(PDO::FETCH_NUM)) !== false) {
                echo implode("\t", array_map(static fn($v) => (string) $v, $row)), "\n";
            }
        }
        continue;
    }
    $pdo->exec($stmt);
}
