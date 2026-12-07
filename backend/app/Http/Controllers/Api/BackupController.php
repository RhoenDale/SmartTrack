<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Middleware\AuthenticateToken;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\StreamedResponse;

class BackupController extends Controller
{
    use ApiHelpers;

    private const MAX_RESTORE_BYTES = 26214400; // 25 MB

    /** Known SmartTrack tables permitted inside backup SQL dumps */
    private const ALLOWED_TABLES = [
        'activity_logs',
        'auth_tokens',
        'categories',
        'notifications',
        'product_batches',
        'product_category_map',
        'product_returns',
        'products',
        'purchase_order_items',
        'purchase_order_receipts',
        'purchase_orders',
        'return_dispositions',
        'roles',
        'schema_migrations',
        'tax_settings',
        'transaction_batches',
        'transactions',
        'user_roles',
        'users',
    ];

    /* ── GET /backup/status ──────────────────────────────────────────────── */
    public function status(Request $request)
    {
        $this->requireRole($request, ['admin/owner']);
        $status = $this->getDatabaseStatus();
        try {
            $migRow = DB::selectOne('SELECT COUNT(*) AS c FROM schema_migrations');
            $status['migrationCount'] = (int)($migRow->c ?? 0);
        } catch (\Throwable $e) {
            $status['migrationCount'] = 0;
        }
        return $this->json($status);
    }

    /* ── GET /backup/export ──────────────────────────────────────────────── */
    public function export(Request $request)
    {
        $this->requireRole($request, ['admin/owner']);
        $dump = $this->generateDatabaseDump();
        $dbName = preg_replace('/[^A-Za-z0-9_\-]/', '_', (string)config('database.connections.mysql.database', 'smarttrack'));
        $filename = sprintf('smarttrack_backup_%s_%s.sql', $dbName, date('Y-m-d_His'));

        return new StreamedResponse(function () use ($dump) {
            echo $dump;
        }, 200, [
            'Content-Description' => 'File Transfer',
            'Content-Type' => 'application/sql; charset=utf-8',
            'Content-Disposition' => 'attachment; filename="' . $filename . '"',
            'Content-Transfer-Encoding' => 'binary',
            'Expires' => '0',
            'Cache-Control' => 'no-store, no-cache, must-revalidate, private',
            'Pragma' => 'no-cache',
            'Content-Length' => strlen($dump),
        ]);
    }

    /* ── POST /backup/create ─────────────────────────────────────────────── */
    public function create(Request $request)
    {
        $this->requireRole($request, ['admin/owner']);
        $path = $this->saveDatabaseBackup('manual');
        return $this->json([
            'success' => true,
            'message' => 'Database backup created successfully.',
            'filename' => basename($path),
            'size' => round(filesize($path) / 1024, 1) . ' KB',
            'createdAt' => date('Y-m-d H:i:s'),
        ]);
    }

    /* ── POST /backup/migrate ────────────────────────────────────────────── */
    public function migrate(Request $request)
    {
        $this->requireRole($request, ['admin/owner']);
        return $this->json([
            'success' => true,
            'result' => ['applied' => [], 'pending' => []],
            'message' => 'Database schema is already up to date.',
        ]);
    }

