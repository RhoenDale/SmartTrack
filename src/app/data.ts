// ─── Types ────────────────────────────────────────────────────────────────────

export type UserRole    = "admin/owner" | "admin" | "inventory_manager" | "cashier";
export type Page        = "dashboard" | "inventory" | "transactions" | "analytics" | "users" | "stock-alerts" | "reports" | "returns" | "financial" | "purchases" | "activity-log" | "recycle-bin";
export type StockStatus = "out_of_stock" | "critical" | "low" | "moderate" | "good";
export type TxStatus    = "completed";
export type TxType      = "sale" | "return" | "adjustment";

export interface AuthUser {
  id:        string;
  name:      string;
  role:      UserRole;
  roles?:    string[];
  initials:  string;
  position:  string;
  email:     string;
  status:    "active" | "inactive";
}

export interface ProductBatch {
  batchId:        string;   // e.g. "P001-B1"
  qty:            number;   // current remaining units (decreases via FIFO deductions)
  originalQty?:   number;   // qty at time of receipt — used to compute units sold per batch
  expiry:         string | null;   // "MM/DD/YYYY", or null when no expiry applies
  expiryDate:     string | null;   // "YYYY-MM-DD" from API, or null when no expiry applies
  receivedDate:   string;   // "MM/DD/YYYY"
  receivedDateIso?: string;  // "YYYY-MM-DD" from API
  expired?:       boolean;  // true when the batch is past its expiry date
  batchTotalCost?: number | null; // total paid to supplier for this batch
  unitCost?:       number | null; // batchTotalCost / original qty
}

export interface Product {
  id:           string;
  barcode?:     string | null;
  name:         string;
  category:     string;
  categories?:  string[];
  supplier:     string;
  stock:        number;      // computed: sum of batch qty
  reorder:      number;
  price:        number;      // VAT-inclusive selling price
  sale_price?:  number | null;
  salePrice?:   number | null; // alias used in UI
  unitLabel?:   string;
  unitsPerPack?: number;
  packPrice?:   number | null;
  expiry:       string;      // earliest expiry of non-expired batches, "MM/DD/YYYY"
  status:       StockStatus;
  sellableStock?: number;    // units in batches that have not expired
  expiredQty?:  number;      // units sitting in expired batches
  expiredBatchCount?: number;
  earliestExpiredExpiry?: string | null;
  batches:      ProductBatch[];
}

export interface Transaction {
  id:                string;
  type:              TxType;
  saleGroupId?:      string | null;
  cartItems?:        Transaction[];
  product:           string;  // product name
  productId?:        string;
  qty:               number;
  saleQty?:          number;
  saleUnit?:         string;
  unitsPerSale?:     number;
  amount:            number;  // total paid by customer
  discountAmount?:   number;
  preTaxAmount?:     number;  // net of VAT (taxable base)
  taxAmount?:        number;  // VAT collected
  taxRate?:          number | null;  // e.g. 0.12 or 0 if exempt
  staffId?:          string | null;
  customerVatExempt?: boolean;
  customerExemptionType?: string | null;
  customerIdNumber?: string | null;
  staff:             string;
  date:              string;  // "MM/DD/YYYY HH:MM"
  status:            TxStatus;
  note?:             string;
  returnedTxId?:     string;
  batchesConsumed?:  { batchId: string; expiry: string | null; qty: number }[];
  adjustmentReason?: string;
  damagedQty?:       number;
}

export function groupCartTransactions(transactions: Transaction[]): Transaction[] {
  const result: Transaction[] = [];
  const groupedBySaleId = new Map<string, Transaction[]>();

  for (const transaction of transactions) {
    if (transaction.type === "sale" && transaction.saleGroupId) {
      let list = groupedBySaleId.get(transaction.saleGroupId);
      if (!list) {
        list = [];
        groupedBySaleId.set(transaction.saleGroupId, list);
      }
      list.push(transaction);
    }
  }

  const emittedGroupIds = new Set<string>();

  for (const transaction of transactions) {
    if (transaction.type !== "sale" || !transaction.saleGroupId) {
      result.push(transaction);
      continue;
    }
    if (emittedGroupIds.has(transaction.saleGroupId)) continue;

    emittedGroupIds.add(transaction.saleGroupId);
    const cartItems = groupedBySaleId.get(transaction.saleGroupId) ?? [transaction];
    let amount = 0;
    let preTaxAmount = 0;
    let taxAmount = 0;
    let discountAmount = 0;
    let qty = 0;
    let customerVatExempt = false;
    let customerExemptionType: string | null = null;
    let customerIdNumber: string | null = null;
    let discountNote: string | undefined;
    const taxRates = new Set<number>();

    for (const item of cartItems) {
      qty += item.qty;
      amount += item.amount ?? 0;
      preTaxAmount += item.preTaxAmount ?? 0;
      taxAmount += item.taxAmount ?? 0;
      discountAmount += item.discountAmount ?? 0;
      taxRates.add(item.taxRate ?? 0);
      if (item.customerVatExempt) customerVatExempt = true;
      if (!customerExemptionType && item.customerExemptionType) customerExemptionType = item.customerExemptionType;
      if (!customerIdNumber && item.customerIdNumber) customerIdNumber = item.customerIdNumber;
      if (!discountNote && item.note?.startsWith("Customer discount:")) discountNote = item.note;
    }

    result.push({
      ...transaction,
      id: transaction.saleGroupId,
      product: `Cart · ${cartItems.length} product${cartItems.length === 1 ? "" : "s"}`,
      qty,
      saleQty: undefined,
      saleUnit: "unit",
      amount,
      preTaxAmount,
      taxAmount,
      discountAmount,
      taxRate: taxRates.size === 1 ? [...taxRates][0] : null,
      customerVatExempt,
      customerExemptionType,
      customerIdNumber,
      note: discountNote ?? transaction.note,
      cartItems,
    });
  }

  return result;
}

