<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AuthenticateToken
{
    private static ?bool $usersHasDeletedAt = null;

    public static function hashToken(string $rawToken): string
    {
        return hash('sha256', $rawToken);
    }

    public static function usersHasDeletedAt(): bool
    {
        if (self::$usersHasDeletedAt === null) {
            try {
                self::$usersHasDeletedAt = !empty(DB::select("SHOW COLUMNS FROM users LIKE 'deleted_at'"));
            } catch (\Throwable $e) {
                self::$usersHasDeletedAt = false;
            }
        }
        return self::$usersHasDeletedAt;
    }

    public static function revokeAllUserTokens(string $userId, ?string $exceptTokenHash = null): void
    {
        try {
            if ($exceptTokenHash !== null && $exceptTokenHash !== '') {
                DB::delete('DELETE FROM auth_tokens WHERE user_id = ? AND token <> ?', [$userId, $exceptTokenHash]);
            } else {
                DB::delete('DELETE FROM auth_tokens WHERE user_id = ?', [$userId]);
            }
        } catch (\Throwable $e) {
            error_log('SmartTrack token revocation failed: ' . $e->getMessage());
        }
    }

    public function handle(Request $request, Closure $next): mixed
    {
        // Only accept Bearer tokens via Authorization header (never via URL query string)
        $token = null;
        $authHeader = $request->header('Authorization', '');
        if (preg_match('/^Bearer\s+([A-Za-z0-9._\-]{16,256})$/i', trim($authHeader), $m)) {
            $token = $m[1];
        }

        if ($token === null) {
            return response()->json(['error' => 'Unauthenticated. Please log in.'], 401);
        }

        $tokenHash = self::hashToken($token);
        $hasDeletedAt = self::usersHasDeletedAt();
        $deletedSelect = $hasDeletedAt ? ', u.deleted_at' : '';

        try {
            $row = DB::selectOne(
                "SELECT u.id, u.name, u.role, u.email, u.position, u.initials, u.status, u.password{$deletedSelect}
                 FROM auth_tokens t
                 JOIN users u ON u.id = t.user_id
                 WHERE t.token = ? AND t.expires_at > NOW()
                 LIMIT 1",
                [$tokenHash]
            );
        } catch (\Throwable $e) {
            error_log('SmartTrack authentication DB error: ' . $e->getMessage());
            return response()->json(['error' => 'Database error during authentication.'], 500);
        }

        if (!$row) {
            return response()->json(['error' => 'Unauthenticated. Please log in.'], 401);
        }

        // Immediately reject & purge tokens belonging to deactivated, soft-deleted, or password-reset accounts
        $isSoftDeleted = $hasDeletedAt && !empty($row->deleted_at);
        $hasEmptyPassword = trim((string)($row->password ?? '')) === '';
        if ($row->status !== 'active' || $isSoftDeleted || $hasEmptyPassword) {
            try {
                DB::delete('DELETE FROM auth_tokens WHERE token = ?', [$tokenHash]);
            } catch (\Throwable $e) {
                // ignore cleanup failure
            }
            return response()->json(['error' => 'Unauthenticated. Please log in.'], 401);
        }

        $user = (array) $row;
        unset($user['password'], $user['deleted_at']);

        // Attach roles
        $user = $this->attachUserRoles($request, $user);
        if ($user instanceof \Illuminate\Http\JsonResponse) {
            return $user;
        }

        $request->attributes->set('auth_user', $user);
        $request->attributes->set('auth_token', $token);
        $request->attributes->set('auth_token_hash', $tokenHash);

        return $next($request);
    }

    public static function attachUserRoles(Request $request, array $user): array|\Illuminate\Http\JsonResponse
    {
        $roles = self::getUserRoleIds((string)$user['id'], $user['role'] ?? null);
        if (!$roles && !empty($user['role'])) {
            $roles = [$user['role']];
        }
        $user['roles'] = $roles;

        $activeRole = trim($request->header('X-Active-Role', ''));
        if ($activeRole !== '') {
            if (!in_array($activeRole, $roles, true)) {
                return response()->json([
                    'error' => 'The selected role is not assigned to this account. Please sign in again and choose an assigned role.'
                ], 403);
            }
            $user['active_role'] = $activeRole;
            $user['role'] = $activeRole;
        } else {
            $user['active_role'] = $user['role'] ?? null;
        }

        return $user;
    }

    public static function getUserRoleIds(string $userId, ?string $fallbackRole = null): array
    {
        try {
            $tableExists = DB::selectOne("SHOW TABLES LIKE 'user_roles'");
            if ($tableExists) {
                $rows = DB::select(
                    'SELECT role_id FROM user_roles WHERE user_id = ? ORDER BY (role_id = ?) DESC, role_id ASC',
                    [$userId, $fallbackRole ?? '']
                );
                $roles = array_column(array_map(fn($r) => (array)$r, $rows), 'role_id');
                if ($roles) return $roles;
            }
        } catch (\Throwable $e) {
            // ignore
        }

        return $fallbackRole !== null && $fallbackRole !== '' ? [$fallbackRole] : [];
    }

    public static function userHasRole(array $user, array|string $roles): bool
    {
        $activeRole = $user['active_role'] ?? $user['role'] ?? null;
        $roles = is_array($roles) ? $roles : [$roles];
        return $activeRole !== null && in_array($activeRole, $roles, true);
    }
}