    /* ── POST /backup/restore ────────────────────────────────────────────── */
    public function restore(Request $request)
    {
        $this->requireRole($request, ['admin/owner']);
        if (!$request->hasFile('backup_file')) {
            return $this->json(['error' => 'No backup file uploaded.'], 400);
        }
        $file = $request->file('backup_file');
        $originalName = basename((string)$file->getClientOriginalName());
        if (!preg_match('/\.sql$/i', $originalName)) {
            return $this->json(['error' => 'Invalid file format. Please upload a valid .sql backup file.'], 422);
        }
        if ($file->getSize() > self::MAX_RESTORE_BYTES) {
            return $this->json(['error' => 'Backup file exceeds the 25 MB limit.'], 422);
        }
        $sqlContent = file_get_contents($file->getRealPath());
        if (!$sqlContent || strlen(trim($sqlContent)) < 50) {
            return $this->json(['error' => 'The uploaded backup file is empty or corrupted.'], 422);
        }

        try {
            $statements = $this->parseAndValidateSqlDump($sqlContent);
        } catch (\InvalidArgumentException $e) {
            return $this->json(['error' => $e->getMessage()], 422);
        }

        try {
            // Preserve a pre-restore safety snapshot before modifying any table
            $this->saveDatabaseBackup('pre_restore_safety');
            $this->executeValidatedStatements($statements);

            // Force re-authentication of all other sessions after a database restore
            $currentTokenHash = $request->attributes->get('auth_token_hash');
            if ($currentTokenHash) {
                DB::delete('DELETE FROM auth_tokens WHERE token <> ?', [$currentTokenHash]);
            } else {
                DB::delete('DELETE FROM auth_tokens');
            }

            return $this->json([
                'success' => true,
                'message' => 'Database restored successfully! All tables and records have been reloaded.',
                'restoredFrom' => $originalName,
                'timestamp' => date('Y-m-d H:i:s'),
            ]);
        } catch (\Throwable $e) {
            error_log('SmartTrack database restore failed: ' . $e->getMessage());
            return $this->json([
                'error' => 'Database restore failed. A pre-restore safety snapshot was preserved on the server.',
            ], 500);
        }
    }

    /* ── Helpers ─────────────────────────────────────────────────────────── */

    private function getDatabaseStatus(): array
    {
        $dbName = config('database.connections.mysql.database');
        $tableCount = (int)(DB::selectOne("SELECT COUNT(*) AS c FROM information_schema.tables WHERE table_schema = ?", [$dbName])->c ?? 0);
        $productCount = (int)(DB::selectOne("SELECT COUNT(*) AS c FROM products")->c ?? 0);
        $txCount = (int)(DB::selectOne("SELECT COUNT(*) AS c FROM transactions")->c ?? 0);

        $backupDir = storage_path('app/backups');
        $backupCount = 0;
        $lastBackup = null;
        if (is_dir($backupDir)) {
            $files = glob($backupDir . '/*.sql') ?: [];
            $backupCount = count($files);
            if (!empty($files)) {
                $mtimes = array_map(fn($f) => filemtime($f), $files);
                $latestFile = max($mtimes);
                $latestPath = $files[array_search($latestFile, $mtimes, true)];
                $lastBackup = [
                    'file' => basename($latestPath),
                    'date' => date('Y-m-d H:i:s', $latestFile),
                    'size' => round(filesize($latestPath) / 1024, 1) . ' KB',
                ];
            }
        }

        return [
            'database' => $dbName,
            'tableCount' => $tableCount,
            'productCount' => $productCount,
            'transactionCount' => $txCount,
            'backupCount' => $backupCount,
            'lastBackup' => $lastBackup,
            'offlineMode' => true,
            'systemVersion' => 'Laravel ' . app()->version(),
        ];
    }

