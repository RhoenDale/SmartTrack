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
        $this->requireRole($request, InventoryService::ALL_ROLES);
        $rows = DB::select(
            "SELECT setting_key, value FROM tax_settings
             WHERE setting_key IN ('expiry_block_days','nearly_expiry_days','new_stock_window_days','critical_stock_ratio','moderate_stock_ratio')"
        );
        $map = [];
        foreach ($rows as $r) { $map[$r->setting_key] = $r->value; }
        $int = fn(string $key, int $fallback) => isset($map[$key]) ? (int)$map[$key] : $fallback;
        return $this->json([
            'expiryBlockDays'    => $int('expiry_block_days', 30),
            'nearlyExpiryDays'   => $int('nearly_expiry_days', 90),
            'newStockWindowDays' => max(1, $int('new_stock_window_days', 30)),
            'criticalPercent'    => max(1, min(99, $int('critical_stock_ratio', 40))),
            'moderatePercent'    => max(101, min(400, $int('moderate_stock_ratio', 150))),
        ]);
    }

    /* ── PUT /settings/expiry ────────────────────────────────────────────── */
    public function updateExpiry(Request $request)
    {
        $this->requireRole($request, ['admin/owner', 'admin', 'inventory_manager']);
        $data = $this->body($request);

        $blockDays    = filter_var($data['expiryBlockDays']    ?? null, FILTER_VALIDATE_INT);
        $nearlyDays   = filter_var($data['nearlyExpiryDays']   ?? null, FILTER_VALIDATE_INT);
        $newStockDays = filter_var($data['newStockWindowDays'] ?? null, FILTER_VALIDATE_INT);
        $criticalPct  = filter_var($data['criticalPercent']    ?? null, FILTER_VALIDATE_INT);
        $moderatePct  = filter_var($data['moderatePercent']    ?? null, FILTER_VALIDATE_INT);

        // Newer clients send every threshold; older ones may omit the stock
        // tiers, so fall back to the currently stored values.
        $current = InventoryService::alertThresholds();
        if ($newStockDays === null) $newStockDays = $current['newStockWindowDays'];
        if ($criticalPct  === null) $criticalPct  = $current['criticalPercent'];
        if ($moderatePct  === null) $moderatePct  = $current['moderatePercent'];

        if ($blockDays  === false || $blockDays  < 0 || $blockDays  > 365) {
            return $this->json(['error' => 'Sale block threshold must be between 0 and 365 days.'], 422);
        }
        if ($nearlyDays === false || $nearlyDays < 1 || $nearlyDays > 365) {
            return $this->json(['error' => 'Nearly-expired threshold must be between 1 and 365 days.'], 422);
        }
        if ($nearlyDays <= $blockDays) {
            return $this->json(['error' => 'Nearly-expired threshold must be greater than the sale block threshold.'], 422);
        }
        if ($newStockDays === false || $newStockDays < 1 || $newStockDays > 365) {
            return $this->json(['error' => 'New-stock window must be between 1 and 365 days.'], 422);
        }
        if ($criticalPct === false || $criticalPct < 1 || $criticalPct > 99) {
            return $this->json(['error' => 'Critical stock threshold must be between 1% and 99% of the reorder point.'], 422);
        }
        if ($moderatePct === false || $moderatePct < 101 || $moderatePct > 400) {
            return $this->json(['error' => 'Moderate stock threshold must be between 101% and 400% of the reorder point.'], 422);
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
        $upsert('new_stock_window_days', (string)$newStockDays,
            'Days after receipt during which a batch counts as newly stocked');
        $upsert('critical_stock_ratio', (string)$criticalPct,
            'Percent of the reorder point below which stock is critical');
        $upsert('moderate_stock_ratio', (string)$moderatePct,
            'Percent of the reorder point below which stock is moderate');

        return $this->json([
            'message' => 'Alert thresholds updated.',
            'expiryBlockDays'    => (int)$blockDays,
            'nearlyExpiryDays'   => (int)$nearlyDays,
            'newStockWindowDays' => (int)$newStockDays,
            'criticalPercent'    => (int)$criticalPct,
            'moderatePercent'    => (int)$moderatePct,
        ]);
    }
}
