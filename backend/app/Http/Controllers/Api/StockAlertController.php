<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\InventoryService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class StockAlertController extends Controller
{
    use ApiHelpers;

    /* ── GET /stock-alerts/{tab?} ────────────────────────────────────────── */
    public function show(Request $request, string $tab = 'all')
    {
        $this->requireRole($request, InventoryService::ALL_ROLES);

        // Stock levels only count batches that can still be sold: expired
        // batches are unsellable, so they must not hide a shortage.
        $rows = DB::select(
            "SELECT p.id, p.name,
                    COALESCE((SELECT GROUP_CONCAT(c.name ORDER BY c.name SEPARATOR ', ')
                              FROM product_category_map pcm
                              JOIN categories c ON c.id = pcm.category_id
                              WHERE pcm.product_id = p.id), '') AS category,
                    p.reorder, COALESCE(p.units_per_pack, 1) AS units_per_pack, p.price, p.status,
                    COALESCE(SUM(b.qty),0) AS stock,
                    MIN(b.expiry_date)     AS earliest_expiry
             FROM products p
             LEFT JOIN product_batches b ON b.product_id = p.id AND " . InventoryService::sellableBatchSql('b') . "
             WHERE " . InventoryService::productNotDeletedSql('p') . "
             GROUP BY p.id, p.name, p.reorder, p.units_per_pack, p.price, p.status"
        );

        // Every on-hand batch, so alerts can be grouped by freshness:
        // newly stocked vs old (still sellable) vs expired.
        $batchRows = DB::select(
            "SELECT p.id, p.name,
                    COALESCE((SELECT GROUP_CONCAT(c.name ORDER BY c.name SEPARATOR ', ')
                              FROM product_category_map pcm
                              JOIN categories c ON c.id = pcm.category_id
                              WHERE pcm.product_id = p.id), '') AS category,
                    b.batch_id, b.qty, b.expiry_date, b.received_date
             FROM products p
             JOIN product_batches b ON b.product_id = p.id AND b.qty > 0
             WHERE " . InventoryService::productNotDeletedSql('p') . "
             ORDER BY b.received_date ASC, b.batch_id ASC"
        );

        $today = strtotime(date('Y-m-d'));
        // Database-backed thresholds keep alert tiers identical for every user.
        $thresholds = InventoryService::alertThresholds();
        $newStockWindowDays = $thresholds['newStockWindowDays'];
        $productMeta = [];
        foreach ($rows as $r) {
            $productMeta[$r->id] = $r;
        }

        $newlyStocked = [];
        $oldStock = [];
        $expiredBatches = [];
        $expiryByProduct = [];

        foreach ($batchRows as $b) {
            $expiryTs = $b->expiry_date !== null ? strtotime($b->expiry_date) : false;
            $receivedTs = strtotime($b->received_date);
            $isExpired = $expiryTs !== false && $expiryTs < $today;

            $entry = [
                'id' => $b->id,
                'name' => $b->name,
                'category' => $b->category,
                'batchId' => $b->batch_id,
                'qty' => (int)$b->qty,
                'received' => date('m/d/Y', $receivedTs),
                'expiry' => $b->expiry_date ? date('m/d/Y', strtotime($b->expiry_date)) : '—',
                'daysOnShelf' => (int)floor(($today - $receivedTs) / 86400),
                '_expiryTs' => $expiryTs !== false ? $expiryTs : PHP_INT_MAX,
            ];

            if ($isExpired) {
                $entry['daysAgo'] = (int)floor(($today - $expiryTs) / 86400);
                $expiredBatches[] = $entry;
                continue; // expired batches never feed stock or expiry alerts
            }

            if ($expiryTs !== false) {
                $entry['daysLeft'] = (int)floor(($expiryTs - $today) / 86400);
                if ($entry['daysLeft'] <= $thresholds['nearlyExpiryDays']) {
                    $prev = $expiryByProduct[$b->id] ?? null;
                    if ($prev === null || $expiryTs < $prev['expiryTs']) {
                        $expiryByProduct[$b->id] = [
                            'expiryTs' => $expiryTs,
                            'daysLeft' => $entry['daysLeft'],
                            'expiry' => $entry['expiry'],
                            'batchId' => $b->batch_id,
                        ];
                    }
                }
            }

            if ($entry['daysOnShelf'] <= $newStockWindowDays) {
                $newlyStocked[] = $entry;
            } else {
                $oldStock[] = $entry;
            }
        }

        // Old stock is easiest to act on when the closest-expiring batch is
        // listed first; new stock stays in receipt order.
        usort($oldStock, fn($a, $b) => $a['_expiryTs'] <=> $b['_expiryTs']);
        usort($expiredBatches, fn($a, $b) => $a['_expiryTs'] <=> $b['_expiryTs']);
        $stripSortKey = fn(array $e) => array_diff_key($e, ['_expiryTs' => true]);
        $newlyStocked = array_map($stripSortKey, $newlyStocked);
        $oldStock = array_map($stripSortKey, $oldStock);
        $expiredBatches = array_map($stripSortKey, $expiredBatches);

        $stockAlerts = [];

        foreach ($rows as $r) {
            $r = (array)$r;
            $stock = (int)$r['stock'];
            $reorder = (int)$r['reorder'];
            $reorderUnits = $reorder * max(1, (int)$r['units_per_pack']);

            // Derive the tier from sellable stock, not the stored status, so a
            // product left with only expired batches reads as out of stock.
            $status = InventoryService::computeStatus($stock, $reorderUnits);
            if ($status === 'good') continue;

            $pct = $reorderUnits > 0 ? min(100, round(($stock / ($reorderUnits * ($thresholds['moderatePercent'] / 100))) * 100)) : 100;
            $stockAlerts[] = [
                'id' => $r['id'],
                'name' => $r['name'],
                'category' => $r['category'],
                'stock' => $stock,
                'reorder' => $reorder,
                'reorderUnits' => $reorderUnits,
                'price' => (float)$r['price'],
                'status' => $status,
                'shortage' => max(0, $reorderUnits - $stock),
                'pct' => $pct,
                'expiry' => $r['earliest_expiry'] ? date('m/d/Y', strtotime($r['earliest_expiry'])) : '—',
            ];
        }

        // Expiry alerts cover batches that are still sellable (within the
        // configured block/nearly thresholds of expiring). Already-expired
        // batches live in expiredBatches.
        $expiryAlerts = [];
        foreach ($expiryByProduct as $productId => $e) {
            $meta = $productMeta[$productId] ?? null;
            if (!$meta) continue;
            $expiryAlerts[] = [
                'id' => $meta->id,
                'name' => $meta->name,
                'category' => $meta->category,
                'stock' => (int)$meta->stock,
                'expiry' => $e['expiry'],
                'daysLeft' => max(1, $e['daysLeft']),
                'level' => $e['daysLeft'] <= $thresholds['expiryBlockDays'] ? 'within30' : 'within90',
            ];
        }
        usort($expiryAlerts, fn($a, $b) => $a['daysLeft'] <=> $b['daysLeft']);

        $summary = [
            'stockAlertCount' => count($stockAlerts),
            'expiryAlertCount' => count($expiryAlerts),
            'criticalCount' => count(array_filter($stockAlerts, fn($a) => $a['status'] === 'critical')),
            'outOfStockCount' => count(array_filter($stockAlerts, fn($a) => $a['status'] === 'out_of_stock')),
            'lowCount' => count(array_filter($stockAlerts, fn($a) => $a['status'] === 'low')),
            'moderateCount' => count(array_filter($stockAlerts, fn($a) => $a['status'] === 'moderate')),
            'expiredCount' => count($expiredBatches),
            'within30Count' => count(array_filter($expiryAlerts, fn($a) => $a['level'] === 'within30')),
            'within90Count' => count(array_filter($expiryAlerts, fn($a) => $a['level'] === 'within90')),
            'newlyStockedCount' => count($newlyStocked),
            'oldStockCount' => count($oldStock),
            'expiredUnits' => array_sum(array_column($expiredBatches, 'qty')),
        ];

        return match ($tab) {
            'stock' => $this->json(['summary' => $summary, 'stockAlerts' => $stockAlerts]),
            'expiry' => $this->json(['summary' => $summary, 'expiryAlerts' => $expiryAlerts]),
            'new' => $this->json(['summary' => $summary, 'newlyStockedBatches' => $newlyStocked]),
            'old' => $this->json(['summary' => $summary, 'oldStockBatches' => $oldStock]),
            'expired' => $this->json(['summary' => $summary, 'expiredBatches' => $expiredBatches]),
            default => $this->json([
                'summary' => $summary,
                'stockAlerts' => $stockAlerts,
                'expiryAlerts' => $expiryAlerts,
                'newlyStockedBatches' => $newlyStocked,
                'oldStockBatches' => $oldStock,
                'expiredBatches' => $expiredBatches,
            ]),
        };
    }
}
