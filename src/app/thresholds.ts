// ─── Database-backed alert thresholds ────────────────────────────────────────
// All alert thresholds live in the backend `tax_settings` table so every user
// and every client (POS, dashboards, stock alerts) sees the same alert rules.
// The values are hydrated from GET /settings/expiry at app boot and after each
// threshold save; until then the previous/default values apply.

import type { StockStatus } from "./data";

export interface AlertThresholds {
  expiryBlockDays: number;    // days before expiry at which sale is blocked
  nearlyExpiryDays: number;   // days before expiry at which "nearly expired" fires
  newStockWindowDays: number; // days after receipt during which a batch is "new"
  criticalPercent: number;    // % of reorder point below which stock is critical
  moderatePercent: number;    // % of reorder point below which stock is moderate
}

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholds = {
  expiryBlockDays: 30,
  nearlyExpiryDays: 90,
  newStockWindowDays: 30,
  criticalPercent: 40,
  moderatePercent: 150,
};

let thresholds: AlertThresholds = { ...DEFAULT_ALERT_THRESHOLDS };

const clampInt = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};

/** Hydrates the shared thresholds from the API payload (partial updates OK). */
export function setAlertThresholds(patch: Partial<AlertThresholds> | null | undefined): void {
  if (!patch) return;
  thresholds = {
    expiryBlockDays: clampInt(patch.expiryBlockDays, 0, 365, thresholds.expiryBlockDays),
    nearlyExpiryDays: clampInt(patch.nearlyExpiryDays, 1, 365, thresholds.nearlyExpiryDays),
    newStockWindowDays: clampInt(patch.newStockWindowDays, 1, 365, thresholds.newStockWindowDays),
    criticalPercent: clampInt(patch.criticalPercent, 1, 99, thresholds.criticalPercent),
    moderatePercent: clampInt(patch.moderatePercent, 101, 400, thresholds.moderatePercent),
  };
}

export function getAlertThresholds(): AlertThresholds {
  return thresholds;
}

/** Stock tier derived from the shared, database-backed thresholds. */
export function tierFromAlertThresholds(stock: number, reorderUnits: number): StockStatus {
  const t = thresholds;
  if (stock <= 0) return "out_of_stock";
  if (reorderUnits <= 0) return "good";
  if (stock < reorderUnits * (t.criticalPercent / 100)) return "critical";
  if (stock < reorderUnits) return "low";
  if (stock < reorderUnits * (t.moderatePercent / 100)) return "moderate";
  return "good";
}