    private function generateDatabaseDump(): string
    {
        $pdo = DB::getPdo();
        $dbName = config('database.connections.mysql.database');
        $tables = $pdo->query("SHOW TABLES")->fetchAll(\PDO::FETCH_COLUMN);
        $out = "-- SmartTrack database backup\n-- Generated: " . date('Y-m-d H:i:s') . "\n-- Database: {$dbName}\n\nSET FOREIGN_KEY_CHECKS=0;\n\n";

        foreach ($tables as $table) {
            if (!preg_match('/^[a-zA-Z0-9_]+$/', (string)$table)) {
                continue;
            }
            $out .= "-- Table: {$table}\nDROP TABLE IF EXISTS `{$table}`;\n";
            $createRow = $pdo->query("SHOW CREATE TABLE `{$table}`")->fetch(\PDO::FETCH_ASSOC);
            $out .= $createRow['Create Table'] . ";\n\n";

            // Never export active authentication tokens into backup dumps
            if ($table === 'auth_tokens') {
                continue;
            }

            $rows = $pdo->query("SELECT * FROM `{$table}`")->fetchAll(\PDO::FETCH_ASSOC);
            if (!empty($rows)) {
                $columns = array_keys($rows[0]);
                $out .= "INSERT INTO `{$table}` (`" . implode('`,`', $columns) . "`) VALUES\n";
                $valueLines = [];
                foreach ($rows as $row) {
                    $vals = [];
                    foreach ($row as $v) {
                        if ($v === null) $vals[] = 'NULL';
                        else $vals[] = $pdo->quote($v);
                    }
                    $valueLines[] = '(' . implode(',', $vals) . ')';
                }
                $out .= implode(",\n", $valueLines) . ";\n\n";
            }
        }
        $out .= "SET FOREIGN_KEY_CHECKS=1;\n";
        return $out;
    }

    private function saveDatabaseBackup(string $prefix = 'smarttrack_backup'): string
    {
        $backupDir = storage_path('app/backups');
        if (!is_dir($backupDir)) {
            mkdir($backupDir, 0750, true);
        }
        $safePrefix = preg_replace('/[^a-zA-Z0-9_\-]/', '_', $prefix);
        $filename = $safePrefix . '_' . date('Y-m-d_His') . '_' . bin2hex(random_bytes(3)) . '.sql';
        $path = $backupDir . DIRECTORY_SEPARATOR . $filename;
        file_put_contents($path, $this->generateDatabaseDump(), LOCK_EX);
        @chmod($path, 0640);
        return $path;
    }

    /**
     * Split and validate every SQL statement against an explicit allowlist of
     * SmartTrack backup commands and table names. Blocks file I/O, privilege
     * escalation, triggers/events/routines, and auth_tokens injection.
     *
     * @return string[]
     */
    private function parseAndValidateSqlDump(string $sql): array
    {
        // Strip leading UTF-8 BOM if present
        $sql = preg_replace('/^\xEF\xBB\xBF/', '', $sql) ?? $sql;

        // Block dangerous MySQL features outside quoted string literals
        $sqlWithoutStrings = preg_replace("/'(?:\\\\.|''|[^'\\\\])*'/s", "''", $sql) ?? $sql;
        $forbiddenPattern = '/\b(INTO\s+OUTFILE|INTO\s+DUMPFILE|LOAD_FILE|LOAD\s+DATA|CREATE\s+USER|ALTER\s+USER|DROP\s+USER|GRANT\s+|REVOKE\s+|DROP\s+DATABASE|CREATE\s+DATABASE|DROP\s+SCHEMA|CREATE\s+SCHEMA|SET\s+GLOBAL|SET\s+PERSIST|CREATE\s+TRIGGER|CREATE\s+EVENT|CREATE\s+PROCEDURE|CREATE\s+FUNCTION|DEFINER\s*=|INSTALL\s+PLUGIN|SHUTDOWN|FLUSH\s+PRIVILEGES)\b/i';
        if (preg_match($forbiddenPattern, $sqlWithoutStrings)) {
            throw new \InvalidArgumentException('Backup file contains disallowed SQL statements and was rejected for security.');
        }

        // Parse SQL into individual statements respecting single-quoted strings and comments
        $statements = $this->splitSqlStatements($sql);
        $validated = [];

        foreach ($statements as $stmt) {
            $trimmed = trim($stmt);
            if ($trimmed === '') {
                continue;
            }

            // Allow standard backup session directives
            if (preg_match('/^SET\s+(FOREIGN_KEY_CHECKS\s*=\s*[01]|SQL_MODE\s*=\s*\'[^\']*\'|time_zone\s*=\s*\'[+\-\d:]+\')$/i', $trimmed)) {
                $validated[] = $trimmed;
                continue;
            }
            if (preg_match('/^(START\s+TRANSACTION|COMMIT|UNLOCK\s+TABLES)$/i', $trimmed)) {
                $validated[] = $trimmed;
                continue;
            }

            // Allow DROP TABLE IF EXISTS `table` / CREATE TABLE `table` / INSERT [IGNORE] INTO `table` / LOCK TABLES `table`
            if (preg_match('/^(DROP\s+TABLE\s+IF\s+EXISTS|CREATE\s+TABLE(?:\s+IF\s+NOT\s+EXISTS)?|INSERT(?:\s+IGNORE)?\s+INTO|LOCK\s+TABLES)\s+`?([a-zA-Z0-9_]+)`?/i', $trimmed, $m)) {
                $command = strtoupper(preg_replace('/\s+/', ' ', $m[1]));
                $table = strtolower($m[2]);
                if (!in_array($table, self::ALLOWED_TABLES, true)) {
                    throw new \InvalidArgumentException("Backup file references unrecognized table '{$table}'.");
                }
                if (str_starts_with($command, 'INSERT') && $table === 'auth_tokens') {
                    // Silently skip legacy auth_tokens inserts rather than restoring stale/forged sessions
                    continue;
                }
                $validated[] = $trimmed;
                continue;
            }

            throw new \InvalidArgumentException('Backup file contains unsupported SQL syntax and cannot be restored.');
        }

        if (empty($validated)) {
            throw new \InvalidArgumentException('No valid SmartTrack SQL statements were found in the backup file.');
        }

        return $validated;
    }

