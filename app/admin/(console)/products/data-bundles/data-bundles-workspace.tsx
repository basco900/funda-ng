"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  button,
  card,
  PageHeader,
  SectionTitle,
  StatBand,
  StatusBadge,
} from "@/components/admin/kit";
import {
  FilterPicker,
  PurchaseStatusFilter,
  Segmented,
  statusOptionsFrom,
} from "@/components/admin/list-controls";
import type { PurchaseFilter } from "@/lib/admin/purchases";
import { cn } from "@/lib/utils";
import {
  checkSingleDataBundleHealth,
  deleteDataBundle,
  runDataBundleHealthCheck,
  runProviderRequeryNow,
  syncAllDataProviders,
  toggleDataBundleStatus,
} from "../../actions";
import AdminIcon from "../../admin-icon";
import { AdminConfirm } from "../../admin-ui";
import ExportAction from "../../export-action";
import styles from "../../../admin.module.css";
import DataBundleModal from "./data-bundle-modal";
import {
  bundlePlan,
  dataLabel,
  networks,
  parseSearchTokens,
  pickOne,
  type Bundle,
  type Category,
  type Offer,
  type ProductProviderOffer,
  type Provider,
} from "./data-bundle-utils";

const durationTones: Array<[RegExp, string]> = [
  [/dai|day/i, "#f59e0b"],
  [/week/i, "#0ea5e9"],
  [/month/i, "#10b981"],
];

function DurationDot({ name }: { name: string }) {
  const tone = durationTones.find(([pattern]) => pattern.test(name))?.[1] ?? "#6366f1";
  return (
    <span className="inline-flex items-center gap-1.5 font-semibold capitalize" style={{ color: `color-mix(in srgb, ${tone} 55%, var(--color-zinc-900))` }}>
      <span aria-hidden="true" className="size-[7px] rounded-full" style={{ background: tone }} />
      {name}
    </span>
  );
}

/** The bundle's data size on its network's colour. */
function SizeTile({ bundle, offers }: { bundle: Bundle; offers: Offer[] }) {
  const network = networks.find((item) => item.value === bundle.network?.toLowerCase());
  const color = network?.color ?? "var(--a-primary)";
  return (
    <span
      className="grid h-11 w-[68px] shrink-0 place-items-center rounded-[9px] text-[14.5px] font-bold tracking-[-0.03em] tabular-nums"
      style={{
        background: `linear-gradient(135deg, color-mix(in srgb, ${color} 34%, var(--a-surface)), color-mix(in srgb, ${color} 16%, var(--a-surface)))`,
        color: `color-mix(in srgb, ${color} 38%, var(--color-zinc-950))`,
      }}
    >
      {dataLabel(bundlePlan(bundle, offers))}
    </span>
  );
}

type DataCoupon = {
  id: string;
  code: string;
  discount_type: string;
  discount_value: number;
  max_discount?: number | null;
  service_type: string;
  used_count?: number;
  max_uses?: number | null;
};
type DataAnalyticsSummary = {
  revenue30d: number;
  supplierCost30d: number;
  grossProfit30d: number;
  cashbackCost30d: number;
  discountCost30d: number;
  totalOrders30d: number;
  successfulCount: number;
  failedCount: number;
  pendingCount: number;
  successRate: number;
  byNetwork: Array<{ network: string; total: number; success: number; revenue: number; profit: number }>;
  byProvider: Array<{ providerId: string; name: string; total: number; success: number; revenue: number; profit: number }>;
};

const EMPTY_ANALYTICS: DataAnalyticsSummary = {
  revenue30d: 0,
  supplierCost30d: 0,
  grossProfit30d: 0,
  cashbackCost30d: 0,
  discountCost30d: 0,
  totalOrders30d: 0,
  successfulCount: 0,
  failedCount: 0,
  pendingCount: 0,
  successRate: 0,
  byNetwork: [],
  byProvider: [],
};

const money = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 });

