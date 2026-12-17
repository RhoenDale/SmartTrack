<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Seeds the shared alert thresholds in tax_settings so every user and every
 * client derives the same alert tiers from one place. Values are stored as
 * whole numbers: day windows in days, stock tiers as a percent of the reorder
 * point. Code falls back to these same defaults when a row is missing.
 */
return new class extends Migration
{
    public function up(): void
    {
        if (!DB::getSchemaBuilder()->hasTable('tax_settings')) {
            return;
        }

        $defaults = [
            ['expiry_block_days',     '30',  'Days before expiry at which a batch is blocked from sale'],
            ['nearly_expiry_days',    '90',  'Days before expiry at which a batch is flagged as nearly expired in alerts'],
            ['new_stock_window_days', '30', 'Days after receipt during which a batch counts as newly stocked'],
            ['critical_stock_ratio',  '40',  'Percent of the reorder point below which stock is critical'],
            ['moderate_stock_ratio',  '150', 'Percent of the reorder point below which stock is moderate'],
        ];

        foreach ($defaults as [$key, $value, $description]) {
            DB::statement(
                'INSERT IGNORE INTO tax_settings (setting_key, value, description) VALUES (?, ?, ?)',
                [$key, $value, $description]
            );
        }
    }

    public function down(): void
    {
        // Intentionally kept: deleting rows would silently reset thresholds
        // that administrators may already have tuned.
    }
};
