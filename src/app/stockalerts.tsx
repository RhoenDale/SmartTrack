import { memo, useEffect, useMemo, useState, useCallback, type ReactNode } from "react";
import { Package, AlertTriangle, Check, X, Pencil, RefreshCw, Calendar, Search, PackagePlus, Archive, Trash2 } from "lucide-react";
import {
  batchExpiryTime,
  batchIsExpired,
  batchReceivedTime,
  computeStockTier,
  getReorderUnits,
  hasUserRole,
  sortBatchesByExpiry,
  startOfToday,
  type Product,
  type ProductBatch,
  type StockStatus,
} from "./data";
import { StockBadge, SegmentedTabs, InfoTip } from "./shared";
import { expirySettingsApi, type ExpirySettings } from "./api";
import { DEFAULT_ALERT_THRESHOLDS, setAlertThresholds } from "./thresholds";

type StockRow = {
  product: Product;
  sellable: number;
  reorderUnits: number;
  tier: StockStatus;
};

type BatchRow = {
  product: Product;
  batch: ProductBatch;
  qty: number;
  expired: boolean;
  receivedMs: number;
  expiryMs: number | null;
  daysOnShelf: number;
  daysToExpiry: number | null;
  daysSinceExpiry: number | null;
};

const StockAlertsPage = memo(function StockAlertsPage({
  inventory,
  onGoToInventory,
  onEditProduct,
  onRemoveExpiredBatch,
  userRoles,
  canManageStock: canManageStockOverride,
}: {
  inventory: Product[];
  onGoToInventory: () => void;
  onEditProduct: (product: Product) => void;
  onRemoveExpiredBatch?: (productId: string, batchId: string) => Promise<void>;
  userRoles: string[];
  canManageStock?: boolean;
}) {
  const canManageStock = canManageStockOverride ?? hasUserRole({ roles: userRoles }, "inventory_manager");
  const canEditSettings = hasUserRole({ roles: userRoles }, "admin/owner") ||
                          hasUserRole({ roles: userRoles }, "admin") ||
                          hasUserRole({ roles: userRoles }, "inventory_manager");

  // ── Configurable alert thresholds (database-backed, shared by all users) ────
  const [expirySettings, setExpirySettings] = useState<ExpirySettings>({ ...DEFAULT_ALERT_THRESHOLDS });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);
  const [settingsDraft, setSettingsDraft] = useState<ExpirySettings>({ ...DEFAULT_ALERT_THRESHOLDS });
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsSaved, setSettingsSaved] = useState(false);

  useEffect(() => {
    expirySettingsApi.get()
      .then(s => { setAlertThresholds(s); setExpirySettings({ ...DEFAULT_ALERT_THRESHOLDS, ...s }); setSettingsDraft({ ...DEFAULT_ALERT_THRESHOLDS, ...s }); setSettingsLoaded(true); })
      .catch(() => setSettingsLoaded(true));
  }, []);

  const handleSaveSettings = useCallback(async () => {
    setSettingsBusy(true);
    setSettingsError(null);
    setSettingsSaved(false);
    try {
      const saved = await expirySettingsApi.update(settingsDraft);
      const merged = { ...DEFAULT_ALERT_THRESHOLDS, ...saved };
      setAlertThresholds(merged);
      setExpirySettings(merged);
      setSettingsDraft(merged);
      setSettingsSaved(true);
      setTimeout(() => setSettingsSaved(false), 3000);
      setShowSettingsPanel(false);
    } catch (e) {
      setSettingsError(e instanceof Error ? e.message : "Failed to save settings.");
    } finally {
      setSettingsBusy(false);
    }
  }, [settingsDraft]);

  const { outOfStock, critical, low, moderate, alertItems, newlyStocked, oldStock, expiredBatches, nearlyExpired, earliestBatchIdById } = useMemo(() => {
    const today = startOfToday();
    const dayMs = 86_400_000;
    const nearlyThreshold = expirySettings.nearlyExpiryDays;
    const newStockWindowDays = expirySettings.newStockWindowDays;

    const tiers: Record<Exclude<StockStatus, "good">, StockRow[]> = {
      out_of_stock: [],
      critical: [],
      low: [],
      moderate: [],
    };
    const batchIdMap = new Map<string, string>();
    const batchRows: BatchRow[] = [];

    for (const item of inventory) {
      // Stock alerts are about stock that can still be sold: expired batches
      // are excluded from the units used for tiers, shortages, and bars.
      const sellable = (item.batches ?? [])
        .filter(b => b.qty > 0 && !batchIsExpired(b, today))
        .reduce((sum, b) => sum + b.qty, 0);
      const reorderUnits = getReorderUnits(item);
      const tier = computeStockTier(sellable, reorderUnits);
      if (tier !== "good") tiers[tier].push({ product: item, sellable, reorderUnits, tier });

      const live = sortBatchesByExpiry((item.batches ?? []).filter(b => b.qty > 0 && !batchIsExpired(b, today)));
      if (live[0]?.batchId) batchIdMap.set(item.id, live[0].batchId);

      for (const batch of item.batches ?? []) {
        if (batch.qty <= 0) continue;
        const expired = batchIsExpired(batch, today);
        const receivedMs = batchReceivedTime(batch);
        const expiryMs = batchExpiryTime(batch);
        batchRows.push({
          product: item,
          batch,
          qty: batch.qty,
          expired,
          receivedMs,
          expiryMs,
          daysOnShelf: Math.max(0, Math.floor((today - receivedMs) / dayMs)),
          daysToExpiry: expiryMs === null ? null : Math.floor((expiryMs - today) / dayMs),
          daysSinceExpiry: expired && expiryMs !== null ? Math.max(1, Math.floor((today - expiryMs) / dayMs)) : null,
        });
      }
    }

    const order: Exclude<StockStatus, "good">[] = ["out_of_stock", "critical", "low", "moderate"];
    const alerts = order.flatMap(t => tiers[t]);

    return {
      outOfStock: tiers.out_of_stock,
      critical: tiers.critical,
      low: tiers.low,
      moderate: tiers.moderate,
      alertItems: alerts,
      // Fresh receipts — newest first so the latest delivery is on top.
      newlyStocked: batchRows
        .filter(r => !r.expired && r.daysOnShelf <= newStockWindowDays)
        .sort((a, b) => b.receivedMs - a.receivedMs),
      // Older receipts that are still sellable — closest expiry first.
      oldStock: batchRows
        .filter(r => !r.expired && r.daysOnShelf > newStockWindowDays)
        .sort((a, b) => (a.expiryMs ?? Number.POSITIVE_INFINITY) - (b.expiryMs ?? Number.POSITIVE_INFINITY)),
      // Batches past expiry — the longest-expired first.
      expiredBatches: batchRows
        .filter(r => r.expired)
        .sort((a, b) => (a.expiryMs ?? 0) - (b.expiryMs ?? 0)),
      // Non-expired batches expiring within the configured threshold — closest first.
      nearlyExpired: batchRows
        .filter(r => !r.expired && r.daysToExpiry !== null && r.daysToExpiry <= nearlyThreshold)
        .sort((a, b) => (a.expiryMs ?? Number.POSITIVE_INFINITY) - (b.expiryMs ?? Number.POSITIVE_INFINITY)),
      earliestBatchIdById: batchIdMap,
    };
  }, [inventory, expirySettings]);

  const severityConfig: Record<StockStatus, { bar: string }> = {
    out_of_stock: { bar: "bg-red-600" },
    critical: { bar: "bg-rose-500" },
    low: { bar: "bg-amber-500" },
    moderate: { bar: "bg-yellow-500" },
    good: { bar: "bg-emerald-500" },
  };

  type TabId = "stock" | "new" | "old" | "nearly_expired" | "expired";
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    try {
      const saved = localStorage.getItem("smarttrack_stockalerts_tab");
      if (saved === "stock" || saved === "new" || saved === "old" || saved === "nearly_expired" || saved === "expired") return saved;
    } catch { /* ignore */ }
    return "stock";
  });
  useEffect(() => {
    try { localStorage.setItem("smarttrack_stockalerts_tab", activeTab); } catch { /* ignore */ }
  }, [activeTab]);

  const [search, setSearch] = useState("");
  const [stockStatusFilter, setStockStatusFilter] = useState<"all" | "out_of_stock" | "critical" | "low" | "moderate">("all");

  // Confirm state for expired-batch removal
  type RemoveTarget = { productId: string; batchId: string; label: string } | null;
  const [removeTarget, setRemoveTarget]     = useState<RemoveTarget>(null);
  const [removingAll, setRemovingAll]       = useState(false);
  const [removeBusy, setRemoveBusy]         = useState(false);
  const [removeError, setRemoveError]       = useState<string | null>(null);

  async function doRemove(productId: string, batchId: string) {
    if (!onRemoveExpiredBatch) return;
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      await onRemoveExpiredBatch(productId, batchId);
    } catch (e) {
      setRemoveError(e instanceof Error ? e.message : "Failed to remove batch.");
      setRemoveBusy(false);
      return;
    }
    setRemoveBusy(false);
    setRemoveTarget(null);
  }

  async function doRemoveAll() {
    if (!onRemoveExpiredBatch) return;
    setRemoveBusy(true);
    setRemoveError(null);
    // Work through each expired batch sequentially so errors don't swallow each other
    for (const row of expiredBatches) {
      try {
        await onRemoveExpiredBatch(row.product.id, row.batch.batchId);
      } catch (e) {
        setRemoveError(e instanceof Error ? e.message : "One or more batches could not be removed.");
        setRemoveBusy(false);
        setRemovingAll(false);
        return;
      }
    }
    setRemoveBusy(false);
    setRemovingAll(false);
  }

  const matchesQuery = (fields: (string | null | undefined)[]) => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return true;
    return fields.some(value => (value ?? "").toLocaleLowerCase().includes(query));
  };

  const filteredAlertItems = useMemo(() => alertItems.filter(row =>
    (stockStatusFilter === "all" || row.tier === stockStatusFilter)
    && matchesQuery([row.product.name, row.product.id, row.product.category, row.product.categories?.join(" "), earliestBatchIdById.get(row.product.id)])
  ), [alertItems, stockStatusFilter, search, earliestBatchIdById]);

  const filteredNewlyStocked = useMemo(() => newlyStocked.filter(row =>
    matchesQuery([row.product.name, row.product.id, row.product.category, row.product.categories?.join(" "), row.batch.batchId])
  ), [newlyStocked, search]);

  const filteredOldStock = useMemo(() => oldStock.filter(row =>
    matchesQuery([row.product.name, row.product.id, row.product.category, row.product.categories?.join(" "), row.batch.batchId])
  ), [oldStock, search]);

  const filteredExpired = useMemo(() => expiredBatches.filter(row =>
    matchesQuery([row.product.name, row.product.id, row.product.category, row.product.categories?.join(" "), row.batch.batchId])
  ), [expiredBatches, search]);

  const [nearlyExpiryFilter, setNearlyExpiryFilter] = useState<"all" | "within30" | "within60" | "within90">("all");

  const midThreshold = Math.round((expirySettings.expiryBlockDays + expirySettings.nearlyExpiryDays) / 2);
  const nearlyWithin30 = nearlyExpired.filter(r => (r.daysToExpiry ?? 999) <= expirySettings.expiryBlockDays);
  const nearlyWithin60 = nearlyExpired.filter(r => (r.daysToExpiry ?? 999) > expirySettings.expiryBlockDays && (r.daysToExpiry ?? 999) <= midThreshold);
  const nearlyWithin90 = nearlyExpired.filter(r => (r.daysToExpiry ?? 999) > midThreshold && (r.daysToExpiry ?? 999) <= expirySettings.nearlyExpiryDays);

  const filteredNearlyExpired = useMemo(() => nearlyExpired.filter(row => {
    const days = row.daysToExpiry ?? 999;
    if (nearlyExpiryFilter === "within30" && days > expirySettings.expiryBlockDays) return false;
    if (nearlyExpiryFilter === "within60" && days > midThreshold) return false;
    if (nearlyExpiryFilter === "within90" && days > expirySettings.nearlyExpiryDays) return false;
    return matchesQuery([row.product.name, row.product.id, row.product.category, row.product.categories?.join(" "), row.batch.batchId]);
  }), [nearlyExpired, nearlyExpiryFilter, search, expirySettings, midThreshold]);



  const oldStockNearExpiry = oldStock.filter(r => r.daysToExpiry !== null && r.daysToExpiry <= expirySettings.nearlyExpiryDays);

  const searchBox = (label: string, placeholder: string) => (
    <label className="relative block w-full sm:max-w-sm">
      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        value={search}
        onChange={event => setSearch(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
      />
    </label>
  );

  const tableShell = (
    rows: number,
    total: number,
    emptyTitle: string,
    emptyBody: string,
    emptyPositive: boolean,
    headers: string[],
    body: ReactNode,
  ) => (
    rows === 0 ? (
      <div className="bg-card border border-border rounded-xl p-12 text-center shadow-sm">
        <div className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3 ${emptyPositive ? "bg-emerald-500/10" : "bg-muted"}`}>
          {emptyPositive ? <Check size={22} className="text-emerald-600 dark:text-emerald-400" /> : <Search size={20} className="text-muted-foreground" />}
        </div>
        <p className="text-sm font-semibold text-foreground">{emptyTitle}</p>
        <p className="text-xs text-muted-foreground mt-1">{emptyBody}</p>
      </div>
    ) : (
      <div className="flex-1 min-h-0 flex flex-col bg-card border border-border rounded-xl overflow-hidden">
        <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto" data-table-scroll="fixed">
          <table className="w-full">
            <thead className="sticky top-0 z-10 bg-card shadow-sm">
              <tr className="border-b border-border bg-muted/30">
                {headers.map(h => (
                  <th key={h} className="text-[11px] font-medium text-muted-foreground py-3 text-left px-4 first:px-5 whitespace-nowrap">{h || "Action"}</th>
                ))}
              </tr>
            </thead>
            <tbody>{body}</tbody>
          </table>
        </div>
        <div className="flex-shrink-0 px-5 py-3 border-t border-border text-xs text-muted-foreground">
          Showing {rows} of {total} batches
        </div>
      </div>
    )
  );

  return (
    <div className="st-page-shell flex flex-col w-full overflow-hidden" style={{ height: "calc(100dvh - 56px)" }}>

      {/* ── Fixed header ── */}
      <div className="st-page-header flex-shrink-0 st-shell-px pt-5 sm:pt-7 pb-0 bg-background border-b border-border/70 z-20">
        <div className="flex items-start sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">Stock alerts</h1>
              <InfoTip
                title="Alert & Expiry Thresholds"
                color="amber"
                lines={[
                  "Flags restock needs and groups on-hand batches by freshness.",
                  { label: "Sellable Stock", value: "Stock levels count only batches that have not expired" },
                  { label: "Stock Tiers", value: `Moderate (<${expirySettings.moderatePercent}% ROP), Low (<100% ROP), Critical (<${expirySettings.criticalPercent}% ROP), Out (0)` },
                  { label: "Nearly Expired", value: `Sellable batches within ${expirySettings.expiryBlockDays} / ${midThreshold} / ${expirySettings.nearlyExpiryDays} days of expiry — prioritise sales` },
                  { label: "Batch Groups", value: `Newly stocked = received within ${expirySettings.newStockWindowDays} days · Old stock = older receipts still sellable · Expired = past expiry` },
                  { label: "POS Safeguard", value: "Expired batches are automatically blocked from checkout at POS" },
                ]}
              />
            </div>
            <p className="text-sm text-muted-foreground mt-1">
              {alertItems.length + newlyStocked.length + oldStock.length + expiredBatches.length === 0
                ? "Inventory levels and expiry dates at a glance"
                : `${alertItems.length} stock alerts · ${nearlyExpired.length} nearly expired · ${newlyStocked.length} newly stocked · ${oldStock.length} old stock · ${expiredBatches.length} expired`}
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToInventory}
            className="flex items-center gap-2 px-3 py-2 border border-border rounded-lg text-xs font-medium text-foreground bg-card hover:bg-muted/50 transition-colors flex-shrink-0"
          >
            <Package size={14} />View inventory
          </button>
          {canEditSettings && (
            <button
              type="button"
              onClick={() => { setShowSettingsPanel(p => !p); setSettingsError(null); setSettingsSaved(false); }}
              className={`flex items-center gap-2 px-3 py-2 border rounded-lg text-xs font-medium transition-colors flex-shrink-0 ${
                showSettingsPanel
                  ? "border-primary/40 bg-primary/10 text-primary"
                  : "border-border bg-card text-foreground hover:bg-muted/50"
              }`}
              title="Configure expiry thresholds"
            >
              <Pencil size={14} />Thresholds
            </button>
          )}
        </div>

        {/* Tabs — each group gets its own table so nothing is blended together */}
        <SegmentedTabs<TabId>
          variant="underline"
          ariaLabel="Alert categories"
          value={activeTab}
          onChange={setActiveTab}
          className="mt-5"
          items={[
            {
              id: "stock",
              label: "Stock levels",
              icon: <AlertTriangle size={14} />,
              badge: alertItems.length > 0 ? (
                <span className="text-xs tabular-nums text-muted-foreground">{alertItems.length}</span>
              ) : undefined,
            },
            {
              id: "new",
              label: "Newly stocked",
              icon: <PackagePlus size={14} />,
              badge: newlyStocked.length > 0 ? (
                <span className="text-xs tabular-nums text-muted-foreground">{newlyStocked.length}</span>
              ) : undefined,
            },
            {
              id: "old",
              label: "Old stock",
              icon: <Archive size={14} />,
              badge: oldStock.length > 0 ? (
                <span className="text-xs tabular-nums text-muted-foreground">{oldStock.length}</span>
              ) : undefined,
            },
            {
              id: "nearly_expired",
              label: "Nearly expired",
              icon: <Calendar size={14} />,
              badge: nearlyExpired.length > 0 ? (
                <span className="text-xs tabular-nums font-semibold text-orange-600 dark:text-orange-400">{nearlyExpired.length}</span>
              ) : undefined,
            },
            {
              id: "expired",
              label: "Expired",
              icon: <X size={14} />,
              badge: expiredBatches.length > 0 ? (
                <span className="text-xs tabular-nums text-muted-foreground">{expiredBatches.length}</span>
              ) : undefined,
            },
          ]}
        />
      </div>

      {/* ── Fixed workspace content (only table scrolls) ── */}
      <div className="st-page-fixed-body flex-1 min-h-0 flex flex-col st-shell-px py-5 gap-4 overflow-hidden">

      {/* ── Expiry Threshold Settings Panel ─────────────────────────────── */}
      {showSettingsPanel && canEditSettings && (
        <div className="flex-shrink-0 rounded-xl border border-border bg-card p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-foreground">Alert &amp; expiry threshold settings</p>
              <p className="text-xs text-muted-foreground mt-0.5">Database-backed thresholds shared by every user — stock tiers, new-stock grouping, and expiry alerts.</p>
            </div>
            {settingsSaved && (
              <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">✓ Saved</span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Sale block threshold */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-foreground">
                Sale block threshold <span className="text-muted-foreground font-normal">(days before expiry)</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={365}
                  value={settingsDraft.expiryBlockDays}
                  onChange={e => setSettingsDraft(d => ({ ...d, expiryBlockDays: Math.max(0, Math.min(365, Number(e.target.value) || 0)) }))}
                  className="w-24 rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                />
                <span className="text-xs text-muted-foreground">days — batches at or below this are blocked from POS sale</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Currently <span className="font-medium text-foreground">{expirySettings.expiryBlockDays} days</span>
                {settingsDraft.expiryBlockDays !== expirySettings.expiryBlockDays && (
                  <span className="text-primary ml-1">→ {settingsDraft.expiryBlockDays} days (unsaved)</span>
                )}
              </p>
            </div>

            {/* Nearly-expired alert threshold */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-foreground">
                Nearly-expired alert threshold <span className="text-muted-foreground font-normal">(days before expiry)</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={settingsDraft.nearlyExpiryDays}
                  onChange={e => setSettingsDraft(d => ({ ...d, nearlyExpiryDays: Math.max(1, Math.min(365, Number(e.target.value) || 1)) }))}
                  className="w-24 rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                />
                <span className="text-xs text-muted-foreground">days — batches at or below this appear in the Nearly expired tab</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Currently <span className="font-medium text-foreground">{expirySettings.nearlyExpiryDays} days</span>
                {settingsDraft.nearlyExpiryDays !== expirySettings.nearlyExpiryDays && (
                  <span className="text-primary ml-1">→ {settingsDraft.nearlyExpiryDays} days (unsaved)</span>
                )}
              </p>
            </div>

            {/* New-stock window */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-foreground">
                New-stock window <span className="text-muted-foreground font-normal">(days after receipt)</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={settingsDraft.newStockWindowDays}
                  onChange={e => setSettingsDraft(d => ({ ...d, newStockWindowDays: Math.max(1, Math.min(365, Number(e.target.value) || 1)) }))}
                  className="w-24 rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                />
                <span className="text-xs text-muted-foreground">days — batches received within this window count as newly stocked</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Currently <span className="font-medium text-foreground">{expirySettings.newStockWindowDays} days</span>
                {settingsDraft.newStockWindowDays !== expirySettings.newStockWindowDays && (
                  <span className="text-primary ml-1">→ {settingsDraft.newStockWindowDays} days (unsaved)</span>
                )}
              </p>
            </div>

            {/* Critical stock threshold */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-foreground">
                Critical stock threshold <span className="text-muted-foreground font-normal">(% of reorder point)</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={settingsDraft.criticalPercent}
                  onChange={e => setSettingsDraft(d => ({ ...d, criticalPercent: Math.max(1, Math.min(99, Number(e.target.value) || 1)) }))}
                  className="w-24 rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                />
                <span className="text-xs text-muted-foreground">% — sellable stock below this share of the reorder point is critical</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Currently <span className="font-medium text-foreground">{expirySettings.criticalPercent}%</span>
                {settingsDraft.criticalPercent !== expirySettings.criticalPercent && (
                  <span className="text-primary ml-1">→ {settingsDraft.criticalPercent}% (unsaved)</span>
                )}
              </p>
            </div>

            {/* Moderate stock threshold */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-foreground">
                Moderate stock threshold <span className="text-muted-foreground font-normal">(% of reorder point)</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={101}
                  max={400}
                  value={settingsDraft.moderatePercent}
                  onChange={e => setSettingsDraft(d => ({ ...d, moderatePercent: Math.max(101, Math.min(400, Number(e.target.value) || 101)) }))}
                  className="w-24 rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25"
                />
                <span className="text-xs text-muted-foreground">% — stock between the reorder point and this share is moderate</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Currently <span className="font-medium text-foreground">{expirySettings.moderatePercent}%</span>
                {settingsDraft.moderatePercent !== expirySettings.moderatePercent && (
                  <span className="text-primary ml-1">→ {settingsDraft.moderatePercent}% (unsaved)</span>
                )}
              </p>
            </div>
          </div>

          {settingsError && (
            <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5">
              <AlertTriangle size={12} />{settingsError}
            </p>
          )}

          <div className="flex items-center gap-2 justify-end pt-1 border-t border-border/50">
            <button
              type="button"
              onClick={() => { setSettingsDraft(expirySettings); setShowSettingsPanel(false); setSettingsError(null); }}
              className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-foreground hover:bg-muted transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={settingsBusy || (
                settingsDraft.expiryBlockDays === expirySettings.expiryBlockDays &&
                settingsDraft.nearlyExpiryDays === expirySettings.nearlyExpiryDays &&
                settingsDraft.newStockWindowDays === expirySettings.newStockWindowDays &&
                settingsDraft.criticalPercent === expirySettings.criticalPercent &&
                settingsDraft.moderatePercent === expirySettings.moderatePercent
              )}
              onClick={handleSaveSettings}
              className="px-4 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              {settingsBusy ? "Saving…" : "Save thresholds"}
            </button>
          </div>
        </div>
      )}

      {/* ── Stock Levels tab (sellable units only) ─────────────────────────── */}
      {activeTab === "stock" && (
        <>
          <div className="flex-shrink-0 grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { label: "Out of Stock", count: outOfStock.length, key: "out_of_stock" as const, color: "text-rose-600 dark:text-rose-400", icon: <X size={15} /> },
              { label: "Critical", count: critical.length, key: "critical" as const, color: "text-red-600 dark:text-red-400", icon: <AlertTriangle size={15} /> },
              { label: "Low", count: low.length, key: "low" as const, color: "text-amber-600 dark:text-amber-400", icon: <AlertTriangle size={15} /> },
              { label: "Moderate", count: moderate.length, key: "moderate" as const, color: "text-yellow-700 dark:text-yellow-400", icon: <AlertTriangle size={15} /> },
            ].map(c => (
              <button
                key={c.label}
                type="button"
                aria-pressed={stockStatusFilter === c.key}
                onClick={() => setStockStatusFilter(c.key)}
                className={`rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40 ${
                  stockStatusFilter === c.key ? "border-primary ring-2 ring-primary/15" : "border-border"
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-muted-foreground">{c.label}</span>
                  <span className={c.color}>{c.icon}</span>
                </div>
                <p className={`text-2xl font-semibold tabular-nums tracking-tight ${c.color}`}>{c.count}</p>
                <p className="text-[11px] text-muted-foreground mt-1">products</p>
              </button>
            ))}
          </div>

          <div className="flex-shrink-0 flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
            {searchBox("Search stock alerts", "Search medicine, ID, category, or batch")}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {[
                { label: "All", key: "all" as const, count: alertItems.length },
                { label: "Out of Stock", key: "out_of_stock" as const, count: outOfStock.length },
                { label: "Critical", key: "critical" as const, count: critical.length },
                { label: "Low", key: "low" as const, count: low.length },
                { label: "Moderate", key: "moderate" as const, count: moderate.length },
              ].map(filter => (
                <button
                  key={filter.key}
                  type="button"
                  aria-pressed={stockStatusFilter === filter.key}
                  onClick={() => setStockStatusFilter(filter.key)}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                    stockStatusFilter === filter.key
                      ? "border-primary/30 bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {filter.label} <span className="ml-1 tabular-nums opacity-75">{filter.count}</span>
                </button>
              ))}
            </div>
          </div>

          {filteredAlertItems.length === 0 ? (
            <div className="bg-card border border-border rounded-xl p-12 text-center shadow-sm">
              <div className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3 ${alertItems.length === 0 ? "bg-emerald-500/10" : "bg-muted"}`}>
                {alertItems.length === 0 ? <Check size={22} className="text-emerald-600 dark:text-emerald-400" /> : <Search size={20} className="text-muted-foreground" />}
              </div>
              <p className="text-sm font-semibold text-foreground">{alertItems.length === 0 ? "All sellable stock levels are healthy" : "No matching products"}</p>
              <p className="text-xs text-muted-foreground mt-1">{alertItems.length === 0 ? "No products need reordering based on non-expired stock" : "Try another search or choose a different status filter."}</p>
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col bg-card border border-border rounded-xl overflow-hidden">
              <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto" data-table-scroll="fixed">
                <table className="w-full">
                  <thead className="sticky top-0 z-10 bg-card shadow-sm">
                    <tr className="border-b border-border bg-muted/30">
                      {["Product", "Category", "Sellable Stock", "Reorder Point", "Shortage", "Status", ...(canManageStock ? [""] : [])].map(h => (
                        <th key={h} className="text-[11px] font-medium text-muted-foreground py-3 text-left px-4 first:px-5 whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAlertItems.map((row, idx) => {
                      const { product: item, sellable, reorderUnits, tier } = row;
                      const pct      = reorderUnits > 0 ? Math.min(100, Math.round((sellable / (reorderUnits * (expirySettings.moderatePercent / 100))) * 100)) : 100;
                      const shortage = Math.max(0, reorderUnits - sellable);
                      const cfg      = severityConfig[tier];
                      const batchId  = earliestBatchIdById.get(item.id);
                      return (
                        <tr key={item.id} className="border-b border-border/60 last:border-0 hover:bg-muted/20">
                          {/* Product */}
                          <td className="px-5 py-3 min-w-[180px]">
                            <p className="text-sm font-medium text-foreground">{item.name}</p>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              ID {item.id}
                              {(item.batches ?? []).length > 0 && <span> · Batch {batchId ?? "—"}</span>}
                            </p>
                          </td>
                          {/* Category */}
                          <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{item.category || "—"}</td>
                          {/* Sellable stock + bar */}
                          <td className="px-4 py-3 min-w-[160px]">
                            <span className="text-sm font-semibold tabular-nums text-foreground">{sellable.toLocaleString()} <span className="text-xs font-normal text-muted-foreground">units</span></span>
                            <div className="mt-2 h-1.5 w-32 bg-muted rounded-full overflow-hidden" role="progressbar" aria-label={`${item.name} sellable stock relative to reorder point`} aria-valuenow={Math.min(100, pct)} aria-valuemin={0} aria-valuemax={100}>
                              <div
                                className={`h-full rounded-full st-bar-fill ${cfg.bar}`}
                                style={{ width: `${pct}%`, animationDelay: `${Math.min(idx * 25, 200)}ms` }}
                              />
                            </div>
                          </td>
                          {/* Reorder point */}
                          <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">
                            <span className="text-xs font-medium text-foreground">{item.reorder} packs</span>
                            <span className="block text-[11px] text-muted-foreground">{reorderUnits.toLocaleString()} units</span>
                          </td>
                          {/* Shortage */}
                          <td className="px-4 py-3 text-xs tabular-nums whitespace-nowrap">
                            {shortage > 0
                              ? <span className="font-semibold text-red-600 dark:text-red-400">−{shortage.toLocaleString()} units</span>
                              : <span className="text-muted-foreground">—</span>}
                          </td>
                          {/* Status badge */}
                          <td className="px-4 py-3">
                            <StockBadge status={tier} />
                          </td>
                          {/* Action */}
                          {canManageStock && (
                            <td className="px-4 py-3 whitespace-nowrap">
                              <button
                                onClick={() => onEditProduct(item)}
                                type="button"
                                className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-xs font-medium hover:opacity-90 transition-opacity"
                              >
                                <RefreshCw size={12} />Reorder
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="flex-shrink-0 px-5 py-3 border-t border-border text-xs text-muted-foreground">
                Showing {filteredAlertItems.length} of {alertItems.length} products · stock counts exclude expired batches
              </div>
            </div>
          )}
        </>
      )}

      {/* ── Newly Stocked tab ─────────────────────────────────────────────── */}
      {activeTab === "new" && (
        <>
          <div className="flex-shrink-0 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { label: "New batches", value: newlyStocked.length.toLocaleString(), hint: `received in the last ${expirySettings.newStockWindowDays} days`, color: "text-emerald-600 dark:text-emerald-400", icon: <PackagePlus size={15} /> },
              { label: "Units received", value: newlyStocked.reduce((s, r) => s + r.qty, 0).toLocaleString(), hint: "still on hand in fresh batches", color: "text-foreground", icon: <Package size={15} /> },
              { label: "Products involved", value: new Set(newlyStocked.map(r => r.product.id)).size.toLocaleString(), hint: "distinct products restocked", color: "text-foreground", icon: <Package size={15} /> },
            ].map(c => (
              <div key={c.label} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-muted-foreground">{c.label}</span>
                  <span className={c.color}>{c.icon}</span>
                </div>
                <p className={`text-2xl font-semibold tabular-nums tracking-tight ${c.color}`}>{c.value}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{c.hint}</p>
              </div>
            ))}
          </div>

          <div className="flex-shrink-0 flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
            {searchBox("Search newly stocked batches", "Search medicine, ID, category, or batch")}
          </div>

          {tableShell(
            filteredNewlyStocked.length,
            newlyStocked.length,
            newlyStocked.length === 0 ? "No newly stocked batches" : "No matching batches",
            newlyStocked.length === 0 ? `No batches were received in the last ${expirySettings.newStockWindowDays} days.` : "Try another search.",
            newlyStocked.length === 0,
            ["Product", "Category", "Qty", "Received", "Expiry", "Age"],
            filteredNewlyStocked.map(row => (
              <tr key={`${row.product.id}-${row.batch.batchId}`} className="border-b border-border/60 last:border-0 hover:bg-muted/20 transition-colors">
                <td className="px-5 py-3 min-w-[180px]">
                  <p className="text-sm font-medium text-foreground">{row.product.name}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">ID {row.product.id} · Batch {row.batch.batchId}</p>
                </td>
                <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{row.product.category || "—"}</td>
                <td className="px-4 py-3 text-sm font-medium text-foreground tabular-nums whitespace-nowrap">{row.qty.toLocaleString()} <span className="text-xs font-normal text-muted-foreground">units</span></td>
                <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap tabular-nums">{row.batch.receivedDate}</td>
                <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap tabular-nums">{row.batch.expiry ?? "—"}</td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:border-emerald-500/30 dark:text-emerald-300">
                    New · {row.daysOnShelf} day{row.daysOnShelf !== 1 ? "s" : ""} on shelf
                  </span>
                </td>
              </tr>
            ))
          )}
        </>
      )}

      {/* ── Old Stock tab ────────────────────────────────────────────────── */}
      {activeTab === "old" && (
        <>
          <div className="flex-shrink-0 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { label: "Old batches", value: oldStock.length.toLocaleString(), hint: `received more than ${expirySettings.newStockWindowDays} days ago, still sellable`, color: "text-foreground", icon: <Archive size={15} /> },
              { label: "Units aging", value: oldStock.reduce((s, r) => s + r.qty, 0).toLocaleString(), hint: "units held in older batches", color: "text-foreground", icon: <Package size={15} /> },
              { label: "Near expiry", value: oldStockNearExpiry.length.toLocaleString(), hint: "old batches within 90 days of expiry", color: "text-amber-600 dark:text-amber-400", icon: <Calendar size={15} /> },
            ].map(c => (
              <div key={c.label} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-muted-foreground">{c.label}</span>
                  <span className={c.color}>{c.icon}</span>
                </div>
                <p className={`text-2xl font-semibold tabular-nums tracking-tight ${c.color}`}>{c.value}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{c.hint}</p>
              </div>
            ))}
          </div>

          <div className="flex-shrink-0 flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
            {searchBox("Search old stock batches", "Search medicine, ID, category, or batch")}
          </div>

          {tableShell(
            filteredOldStock.length,
            oldStock.length,
            oldStock.length === 0 ? "No old stock" : "No matching batches",
            oldStock.length === 0 ? "Every sellable batch was received recently." : "Try another search.",
            oldStock.length === 0,
            ["Product", "Category", "Qty", "Received", "Shelf Age", "Expiry", "Status"],
            filteredOldStock.map(row => {
              const near = row.daysToExpiry !== null && row.daysToExpiry <= 30;
              const soon = row.daysToExpiry !== null && row.daysToExpiry > 30 && row.daysToExpiry <= 90;
              const badge = near
                ? "border-orange-200 bg-orange-500/10 text-orange-700 dark:border-orange-500/30 dark:text-orange-300"
                : soon
                ? "border-amber-200 bg-amber-500/10 text-amber-700 dark:border-amber-500/30 dark:text-amber-300"
                : "border-border bg-muted text-muted-foreground";
              const badgeLabel = near ? `Expires in ${row.daysToExpiry} days` : soon ? `Within 90 days (${row.daysToExpiry}d)` : "Sellable";
              return (
                <tr key={`${row.product.id}-${row.batch.batchId}`} className="border-b border-border/60 last:border-0 hover:bg-muted/20 transition-colors">
                  <td className="px-5 py-3 min-w-[180px]">
                    <p className="text-sm font-medium text-foreground">{row.product.name}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">ID {row.product.id} · Batch {row.batch.batchId}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{row.product.category || "—"}</td>
                  <td className="px-4 py-3 text-sm font-medium text-foreground tabular-nums whitespace-nowrap">{row.qty.toLocaleString()} <span className="text-xs font-normal text-muted-foreground">units</span></td>
                  <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap tabular-nums">{row.batch.receivedDate}</td>
                  <td className="px-4 py-3 text-xs tabular-nums whitespace-nowrap">{row.daysOnShelf} day{row.daysOnShelf !== 1 ? "s" : ""} on shelf</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap tabular-nums">{row.batch.expiry ?? "—"}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-medium ${badge}`}>{badgeLabel}</span>
                  </td>
                </tr>
              );
            })
          )}
        </>
      )}

      {/* ── Nearly Expired tab ───────────────────────────────────────────── */}
      {activeTab === "nearly_expired" && (
        <>
          {/* Summary cards — clickable sub-filter */}
          <div className="flex-shrink-0 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              {
                label: `Within ${expirySettings.expiryBlockDays} days`,
                count: nearlyWithin30.length,
                key: "within30" as const,
                hint: "critical — prioritise sales or return to supplier",
                color: "text-red-600 dark:text-red-400",
                border: "border-red-300 dark:border-red-500/40",
                ring: "ring-red-500/20",
                icon: <AlertTriangle size={15} />,
              },
              {
                label: `Within ${expirySettings.expiryBlockDays + 1}–${midThreshold} days`,
                count: nearlyWithin60.length,
                key: "within60" as const,
                hint: "urgent — plan promotions or early re-orders",
                color: "text-orange-600 dark:text-orange-400",
                border: "border-orange-200 dark:border-orange-500/30",
                ring: "ring-orange-500/15",
                icon: <AlertTriangle size={15} />,
              },
              {
                label: `Within ${midThreshold + 1}–${expirySettings.nearlyExpiryDays} days`,
                count: nearlyWithin90.length,
                key: "within90" as const,
                hint: "monitor — still sellable with normal throughput",
                color: "text-amber-600 dark:text-amber-400",
                border: "border-amber-200 dark:border-amber-500/30",
                ring: "ring-amber-500/15",
                icon: <Calendar size={15} />,
              },
            ].map(c => (
              <button
                key={c.key}
                type="button"
                aria-pressed={nearlyExpiryFilter === c.key}
                onClick={() => setNearlyExpiryFilter(prev => prev === c.key ? "all" : c.key)}
                className={`rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary/40 ${
                  nearlyExpiryFilter === c.key ? `${c.border} ring-2 ${c.ring}` : "border-border"
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-muted-foreground">{c.label}</span>
                  <span className={c.color}>{c.icon}</span>
                </div>
                <p className={`text-2xl font-semibold tabular-nums tracking-tight ${c.color}`}>{c.count}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{c.hint}</p>
              </button>
            ))}
          </div>

          {/* Search + filter chips */}
          <div className="flex-shrink-0 flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
            {searchBox("Search nearly expired batches", "Search medicine, ID, category, or batch")}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {([
                { label: "All", key: "all" as const,     count: nearlyExpired.length },
                { label: `≤ ${expirySettings.expiryBlockDays}d`,  key: "within30" as const, count: nearlyWithin30.length },
                { label: `≤ ${midThreshold}d`,  key: "within60" as const, count: nearlyWithin30.length + nearlyWithin60.length },
                { label: `≤ ${expirySettings.nearlyExpiryDays}d`,  key: "within90" as const, count: nearlyExpired.length },
              ] as const).map(f => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={nearlyExpiryFilter === f.key}
                  onClick={() => setNearlyExpiryFilter(f.key)}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                    nearlyExpiryFilter === f.key
                      ? "border-primary/30 bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f.label} <span className="ml-1 tabular-nums opacity-75">{f.count}</span>
                </button>
              ))}
            </div>
          </div>

          {tableShell(
            filteredNearlyExpired.length,
            nearlyExpired.length,
            nearlyExpired.length === 0 ? "No nearly expired batches" : "No matching batches",
            nearlyExpired.length === 0
              ? "No sellable batches are within 90 days of their expiry date."
              : "Try another search or adjust the filter.",
            nearlyExpired.length === 0,
            ["Product", "Category", "Qty on hand", "Expiry Date", "Days Left", "Urgency", ...(canManageStock ? [""] : [])],
            filteredNearlyExpired.map(row => {
              const days = row.daysToExpiry ?? 0;
              const isWithin30 = days <= expirySettings.expiryBlockDays;
              const isWithin60 = days > expirySettings.expiryBlockDays && days <= midThreshold;

              const urgencyBadge = isWithin30
                ? "border-red-200 bg-red-500/10 text-red-700 dark:border-red-500/30 dark:text-red-300"
                : isWithin60
                ? "border-orange-200 bg-orange-500/10 text-orange-700 dark:border-orange-500/30 dark:text-orange-300"
                : "border-amber-200 bg-amber-500/10 text-amber-700 dark:border-amber-500/30 dark:text-amber-300";

              const urgencyLabel = isWithin30
                ? `Critical — ≤ ${expirySettings.expiryBlockDays} days`
                : isWithin60
                ? `Urgent — ≤ ${midThreshold} days`
                : `Monitor — ≤ ${expirySettings.nearlyExpiryDays} days`;

              const daysColor = isWithin30
                ? "text-red-600 dark:text-red-400 font-semibold"
                : isWithin60
                ? "text-orange-600 dark:text-orange-400 font-medium"
                : "text-amber-600 dark:text-amber-400";

              const rowHighlight = isWithin30
                ? "bg-red-500/[0.03] hover:bg-red-500/[0.06]"
                : isWithin60
                ? "bg-orange-500/[0.03] hover:bg-orange-500/[0.06]"
                : "hover:bg-muted/20";

              return (
                <tr
                  key={`${row.product.id}-${row.batch.batchId}`}
                  className={`border-b border-border/60 last:border-0 transition-colors ${rowHighlight}`}
                >
                  {/* Product */}
                  <td className="px-5 py-3 min-w-[180px]">
                    <p className="text-sm font-medium text-foreground">{row.product.name}</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">ID {row.product.id} · Batch {row.batch.batchId}</p>
                  </td>
                  {/* Category */}
                  <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{row.product.category || "—"}</td>
                  {/* Qty */}
                  <td className="px-4 py-3 text-sm font-medium text-foreground tabular-nums whitespace-nowrap">
                    {row.qty.toLocaleString()} <span className="text-xs font-normal text-muted-foreground">units</span>
                  </td>
                  {/* Expiry date */}
                  <td className="px-4 py-3 text-sm font-medium text-foreground tabular-nums whitespace-nowrap">
                    {row.batch.expiry ?? "—"}
                  </td>
                  {/* Days left */}
                  <td className={`px-4 py-3 text-sm tabular-nums whitespace-nowrap ${daysColor}`}>
                    {days} day{days !== 1 ? "s" : ""}
                  </td>
                  {/* Urgency badge */}
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-medium ${urgencyBadge}`}>
                      {urgencyLabel}
                    </span>
                  </td>
                  {/* Action — inventory managers can open the product for review */}
                  {canManageStock && (
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onEditProduct(row.product)}
                        className="flex items-center gap-1.5 px-3 py-1.5 border border-border bg-background text-foreground rounded-lg text-xs font-medium hover:bg-muted transition-colors"
                      >
                        <Pencil size={12} />Review
                      </button>
                    </td>
                  )}
                </tr>
              );
            })
          )}
        </>
      )}

      {/* ── Expired Items tab ────────────────────────────────────────────── */}
      {activeTab === "expired" && (
        <>
          {/* Summary cards */}
          <div className="flex-shrink-0 grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { label: "Expired batches", value: expiredBatches.length.toLocaleString(), hint: "past expiry and still on hand", color: "text-red-600 dark:text-red-400", icon: <X size={15} /> },
              { label: "Units unusable", value: expiredBatches.reduce((s, r) => s + r.qty, 0).toLocaleString(), hint: "cannot be sold — remove from inventory", color: "text-red-600 dark:text-red-400", icon: <AlertTriangle size={15} /> },
              { label: "Products affected", value: new Set(expiredBatches.map(r => r.product.id)).size.toLocaleString(), hint: "distinct products holding expired stock", color: "text-foreground", icon: <Package size={15} /> },
            ].map(c => (
              <div key={c.label} className="rounded-xl border border-border bg-card p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-medium text-muted-foreground">{c.label}</span>
                  <span className={c.color}>{c.icon}</span>
                </div>
                <p className={`text-2xl font-semibold tabular-nums tracking-tight ${c.color}`}>{c.value}</p>
                <p className="text-[11px] text-muted-foreground mt-1">{c.hint}</p>
              </div>
            ))}
          </div>

          {/* Search + bulk remove */}
          <div className="flex-shrink-0 flex flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
            {searchBox("Search expired batches", "Search medicine, ID, category, or batch")}
            {canManageStock && expiredBatches.length > 0 && onRemoveExpiredBatch && (
              <button
                type="button"
                onClick={() => { setRemovingAll(true); setRemoveError(null); }}
                className="flex items-center gap-2 px-3 py-2 rounded-lg border border-red-300 bg-red-500/10 text-red-700 dark:border-red-500/40 dark:text-red-300 text-xs font-semibold hover:bg-red-500/20 transition-colors shrink-0"
              >
                <Trash2 size={13} />Remove all expired ({expiredBatches.length})
              </button>
            )}
          </div>

          {/* Confirm: remove single batch */}
          {removeTarget && (
            <div className="flex-shrink-0 rounded-xl border border-red-300 dark:border-red-500/40 bg-red-500/5 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <AlertTriangle size={16} className="shrink-0 text-red-600 dark:text-red-400" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground">Remove expired batch?</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Batch <span className="font-medium text-foreground">{removeTarget.batchId}</span> of <span className="font-medium text-foreground">{removeTarget.label}</span> will be permanently deleted from inventory. This cannot be undone.
                </p>
                {removeError && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{removeError}</p>}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={removeBusy}
                  onClick={() => { setRemoveTarget(null); setRemoveError(null); }}
                  className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={removeBusy}
                  onClick={() => doRemove(removeTarget.productId, removeTarget.batchId)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors disabled:opacity-50"
                >
                  {removeBusy ? "Removing…" : <><Trash2 size={12} />Remove</>}
                </button>
              </div>
            </div>
          )}

          {/* Confirm: remove ALL */}
          {removingAll && (
            <div className="flex-shrink-0 rounded-xl border border-red-300 dark:border-red-500/40 bg-red-500/5 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
              <AlertTriangle size={16} className="shrink-0 text-red-600 dark:text-red-400" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground">Remove all {expiredBatches.length} expired batch{expiredBatches.length !== 1 ? "es" : ""}?</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Every expired batch across all affected products will be permanently deleted from inventory. This cannot be undone.
                </p>
                {removeError && <p className="text-xs text-red-600 dark:text-red-400 mt-1">{removeError}</p>}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={removeBusy}
                  onClick={() => { setRemovingAll(false); setRemoveError(null); }}
                  className="px-3 py-1.5 rounded-lg border border-border text-xs font-medium text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={removeBusy}
                  onClick={doRemoveAll}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors disabled:opacity-50"
                >
                  {removeBusy ? "Removing…" : <><Trash2 size={12} />Remove all</>}
                </button>
              </div>
            </div>
          )}

          {tableShell(
            filteredExpired.length,
            expiredBatches.length,
            expiredBatches.length === 0 ? "No expired batches" : "No matching batches",
            expiredBatches.length === 0 ? "No on-hand batch is past its expiry date." : "Try another search.",
            expiredBatches.length === 0,
            ["Product", "Category", "Qty on hand", "Expiry Date", "Expired Since", "Status", ...(canManageStock && onRemoveExpiredBatch ? [""] : [])],
            filteredExpired.map(row => (
              <tr key={`${row.product.id}-${row.batch.batchId}`} className="border-b border-border/60 last:border-0 hover:bg-muted/20 transition-colors">
                {/* Product */}
                <td className="px-5 py-3 min-w-[180px]">
                  <p className="text-sm font-medium text-foreground">{row.product.name}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">ID {row.product.id} · Batch {row.batch.batchId}</p>
                </td>
                {/* Category */}
                <td className="px-4 py-3 text-xs text-muted-foreground whitespace-nowrap">{row.product.category || "—"}</td>
                {/* Qty */}
                <td className="px-4 py-3 text-sm font-medium text-foreground tabular-nums whitespace-nowrap">
                  {row.qty.toLocaleString()} <span className="text-xs font-normal text-muted-foreground">units</span>
                </td>
                {/* Expiry date */}
                <td className="px-4 py-3 text-sm font-medium text-foreground tabular-nums whitespace-nowrap">{row.batch.expiry ?? "—"}</td>
                {/* Expired since */}
                <td className="px-4 py-3 whitespace-nowrap">
                  <span className="inline-flex rounded-full border border-red-200 bg-red-500/10 px-2.5 py-1 text-xs font-semibold tabular-nums text-red-700 dark:border-red-500/30 dark:text-red-300">
                    {row.daysSinceExpiry} day{row.daysSinceExpiry !== 1 ? "s" : ""} ago
                  </span>
                </td>
                {/* Status */}
                <td className="px-4 py-3 whitespace-nowrap">
                  <span className="inline-flex rounded-full border border-red-200 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-700 dark:border-red-500/30 dark:text-red-300">Expired</span>
                </td>
                {/* Actions — only inventory managers who have the remove callback */}
                {canManageStock && onRemoveExpiredBatch && (
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRemoveTarget({
                          productId: row.product.id,
                          batchId: row.batch.batchId,
                          label: row.product.name,
                        })}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-300 bg-red-500/10 text-red-700 dark:border-red-500/40 dark:text-red-300 text-xs font-semibold hover:bg-red-500/20 transition-colors"
                        title={`Remove expired batch ${row.batch.batchId} from inventory`}
                      >
                        <Trash2 size={12} />Remove
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))
          )}
        </>
      )}
      </div>{/* end scrollable content */}
    </div>
  );
});

export default StockAlertsPage;
