<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Middleware\AuthenticateToken;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class RoleController extends Controller
{
    use ApiHelpers;

    private const ALLOWED_PERMISSIONS = [
        'dashboard',
        'inventory',
        'stock-alerts',
        'transactions',
        'analytics',
        'reports',
        'returns',
        'financial',
        'purchases',
        'users',
    ];

    private function sanitizePermissions(mixed $raw): array
    {
        if (!is_array($raw)) {
            return [];
        }
        $clean = [];
        foreach ($raw as $p) {
            if (is_string($p) && in_array($p, self::ALLOWED_PERMISSIONS, true)) {
                $clean[] = $p;
            }
        }
        return array_values(array_unique($clean));
    }

    private function userRoleJoin(): string
    {
        return $this->userRolesEnabled()
            ? 'LEFT JOIN user_roles ur ON ur.role_id = r.id'
            : 'LEFT JOIN users u ON u.role = r.id';
    }

    private function userCountExpression(): string
    {
        return $this->userRolesEnabled() ? 'COUNT(DISTINCT ur.user_id)' : 'COUNT(u.id)';
    }

    private function userRolesEnabled(): bool
    {
        return !empty(DB::select("SHOW TABLES LIKE 'user_roles'"));
    }

    private function formatRole($r): array
    {
        $r = (array)$r;
        $permissions = [];
        if (!empty($r['permissions'])) {
            $decoded = json_decode($r['permissions'], true);
            if (is_array($decoded)) {
                $permissions = $decoded;
            }
        }
        return [
            'id' => $r['id'],
            'name' => $r['name'],
            'description' => $r['description'] ?? '',
            'permissions' => $permissions,
            'isSystem' => (bool)($r['is_system'] ?? 0),
            'userCount' => isset($r['user_count']) ? (int)$r['user_count'] : 0,
            'createdAt' => $r['created_at'] ?? null,
            'updatedAt' => $r['updated_at'] ?? null,
        ];
    }

    /* ── GET /roles/{id} ─────────────────────────────────────────────────── */
    public function show(Request $request, string $id)
    {
        $this->requireRole($request, ['admin/owner', 'admin']);
        $join = $this->userRoleJoin();
        $cnt = $this->userCountExpression();
        $rows = DB::select(
            "SELECT r.*, {$cnt} AS user_count FROM roles r {$join} WHERE r.id = ? GROUP BY r.id",
            [$id]
        );
        if (empty($rows)) return $this->json(['error' => 'Role not found.'], 404);
        return $this->json($this->formatRole($rows[0]));
    }

    /* ── PUT /roles/{id} ──────────────────────────────────────────────────── */
    public function update(Request $request, string $id)
    {
        $authUser = $this->requireRole($request, ['admin/owner', 'admin']);
        $data = $this->body($request);
        $this->requireFields($data, ['name']);
        $existing = DB::selectOne('SELECT * FROM roles WHERE id = ?', [$id]);
        if (!$existing) return $this->json(['error' => 'Role not found.'], 404);

        if (!empty($existing->is_system) && !AuthenticateToken::userHasRole($authUser, 'admin/owner')) {
            return $this->json(['error' => 'Only the Pharmacy Owner can modify system roles.'], 403);
        }

        $name = trim((string)$data['name']);
        if ($name === '' || mb_strlen($name) > 80) {
            return $this->json(['error' => 'Role name must be between 1 and 80 characters.'], 422);
        }
        $description = mb_substr(trim((string)($data['description'] ?? '')), 0, 255);
        $permissions = json_encode($this->sanitizePermissions($data['permissions'] ?? []));

        DB::update('UPDATE roles SET name = ?, description = ?, permissions = ?, updated_at = NOW() WHERE id = ?', [$name, $description, $permissions, $id]);

        $join = $this->userRoleJoin();
        $cnt = $this->userCountExpression();
        $rows = DB::select("SELECT r.*, {$cnt} AS user_count FROM roles r {$join} WHERE r.id = ? GROUP BY r.id", [$id]);
        return $this->json($this->formatRole($rows[0]));
    }

    /* ── DELETE /roles/{id} ───────────────────────────────────────────────── */
    public function destroy(Request $request, string $id)
    {
        $this->requireRole($request, ['admin/owner', 'admin']);
        $existing = DB::selectOne('SELECT * FROM roles WHERE id = ?', [$id]);
        if (!$existing) return $this->json(['error' => 'Role not found.'], 404);
        if (!empty($existing->is_system)) return $this->json(['error' => 'System roles cannot be deleted.'], 400);

        if ($this->userRolesEnabled()) {
            $count = (int)DB::selectOne('SELECT COUNT(*) AS c FROM user_roles WHERE role_id = ?', [$id])->c;
        } else {
            $count = (int)DB::selectOne('SELECT COUNT(*) AS c FROM users WHERE role = ?', [$id])->c;
        }
        if ($count > 0) {
            return $this->json(['error' => "Cannot delete role because it is assigned to {$count} active staff member(s). Please reassign them first."], 400);
        }
        DB::delete('DELETE FROM roles WHERE id = ?', [$id]);
        return $this->json(['message' => 'Role deleted successfully.']);
    }

    /* ── GET /roles ──────────────────────────────────────────────────────── */
    public function index(Request $request)
    {
        $this->requireRole($request, ['admin/owner', 'admin']);
        $join = $this->userRoleJoin();
        $cnt = $this->userCountExpression();
        $rows = DB::select("SELECT r.*, {$cnt} AS user_count FROM roles r {$join} GROUP BY r.id ORDER BY r.is_system DESC, r.name ASC");
        return $this->json(array_map(fn($r) => $this->formatRole($r), $rows));
    }

    /* ── POST /roles ─────────────────────────────────────────────────────── */
    public function store(Request $request)
    {
        $this->requireRole($request, ['admin/owner', 'admin']);
        $data = $this->body($request);
        $this->requireFields($data, ['name']);
        $name = trim((string)$data['name']);
        if ($name === '' || mb_strlen($name) > 80) {
            return $this->json(['error' => 'Role name must be between 1 and 80 characters.'], 422);
        }

        $slug = trim((string)($data['id'] ?? ''));
        if ($slug === '') {
            $slug = preg_replace('/[^a-z0-9]+/i', '_', strtolower($name));
            $slug = trim((string)$slug, '_');
        } else {
            $slug = preg_replace('/[^a-z0-9_\-]+/i', '_', strtolower($slug));
        }
        $slug = substr((string)$slug, 0, 50);
        if ($slug === '') {
            $slug = 'role_' . bin2hex(random_bytes(3));
        }

        // Block creating roles colliding with privileged system role names
        if (in_array($slug, ['admin', 'admin/owner', 'owner', 'superadmin', 'root'], true)) {
            return $this->json(['error' => 'That role ID is reserved.'], 403);
        }

        $check = DB::selectOne('SELECT id FROM roles WHERE id = ?', [$slug]);
        if ($check) return $this->json(['error' => "A role with ID '{$slug}' already exists."], 409);

        $description = mb_substr(trim((string)($data['description'] ?? '')), 0, 255);
        $permissions = json_encode($this->sanitizePermissions($data['permissions'] ?? []));

        DB::insert('INSERT INTO roles (id, name, description, permissions, is_system, created_at, updated_at) VALUES (?, ?, ?, ?, 0, NOW(), NOW())', [$slug, $name, $description, $permissions]);

        $row = DB::selectOne('SELECT r.*, 0 AS user_count FROM roles r WHERE r.id = ?', [$slug]);
        return $this->json($this->formatRole($row), 201);
    }
}
