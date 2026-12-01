<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Middleware\AuthenticateToken;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AuthController extends Controller
{
    public function login(Request $request)
    {
        $data = $this->validateBody($request);
        $this->requireFields($data, ['email', 'password']);

        if (!is_string($data['email']) || !is_string($data['password']) || strlen($data['password']) > 128) {
            return response()->json(['error' => 'Invalid email or password.'], 401);
        }

        $email = strtolower(trim($data['email']));
        $deletedPredicate = AuthenticateToken::usersHasDeletedAt() ? ' AND deleted_at IS NULL' : '';

        $user = DB::selectOne(
            "SELECT id, name, role, email, password, position, initials, status
             FROM users WHERE email = ?{$deletedPredicate} LIMIT 1",
            [$email]
        );

        if (!$user || trim((string)$user->password) === '') {
            return response()->json(['error' => 'Invalid email or password.'], 401);
        }

        if ($user->status !== 'active') {
            return response()->json(['error' => 'account_inactive'], 403);
        }

        if (!password_verify($data['password'], $user->password)) {
            return response()->json(['error' => 'Invalid email or password.'], 401);
        }

        DB::update('UPDATE users SET last_login = NOW() WHERE id = ?', [$user->id]);

        $userArr = (array) $user;
        unset($userArr['password']);
        $userArr = AuthenticateToken::attachUserRoles($request, $userArr);

        if ($userArr instanceof \Illuminate\Http\JsonResponse) {
            return $userArr;
        }

        // Persist actor for activity-log middleware
        $request->attributes->set('auth_user', $userArr);

        $token = $this->createToken((string)$user->id);

        return response()->json(['user' => $userArr, 'token' => $token]);
    }

    public function logout(Request $request)
    {
        $tokenHash = $request->attributes->get('auth_token_hash');
        if (!$tokenHash) {
            $bearer = $this->bearerToken($request);
            if ($bearer !== null) {
                $tokenHash = AuthenticateToken::hashToken($bearer);
            }
        }

        if ($tokenHash !== null && $tokenHash !== '') {
            DB::delete('DELETE FROM auth_tokens WHERE token = ?', [$tokenHash]);
        }

        return response()->json(['message' => 'Logged out.']);
    }

    public function me(Request $request)
    {
        $user = $request->attributes->get('auth_user');
        if (!$user) {
            return response()->json(['error' => 'Not authenticated.'], 401);
        }
        return response()->json(['user' => $user]);
    }

    /* ── Helpers ─────────────────────────────────────────────────────────── */

    private function createToken(string $userId): string
    {
        $rawToken = bin2hex(random_bytes(32)); // 256-bit cryptographically secure random token
        $tokenHash = AuthenticateToken::hashToken($rawToken);
        $lifetimeSeconds = max(300, min((int) config('session.lifetime', 1440) * 60, 86400));
        $expiry = date('Y-m-d H:i:s', time() + $lifetimeSeconds);

        // Prune expired tokens globally
        DB::delete('DELETE FROM auth_tokens WHERE expires_at <= NOW()');

        // Keep at most 5 active sessions per user
        DB::delete(
            'DELETE FROM auth_tokens WHERE user_id = ? AND id NOT IN (
                 SELECT id FROM (
                     SELECT id FROM auth_tokens WHERE user_id = ? ORDER BY created_at DESC LIMIT 4
                 ) AS keep
             )',
            [$userId, $userId]
        );

        DB::insert(
            'INSERT INTO auth_tokens (user_id, token, created_at, expires_at)
             VALUES (?, ?, NOW(), ?)',
            [$userId, $tokenHash, $expiry]
        );

        return $rawToken;
    }

    private function bearerToken(Request $request): ?string
    {
        $header = $request->header('Authorization', '');
        if (preg_match('/^Bearer\s+([A-Za-z0-9._\-]{16,256})$/i', trim($header), $m)) {
            return $m[1];
        }
        return null;
    }

    private function validateBody(Request $request): array
    {
        $raw = $request->getContent();
        $parsed = json_decode($raw, true);
        return is_array($parsed) ? $parsed : [];
    }

    private function requireFields(array $data, array $fields)
    {
        foreach ($fields as $f) {
            if (!isset($data[$f]) || $data[$f] === '') {
                abort(response()->json(['error' => "Field '$f' is required."], 422, [], JSON_UNESCAPED_UNICODE));
            }
        }
    }
}