    /** @return string[] */
    private function splitSqlStatements(string $sql): array
    {
        $statements = [];
        $current = '';
        $inSingle = false;
        $inDouble = false;
        $inBacktick = false;
        $len = strlen($sql);

        for ($i = 0; $i < $len; $i++) {
            $ch = $sql[$i];
            $next = $i + 1 < $len ? $sql[$i + 1] : '';

            if (!$inSingle && !$inDouble && !$inBacktick) {
                // Skip -- single-line comments
                if ($ch === '-' && $next === '-') {
                    $nl = strpos($sql, "\n", $i);
                    if ($nl === false) break;
                    $i = $nl;
                    continue;
                }
                // Skip # single-line comments
                if ($ch === '#') {
                    $nl = strpos($sql, "\n", $i);
                    if ($nl === false) break;
                    $i = $nl;
                    continue;
                }
                // Skip /* ... */ block comments
                if ($ch === '/' && $next === '*') {
                    $end = strpos($sql, '*/', $i + 2);
                    if ($end === false) break;
                    $i = $end + 1;
                    continue;
                }
                if ($ch === ';') {
                    $statements[] = $current;
                    $current = '';
                    continue;
                }
            }

            if ($ch === '\\' && ($inSingle || $inDouble) && $i + 1 < $len) {
                $current .= $ch . $next;
                $i++;
                continue;
            }
            if ($ch === "'" && !$inDouble && !$inBacktick) {
                if ($inSingle && $next === "'") {
                    $current .= "''";
                    $i++;
                    continue;
                }
                $inSingle = !$inSingle;
            } elseif ($ch === '"' && !$inSingle && !$inBacktick) {
                $inDouble = !$inDouble;
            } elseif ($ch === '`' && !$inSingle && !$inDouble) {
                $inBacktick = !$inBacktick;
            }

            $current .= $ch;
        }

        if (trim($current) !== '') {
            $statements[] = $current;
        }

        return $statements;
    }

    /** @param string[] $statements */
    private function executeValidatedStatements(array $statements): void
    {
        $pdo = DB::getPdo();
        $pdo->exec('SET FOREIGN_KEY_CHECKS=0');
        try {
            foreach ($statements as $stmt) {
                $pdo->exec($stmt);
            }
        } finally {
            $pdo->exec('SET FOREIGN_KEY_CHECKS=1');
        }
    }
}