export interface StaffMember {
  id:        string;
  name:      string;
  role:      string;
  roles?:    string[];
  email:     string;
  position?: string;
  status:    "active" | "inactive";
  lastLogin: string;
  initials:  string;
}

export function hasUserRole(user: { role?: string; roles?: readonly string[] }, role: string): boolean {
  return user.role ? user.role === role : Boolean(user.roles?.includes(role));
}

export interface Notification {
  id:        number;
  type:      "alert" | "order" | "info";
  title:     string;
  body:      string;
  time:      string;
  read:      boolean;
  productId?: string;
}

// ─── Role constants & types ───────────────────────────────────────────────────

export interface CustomRole {
  id: string;
  name: string;
  description?: string;
  permissions: string[];
  isSystem?: boolean;
  userCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface PermissionModule {
  id: string;
  name: string;
  description: string;
  category: string;
}

export const PERMISSION_MODULES: PermissionModule[] = [
  { id: "dashboard",    name: "Dashboard",          description: "Store overview, daily stats, and revenue metrics", category: "Core" },
  { id: "inventory",    name: "Inventory",          description: "Medicine stock catalog, batches, & unit pricing", category: "Stock" },
  { id: "stock-alerts", name: "Stock Alerts",       description: "Low stock, critical alerts, and expiry monitors", category: "Stock" },
  { id: "transactions", name: "Transactions / POS", description: "Cashier checkout, sales orders, & receipt printing", category: "Sales" },
  { id: "analytics",    name: "Analytics",          description: "Sales trends, top selling products, & charts", category: "Sales" },
  { id: "reports",      name: "Reports",            description: "Export financial & inventory summaries to CSV", category: "Reporting" },
  { id: "returns",      name: "Returns",             description: "Customer returns, inspections, and damaged stock write-offs", category: "Operations" },
  { id: "financial",    name: "Financial",          description: "Revenue, profit tracking, & tax settings", category: "Management" },
  { id: "purchases",    name: "Purchase Orders",    description: "Supplier purchase orders & inventory receiving", category: "Operations" },
  { id: "users",        name: "Users & Staff",      description: "Staff accounts, custom roles, & permission tables", category: "Management" },
];

export const ROLES = ["admin/owner", "admin", "inventory_manager", "cashier"] as const;

export const ROLE_LABELS: Record<string, string> = {
  "admin/owner":       "Admin / Owner",
  "admin":             "Admin",
  "inventory_manager": "Inventory Manager",
  "cashier":           "Cashier / Pharmacist",
};

// ─── Chart seed colours ───────────────────────────────────────────────────────

export const PIE_COLORS = ["#0d9488", "#06b6d4", "#8b5cf6", "#f59e0b", "#94a3b8"];

// ─── Pure utility functions (no data dependencies) ───────────────────────────

/** Parse expiry strings into a Date for comparison. */
export function parseExpiry(expiry: string): Date {
  const normalized = expiry.trim();
  const mmddyyyy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/;
  const yyyymmdd = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

  const m1 = normalized.match(mmddyyyy);
  if (m1) return new Date(`${m1[3]}-${m1[1].padStart(2,"0")}-${m1[2].padStart(2,"0")}`);

  const m2 = normalized.match(yyyymmdd);
  if (m2) return new Date(`${m2[1]}-${m2[2].padStart(2,"0")}-${m2[3].padStart(2,"0")}`);

  return new Date(normalized);
}

export function formatExpiryString(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${mm}/${dd}/${date.getFullYear()}`;
}

export function formatExpiryInputValue(expiry: string): string {
  const date = parseExpiry(expiry);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}

/** Sort batches by received date ascending (FIFO). */
export function sortBatchesFIFO(batches: ProductBatch[]): ProductBatch[] {
  const active: { batch: ProductBatch; time: number }[] = [];
  for (const b of batches) {
    if (b.qty <= 0) continue;
    active.push({ batch: b, time: parseExpiry(b.receivedDate).getTime() });
  }
  active.sort((a, b) => a.time - b.time);
  return active.map(item => item.batch);
}

/** Sort batches by expiry date ascending — earliest first. */
export function sortBatchesByExpiry(batches: ProductBatch[]): ProductBatch[] {
  const active: { batch: ProductBatch; time: number }[] = [];
  for (const b of batches) {
    if (b.qty <= 0) continue;
    let time = Number.POSITIVE_INFINITY;
    if (b.expiry && b.expiry !== "—") {
      const parsed = parseExpiry(b.expiry).getTime();
      if (!Number.isNaN(parsed)) time = parsed;
    }
    active.push({ batch: b, time });
  }
  active.sort((a, b) => a.time - b.time);
  return active.map(item => item.batch);
}

export function getEarliestExpiry(batches: ProductBatch[]): string {
  const active = sortBatchesByExpiry(batches);
  return active.find(batch => batch.expiry)?.expiry ?? "—";
}

export function getTotalStock(batches: ProductBatch[]): number {
  return batches.reduce((sum, b) => sum + b.qty, 0);
}

/** Start of the current local day, in milliseconds. */
export function startOfToday(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** True when a batch is past its expiry date (batches without expiry never expire). */
export function batchIsExpired(batch: ProductBatch, today = startOfToday()): boolean {
  if (batch.expired === true) return true;
  if (!batch.expiryDate) return false;
  const t = parseExpiry(batch.expiryDate).getTime();
  return Number.isFinite(t) && t < today;
}

/** Units held in batches that have not expired — the stock that can still be sold. */
export function getSellableStock(product: Pick<Product, "batches" | "stock" | "sellableStock">): number {
  const live = (product.batches ?? []).filter(b => b.qty > 0);
  if (live.length === 0) return 0;
  const today = startOfToday();
  return live.reduce((sum, b) => (batchIsExpired(b, today) ? sum : sum + b.qty), 0);
}

/** Units held in batches that already expired — unusable until the batch is cleared. */
export function getExpiredQty(product: Pick<Product, "batches" | "expiredQty">): number {
  const live = (product.batches ?? []).filter(b => b.qty > 0);
  if (live.length === 0) return product.expiredQty ?? 0;
  const today = startOfToday();
  return live.reduce((sum, b) => (batchIsExpired(b, today) ? sum + b.qty : sum), 0);
}

/** Receipt time of a batch, used to tell newly stocked items from old stock. */
export function batchReceivedTime(batch: ProductBatch): number {
  const source = batch.receivedDateIso ?? batch.receivedDate;
  const t = parseExpiry(source).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** Expiry time of a batch, or null when the batch has no expiry date. */
export function batchExpiryTime(batch: ProductBatch): number | null {
  if (!batch.expiryDate) return null;
  const t = parseExpiry(batch.expiryDate).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Stock tier derived from sellable units — mirrors the backend rule. */
export function computeStockTier(stock: number, reorderUnits: number): StockStatus {
  if (stock <= 0) return "out_of_stock";
  if (reorderUnits <= 0) return "good";
  if (stock < reorderUnits * 0.4) return "critical";
  if (stock < reorderUnits) return "low";
  if (stock < reorderUnits * 1.5) return "moderate";
  return "good";
}


export function getReorderUnits(product: Pick<Product, "reorder" | "unitsPerPack">): number {
  return product.reorder * Math.max(1, product.unitsPerPack ?? 1);
}

/** Normalize a product from the API — ensures salePrice alias and expiryDate as Date. */
export function normalizeProduct(p: Product): Product {
  return {
    ...p,
    id: String(p.id),
    barcode: p.barcode ?? (p as any).barcode ?? null,
    salePrice:    p.sale_price    ?? p.salePrice    ?? undefined,
    unitLabel:    p.unitLabel ?? (p as any).unit_label ?? "unit",
    unitsPerPack: Number(p.unitsPerPack ?? (p as any).units_per_pack ?? 1),
    packPrice:    p.packPrice ?? (p as any).pack_price ?? null,
    batches: (p.batches ?? []).map(b => ({
      ...b,
      originalQty:    b.originalQty    ?? b.qty,
      expiryDate:     b.expiryDate     ?? b.expiry ?? null,
      batchTotalCost: b.batchTotalCost ?? null,
      unitCost:       b.unitCost       ?? null,
    })),
  };
}

export function computeSMA(values: number[], window: number): number {
  if (values.length === 0 || window <= 0) return 0;
  const slice = values.slice(-window);
  return slice.reduce((s, v) => s + v, 0) / slice.length;
}

export function estimateEOQ(
  annualDemand: number, avgUnitCost: number,
  orderCost = 120, holdingRate = 0.2
): number {
  if (annualDemand <= 0 || avgUnitCost <= 0) return 0;
  const holdingCost = Math.max(0.2, avgUnitCost * holdingRate);
  return Math.max(0, Math.round(Math.sqrt((2 * annualDemand * orderCost) / holdingCost)));
}

const SHORT_MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export function getMonthlyDemand(transactions: Transaction[]): { month: string; demand: number }[] {
  const map = new Map<number, number>();
  let minIdx = Number.POSITIVE_INFINITY;
  let maxIdx = Number.NEGATIVE_INFINITY;

  for (const tx of transactions) {
    if (tx.type !== "sale") continue;
    let monthIdx = -1;
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(tx.date);
    if (m) {
      const mo = Number(m[1]);
      const dy = Number(m[2]);
      const yr = Number(m[3]);
      if (mo >= 1 && mo <= 12 && dy >= 1 && dy <= 31) {
        monthIdx = yr * 12 + (mo - 1);
      }
    }
    if (monthIdx < 0) {
      const d = new Date(tx.date);
      if (Number.isNaN(d.getTime())) continue;
      monthIdx = d.getFullYear() * 12 + d.getMonth();
    }
    if (monthIdx < minIdx) minIdx = monthIdx;
    if (monthIdx > maxIdx) maxIdx = monthIdx;
    map.set(monthIdx, (map.get(monthIdx) ?? 0) + tx.qty);
  }

  if (!Number.isFinite(minIdx) || !Number.isFinite(maxIdx)) return [];

  const result: { month: string; demand: number }[] = [];
  for (let idx = minIdx; idx <= maxIdx; idx++) {
    const year = Math.floor(idx / 12);
    const month = idx % 12;
    result.push({
      month: `${SHORT_MONTH_NAMES[month]} ${year}`,
      demand: map.get(idx) ?? 0,
    });
  }
  return result;
}

/** FIFO deduction — client-side preview only (actual deduction happens on server). */
export function deductFIFO(
  batches: ProductBatch[], qty: number
): { updatedBatches: ProductBatch[]; consumed: { batchId: string; expiry: string | null; qty: number }[] } {
  const sorted = sortBatchesFIFO(batches);
  const available = sorted.reduce((s, b) => s + b.qty, 0);
  if (qty > available) throw new Error(`Insufficient stock. Requested: ${qty}, Available: ${available}`);

  let remaining = qty;
  const consumed: { batchId: string; expiry: string | null; qty: number }[] = [];
  const updated = sorted.map(b => {
    if (remaining <= 0) return b;
    const take = Math.min(b.qty, remaining);
    remaining -= take;
    if (take > 0) consumed.push({ batchId: b.batchId, expiry: b.expiry, qty: take });
    return { ...b, qty: b.qty - take };
  });

  return { updatedBatches: updated.filter(b => b.qty > 0), consumed };
}

// ─── VAT / Tax utilities (Philippine BIR — 12% standard rate) ────────────────

export const VAT_RATE        = 0.12;   // 12% standard VAT
export const VAT_DIVISOR     = 1.12;   // used to extract VAT from inclusive price
export const VAT_RATE_LABEL  = "12%";

export interface TaxBreakdown {
  preTax:     number;  // net amount before VAT  (amount / 1.12)
  tax:        number;  // VAT amount             (amount - preTax)
  total:      number;  // final sale total       (= amount)
  rate:       number;  // 0.12 or 0 if exempt
  isExempt:   boolean;
}

/**
 * Compute VAT breakdown from a VAT-inclusive total.
 * Philippine BIR: prices are quoted VAT-inclusive; pre-tax = total ÷ 1.12.
 */
export function computeTax(total: number, isVatExempt = false): TaxBreakdown {
  if (isVatExempt) {
    return { preTax: total, tax: 0, total, rate: 0, isExempt: true };
  }
  const preTax = round2(total / VAT_DIVISOR);
  const tax    = round2(total - preTax);
  return { preTax, tax, total, rate: VAT_RATE, isExempt: false };
}

/** Compute tax breakdown for a product + quantity. */
export function computeSaleTax(product: Product, qty: number): TaxBreakdown {
  const unitPrice = product.salePrice ?? product.price;
  const total     = round2(unitPrice * qty);
  return computeTax(total, false); // VAT-exempt is sale-level (SC/PWD discount), not per-product
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
