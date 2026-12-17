<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\InventoryService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SettingsController extends Controller
{
    use ApiHelpers;

    /* ── GET /settings/public (no auth) ──────────────────────────────────── */
    public function public(Request $request)
    {
        $rows = DB::select("SELECT setting_key, value FROM tax_settings WHERE setting_key IN ('business_name', 'business_address')");
        $settings = [];
        foreach ($rows as $r) {
            $settings[$r->setting_key] = $r->value;
        }
        return $this->json([
            'businessName' => $settings['business_name'] ?? '',
            'businessAddress' => $settings['business_address'] ?? '',
        ]);
    }

    /* ── GET /settings/receipt (auth) ────────────────────────────────────── */
    public function receipt(Request $request)
    {
        $this->requireRole($request, InventoryService::ALL_ROLES);
        $rows = DB::select('SELECT setting_key, value FROM tax_settings');
        $settings = [];
        foreach ($rows as $r) {
            $settings[$r->setting_key] = $r->value;
        }
        return $this->json([
            'businessName' => $settings['business_name'] ?? '',
            'businessAddress' => $settings['business_address'] ?? '',
            'businessPhone' => $settings['business_phone'] ?? '',
            'businessTin' => $settings['business_tin'] ?? '',
            'orPrefix' => $settings['or_prefix'] ?? '',
        ]);
    }

    /* ── GET /settings/expiry ────────────────────────────────────────────── */
    public function getExpiry(Request $request)
    {
        $this->requireRole($request, ['admin/owner', 'admin', 'inventory_manager']);
        $rows = DB::select("SELECT setting_key, value FROM tax_settings WHERE setting_key IN ('expiry_block_days','nearly_expiry_days')");
        $map = [];
        foreach ($rows as $r) { $map[$r->setting_key] = $r->value; }
        return $this->json([
            'expiryBlockDays'  => (int)($map['expiry_block_days']  ?? 30),
            'nearlyExpiryDays' => (int)($map['nearly_expiry_days'] ?? 90),
        ]);
    }

    /* ── PUT /settings/expiry ────────────────────────────────────────────── */
    public function updateExpiry(Request $request)
    {
        $this->requireRole($request, ['admin/owner', 'admin', 'inventory_manager']);
        $data = $this->body($request);

        $blockDays  = filter_var($data['expiryBlockDays']  ?? null, FILTER_VALIDATE_INT);
        $nearlyDays = filter_var($data['nearlyExpiryDays'] ?? null, FILTER_VALIDATE_INT);

        if ($blockDays  === false || $blockDays  < 0 || $blockDays  > 365) {
            return $this->json(['error' => 'Sale block threshold must be between 0 and 365 days.'], 422);
        }
        if ($nearlyDays === false || $nearlyDays < 1 || $nearlyDays > 365) {
            return $this->json(['error' => 'Nearly-expired threshold must be between 1 and 365 days.'], 422);
        }
        if ($nearlyDays <= $blockDays) {
            return $this->json(['error' => 'Nearly-expired threshold must be greater than the sale block threshold.'], 422);
        }

        $upsert = fn(string $key, string $value, string $desc) =>
            DB::statement(
                "INSERT INTO tax_settings (setting_key, value, description)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE value = VALUES(value)",
                [$key, $value, $desc]
            );

        $upsert('expiry_block_days',  (string)$blockDays,
            'Days before expiry at which a batch is blocked from sale');
        $upsert('nearly_expiry_days', (string)$nearlyDays,
            'Days before expiry at which a batch is flagged as nearly expired in alerts');

        return $this->json([
            'message' => 'Expiry thresholds updated.',
            'expiryBlockDays'  => $blockDays,
            'nearlyExpiryDays' => $nearlyDays,
        ]);
    }
}