export default function DataBundlesWorkspace({
  providers,
  offers,
  bundles,
  categories,
  productOffers = [],
  recentPurchases = [],
  purchaseFilter,
  cashbackEnabled = true,
  activeCoupons = [],
  analytics = EMPTY_ANALYTICS,
}: {
  providers: Provider[];
  offers: Offer[];
  bundles: Bundle[];
  categories: Category[];
  productOffers?: ProductProviderOffer[];
  recentPurchases?: Record<string, unknown>[];
  purchaseFilter?: PurchaseFilter;
  cashbackEnabled?: boolean;
  activeCoupons?: DataCoupon[];
  analytics?: DataAnalyticsSummary;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<"inventory" | "purchases" | "analytics">(
    purchaseFilter?.status ? "purchases" : "inventory",
  );

  // Add Studio state
  const [studioOpen, setStudioOpen] = useState(false);

  // Directory filters
  const [tableNetwork, setTableNetwork] = useState("all");
  const [tableCategory, setTableCategory] = useState("all");
  const [tableQuery, setTableQuery] = useState("");
  const [tableStatus, setTableStatus] = useState("");
  const statusOptions = useMemo(() => statusOptionsFrom(bundles, (bundle) => bundle.status), [bundles]);

  const [editingBundle, setEditingBundle] = useState<Bundle | null>(null);

  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [busyTxId, setBusyTxId] = useState<string | null>(null);
  const [busyBundleId, setBusyBundleId] = useState<string | null>(null);
  const [deletingBundle, setDeletingBundle] = useState<Bundle | null>(null);
  const [syncing, startSync] = useTransition();
  const [checkingHealth, startHealthCheck] = useTransition();
  const [opPending, startOp] = useTransition();

  const offersByProduct = useMemo(() => {
    const map = new Map<string, ProductProviderOffer[]>();
    for (const po of productOffers) {
      if (po.status !== "active") continue;
      const list = map.get(po.product_id) ?? [];
      list.push(po);
      map.set(po.product_id, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => a.priority - b.priority);
    }
    return map;
  }, [productOffers]);

  const publishedNetworks = [{ value: "all", label: "All" }, ...networks];

  const availableTableCategories = useMemo(() => {
    if (tableNetwork === "all") {
      const seen = new Set<string>();
      const list: { slug: string; name: string }[] = [];
      categories.forEach((cat) => {
        if (!seen.has(cat.slug.toLowerCase())) {
          seen.add(cat.slug.toLowerCase());
          list.push({ slug: cat.slug, name: cat.name });
        }
      });
      return list;
    }
    return categories.filter((c) => c.network_slug.toLowerCase() === tableNetwork.toLowerCase());
  }, [categories, tableNetwork]);

  function getBundleCategory(bundle: Bundle) {
    if (bundle.metadata?.category) {
      const found = categories.find((c) => c.slug.toLowerCase() === bundle.metadata?.category?.toLowerCase());
      return found ? found.name : bundle.metadata.category;
    }
    if (bundle.description) {
      const parts = bundle.description.split("·").map((s) => s.trim());
      if (parts.length >= 2) {
        const found = categories.find((c) => c.slug.toLowerCase() === parts[1].toLowerCase());
        return found ? found.name : parts[1];
      }
    }
    return "General";
  }

  function getNetworkBundleCount(net: string) {
    if (net === "all") return bundles.length;
    return bundles.filter((b) => b.network?.toLowerCase() === net.toLowerCase()).length;
  }

  function getCategoryBundleCount(catSlug: string) {
    return bundles.filter((b) => {
      if (tableNetwork !== "all" && b.network?.toLowerCase() !== tableNetwork.toLowerCase()) return false;
      if (catSlug === "all") return true;
      const cat = b.metadata?.category?.toLowerCase();
      const desc = b.description?.toLowerCase() ?? "";
      return cat === catSlug.toLowerCase() || desc.includes(catSlug.toLowerCase());
    }).length;
  }

  const visibleBundles = useMemo(() => {
    return bundles.filter((bundle) => {
      if (tableStatus && bundle.status !== tableStatus) return false;
      if (tableNetwork !== "all" && bundle.network?.toLowerCase() !== tableNetwork.toLowerCase()) return false;
      if (tableCategory !== "all") {
        const cat = bundle.metadata?.category?.toLowerCase();
        const desc = (bundle.description ?? "").toLowerCase();
        if (cat !== tableCategory.toLowerCase() && !desc.includes(tableCategory.toLowerCase())) return false;
      }
      if (tableQuery.trim()) {
        const terms = parseSearchTokens(tableQuery);
        const searchIndex = `${bundle.name} ${bundle.description ?? ""} ${bundle.network ?? ""} ${bundle.validity ?? ""} ${bundle.provider_product_code ?? ""}`.toLowerCase();
        if (!terms.every((term) => searchIndex.includes(term))) return false;
      }
      return true;
    });
  }, [bundles, tableNetwork, tableCategory, tableQuery, tableStatus]);

  function syncAll() {
    startSync(async () => {
      const result = await syncAllDataProviders();
      setNotice({ tone: result.ok ? "success" : "error", text: result.message });
      if (result.ok) router.refresh();
    });
  }

  function quickToggleStatus(bundle: Bundle) {
    const nextStatus = bundle.status === "active" ? "disabled" : "active";
    setBusyBundleId(bundle.id);
    startOp(async () => {
      try {
        const result = await toggleDataBundleStatus({ id: bundle.id, status: nextStatus });
        setNotice({ tone: result.ok ? "success" : "error", text: result.message });
        if (result.ok) router.refresh();
      } finally {
        setBusyBundleId(null);
      }
    });
  }

  function confirmDelete(bundle: Bundle) {
    setBusyBundleId(bundle.id);
    startOp(async () => {
      try {
        const result = await deleteDataBundle({ id: bundle.id });
        setNotice({ tone: result.ok ? "success" : "error", text: result.message });
        if (result.ok) router.refresh();
      } finally {
        setBusyBundleId(null);
        setDeletingBundle(null);
      }
    });
  }

  function quickRequeryTx(transactionId: string) {
    setBusyTxId(transactionId);
    startOp(async () => {
      try {
        const result = await runProviderRequeryNow({
          transactionId,
          reason: "Requeried directly from Data Bundles workspace.",
        });
        setNotice({ tone: result.ok ? "success" : "error", text: result.message });
        router.refresh();
      } finally {
        setBusyTxId(null);
      }
    });
  }

  function bundleHealthDisplay(bundle: Bundle) {
    const h = bundle.metadata?.health;
    const effective = h?.overrideStatus && h.overrideStatus !== "auto" ? h.overrideStatus : (h?.status ?? "unverified");
    const rate = typeof h?.successRate === "number" ? `${h.successRate}%` : null;
    const total = typeof h?.recentTotal === "number" && h.recentTotal > 0 ? `${h.recentTotal} tx` : null;
    const statsSub = [rate, total].filter(Boolean).join(" · ");

    if (effective === "outage") {
      return {
        label: h?.catalogueAvailable === false ? "Missing in Sync" : "Unavailable",
        badgeClass: "bg-rose-50 text-rose-700",
        dotClass: "bg-rose-500",
        sub: h?.lastError || statsSub || "Suspended from customer checkout",
      };
    }
    if (effective === "degraded") {
      return {
        label: "Degraded",
        badgeClass: "bg-amber-50 text-amber-700",
        dotClass: "bg-amber-500",
        sub: h?.lastError || statsSub || "Elevated failure rate",
      };
    }
    if (effective === "advisory") {
      return {
        label: "SIM Advisory",
        badgeClass: "bg-sky-50 text-sky-700",
        dotClass: "bg-sky-500",
        sub: h?.customNotice || h?.lastError || "Eligible subscriber SIMs only",
      };
    }
    if (effective === "healthy") {
      return {
        label: "Verified",
        badgeClass: "bg-emerald-50 text-emerald-700",
        dotClass: "bg-emerald-500",
        sub: statsSub || "Live catalogue verified",
      };
    }
    return {
      label: "Unchecked",
      badgeClass: "bg-zinc-100 text-zinc-600",
      dotClass: "bg-zinc-400",
      sub: "Run health check",
    };
  }

  function runHealthCheck() {
    startHealthCheck(async () => {
      const result = await runDataBundleHealthCheck();
      setNotice({ tone: result.ok ? "success" : "error", text: result.message });
      router.refresh();
    });
  }

  function runSingleHealthCheck(productId: string) {
    setBusyBundleId(productId);
    startOp(async () => {
      try {
        const result = await checkSingleDataBundleHealth({ productId });
        setNotice({ tone: result.ok ? "success" : "error", text: result.message });
        router.refresh();
      } finally {
        setBusyBundleId(null);
      }
    });
  }

  function closeEditor() {
    setStudioOpen(false);
    setEditingBundle(null);
  }

  const activeBundleCount = bundles.filter((b) => b.status === "active").length;

  return (
    <div className="space-y-6 pb-12">
      <PageHeader
        title="Data Bundles"
        actions={
          <>
            <button
              type="button"
              className={button.secondary}
              disabled={checkingHealth}
              onClick={runHealthCheck}
            >
              <AdminIcon name="health" className={cn(checkingHealth && "animate-pulse")} />
              {checkingHealth ? "Checking…" : "Check health"}
            </button>
            <button
              type="button"
              className={button.secondary}
              disabled={syncing}
              onClick={syncAll}
            >
              <AdminIcon name="refresh" className={cn(syncing && "animate-spin")} />
              {syncing ? "Syncing…" : "Sync providers"}
            </button>
            <ExportAction source="service_products" />
            <button type="button" className={button.primary} onClick={() => setStudioOpen(true)}>
              <AdminIcon name="plus" />
              Add bundle
            </button>
          </>
        }
      />

      <StatBand
        stats={[
          { label: "30d success rate", value: `${analytics.successRate}%`, ring: analytics.successRate },
          { label: "30d sales volume", value: money.format(analytics.revenue30d), icon: "wallet", tone: "violet" },
          {
            label: "30d net profit",
            value: money.format(analytics.grossProfit30d),
            icon: analytics.grossProfit30d < 0 ? "trendDown" : "trendUp",
            tone: analytics.grossProfit30d < 0 ? "rose" : "emerald",
          },
          analytics.pendingCount > 0
            ? { label: "Needs attention", value: analytics.pendingCount, icon: "clock", tone: "amber" }
            : { label: "Active bundles", value: `${activeBundleCount}/${bundles.length}`, icon: "wifi", tone: "sky" },
        ]}
      />

      {/* Rewards & Promotions Context Strip */}
      <section className={cn(card, "flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5")}>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link href="/admin/platform/features" className="inline-flex items-center gap-2 text-[13px] font-semibold text-zinc-800 hover:text-primary">
            <span className={cn("size-2 rounded-full", cashbackEnabled ? "bg-emerald-500" : "bg-zinc-400")} />
            <span>Cashback {cashbackEnabled ? "Active" : "Paused"}</span>
            <span className="font-mono text-[12px] font-normal text-zinc-500">
              {money.format(analytics.cashbackCost30d)} (30d)
            </span>
          </Link>

          <span className="hidden h-4 w-px bg-[color:var(--a-border)] sm:inline-block" />

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-zinc-800">
              <AdminIcon name="coupon" className="size-4 text-primary" />
              Promos
            </span>
            {activeCoupons.slice(0, 3).map((c) => (
              <span
                key={c.id}
                className="inline-flex items-center rounded-[7px] bg-a-primary-soft px-2 py-0.5 font-mono text-[11.5px] font-semibold text-primary"
              >
                {c.code}
              </span>
            ))}
            <span className="font-mono text-[12px] text-zinc-500">
              {money.format(analytics.discountCost30d)} redeemed
            </span>
          </div>
        </div>

        <Link href="/admin/growth/coupons" className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-semibold text-primary hover:underline">
          Manage promos
          <AdminIcon name="arrowUpRight" className="size-3.5" />
        </Link>
      </section>

      {notice ? (
        <div
          className={cn(
            "flex items-center justify-between gap-3 rounded-[8px] border px-4 py-3 text-[13px] font-medium",
            notice.tone === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800",
          )}
        >
          <span className="flex items-center gap-2">
            <AdminIcon name={notice.tone === "success" ? "checkCircle" : "alert"} className="size-4 shrink-0" />
            {notice.text}
          </span>
          <button
            type="button"
            className="rounded-[6px] p-1 text-current opacity-60 hover:opacity-100"
            onClick={() => setNotice(null)}
            aria-label="Dismiss"
          >
            <AdminIcon name="close" className="size-3.5" />
          </button>
        </div>
      ) : null}

      {/* Main Workspace Switcher */}
      <Segmented
        size="lg"
        label="Data bundle sections"
        value={activeTab}
        onChange={(value) => setActiveTab(value as "inventory" | "purchases" | "analytics")}
        options={[
          { value: "inventory", label: "Bundles", icon: "wifi", count: bundles.length, color: "var(--a-primary)" },
          { value: "purchases", label: "Purchases", icon: "transactions", count: recentPurchases.length, color: "#6366f1", fill: "#4f46e5" },
          { value: "analytics", label: "Analytics", icon: "chart", color: "#0d9488", fill: "#0f766e" },
        ]}
      />

      {/* TAB 1: BUNDLE INVENTORY */}
      {activeTab === "inventory" ? (
        <section className={styles.workspacePanel}>
          <div className={styles.directoryHeader}>
            <div className={styles.directoryTop}>
              <div className={styles.directoryTitle}>
                <h2>Bundle directory</h2>
                <span className={styles.countPill}>{visibleBundles.length}</span>
              </div>
              <div className={styles.directoryTools}>
                <label className={styles.directorySearch}>
                  <AdminIcon name="search" />
                  <input
                    value={tableQuery}
                    onChange={(e) => setTableQuery(e.target.value)}
                    placeholder="Search bundles or codes..."
                  />
                </label>
                <FilterPicker
                  value={tableCategory === "all" ? "" : tableCategory}
                  onChange={(value) => setTableCategory(value || "all")}
                  options={availableTableCategories.map((cat) => ({ value: cat.slug, label: cat.name, count: getCategoryBundleCount(cat.slug) }))}
                  allLabel="All durations"
                  width={150}
                />
                <FilterPicker
                  value={tableStatus}
                  onChange={setTableStatus}
                  options={statusOptions}
                  allLabel="All statuses"
                  width={150}
                />
                <button
                  type="button"
                  className={button.soft}
                  disabled={checkingHealth}
                  onClick={runHealthCheck}
                >
                  <AdminIcon name="health" className={cn(checkingHealth && "animate-pulse")} />
                  {checkingHealth ? "Checking…" : "Run health check"}
                </button>
              </div>
            </div>

            <Segmented
              label="Network"
              value={tableNetwork}
              onChange={(value) => {
                setTableNetwork(value);
                setTableCategory("all");
              }}
              options={publishedNetworks.map((net) => ({ ...net, count: getNetworkBundleCount(net.value) }))}
            />
          </div>

          {/* Desktop Table */}
          <div className={cn(styles.workspaceTableWrap, "hidden md:block")}>
            <table className={styles.workspaceTable}>
              <thead>
                <tr>
                  <th>Bundle</th>
                  <th>Routing & Fallback</th>
                  <th data-align="right">Pricing & Cashback</th>
                  <th>Health</th>
                  <th>Status</th>
                  <th data-align="right">Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleBundles.length ? (
                  visibleBundles.map((bundle) => {
                    const provider = pickOne(bundle.provider);
                    const placement = bundle.placement?.[0];
                    const categoryName = getBundleCategory(bundle);
                    const cashbackAmt = Number(bundle.cashback_amount ?? 0);
                    const netProfit = bundle.selling_price - (bundle.provider_cost || 0) - cashbackAmt;
                    const routes = offersByProduct.get(bundle.id) ?? [];
                    const fallbackRoute = routes.find((r) => r.priority > 100) ?? routes[1];
                    const fallbackProvider = fallbackRoute ? pickOne(fallbackRoute.provider) : null;
                    const health = bundleHealthDisplay(bundle);

                    return (
                      <tr key={bundle.id}>
                        <td>
                          <div className="flex items-center gap-3.5">
                            <SizeTile bundle={bundle} offers={offers} />
                            <div className={styles.cellTitle}>
                              <strong>{bundle.name}</strong>
                              <small className="flex items-center gap-2">
                                <DurationDot name={categoryName} />
                                {bundle.provider_product_code ? <span className="font-mono">{bundle.provider_product_code}</span> : null}
                                {placement?.is_active ? <span>{placement.badge || placement.surface.replace("_", " ")}</span> : null}
                              </small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className={styles.cellTitle}>
                            <strong>{provider ? provider.name : "Unlinked"}</strong>
                            <small className="font-mono">
                              {provider ? `Cost ${money.format(bundle.provider_cost)}` : "No offer"}
                              {fallbackProvider ? ` · Fallback: ${fallbackProvider.name}` : ""}
                            </small>
                          </div>
                        </td>
                        <td data-align="right">
                          <div className={styles.cellValue}>
                            <strong>{money.format(bundle.selling_price)}</strong>
                            <small className="font-mono">
                              {cashbackAmt > 0 ? `+${money.format(cashbackAmt)} CB · ` : ""}
                              <span className={cn("font-semibold", netProfit >= 0 ? "text-emerald-700" : "text-rose-700")}>
                                {netProfit >= 0 ? `+${money.format(netProfit)}` : money.format(netProfit)} net
                              </span>
                            </small>
                          </div>
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => runSingleHealthCheck(bundle.id)}
                            disabled={opPending && busyBundleId === bundle.id}
                            className="group flex cursor-pointer flex-col items-start gap-0.5 rounded-[8px] px-1.5 py-1 -mx-1.5 text-left transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
                            title="Click to run health check"
                          >
                            <span
                              className={cn(
                                "inline-flex w-fit items-center gap-1.5 rounded-[7px] border border-transparent px-2 py-0.5 text-[11.5px] font-semibold transition-colors group-hover:border-primary/20",
                                health.badgeClass,
                              )}
                            >
                              <span
                                className={cn(
                                  "size-1.5 rounded-full",
                                  health.dotClass,
                                  opPending && busyBundleId === bundle.id && "animate-ping",
                                )}
                              />
                              {opPending && busyBundleId === bundle.id ? "Checking…" : health.label}
                            </span>
                            <small className="max-w-[190px] truncate font-mono text-[11px] text-zinc-500 group-hover:text-primary group-hover:underline">
                              {health.sub}
                            </small>
                          </button>
                        </td>
                        <td>
                          <span className={styles.statusPill} data-status={bundle.status}>
                            {bundle.status}
                          </span>
                        </td>
                        <td data-align="right">
                          <div className={styles.rowActions}>
                            <button
                              type="button"
                              className={styles.iconAction}
                              disabled={opPending && busyBundleId === bundle.id}
                              aria-label="Run health check"
                              data-tip="Run health check"
                              onClick={() => runSingleHealthCheck(bundle.id)}
                            >
                              <AdminIcon name="health" className={cn(opPending && busyBundleId === bundle.id && "animate-pulse")} />
                            </button>
                            <button
                              type="button"
                              className={styles.iconAction}
                              disabled={opPending && busyBundleId === bundle.id}
                              aria-label={bundle.status === "active" ? "Pause bundle" : "Activate bundle"}
                              data-tip={bundle.status === "active" ? "Pause bundle" : "Activate bundle"}
                              onClick={() => quickToggleStatus(bundle)}
                            >
                              <AdminIcon name={bundle.status === "active" ? "blocked" : "checkCircle"} />
                            </button>
                            <button
                              type="button"
                              className={styles.iconAction}
                              aria-label="Edit bundle"
                              data-tip="Edit bundle"
                              onClick={() => setEditingBundle(bundle)}
                            >
                              <AdminIcon name="pencil" />
                            </button>
                            <button
                              type="button"
                              className={styles.iconAction}
                              disabled={opPending && busyBundleId === bundle.id}
                              aria-label="Delete bundle"
                              data-tip="Delete bundle"
                              onClick={() => setDeletingBundle(bundle)}
                            >
                              <AdminIcon name="trash" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6}>
                      <div className={styles.tableEmpty}>
                        <AdminIcon name="catalogue" />
                        <strong>No bundles found</strong>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="divide-y divide-[color:var(--a-border)] md:hidden">
            {visibleBundles.length ? (
              visibleBundles.map((bundle) => {
                const provider = pickOne(bundle.provider);
                const cashbackAmt = Number(bundle.cashback_amount ?? 0);
                const netProfit = bundle.selling_price - (bundle.provider_cost || 0) - cashbackAmt;
                const health = bundleHealthDisplay(bundle);
                return (
                  <div key={bundle.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="truncate text-[14px] font-semibold text-zinc-900">{bundle.name}</strong>
                        <StatusBadge value={bundle.status} size="sm" />
                        <button
                          type="button"
                          onClick={() => runSingleHealthCheck(bundle.id)}
                          disabled={opPending && busyBundleId === bundle.id}
                          className={cn(
                            "inline-flex cursor-pointer items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[10.5px] font-semibold transition-opacity hover:opacity-80 disabled:opacity-50",
                            health.badgeClass,
                          )}
                        >
                          <span className={cn("size-1.5 rounded-full", health.dotClass)} />
                          {opPending && busyBundleId === bundle.id ? "Checking…" : health.label}
                        </button>
                      </div>
                      <p className="truncate font-mono text-[11.5px] text-zinc-500">
                        {bundle.network?.toUpperCase()} · {provider?.name || "Unlinked"} · Cost {money.format(bundle.provider_cost)}
                      </p>
                      <p className="truncate font-mono text-[11px] text-zinc-500">
                        {money.format(bundle.selling_price)} · {netProfit >= 0 ? `+${money.format(netProfit)}` : money.format(netProfit)} net · {health.sub}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        className={styles.iconAction}
                        disabled={opPending && busyBundleId === bundle.id}
                        onClick={() => runSingleHealthCheck(bundle.id)}
                        aria-label="Run health check"
                      >
                        <AdminIcon name="health" className={cn(opPending && busyBundleId === bundle.id && "animate-pulse")} />
                      </button>
                      <button
                        type="button"
                        className={styles.iconAction}
                        disabled={opPending && busyBundleId === bundle.id}
                        onClick={() => quickToggleStatus(bundle)}
                        aria-label={bundle.status === "active" ? "Pause bundle" : "Activate bundle"}
                      >
                        <AdminIcon name={bundle.status === "active" ? "blocked" : "checkCircle"} />
                      </button>
                      <button
                        type="button"
                        className={styles.iconAction}
                        onClick={() => setEditingBundle(bundle)}
                        aria-label="Edit bundle"
                      >
                        <AdminIcon name="pencil" />
                      </button>
                      <button
                        type="button"
                        className={styles.iconAction}
                        disabled={opPending && busyBundleId === bundle.id}
                        aria-label="Delete bundle"
                        onClick={() => setDeletingBundle(bundle)}
                      >
                        <AdminIcon name="trash" />
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="px-4 py-10 text-center text-[13px] font-medium text-zinc-500">No bundles match filters</div>
            )}
          </div>

          <footer className={styles.workspaceFooter}>
            <span>Showing {visibleBundles.length} of {bundles.length} bundles</span>
          </footer>
        </section>
      ) : null}

      {/* TAB 2: PURCHASES & CONFLICT RESOLUTION */}
      {activeTab === "purchases" ? (
        <section className={styles.workspacePanel}>
          <div className={styles.directoryHeader}>
            <div className={styles.directoryTop}>
              <div className={styles.directoryTitle}>
                <h2>Data orders</h2>
                <span className={styles.countPill}>{recentPurchases.length}</span>
              </div>
              <ExportAction source="service_transactions" />
            </div>
            {purchaseFilter ? <PurchaseStatusFilter filter={purchaseFilter} /> : null}
          </div>

          {/* Desktop Table */}
          <div className={cn(styles.workspaceTableWrap, "hidden md:block")}>
            <table className={styles.workspaceTable}>
              <thead>
                <tr>
                  <th>Recipient & Plan</th>
                  <th>Customer</th>
                  <th>Provider</th>
                  <th data-align="right">Economics</th>
                  <th>Status</th>
                  <th data-align="right">Action</th>
                </tr>
              </thead>
              <tbody>
                {recentPurchases.length ? (
                  recentPurchases.map((raw) => {
                    const txId = String(raw.id);
                    const status = String(raw.status || "pending");
                    const ref = String(raw.internal_reference || "");
                    const providerRef = typeof raw.provider_reference === "string" ? raw.provider_reference : "";
                    const destination = String(raw.destination || "—");
                    const amount = Number(raw.amount ?? 0);
                    const costAmt = Number(raw.provider_cost ?? 0);
                    const cbAmt = Number(raw.cashback_amount ?? 0);
                    const marginAmt = Number(raw.gross_margin ?? amount - costAmt - cbAmt);
                    const meta = (raw.metadata ?? {}) as Record<string, unknown>;
                    const userRel = pickOne(raw.user as { id?: string; name?: string | null; phone?: string | null; email?: string | null } | null);
                    const providerRel = pickOne(raw.provider as { name?: string } | null);
                    const when = new Date(String(raw.created_at));
                    const isFinal = ["successful", "refunded", "reversed", "cancelled"].includes(status);
                    const customerLabel = userRel?.name || userRel?.email || userRel?.phone || "Customer";

                    return (
                      <tr key={txId}>
                        <td>
                          <div className={styles.cellTitle}>
                            <strong className="font-mono">{destination}</strong>
                            <small className="font-mono">
                              {String(meta.productName || "Data Bundle")} · {ref}
                            </small>
                          </div>
                        </td>
                        <td>
                          <div className={styles.cellTitle}>
                            {userRel?.id ? (
                              <Link href={`/admin/users/${userRel.id}`} className="font-semibold text-zinc-900 hover:text-primary hover:underline">
                                {customerLabel}
                              </Link>
                            ) : (
                              <strong>{customerLabel}</strong>
                            )}
                            <small className="font-mono">
                              {when.toLocaleDateString("en-NG", { day: "numeric", month: "short" })} ·{" "}
                              {when.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" })}
                            </small>
                          </div>
                        </td>
                        <td>
                          <div className={styles.cellTitle}>
                            <strong>{providerRel?.name || "Pending route"}</strong>
                            <small className="font-mono">{providerRef || "No vendor ref"}</small>
                          </div>
                        </td>
                        <td data-align="right">
                          <div className={styles.cellValue}>
                            <strong>{money.format(amount)}</strong>
                            <small className="font-mono">
                              Cost {money.format(costAmt)}
                              {cbAmt > 0 ? ` · CB ${money.format(cbAmt)}` : ""} ·{" "}
                              {marginAmt >= 0 ? `+${money.format(marginAmt)}` : money.format(marginAmt)}
                            </small>
                          </div>
                        </td>
                        <td>
                          <StatusBadge value={status} size="sm" />
                        </td>
                        <td data-align="right">
                          <div className={styles.rowActions}>
                            {!isFinal ? (
                              <button
                                type="button"
                                className={styles.iconAction}
                                disabled={opPending && busyTxId === txId}
                                aria-label="Requery provider"
                                data-tip="Requery provider now"
                                onClick={() => quickRequeryTx(txId)}
                              >
                                <AdminIcon name="refresh" className={cn(busyTxId === txId && "animate-spin")} />
                              </button>
                            ) : null}
                            <Link
                              href={`/admin/transactions/${txId}`}
                              className={styles.iconAction}
                              aria-label="Inspect transaction"
                              data-tip="Troubleshoot & resolve"
                            >
                              <AdminIcon name="arrowUpRight" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6}>
                      <div className={styles.tableEmpty}>
                        <AdminIcon name="transactions" />
                        <strong>No data orders in this view</strong>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
          <div className="divide-y divide-[color:var(--a-border)] md:hidden">
            {recentPurchases.length ? (
              recentPurchases.map((raw) => {
                const txId = String(raw.id);
                const status = String(raw.status || "pending");
                const destination = String(raw.destination || "—");
                const amount = Number(raw.amount ?? 0);
                const meta = (raw.metadata ?? {}) as Record<string, unknown>;
                const userRel = pickOne(raw.user as { id?: string; name?: string | null; phone?: string | null; email?: string | null } | null);
                const customerLabel = userRel?.name || userRel?.email || userRel?.phone || "Customer";
                const isFinal = ["successful", "refunded", "reversed", "cancelled"].includes(status);

                return (
                  <div key={txId} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <strong className="truncate text-[13.5px] font-semibold text-zinc-900">{customerLabel}</strong>
                        <StatusBadge value={status} size="sm" />
                      </div>
                      <p className="truncate font-mono text-[11.5px] text-zinc-500">
                        {destination} · {String(meta.productName || "Data Bundle")} · {money.format(amount)}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {!isFinal ? (
                        <button
                          type="button"
                          className={styles.iconAction}
                          disabled={opPending && busyTxId === txId}
                          onClick={() => quickRequeryTx(txId)}
                          aria-label="Requery provider"
                        >
                          <AdminIcon name="refresh" />
                        </button>
                      ) : null}
                      <Link href={`/admin/transactions/${txId}`} className={styles.iconAction} aria-label="Inspect">
                        <AdminIcon name="arrowUpRight" />
                      </Link>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="px-4 py-10 text-center text-[13px] font-medium text-zinc-500">No data orders yet</div>
            )}
          </div>
        </section>
      ) : null}

      {/* TAB 3: DATA ANALYTICS (30D) */}
      {activeTab === "analytics" ? (
        <div className="space-y-5">
          <StatBand
            stats={[
              { label: "Total orders", value: analytics.totalOrders30d, icon: "transactions", tone: "violet" },
              { label: "Supplier cost", value: money.format(analytics.supplierCost30d), icon: "provider", tone: "sky" },
              { label: "Cashback paid", value: money.format(analytics.cashbackCost30d), icon: "gift", tone: "amber" },
              { label: "Promo discounts", value: money.format(analytics.discountCost30d), icon: "coupon", tone: "primary" },
            ]}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <section className={cn(card, "p-5 sm:p-6")}>
              <SectionTitle title="Performance by Network" count={analytics.byNetwork.length} />
              {analytics.byNetwork.length ? (
                <div className="mt-4 divide-y divide-[color:var(--a-border)]">
                  {analytics.byNetwork.map((row) => {
                    const rate = row.total ? Math.round((row.success / row.total) * 100) : 0;
                    return (
                      <div key={row.network} className="flex items-center justify-between gap-4 py-3">
                        <div className="min-w-0">
                          <strong className="block text-[14px] font-semibold tracking-tight text-zinc-900 uppercase">
                            {row.network}
                          </strong>
                          <span className="font-mono text-[11.5px] text-zinc-500">
                            {row.success}/{row.total} settled · {rate}% success
                          </span>
                        </div>
                        <div className="text-right">
                          <strong className="block text-[14px] font-semibold text-zinc-900 tabular-nums">
                            {money.format(row.revenue)}
                          </strong>
                          <span className="font-mono text-[11.5px] text-emerald-600">
                            +{money.format(row.profit)} net
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-8 text-center text-[13px] font-medium text-zinc-500">No 30d network traffic yet</div>
              )}
            </section>

            <section className={cn(card, "p-5 sm:p-6")}>
              <SectionTitle title="Performance by Provider" count={analytics.byProvider.length} />
              {analytics.byProvider.length ? (
                <div className="mt-4 divide-y divide-[color:var(--a-border)]">
                  {analytics.byProvider.map((row) => {
                    const rate = row.total ? Math.round((row.success / row.total) * 100) : 0;
                    return (
                      <div key={row.providerId} className="flex items-center justify-between gap-4 py-3">
                        <div className="min-w-0">
                          <strong className="block truncate text-[14px] font-semibold text-zinc-900">
                            {row.name}
                          </strong>
                          <span className="font-mono text-[11.5px] text-zinc-500">
                            {row.success}/{row.total} orders · {rate}% success
                          </span>
                        </div>
                        <div className="text-right">
                          <strong className="block text-[14px] font-semibold text-zinc-900 tabular-nums">
                            {money.format(row.revenue)}
                          </strong>
                          <span className="font-mono text-[11.5px] text-emerald-600">
                            +{money.format(row.profit)} net
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-8 text-center text-[13px] font-medium text-zinc-500">No 30d provider traffic yet</div>
              )}
            </section>
          </div>
        </div>
      ) : null}

      {studioOpen || editingBundle ? (
        <DataBundleModal
          providers={providers}
          offers={offers}
          categories={categories}
          bundles={bundles}
          bundle={editingBundle ?? undefined}
          routes={editingBundle ? offersByProduct.get(editingBundle.id) : undefined}
          onClose={closeEditor}
          onSaved={(message) => {
            closeEditor();
            setNotice({ tone: "success", text: message });
            router.refresh();
          }}
        />
      ) : null}

      {deletingBundle ? (
        <AdminConfirm
          title="Delete bundle?"
          body={`${deletingBundle.name} will be permanently deleted. Past purchases are kept.`}
          confirmLabel="Delete"
          pending={opPending}
          onConfirm={() => confirmDelete(deletingBundle)}
          onCancel={() => setDeletingBundle(null)}
        />
      ) : null}
    </div>
  );
}
